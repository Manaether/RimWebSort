import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, DownloadCloud, FolderX, Loader2 } from 'lucide-react';
import type { WorkshopSyncCategory, WorkshopSyncEntry, WorkshopSyncSummary } from '#shared';
import { api } from '../../api';
import { downloadWorkshopIds, summarizeDownloads } from '../../services/steam';
import { ModalShell } from './ModalShell';

const CATEGORY_META: Record<WorkshopSyncCategory, { label: string; hint: string; tone: string }> = {
  pendingDownload: {
    label: 'Pending download',
    hint: 'Subscribed on Steam but no folder on disk yet. Trigger the download from here or the download manager.',
    tone: 'var(--accent)',
  },
  unsubscribedLeftover: {
    label: 'Unsubscribed leftover',
    hint: 'Folder exists but Steam no longer has the subscription. Remove it from the mod row or delete it to free space.',
    tone: '#d97706',
  },
  missingFiles: {
    label: 'Missing files',
    hint: 'Subscribed and folder exists, but it is empty — Steam likely still owes the download.',
    tone: 'var(--danger)',
  },
};

const CATEGORY_ORDER: WorkshopSyncCategory[] = [
  'pendingDownload',
  'missingFiles',
  'unsubscribedLeftover',
];

interface SubscriptionSyncModalProps {
  onClose: () => void;
  onToast?: (kind: 'success' | 'error' | 'info', message: string) => void;
}

export const SubscriptionSyncModal: React.FC<SubscriptionSyncModalProps> = ({ onClose, onToast }) => {
  const [entries, setEntries] = useState<WorkshopSyncEntry[]>([]);
  const [summary, setSummary] = useState<WorkshopSyncSummary | null>(null);
  const [workshopPath, setWorkshopPath] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.workshopSync();
      setEntries(result.entries);
      setSummary(result.summary);
      setWorkshopPath(result.workshopPath);
      if (!result.ok) setError(result.error ?? 'Sync check failed');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync check failed');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Start Steam downloads for every subscribed item without a folder.
  const downloadPending = useCallback(async () => {
    const ids = entries
      .filter((entry) => entry.category === 'pendingDownload')
      .map((entry) => entry.workshopId);
    if (ids.length === 0) return;
    setDownloading(true);
    try {
      const response = await downloadWorkshopIds(ids);
      const report = summarizeDownloads(ids.length, response);
      onToast?.(report.kind, report.message);
      if (report.accepted) await load();
    } catch (err) {
      onToast?.('error', err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloading(false);
    }
  }, [entries, load, onToast]);

  const pendingCount = entries.filter((entry) => entry.category === 'pendingDownload').length;

  return (
    <ModalShell
      title="Subscription sync"
      subtitle={workshopPath || 'Compare Steam subscriptions with Workshop folders'}
      onClose={onClose}
      footer={
        <>
          <button
            onClick={() => void load()}
            disabled={loading || downloading}
            className="px-3 py-1.5 rounded-md border text-xs cursor-pointer hover:brightness-110 btn-transition disabled:opacity-50"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {loading ? 'Checking…' : 'Re-check'}
          </button>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-md border text-xs cursor-pointer hover:brightness-110 btn-transition"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            Close
          </button>
        </>
      }
    >
      <div className="space-y-4">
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
            {pendingCount > 0 && (
              <button
                onClick={() => void downloadPending()}
                disabled={downloading || loading || !!error}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer hover:brightness-110 btn-transition disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              >
                {downloading
                  ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  : <DownloadCloud className="w-3.5 h-3.5" />}
                Start {pendingCount} download{pendingCount === 1 ? '' : 's'}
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
                      {entry.workshopId}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </ModalShell>
  );
};
