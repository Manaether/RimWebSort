import ctypes
import types
import unittest

from steamworks_ugc import (
    ITEM_STATE_DOWNLOADING,
    ITEM_STATE_DOWNLOAD_PENDING,
    ITEM_STATE_INSTALLED,
    ITEM_STATE_NEEDS_UPDATE,
    ITEM_STATE_SUBSCRIBED,
    PublishedFileResult,
    action_succeeded,
    download_batch,
    item_state_snapshot,
    list_subscribed_ids,
    read_download_info,
    trigger_download,
    wait_for_download,
)


def make_fake_lib(count, ids, returned=None):
    """Build a stubbed steam_api64.dll surface for the subscribed-items calls."""
    returned_count = count if returned is None else returned

    num_fn = ctypes.CFUNCTYPE(ctypes.c_uint32, ctypes.c_void_p)

    @num_fn
    def get_num(_ugc):
        return count

    items_fn = ctypes.CFUNCTYPE(
        ctypes.c_uint32, ctypes.c_void_p,
        ctypes.POINTER(ctypes.c_uint64), ctypes.c_uint32,
    )

    @items_fn
    def get_items(_ugc, buf, max_entries):
        for i, value in enumerate(ids[:max_entries]):
            buf[i] = value
        return min(len(ids), max_entries)

    return types.SimpleNamespace(
        SteamAPI_ISteamUGC_GetNumSubscribedItems=get_num,
        SteamAPI_ISteamUGC_GetSubscribedItems=get_items,
        returned_count=returned_count,
    )


class SubscribedIdsTests(unittest.TestCase):
    def test_returns_all_ids_as_strings(self):
        lib = make_fake_lib(3, [111, 222, 333])
        self.assertEqual(list_subscribed_ids(lib, None), ["111", "222", "333"])

    def test_empty_subscription_list(self):
        lib = make_fake_lib(0, [])
        self.assertEqual(list_subscribed_ids(lib, None), [])

    def test_respects_short_return(self):
        # GetSubscribedItems may write fewer entries than GetNumSubscribedItems reports.
        lib = make_fake_lib(5, [42], returned=1)
        self.assertEqual(list_subscribed_ids(lib, None), ["42"])


def make_download_lib(states, info=(0, 0), info_ok=True, download_started=True):
    """Stub surface for item-state/download calls with a scripted GetItemState sequence."""
    state_fn = ctypes.CFUNCTYPE(ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint64)
    seq = list(states)
    poll = {"n": 0}
    calls = {"run_callbacks": 0}

    @state_fn
    def get_state(_ugc, _file_id):
        idx = min(poll["n"], len(seq) - 1)
        poll["n"] += 1
        return seq[idx]

    info_fn = ctypes.CFUNCTYPE(
        ctypes.c_bool, ctypes.c_void_p, ctypes.c_uint64,
        ctypes.POINTER(ctypes.c_uint64), ctypes.POINTER(ctypes.c_uint64),
    )
    downloaded, total = info

    @info_fn
    def get_info(_ugc, _file_id, downloaded_out, total_out):
        if not info_ok:
            return False
        downloaded_out[0] = downloaded
        total_out[0] = total
        return True

    download_item_fn = ctypes.CFUNCTYPE(
        ctypes.c_bool, ctypes.c_void_p, ctypes.c_uint64, ctypes.c_bool,
    )

    @download_item_fn
    def download_item(_ugc, _file_id, _high_priority):
        return download_started

    run_fn = ctypes.CFUNCTYPE(None)

    @run_fn
    def run_callbacks():
        calls["run_callbacks"] += 1

    return types.SimpleNamespace(
        SteamAPI_ISteamUGC_GetItemState=get_state,
        SteamAPI_ISteamUGC_GetItemDownloadInfo=get_info,
        SteamAPI_ISteamUGC_DownloadItem=download_item,
        SteamAPI_RunCallbacks=run_callbacks,
        poll=poll,
        calls=calls,
    )


class SteamResultTests(unittest.TestCase):
    def check_result(self, action="unsubscribe", result=1, file_id=456, failed=False, received=True):
        def get_result(utils, handle, payload, size, callback, failure):
            self.assertEqual(callback, 1315 if action == "unsubscribe" else 1313)
            self.assertEqual(size, 16)
            response = ctypes.cast(payload, ctypes.POINTER(PublishedFileResult)).contents
            response.result = result
            response.file_id = file_id
            ctypes.cast(failure, ctypes.POINTER(ctypes.c_bool)).contents.value = failed
            return received

        return action_succeeded(get_result, None, 123, action, "456")

    def test_confirmed_actions(self):
        for action in ("subscribe", "unsubscribe"):
            self.assertTrue(self.check_result(action))

    def test_rejects_failed_or_unrelated_result(self):
        for params in ({"result": 2}, {"file_id": 789}, {"failed": True}, {"received": False}):
            with self.subTest(**params):
                self.assertFalse(self.check_result(**params))


class ItemStateSnapshotTests(unittest.TestCase):
    def test_installed_idle_item(self):
        lib = make_download_lib([ITEM_STATE_SUBSCRIBED | ITEM_STATE_INSTALLED], info=(100, 200))
        snap = item_state_snapshot(lib, None, "123")
        self.assertTrue(snap["subscribed"])
        self.assertTrue(snap["installed"])
        self.assertFalse(snap["downloading"])
        self.assertFalse(snap["needsUpdate"])
        self.assertEqual((snap["bytesDownloaded"], snap["bytesTotal"]), (100, 200))

    def test_busy_flags_beat_installed_flag(self):
        busy = ITEM_STATE_SUBSCRIBED | ITEM_STATE_INSTALLED | ITEM_STATE_DOWNLOADING
        lib = make_download_lib([busy])
        snap = item_state_snapshot(lib, None, "123")
        self.assertTrue(snap["downloading"])
        self.assertFalse(snap["installed"])

    def test_needs_update_flag(self):
        state = ITEM_STATE_SUBSCRIBED | ITEM_STATE_INSTALLED | ITEM_STATE_NEEDS_UPDATE
        lib = make_download_lib([state])
        self.assertTrue(item_state_snapshot(lib, None, "123")["needsUpdate"])

    def test_unavailable_download_info_is_none(self):
        lib = make_download_lib([ITEM_STATE_SUBSCRIBED], info_ok=False)
        snap = item_state_snapshot(lib, None, "123")
        self.assertIsNone(snap["bytesDownloaded"])
        self.assertIsNone(snap["bytesTotal"])


class DownloadInfoTests(unittest.TestCase):
    def test_reads_bytes_when_available(self):
        lib = make_download_lib([0], info=(42, 99))
        self.assertEqual(read_download_info(lib, None, 7), (42, 99))

    def test_none_when_steam_refuses(self):
        lib = make_download_lib([0], info_ok=False)
        self.assertEqual(read_download_info(lib, None, 7), (None, None))


class WaitForDownloadTests(unittest.TestCase):
    def test_outdated_install_waits_for_pending_update_to_finish(self):
        stale = ITEM_STATE_INSTALLED | ITEM_STATE_NEEDS_UPDATE
        lib = make_download_lib([stale, stale | ITEM_STATE_DOWNLOAD_PENDING, ITEM_STATE_INSTALLED])
        self.assertEqual(wait_for_download(lib, None, "1", 2.0), "installed")
        self.assertEqual(lib.calls["run_callbacks"], 3)

    def test_busy_to_outdated_install_is_failed(self):
        stale = ITEM_STATE_INSTALLED | ITEM_STATE_NEEDS_UPDATE
        lib = make_download_lib([stale | ITEM_STATE_DOWNLOADING, stale])
        self.assertEqual(wait_for_download(lib, None, "1", 2.0), "failed")

    def test_already_installed_returns_immediately(self):
        lib = make_download_lib([ITEM_STATE_SUBSCRIBED | ITEM_STATE_INSTALLED])
        self.assertEqual(wait_for_download(lib, None, "1", 2.0), "installed")
        self.assertEqual(lib.calls["run_callbacks"], 1)

    def test_busy_to_installed_transition(self):
        busy = ITEM_STATE_SUBSCRIBED | ITEM_STATE_DOWNLOADING
        done = ITEM_STATE_SUBSCRIBED | ITEM_STATE_INSTALLED
        lib = make_download_lib([busy, done])
        self.assertEqual(wait_for_download(lib, None, "1", 2.0), "installed")
        self.assertEqual(lib.calls["run_callbacks"], 2)

    def test_busy_to_idle_without_install_is_failed(self):
        busy = ITEM_STATE_SUBSCRIBED | ITEM_STATE_DOWNLOAD_PENDING
        idle = ITEM_STATE_SUBSCRIBED
        lib = make_download_lib([busy, idle])
        self.assertEqual(wait_for_download(lib, None, "1", 2.0), "failed")

    def test_timeout_while_busy_is_pending(self):
        busy = ITEM_STATE_SUBSCRIBED | ITEM_STATE_DOWNLOADING
        lib = make_download_lib([busy])
        self.assertEqual(wait_for_download(lib, None, "1", 0.25), "pending")


class TriggerDownloadTests(unittest.TestCase):
    def test_up_to_date_reports_installed_without_waiting(self):
        lib = make_download_lib(
            [ITEM_STATE_SUBSCRIBED | ITEM_STATE_INSTALLED], download_started=False,
        )
        result = trigger_download(lib, None, "123", 2.0)
        self.assertEqual(result["status"], "installed")
        self.assertEqual(lib.calls["run_callbacks"], 0)

    def test_fast_download_completes_inside_window(self):
        busy = ITEM_STATE_SUBSCRIBED | ITEM_STATE_DOWNLOADING
        done = ITEM_STATE_SUBSCRIBED | ITEM_STATE_INSTALLED
        lib = make_download_lib([busy, done], info=(512, 512))
        result = trigger_download(lib, None, "123", 2.0)
        self.assertEqual(result["status"], "installed")
        self.assertEqual((result["bytesDownloaded"], result["bytesTotal"]), (512, 512))

    def test_slow_download_reports_downloading_with_progress(self):
        busy = ITEM_STATE_SUBSCRIBED | ITEM_STATE_DOWNLOADING
        lib = make_download_lib([busy], info=(64, 1024))
        result = trigger_download(lib, None, "123", 0.25)
        self.assertEqual(result["status"], "downloading")
        self.assertEqual((result["bytesDownloaded"], result["bytesTotal"]), (64, 1024))

    def test_failed_download_reports_failed(self):
        busy = ITEM_STATE_SUBSCRIBED | ITEM_STATE_DOWNLOADING
        idle = ITEM_STATE_SUBSCRIBED
        lib = make_download_lib([busy, idle])
        result = trigger_download(lib, None, "123", 2.0)
        self.assertEqual(result["status"], "failed")

    def test_steam_exception_fails_fast_without_claims(self):
        def raising_download(*_args):
            raise RuntimeError("steam_api64.dll call failed")

        lib = types.SimpleNamespace(SteamAPI_ISteamUGC_DownloadItem=raising_download)
        result = trigger_download(lib, None, "123", 2.0)
        self.assertEqual(result, {
            "workshopId": "123",
            "status": "failed",
            "bytesDownloaded": None,
            "bytesTotal": None,
        })


class RejectedDownloadTests(unittest.TestCase):
    def test_rejected_update_with_old_copy_is_failed(self):
        stale = ITEM_STATE_INSTALLED | ITEM_STATE_NEEDS_UPDATE
        lib = make_download_lib([stale], download_started=False)
        self.assertEqual(trigger_download(lib, None, "1", 2.0)["status"], "failed")

    def test_rejected_download_without_installed_state_is_not_installed(self):
        # DownloadItem() returning false means the request did not start; only
        # a verified installed-and-idle state may be reported as installed.
        lib = make_download_lib([ITEM_STATE_SUBSCRIBED], download_started=False)
        result = trigger_download(lib, None, "123", 2.0)
        self.assertEqual(result["status"], "failed")

    def test_rejected_download_with_busy_state_is_not_installed(self):
        lib = make_download_lib(
            [ITEM_STATE_SUBSCRIBED | ITEM_STATE_INSTALLED | ITEM_STATE_DOWNLOADING],
            download_started=False,
        )
        result = trigger_download(lib, None, "123", 2.0)
        self.assertEqual(result["status"], "failed")


class DownloadBatchTests(unittest.TestCase):
    def test_exhausted_window_reports_pending_without_starting_downloads(self):
        # With a zero-length window no DownloadItem call fits; unstarted items
        # must be reported as pending, never as actively downloading.
        lib = make_download_lib([ITEM_STATE_SUBSCRIBED])
        result = download_batch(lib, None, ["1", "2"], 0.0, False)
        self.assertEqual([d["status"] for d in result], ["pending", "pending"])
        self.assertEqual(lib.poll["n"], 0)
        self.assertEqual(lib.calls["run_callbacks"], 0)


if __name__ == "__main__":
    unittest.main()
