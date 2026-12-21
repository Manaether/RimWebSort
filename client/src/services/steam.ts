import { MAX_WORKSHOP_IDS, type WorkshopDownloadResponse, type WorkshopDownloadStatus, type WorkshopItemStateResponse } from '#shared';
import { api, ApiError } from '../api';

export async function subscribeWorkshopIds(ids: string[]): Promise<void> {
  const unique = [...new Set(ids)];
  let confirmed = 0;
  let failure: string | undefined;
  for (let i = 0; i < unique.length; i += MAX_WORKSHOP_IDS) {
    const workshopIds = unique.slice(i, i + MAX_WORKSHOP_IDS);
    try {
      await api.steamUgc({ action: 'subscribe', workshopIds });
      confirmed += workshopIds.length;
    } catch (error) {
      failure = (error as Error).message;
      // Per-item failures don't prevent later batches. Stop if Steam is unavailable.
      if (!(error instanceof ApiError) || !error.results.length) break;
      confirmed += error.results.filter(r => r.ok && !r.failed && !r.timedOut).length;
    }
  }
  if (failure) throw new Error(`Steam confirmed ${confirmed}/${unique.length} subscriptions. ${failure}`);
}

/**
 * Trigger Workshop downloads in MAX_WORKSHOP_IDS-sized batches (the server
 * rejects larger lists). Aggregates every batch into one response. A chunk
 * that reports partial failures does not stop later batches; a thrown error
 * (Steam unreachable) stops immediately, mirroring subscribeWorkshopIds.
 */
export async function downloadWorkshopIds(
  ids: string[],
  highPriority?: boolean,
): Promise<WorkshopDownloadResponse> {
  const unique = [...new Set(ids)];
  const downloads: WorkshopDownloadResponse['downloads'] = [];
  let ok = true;
  let failure: string | undefined;
  for (let i = 0; i < unique.length; i += MAX_WORKSHOP_IDS) {
    const workshopIds = unique.slice(i, i + MAX_WORKSHOP_IDS);
    try {
      const response = await api.workshopDownload(workshopIds, highPriority);
      downloads.push(...response.downloads);
      if (!response.ok) {
        ok = false;
        failure = response.error || failure;
      }
    } catch (error) {
      ok = false;
      failure = error instanceof Error ? error.message : String(error);
      break;
    }
  }
  return { ok, downloads, ...(failure !== undefined && { error: failure }) };
}

/** The helper returns unstarted items as pending when its batch window expires.
 * A transport failure can also leave entire chunks without a result. */
export function summarizeDownloads(requested: number, response: WorkshopDownloadResponse) {
  const counts: Record<WorkshopDownloadStatus, number> = {
    installed: 0, downloading: 0, failed: 0, pending: 0,
  };
  for (const item of response.downloads) counts[item.status]++;
  const unconfirmed = Math.max(0, requested - response.downloads.length);
  const parts = [
    counts.installed && `${counts.installed} installed`,
    counts.downloading && `${counts.downloading} downloading`,
    counts.pending && `${counts.pending} not started`,
    counts.failed && `${counts.failed} failed`,
    unconfirmed && `${unconfirmed} unconfirmed`,
  ].filter(Boolean);
  const kind = !response.ok || counts.failed || unconfirmed ? 'error' : counts.pending ? 'info' : 'success';
  return {
    kind,
    message: [parts.join(' · '), response.error].filter(Boolean).join('. '),
    accepted: counts.installed + counts.downloading,
  } as const;
}

/**
 * Poll item state in MAX_WORKSHOP_IDS-sized batches. Best-effort: a failing
 * chunk is skipped so the remaining batches still report, and the caller's
 * next poll tick retries everything.
 */
export async function fetchItemStates(ids: string[]): Promise<WorkshopItemStateResponse> {
  const unique = [...new Set(ids)];
  const items: WorkshopItemStateResponse['items'] = [];
  let ok = true;
  let failure: string | undefined;
  for (let i = 0; i < unique.length; i += MAX_WORKSHOP_IDS) {
    const workshopIds = unique.slice(i, i + MAX_WORKSHOP_IDS);
    try {
      const response = await api.workshopItemState(workshopIds);
      items.push(...response.items);
      if (!response.ok) {
        ok = false;
        failure = response.error || failure;
      }
    } catch (error) {
      ok = false;
      failure = error instanceof Error ? error.message : String(error);
    }
  }
  return { ok, items, ...(failure !== undefined && { error: failure }) };
}
