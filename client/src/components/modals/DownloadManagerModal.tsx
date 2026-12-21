import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, DownloadCloud, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { makeSteamWebUrl, type WorkshopDownloadStatus, type WorkshopItemStateResponse } from '#shared';
import { downloadWorkshopIds, fetchItemStates, summarizeDownloads } from '../../services/steam';
import { formatBytes } from '../../utils/format';
import { ModalShell } from './ModalShell';

interface DownloadEntry {
  status: WorkshopDownloadStatus;
  bytesDownloaded: number | null;
  bytesTotal: number | null;
}

const ID_PATTERN = /^\d+$/;
const POLL_INTERVAL_MS = 3000;

const STATUS_LABEL: Record<WorkshopDownloadStatus, string> = {
  pending: 'Ready to download',
  downloading: 'Downloading',
  installed: 'Installed',
  failed: 'Failed',
};

/**
 * Map one item-state snapshot onto the tracked entry status.
 *
 * An idle item without the Installed flag is only a failure when a download
 * was previously observed busy (busy -> idle without install = Steam gave
 * up). Items that never started stay pending so the first poll tick cannot
 * freeze them into a false terminal state.
 */
export function settleEntryStatus(
  prev: WorkshopDownloadStatus | undefined,
  item: { installed: boolean; downloading: boolean },
): WorkshopDownloadStatus {
  if (item.installed) return 'installed';
  if (item.downloading) return 'downloading';
  if (prev === 'downloading') return 'failed';
  return prev ?? 'pending';
}

// The helper only returns pending for items it hasn't started. These and
// newly pasted IDs need an explicit Download click, never an automatic retry.
export function activeDownloadIds(entries: Record<string, DownloadEntry>): string[] {
  return Object.keys(entries).filter(id => entries[id].status === 'downloading');
}

export function applyDownloadPoll(entries: Record<string, DownloadEntry>, items: WorkshopItemStateResponse['items']) {
  const next = { ...entries };
  for (const item of items) {
    const current = next[item.workshopId];
    if (current?.status !== 'downloading') continue;
    next[item.workshopId] = {
      status: settleEntryStatus(current.status, item),
      bytesDownloaded: item.bytesDownloaded,
      bytesTotal: item.bytesTotal,
    };
  }
  return next;
}

interface DownloadManagerModalProps {
  onClose: () => void;
}

export const DownloadManagerModal: React.FC<DownloadManagerModalProps> = ({ onClose }) => {
  const [entries, setEntries] = useState<Record<string, DownloadEntry>>({});
  const [input, setInput] = useState('');
  const [highPriority, setHighPriority] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const polling = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Schedule one poll from the whole queue. Each completion merges into
  // the latest entries and schedules the next tick, even on a failed chunk.
  useEffect(() => {
    if (polling.current) return;
    const ids = activeDownloadIds(entries);
    if (ids.length === 0) return;
    const timer = window.setTimeout(async () => {
      polling.current = true;
      const response = await fetchItemStates(ids);
      polling.current = false;
      if (!mounted.current) return;
      setPollError(response.ok ? null : response.error || 'Unable to check progress. Retrying…');
      setEntries(prev => applyDownloadPoll(prev, response.items));
    }, POLL_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [entries]);

  const startDownloads = async (ids: string[]) => {
    if (ids.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const response = await downloadWorkshopIds(ids, highPriority || undefined);
      if (!mounted.current) return;
      setEntries((prev) => {
        const next = { ...prev };
        for (const item of response.downloads) {
          next[item.workshopId] = {
            status: item.status,
            bytesDownloaded: item.bytesDownloaded,
            bytesTotal: item.bytesTotal,
          };
        }
        return next;
      });
      const report = summarizeDownloads(ids.length, response);
      if (report.kind !== 'success') setError(report.message);
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : 'Download request failed');
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const addIds = () => {
    const parsed = input.split(/[\s,]+/).filter((x) => x && ID_PATTERN.test(x));
    const unknown = input.split(/[\s,]+/).filter((x) => x && !ID_PATTERN.test(x));
    setError(unknown.length ? `Ignored non-numeric Workshop IDs: ${unknown.slice(0, 5).join(', ')}` : null);
    if (parsed.length === 0) return;
    setEntries((prev) => {
      const next = { ...prev };
      for (const id of parsed) {
        if (!next[id]) next[id] = { status: 'pending', bytesDownloaded: null, bytesTotal: null };
      }
      return next;
    });
    setInput('');
  };

  const removeId = (id: string) => {
    if (busy) return;
    setEntries((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  function idsWithStatus(status: WorkshopDownloadStatus): string[] {
    return Object.entries(entries).filter(([, e]) => e.status === status).map(([id]) => id);
  }

  const allIds = Object.keys(entries);
  const pendingIds = idsWithStatus('pending');
  const failedIds = idsWithStatus('failed');

  const footer = (
    <>
      {failedIds.length > 0 && (
        <button
          onClick={() => void startDownloads(failedIds)}
          disabled={busy}
          className="px-3 py-1.5 rounded-md border text-xs cursor-pointer hover:brightness-110 btn-transition disabled:opacity-50"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          <RefreshCw className="w-3.5 h-3.5 inline mr-1" />
          Retry failed ({failedIds.length})
        </button>
      )}
      <button
        onClick={() => void startDownloads(pendingIds)}
        disabled={busy || pendingIds.length === 0}
        className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer hover:brightness-110 btn-transition disabled:opacity-50"
        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
      >
        <DownloadCloud className="w-3.5 h-3.5 inline mr-1" />
        {busy ? 'Working…' : `Download (${pendingIds.length})`}
      </button>
    </>
  );

  return (
    <ModalShell
      title="Download manager"
      subtitle="Queue Workshop items, watch installation progress and retry failures"
      onClose={onClose}
      footer={footer}
    >
      <div className="flex flex-col gap-3">
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') addIds(); }}
            placeholder="Workshop IDs, comma-separated (e.g. 2880672752, 3014896911)"
            className="flex-1 px-3 py-1.5 rounded-md border text-sm bg-transparent outline-none focus:border-[var(--accent)]"
            style={{ borderColor: 'var(--border-subtle)' }}
            aria-label="Workshop IDs to download"
          />
          <button
            onClick={addIds}
            className="px-3 py-1.5 rounded-md border text-xs cursor-pointer hover:brightness-110 btn-transition"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            Add
          </button>
        </div>

        <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          <input
            type="checkbox"
            checked={highPriority}
            onChange={(e) => setHighPriority(e.target.checked)}
          />
          High priority (suspend other downloads while fetching)
        </label>

        {(error || pollError) && (
          <div
            className="flex items-start gap-2 px-3 py-2 rounded-md text-xs"
            style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--text-secondary)' }}
            role="alert"
          >
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: 'var(--danger)' }} />
            <span>{error || pollError}</span>
          </div>
        )}

        {allIds.length === 0 ? (
          <p className="text-xs py-6 text-center" style={{ color: 'var(--text-muted)' }}>
            No items queued. Paste Workshop IDs above, then press Download.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5" aria-label="Download queue">
            {allIds.map((id) => {
              const entry = entries[id];
              const downloaded = entry.bytesDownloaded;
              const total = entry.bytesTotal;
              const progress = downloaded !== null && total
                ? Math.min(100, Math.round((downloaded / total) * 100))
                : null;
              return (
                <li
                  key={id}
                  className="flex items-center gap-3 px-3 py-2 rounded-md border"
                  style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
                >
                  <a
                    href={makeSteamWebUrl(id)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-mono hover:underline shrink-0"
                    style={{ color: 'var(--accent)' }}
                  >
                    {id}
                  </a>
                  <div className="flex-1 min-w-0">
                    {entry.status === 'downloading' && progress !== null && downloaded !== null && total !== null && (
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-subtle)' }}>
                          <div className="h-full rounded-full" style={{ width: `${progress}%`, backgroundColor: 'var(--accent)' }} />
                        </div>
                        <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {formatBytes(downloaded)} / {formatBytes(total)}
                        </span>
                      </div>
                    )}
                    {entry.status === 'downloading' && progress === null && (
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <Loader2 className="w-3 h-3 inline mr-1 animate-spin" />
                        Waiting for progress data…
                      </span>
                    )}
                    {entry.status !== 'downloading' && (
                      <span className="text-[11px]" style={{
                        color: entry.status === 'failed'
                          ? 'var(--danger)'
                          : entry.status === 'installed'
                            ? 'var(--text-secondary)'
                            : 'var(--text-muted)',
                      }}>
                        {STATUS_LABEL[entry.status]}
                      </span>
                    )}
                  </div>
                  {entry.status === 'installed' && (
                    <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} aria-label="Installed" />
                  )}
                  {entry.status === 'failed' && (
                    <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--danger)' }} aria-label="Failed" />
                  )}
                  <button
                    onClick={() => removeId(id)}
                    disabled={busy || entry.status === 'downloading'}
                    className="p-1 rounded cursor-pointer hover:brightness-110 btn-transition disabled:opacity-40 shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                    aria-label={`Remove ${id} from queue`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </ModalShell>
  );
};
