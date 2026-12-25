import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, DownloadCloud, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { makeSteamWebUrl } from '#shared';
import type { DownloadQueue } from '../../hooks/useDownloadQueue';
import { DOWNLOAD_STATUS_LABEL } from '../../services/downloadQueue';
import { formatBytes } from '../../utils/format';

export const DownloadManagerModal: React.FC<{ queue: DownloadQueue }> = ({ queue }) => {
  const { entries, busy, error, pollError, removeId, startDownloads } = queue;
  const [input, setInput] = useState('');
  const [highPriority, setHighPriority] = useState(false);
  const allIds = Object.keys(entries);
  const pendingIds = allIds.filter(id => entries[id].status === 'pending');
  const failedIds = allIds.filter(id => entries[id].status === 'failed');

  function addIds() {
    const ids = input.split(/[\s,]+/).filter(Boolean);
    if (!ids.length) return;
    queue.addIds(ids);
    setInput('');
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 min-w-48 text-xs text-[var(--text-secondary)]">
          Press Download to start queued items. Progress stays available until you reload the app.
        </p>
        {failedIds.length > 0 && (
          <button
            onClick={() => void startDownloads(failedIds, highPriority || undefined)}
            disabled={busy}
            className="px-3 py-1.5 rounded-md border text-xs cursor-pointer hover:brightness-110 btn-transition disabled:opacity-50"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <RefreshCw className="w-3.5 h-3.5 inline mr-1" />
            Retry failed ({failedIds.length})
          </button>
        )}
        <button
          onClick={() => void startDownloads(pendingIds, highPriority || undefined)}
          disabled={busy || pendingIds.length === 0}
          className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer hover:brightness-110 btn-transition disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
        >
          <DownloadCloud className="w-3.5 h-3.5 inline mr-1" />
          {busy ? 'Working…' : `Download (${pendingIds.length})`}
        </button>
      </div>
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
                  className="max-w-[40%] text-xs hover:underline"
                  title={entry.name}
                  style={{ color: 'var(--accent)' }}
                >
                  {entry.name && <span className="block truncate font-medium">{entry.name}</span>}
                  <span className="block truncate font-mono">{id}</span>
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
                      {DOWNLOAD_STATUS_LABEL[entry.status]}
                    </span>
                  )}
                </div>
                {entry.status === 'installed' && (
                  <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} aria-label="Installed" />
                )}
                {entry.status === 'failed' && (
                  <button
                    type="button"
                    onClick={() => void startDownloads([id], highPriority || undefined)}
                    disabled={busy}
                    className="tool-button outlined"
                    aria-label={`Retry download ${id}`}
                  >
                    <RefreshCw className="w-3 h-3" /> Retry
                  </button>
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
  );
};
