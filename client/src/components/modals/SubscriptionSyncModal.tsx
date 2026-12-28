import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, DownloadCloud, FolderX, Loader2 } from 'lucide-react';
import type { WorkshopSyncCategory } from '#shared';
import { api } from '../../api';
import type { DownloadQueue } from '../../hooks/useDownloadQueue';
import { useReport } from '../../hooks/useReport';
import { DOWNLOAD_STATUS_LABEL } from '../../services/downloadQueue';

const CATEGORY_META: Record<WorkshopSyncCategory, { label: string; hint: string; tone: string }> = {
  pendingDownload: {
    label: 'Pending download',
    hint: 'Subscribed on Steam but no folder on disk yet. Start the download here or open Downloads to manage the queue.',
    tone: 'var(--accent)',
  },
  missingFiles: {
    label: 'Missing files',
    hint: 'Subscribed and folder exists, but it is empty — Steam likely still owes the download.',
    tone: 'var(--danger)',
  },
  unsubscribedLeftover: {
    label: 'Unsubscribed leftover',
    hint: 'Folder exists but Steam no longer has the subscription. Remove it from the mod row or delete it to free space.',
    tone: '#d97706',
  },
};

const CATEGORY_ORDER = Object.keys(CATEGORY_META) as WorkshopSyncCategory[];

interface SubscriptionSyncModalProps {
  queue: DownloadQueue;
  onToast?: (kind: 'success' | 'error' | 'info', message: string) => void;
}

export const SubscriptionSyncModal: React.FC<SubscriptionSyncModalProps> = ({ queue, onToast }) => {
  const { report, loading, error: loadError, reload } = useReport(api.workshopSync, 'Checking Workshop subscriptions…');
  const error = loadError || (report && !report.ok && (report.error || 'Sync check failed'));
  const entries = report?.entries ?? [];
  const summary = report?.summary;
  // A sync snapshot predating completion cannot justify a second download.
  // A manual re-check can confirm the folder is still missing, e.g. after removal.
  const [rechecked, setRechecked] = useState<DownloadQueue['entries']>({});
  function recentlyInstalled(id: string) {
    const item = queue.entries[id];
    return item?.status === 'installed' && item !== rechecked[id];
  }

  function queueLabel(id: string) {
    const status = queue.entries[id]?.status;
    if (recentlyInstalled(id)) return 'Installed · Re-check folders';
    return status && status !== 'installed' ? DOWNLOAD_STATUS_LABEL[status] : null;
  }

  const pendingIds = entries
    .filter(({ category, workshopId }) => category === 'pendingDownload'
      && queue.entries[workshopId]?.status !== 'downloading' && !recentlyInstalled(workshopId))
    .map(({ workshopId }) => workshopId);

  async function downloadPending() {
    queue.addIds(pendingIds, Object.fromEntries(entries.map(item => [item.workshopId, item.name])));
    const result = await queue.startDownloads(pendingIds);
    onToast?.(result.kind, result.message);
    if (result.accepted) reload();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 min-w-48 text-xs text-[var(--text-secondary)] break-all">
          {report?.workshopPath || 'Compare Steam subscriptions with Workshop folders'}
        </p>
        <button
          type="button"
          onClick={() => {
            setRechecked(queue.entries);
            reload();
          }}
          disabled={loading || queue.busy}
          className="px-3 py-1.5 rounded-md border text-xs cursor-pointer hover:brightness-110 btn-transition disabled:opacity-50"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {loading ? 'Checking…' : 'Re-check'}
        </button>
      </div>
      {error && (
        <div
          className="flex items-center gap-2 px-3 py-2 rounded-lg border text-xs"
          style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {summary && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border"
            style={{ borderColor: 'var(--success)', color: 'var(--success)' }}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {summary.inSync} in sync
          </span>
          {CATEGORY_ORDER.map((category) => (
            <span
              key={category}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border"
              style={{ borderColor: 'var(--border-subtle)', color: CATEGORY_META[category].tone }}
            >
              {summary[category]} {CATEGORY_META[category].label.toLowerCase()}
            </span>
          ))}
          {pendingIds.length > 0 && (
            <button
              onClick={() => void downloadPending()}
              disabled={queue.busy || loading || !!error}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer hover:brightness-110 btn-transition disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              {queue.busy
                ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                : <DownloadCloud className="w-3.5 h-3.5" />}
              Start {pendingIds.length} download{pendingIds.length === 1 ? '' : 's'}
            </button>
          )}
        </div>
      )}

      {loading && entries.length === 0 && (
        <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          <Loader2 className="w-4 h-4 animate-spin" />
          Asking Steam for subscriptions…
        </div>
      )}

      {!loading && entries.length === 0 && !error && (
        <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          <CheckCircle2 className="w-4 h-4" style={{ color: 'var(--success)' }} />
          Everything on disk matches your Steam subscriptions.
        </div>
      )}

      {CATEGORY_ORDER.map((category) => {
        const group = entries.filter((entry) => entry.category === category);
        if (group.length === 0) return null;
        const meta = CATEGORY_META[category];
        return (
          <div key={category} className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: meta.tone }}>
              <FolderX className="w-3.5 h-3.5" />
              {meta.label} ({group.length})
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{meta.hint}</p>
            <ul className="space-y-1">
              {group.map((entry) => (
                <li
                  key={entry.workshopId}
                  className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-md border text-xs"
                  style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
                >
                  <span className="min-w-0 truncate">
                    {entry.name ?? 'Unknown mod'}
                  </span>
                  <span className="tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                    <span className="mr-2">{queueLabel(entry.workshopId)}</span>
                    {entry.workshopId}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
};
