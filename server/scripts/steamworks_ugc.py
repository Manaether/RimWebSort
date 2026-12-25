import argparse
import ctypes
import json
import os
import re
import sys
import time


PREFIX = "RIMWEBSORT_JSON:"


# Steamworks SDK isteamremotestorage.h, RemoteStorage[Un]SubscribePublishedFileResult_t.
CALLBACK_IDS = {"subscribe": 1313, "unsubscribe": 1315}
RESULT_OK = 1

# Steamworks SDK isteamugc.h, EItemState flags.
ITEM_STATE_SUBSCRIBED = 1
ITEM_STATE_INSTALLED = 4
ITEM_STATE_NEEDS_UPDATE = 8
ITEM_STATE_DOWNLOADING = 16
ITEM_STATE_DOWNLOAD_PENDING = 32
BUSY_FLAGS = ITEM_STATE_DOWNLOADING | ITEM_STATE_DOWNLOAD_PENDING

# Per-item observation slice for the download trigger; the global --timeout
# still caps the whole action so the Node exec timeout is never exceeded.
DOWNLOAD_WAIT_SECONDS = 2.0


class PublishedFileResult(ctypes.Structure):
    _fields_ = [("result", ctypes.c_int32), ("file_id", ctypes.c_uint64)]


def action_succeeded(get_result, utils, handle, action, workshop_id):
    response = PublishedFileResult()
    failed = ctypes.c_bool(False)
    received = get_result(
        utils, handle, ctypes.byref(response), ctypes.sizeof(response),
        CALLBACK_IDS[action], ctypes.byref(failed),
    )
    return bool(received and not failed.value and response.result == RESULT_OK
                and response.file_id == int(workshop_id))


def emit(payload: dict) -> None:
    sys.stdout.write(f"\n{PREFIX}{json.dumps(payload)}\n")
    sys.stdout.flush()


def list_subscribed_ids(lib, ugc) -> list[str]:
    """Read subscribed published-file IDs via GetNumSubscribedItems/GetSubscribedItems."""
    get_num = lib.SteamAPI_ISteamUGC_GetNumSubscribedItems
    get_num.argtypes = [ctypes.c_void_p]
    get_num.restype = ctypes.c_uint32
    count = int(get_num(ugc))
    if count <= 0:
        return []
    get_items = lib.SteamAPI_ISteamUGC_GetSubscribedItems
    get_items.argtypes = [
        ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint64), ctypes.c_uint32,
    ]
    get_items.restype = ctypes.c_uint32
    buf = (ctypes.c_uint64 * count)()
    n = int(get_items(ugc, buf, ctypes.c_uint32(count)))
    return [str(buf[i]) for i in range(min(n, count))]


def read_item_state(lib, ugc, published_file_id: int) -> int:
    """Read raw EItemState flags via ISteamUGC::GetItemState."""
    get_state = lib.SteamAPI_ISteamUGC_GetItemState
    get_state.argtypes = [ctypes.c_void_p, ctypes.c_uint64]
    get_state.restype = ctypes.c_uint32
    return int(get_state(ugc, ctypes.c_uint64(published_file_id)))


def read_download_info(lib, ugc, published_file_id: int):
    """Return (bytesDownloaded, bytesTotal) or (None, None) when unavailable."""
    get_info = lib.SteamAPI_ISteamUGC_GetItemDownloadInfo
    get_info.argtypes = [
        ctypes.c_void_p, ctypes.c_uint64,
        ctypes.POINTER(ctypes.c_uint64), ctypes.POINTER(ctypes.c_uint64),
    ]
    get_info.restype = ctypes.c_bool
    downloaded = ctypes.c_uint64(0)
    total = ctypes.c_uint64(0)
    if not bool(get_info(
        ugc, ctypes.c_uint64(published_file_id),
        ctypes.byref(downloaded), ctypes.byref(total),
    )):
        return None, None
    return int(downloaded.value), int(total.value)


def item_state_snapshot(lib, ugc, ws_id: str) -> dict:
    """Build the emit-ready state record for one Workshop item."""
    state = read_item_state(lib, ugc, int(ws_id))
    downloaded, total = read_download_info(lib, ugc, int(ws_id))
    busy = bool(state & BUSY_FLAGS)
    return {
        "workshopId": ws_id,
        "state": state,
        "subscribed": bool(state & ITEM_STATE_SUBSCRIBED),
        "installed": bool(state & ITEM_STATE_INSTALLED) and not busy,
        "needsUpdate": bool(state & ITEM_STATE_NEEDS_UPDATE),
        "downloading": busy,
        "bytesDownloaded": downloaded,
        "bytesTotal": total,
    }


def download_complete(state: int) -> bool:
    """Installed can also refer to the old copy while Steam fetches an update."""
    return bool(state & ITEM_STATE_INSTALLED) and not (state & (BUSY_FLAGS | ITEM_STATE_NEEDS_UPDATE))


def wait_for_download(lib, ugc, ws_id: str, timeout: float) -> str:
    """Poll GetItemState after DownloadItem() started; 'installed'|'failed'|'pending'.

    DownloadItem() returns no API-call handle, so completion is observed via the
    Downloading/DownloadPending flags clearing. A busy->idle transition without
    a current installation means Steam gave up on the download.
    """
    run_callbacks = lib.SteamAPI_RunCallbacks
    run_callbacks.argtypes = []
    run_callbacks.restype = None
    deadline = time.monotonic() + timeout
    busy_seen = False
    while time.monotonic() < deadline:
        run_callbacks()
        state = read_item_state(lib, ugc, int(ws_id))
        if state & BUSY_FLAGS:
            busy_seen = True
        elif download_complete(state):
            return "installed"
        elif busy_seen:
            return "failed"
        time.sleep(0.1)
    return "pending"


def trigger_download(lib, ugc, ws_id: str, timeout: float, high_priority: bool = False) -> dict:
    """Call ISteamUGC::DownloadItem and observe briefly; never raises for Steam errors."""
    download_fn = lib.SteamAPI_ISteamUGC_DownloadItem
    download_fn.argtypes = [ctypes.c_void_p, ctypes.c_uint64, ctypes.c_bool]
    download_fn.restype = ctypes.c_bool
    try:
        started = bool(download_fn(ugc, ctypes.c_uint64(int(ws_id)), ctypes.c_bool(bool(high_priority))))
    except Exception:
        # Never claim success without a confirmed state; let the client retry.
        return {"workshopId": ws_id, "status": "failed",
                "bytesDownloaded": None, "bytesTotal": None}
    if not started:
        # false means the request did not start (rejected or unavailable); the
        # item may coincidentally already be installed, so verify via state.
        state = read_item_state(lib, ugc, int(ws_id))
        status = "installed" if download_complete(state) else "failed"
    else:
        outcome = wait_for_download(lib, ugc, ws_id, min(timeout, DOWNLOAD_WAIT_SECONDS))
        status = {"installed": "installed", "failed": "failed"}.get(outcome, "downloading")
    downloaded, total = read_download_info(lib, ugc, int(ws_id))
    return {
        "workshopId": ws_id,
        "status": status,
        "bytesDownloaded": downloaded,
        "bytesTotal": total,
    }


def download_batch(lib, ugc, ws_ids: list, timeout: float, high_priority: bool) -> list:
    """Download each id within one shared time window; never raises."""
    deadline = time.monotonic() + timeout
    downloads = []
    for ws_id in ws_ids:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            # Global window exhausted; the download never started. The client
            # polls item-state for the rest.
            downloads.append({
                "workshopId": ws_id,
                "status": "pending",
                "bytesDownloaded": None,
                "bytesTotal": None,
            })
            continue
        downloads.append(trigger_download(lib, ugc, ws_id, remaining, high_priority))
    return downloads


def find_latest_symbol(dll_bytes: bytes, pattern: bytes) -> str | None:
    matches = sorted(set(m.decode("ascii") for m in re.findall(pattern, dll_bytes)))
    return matches[-1] if matches else None


def main() -> int:
    parser = argparse.ArgumentParser(description="RimWebSort Steamworks UGC helper")
    parser.add_argument("--app-id", required=True)
    parser.add_argument("--dll", required=True, help="Path to steam_api64.dll")
    parser.add_argument("--action", required=True,
                        choices=["status", "list-subscribed", "item-state", "download", *CALLBACK_IDS])
    parser.add_argument("--ids", default="", help="Comma-separated Workshop IDs")
    parser.add_argument("--high-priority", action="store_true",
                        help="For download: suspend other downloads and fetch this item ASAP")
    parser.add_argument("--timeout", type=float, default=12.0, help="Seconds to wait for Steam callbacks")
    args = parser.parse_args()

    if not os.path.isfile(args.dll):
        emit({"ok": False, "error": f"steam_api64.dll not found at {args.dll}"})
        return 0

    os.environ["SteamAppId"] = args.app_id
    os.environ["SteamGameId"] = args.app_id

    try:
        with open(args.dll, "rb") as f:
            dll_bytes = f.read()
        ugc_sym = find_latest_symbol(dll_bytes, rb"SteamAPI_SteamUGC_v\d+")
        utils_sym = find_latest_symbol(dll_bytes, rb"SteamAPI_SteamUtils_v\d+")
        if not ugc_sym or not utils_sym:
            emit({"ok": False, "error": "Required SteamUGC/SteamUtils exports not found in steam_api64.dll"})
            return 0

        lib = ctypes.CDLL(args.dll)
    except Exception as exc:
        emit({"ok": False, "error": f"Failed to load steam_api64.dll: {exc}"})
        return 0

    initialized = False
    try:
        if hasattr(lib, "SteamAPI_InitFlat"):
            err_buf = ctypes.create_string_buffer(1024)
            init_flat = lib.SteamAPI_InitFlat
            init_flat.argtypes = [ctypes.c_char_p]
            init_flat.restype = ctypes.c_int
            rc = init_flat(err_buf)
            if rc != 0:
                detail = err_buf.value.decode("utf-8", "replace").strip()
                emit({
                    "ok": False,
                    "error": f"Steam client is not running or refused connection ({detail or f'code {rc}'})",
                })
                return 0
            initialized = True
        elif hasattr(lib, "SteamAPI_Init"):
            init_fn = lib.SteamAPI_Init
            init_fn.restype = ctypes.c_bool
            if not init_fn():
                emit({"ok": False, "error": "Steam client is not running or SteamAPI_Init failed"})
                return 0
            initialized = True
        else:
            emit({"ok": False, "error": "No SteamAPI_Init/InitFlat export found"})
            return 0

        get_ugc = getattr(lib, ugc_sym)
        get_ugc.restype = ctypes.c_void_p
        ugc = get_ugc()

        get_utils = getattr(lib, utils_sym)
        get_utils.restype = ctypes.c_void_p
        utils = get_utils()

        if not ugc or not utils:
            emit({"ok": False, "error": "Steamworks returned null ISteamUGC or ISteamUtils interface"})
            return 0

        if args.action == "status":
            get_num = lib.SteamAPI_ISteamUGC_GetNumSubscribedItems
            get_num.argtypes = [ctypes.c_void_p]
            get_num.restype = ctypes.c_uint32
            count = int(get_num(ugc))
            emit({"ok": True, "action": "status", "subscribedCount": count})
            return 0

        if args.action == "list-subscribed":
            emit({"ok": True, "action": "list-subscribed", "ids": list_subscribed_ids(lib, ugc)})
            return 0

        raw_ids = [s.strip() for s in args.ids.split(",") if s.strip()]
        if not raw_ids or any(not s.isdigit() for s in raw_ids):
            emit({"ok": False, "error": "Invalid or empty Workshop IDs list"})
            return 0

        if args.action == "item-state":
            items = [item_state_snapshot(lib, ugc, ws_id) for ws_id in raw_ids]
            emit({"ok": True, "action": "item-state", "items": items})
            return 0

        if args.action == "download":
            downloads = download_batch(lib, ugc, raw_ids, args.timeout, bool(args.high_priority))
            failed = [d["workshopId"] for d in downloads if d["status"] == "failed"]
            emit({
                "ok": not failed,
                "action": "download",
                "downloads": downloads,
                "error": None if not failed else f"Download failed for: {', '.join(failed)}",
            })
            return 0

        fn_name = (
            "SteamAPI_ISteamUGC_UnsubscribeItem"
            if args.action == "unsubscribe"
            else "SteamAPI_ISteamUGC_SubscribeItem"
        )
        ugc_action_fn = getattr(lib, fn_name)
        ugc_action_fn.argtypes = [ctypes.c_void_p, ctypes.c_uint64]
        ugc_action_fn.restype = ctypes.c_uint64

        run_callbacks = lib.SteamAPI_RunCallbacks
        run_callbacks.argtypes = []
        run_callbacks.restype = None

        is_completed = lib.SteamAPI_ISteamUtils_IsAPICallCompleted
        is_completed.argtypes = [ctypes.c_void_p, ctypes.c_uint64, ctypes.POINTER(ctypes.c_bool)]
        is_completed.restype = ctypes.c_bool

        get_result = lib.SteamAPI_ISteamUtils_GetAPICallResult
        get_result.argtypes = [
            ctypes.c_void_p, ctypes.c_uint64, ctypes.c_void_p, ctypes.c_int,
            ctypes.c_int, ctypes.POINTER(ctypes.c_bool),
        ]
        get_result.restype = ctypes.c_bool

        pending: dict[str, int] = {}
        results_map: dict[str, dict] = {}
        for ws_id in raw_ids:
            call_handle = int(ugc_action_fn(ugc, int(ws_id)))
            if call_handle == 0:
                results_map[ws_id] = {
                    "workshopId": ws_id,
                    "ok": False,
                    "failed": True,
                    "timedOut": False,
                }
            else:
                pending[ws_id] = call_handle

        deadline = time.monotonic() + args.timeout
        while pending and time.monotonic() < deadline:
            run_callbacks()
            done_ids = []
            for ws_id, handle in pending.items():
                failed = ctypes.c_bool(False)
                completed = bool(is_completed(utils, handle, ctypes.byref(failed)))
                if completed:
                    is_failed = failed.value or not action_succeeded(
                        get_result, utils, handle, args.action, ws_id
                    )
                    results_map[ws_id] = {
                        "workshopId": ws_id,
                        "ok": not is_failed,
                        "failed": is_failed,
                        "timedOut": False,
                    }
                    done_ids.append(ws_id)
            for ws_id in done_ids:
                del pending[ws_id]
            if pending:
                time.sleep(0.05)

        for ws_id in pending:
            results_map[ws_id] = {
                "workshopId": ws_id,
                "ok": False,
                "failed": True,
                "timedOut": True,
            }

        ordered_results = [results_map[ws_id] for ws_id in raw_ids]
        all_ok = all(r["ok"] for r in ordered_results)
        emit({
            "ok": all_ok,
            "action": args.action,
            "results": ordered_results,
            "error": None if all_ok else "One or more Steamworks UGC requests failed or timed out",
        })
        return 0
    except Exception as exc:
        emit({"ok": False, "error": str(exc)})
        return 0
    finally:
        if initialized and hasattr(lib, "SteamAPI_Shutdown"):
            try:
                lib.SteamAPI_Shutdown()
            except Exception:
                pass


if __name__ == "__main__":
    sys.exit(main())
