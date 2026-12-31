import { MAX_WORKSHOP_IDS, type WorkshopItemState } from '#shared';
import { runSteamUgcAction, type SteamHelperAction } from '../engine/steamworks.js';

// The helper's shared 12-second window allows up to two seconds per download request.
const DOWNLOAD_BATCH_SIZE = 5;
const POLL_INTERVAL_MS = 2_000;
const DOWNLOAD_TIMEOUT_MS = 15 * 60_000;

type SyncProgress = (step: 'subscribe' | 'download', done: number, total: number, detail: string) => void;

async function steamAction(
  rimWorldPath: string,
  action: SteamHelperAction,
  workshopIds: string[],
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const result = await runSteamUgcAction({ rimWorldPath, action, workshopIds });
  signal?.throwIfAborted();
  if (!result.ok || result.action !== action) {
    throw new Error(result.error || `Steam Workshop ${action} failed.`);
  }
  return result;
}

function orderedResults<T extends { workshopId: string }>(
  ids: string[],
  results: T[] | undefined,
  action: string,
): T[] {
  const byId = new Map(results?.map((result) => [result.workshopId, result]));
  if (results?.length !== ids.length || byId.size !== ids.length) {
    throw new Error(`Steam returned incomplete or duplicate Workshop ${action} results.`);
  }
  return ids.map((id) => {
    const result = byId.get(id);
    if (!result) throw new Error(`Steam returned no Workshop ${action} result for ${id}.`);
    return result;
  });
}

async function readItemStates(rimWorldPath: string, ids: string[], signal?: AbortSignal) {
  const items: WorkshopItemState[] = [];
  for (let offset = 0; offset < ids.length; offset += MAX_WORKSHOP_IDS) {
    const batch = ids.slice(offset, offset + MAX_WORKSHOP_IDS);
    const { items: states } = await steamAction(rimWorldPath, 'item-state', batch, signal);
    items.push(...orderedResults(batch, states, 'item state'));
  }
  return items;
}

function needsDownload(item: WorkshopItemState): boolean {
  return !item.installed || item.needsUpdate || item.downloading;
}

function uniqueWorkshopIds(ids: string[]): string[] {
  if (ids.some((id) => !/^[1-9]\d{0,19}$/.test(id) || BigInt(id) > 18_446_744_073_709_551_615n)) {
    throw new Error('Invalid Workshop item ID.');
  }
  return [...new Set(ids)];
}

export async function inspectSyncWorkshop(
  rimWorldPath: string,
  ids: string[],
  signal?: AbortSignal,
): Promise<{ subscribe: string[]; download: string[] }> {
  const items = await readItemStates(rimWorldPath, uniqueWorkshopIds(ids), signal);
  return {
    subscribe: items.filter((item) => !item.subscribed).map((item) => item.workshopId),
    download: items.filter((item) => item.subscribed && needsDownload(item)).map((item) => item.workshopId),
  };
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', abort, { once: true });
  });
}

function requireSubscriptions(items: WorkshopItemState[]) {
  const missing = items.filter((item) => !item.subscribed).map((item) => item.workshopId);
  if (missing.length) throw new Error(`Steam did not confirm Workshop subscriptions for ${missing.join(', ')}.`);
}

export async function syncWorkshop(
  rimWorldPath: string,
  ids: string[],
  progress: SyncProgress,
  signal: AbortSignal,
  reviewedSubscriptions?: string[],
): Promise<void> {
  signal.throwIfAborted();
  const workshopIds = uniqueWorkshopIds(ids);
  let items = await readItemStates(rimWorldPath, workshopIds, signal);
  const subscriptions = items.filter((item) => !item.subscribed).map((item) => item.workshopId);
  if (reviewedSubscriptions && subscriptions.some(id => !reviewedSubscriptions.includes(id)))
    throw new Error('Steam subscriptions changed. Review the list again.');
  progress('subscribe', 0, subscriptions.length, 'Checking Workshop subscriptions');
  for (let offset = 0; offset < subscriptions.length; offset += MAX_WORKSHOP_IDS) {
    const batch = subscriptions.slice(offset, offset + MAX_WORKSHOP_IDS);
    const { results } = await steamAction(rimWorldPath, 'subscribe', batch, signal);
    const failed = orderedResults(batch, results, 'subscription')
      .filter((result) => !result.ok || result.failed || result.timedOut);
    if (failed.length) {
      throw new Error(`Steam could not subscribe to Workshop items ${failed.map((result) => result.workshopId).join(', ')}.`);
    }
    progress('subscribe', offset + batch.length, subscriptions.length, 'Workshop subscriptions confirmed');
  }
  if (subscriptions.length) items = await readItemStates(rimWorldPath, workshopIds, signal);
  requireSubscriptions(items);

  const downloads = items.filter(needsDownload);
  const requests = downloads.filter((item) => !item.downloading).map((item) => item.workshopId);
  progress('download', 0, downloads.length, 'Checking Workshop downloads');
  for (let offset = 0; offset < requests.length; offset += DOWNLOAD_BATCH_SIZE) {
    const batch = requests.slice(offset, offset + DOWNLOAD_BATCH_SIZE);
    const { downloads: response } = await steamAction(rimWorldPath, 'download', batch, signal);
    const rejected = orderedResults(batch, response, 'download')
      .filter((result) => result.status === 'failed' || result.status === 'pending');
    if (rejected.length) {
      throw new Error(`Steam did not start downloads for Workshop items ${rejected.map((item) => item.workshopId).join(', ')}.`);
    }
    progress('download', 0, downloads.length, `Requested ${offset + batch.length} of ${requests.length} Workshop downloads`);
  }

  const deadline = Date.now() + DOWNLOAD_TIMEOUT_MS;
  let remaining = downloads.map((item) => item.workshopId);
  while (remaining.length) {
    if (Date.now() >= deadline) {
      throw new Error(`Steam Workshop downloads timed out with ${remaining.length} item(s) remaining.`);
    }
    const states = await readItemStates(rimWorldPath, remaining, signal);
    requireSubscriptions(states);
    remaining = states.filter(needsDownload).map((item) => item.workshopId);
    progress('download', downloads.length - remaining.length, downloads.length, 'Verifying Workshop downloads');
    if (remaining.length) await delay(POLL_INTERVAL_MS, signal);
  }
  signal.throwIfAborted();
}
