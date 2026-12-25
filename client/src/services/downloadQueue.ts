import type { WorkshopDownloadItem, WorkshopDownloadStatus, WorkshopItemStateResponse } from '#shared';
import { downloadWorkshopIds, fetchItemStates, summarizeDownloads } from './steam';

type DownloadEntry = Omit<WorkshopDownloadItem, 'workshopId'> & { name?: string };
type Entries = Record<string, DownloadEntry>;
type DownloadReport = ReturnType<typeof summarizeDownloads>;

const POLL_INTERVAL_MS = 3000;
const isWorkshopId = (id: string) => /^\d+$/.test(id);

function pendingEntry(name?: string): DownloadEntry {
  return { name, status: 'pending', bytesDownloaded: null, bytesTotal: null };
}

export const DOWNLOAD_STATUS_LABEL: Record<WorkshopDownloadStatus, string> = {
  pending: 'Queued',
  downloading: 'Downloading',
  installed: 'Installed',
  failed: 'Failed',
};

function summarizeQueue(entries: Entries) {
  const summary = { total: 0, pending: 0, downloading: 0, installed: 0, failed: 0 };
  for (const entry of Object.values(entries)) {
    summary.total++;
    summary[entry.status]++;
  }
  return summary;
}

// Only an item that was already busy can fail by going idle without installation.
// Steam returns overflow items as pending. They need another explicit start.
export function settleEntryStatus(
  prev: WorkshopDownloadStatus | undefined,
  item: { installed: boolean; downloading: boolean; needsUpdate?: boolean },
): WorkshopDownloadStatus {
  if (item.downloading) return 'downloading';
  if (item.installed && !item.needsUpdate) return 'installed';
  if (prev === 'downloading') return 'failed';
  return prev ?? 'pending';
}

export function activeDownloadIds(entries: Entries): string[] {
  return Object.keys(entries).filter(id => entries[id].status === 'downloading');
}

export function applyDownloadPoll(
  entries: Entries,
  items: WorkshopItemStateResponse['items'],
  observed: Entries = entries,
) {
  let next = entries;
  for (const item of items) {
    const current = entries[item.workshopId];
    // Merge into the latest queue. A late observation must never replace a new attempt.
    if (current?.status !== 'downloading' || current !== observed[item.workshopId]) continue;
    const status = settleEntryStatus(current.status, item);
    const { bytesDownloaded, bytesTotal } = item;
    if (current.status === status && current.bytesDownloaded === bytesDownloaded
      && current.bytesTotal === bytesTotal) continue;
    if (next === entries) next = { ...entries };
    next[item.workshopId] = { ...current, status, bytesDownloaded, bytesTotal };
  }
  return next;
}

interface QueueState {
  entries: Entries;
  summary: ReturnType<typeof summarizeQueue>;
  busy: boolean;
  error: string | null;
  pollError: string | null;
}

/** One in-memory queue per app, independent of which Workshop panel is open. */
export function createDownloadQueue() {
  let state: QueueState = {
    entries: {}, summary: summarizeQueue({}), busy: false, error: null, pollError: null,
  };
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let polling = false;

  function schedulePoll() {
    if (!listeners.size || timer !== undefined || polling || !state.summary.downloading) return;
    timer = setTimeout(async () => {
      timer = undefined;
      polling = true;
      const observed = state.entries;
      try {
        const response = await fetchItemStates(activeDownloadIds(observed));
        const entries = applyDownloadPoll(state.entries, response.items, observed);
        const pollError = response.ok ? null : response.error || 'Unable to check progress. Retrying…';
        if (entries !== state.entries || pollError !== state.pollError) publish({ entries, pollError });
      } finally {
        polling = false;
        schedulePoll();
      }
    }, POLL_INTERVAL_MS);
  }

  function publish(patch: Partial<Omit<QueueState, 'summary'>>) {
    const summary = patch.entries ? summarizeQueue(patch.entries) : state.summary;
    state = { ...state, ...patch, summary };
    if (!summary.downloading) state.pollError = null;
    for (const listener of listeners) listener();
    schedulePoll();
  }

  function addIds(ids: string[], names?: Record<string, string | undefined>) {
    const entries = { ...state.entries };
    const invalid = ids.filter(id => !isWorkshopId(id));
    for (const id of ids) {
      if (!isWorkshopId(id) || entries[id]) continue;
      entries[id] = pendingEntry(names?.[id]);
    }
    publish({ entries, error: invalid.length ? `Ignored non-numeric Workshop IDs: ${invalid.slice(0, 5).join(', ')}` : null });
  }

  function removeId(id: string) {
    if (state.busy || state.entries[id]?.status === 'downloading') return;
    const entries = { ...state.entries };
    delete entries[id];
    publish({ entries, error: null });
  }

  async function startDownloads(ids: string[], highPriority?: boolean): Promise<DownloadReport> {
    if (state.busy) return { accepted: 0, kind: 'info', message: 'A download request is already in progress.' };
    const requested = new Set(ids.filter(id => isWorkshopId(id) && state.entries[id]?.status !== 'downloading'));
    if (!requested.size) return { accepted: 0, kind: 'info', message: 'No new downloads to start.' };

    // Register the whole batch before contacting Steam. Items from unanswered
    // chunks stay visible for manual retry even if the submitting tab closes.
    const queued = { ...state.entries };
    for (const id of requested) {
      queued[id] = pendingEntry(queued[id]?.name);
    }
    publish({ entries: queued, busy: true, error: null });
    try {
      const response = await downloadWorkshopIds([...requested], highPriority);
      const entries = { ...state.entries };
      for (const { workshopId, ...entry } of response.downloads) {
        if (requested.has(workshopId)) entries[workshopId] = { ...entries[workshopId], ...entry };
      }
      const report = summarizeDownloads(requested.size, response);
      publish({ entries, busy: false, error: report.kind === 'success' ? null : report.message });
      return report;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Download request failed';
      publish({ busy: false, error: message });
      return { accepted: 0, kind: 'error', message };
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      schedulePoll();
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          clearTimeout(timer);
          timer = undefined;
        }
      };
    },
    getSnapshot: () => state,
    addIds,
    removeId,
    startDownloads,
  };
}
