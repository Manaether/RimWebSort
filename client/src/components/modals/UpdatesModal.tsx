import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Clock,
  HardDriveDownload,
  Image,
  Pencil,
  PlusCircle,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { api } from '../../api';
import type {
  ModChangeEntry,
  ModChangeKind,
  ModHistoryRecord,
  ModRecord,
  ModUpdateReport,
} from '../../types';
import { formatBytes } from '../../utils/format';
import { ModalShell } from './ModalShell';

interface UpdatesModalProps {
  activeSet: Set<string>;
  catalogById: Record<string, ModRecord>;
  onInspect: (idLower: string) => void;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}

type UpdatesScopeTab = 'sinceLaunch' | 'sinceScan' | 'history';

const KIND_META: Record<
  ModChangeKind,
  { label: string; badge: string; bg: string; color: string; icon: React.ReactNode }
> = {
  upstream_update: {
    label: 'Upstream Updates',
    badge: 'Upstream Update',
    bg: 'var(--info-bg)',
    color: 'var(--info)',
    icon: <HardDriveDownload className="w-3 h-3" />,
  },
  local_edit: {
    label: 'Local Edits',
    badge: 'Local Edit',
    bg: 'var(--warning-bg)',
    color: 'var(--warning)',
    icon: <Pencil className="w-3 h-3" />,
  },
  generated_dds_only: {
    label: 'Generated DDS Only',
    badge: 'Generated DDS Only',
    bg: 'var(--bg-selected)',
    color: 'var(--accent)',
    icon: <Image className="w-3 h-3" />,
  },
  installed: {
    label: 'Installed',
    badge: 'Installed',
    bg: 'var(--success-bg)',
    color: 'var(--success)',
    icon: <PlusCircle className="w-3 h-3" />,
  },
  removed: {
    label: 'Removed',
    badge: 'Removed',
    bg: 'var(--danger-bg)',
    color: 'var(--danger)',
    icon: <Trash2 className="w-3 h-3" />,
  },
};

const KIND_FILTERS: Array<{ value: 'all' | ModChangeKind; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'upstream_update', label: 'Upstream Updates' },
  { value: 'local_edit', label: 'Local Edits' },
  { value: 'generated_dds_only', label: 'Generated DDS Only' },
  { value: 'installed', label: 'Installed' },
  { value: 'removed', label: 'Removed' },
];

function formatDateTime(iso?: string): string {
  if (!iso) return 'Unknown';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString();
}

function formatSizeDelta(entry: ModChangeEntry): string | null {
  const prev = entry.previousSizeBytes;
  const curr = entry.currentSizeBytes;
  if (prev === undefined && curr === undefined) return null;
  if (prev !== undefined && curr !== undefined) {
    const diff = curr - prev;
    if (diff === 0) return `${formatBytes(curr)} (unchanged)`;
    const sign = diff > 0 ? '+' : '-';
    return `${formatBytes(prev)} → ${formatBytes(curr)} (${sign}${formatBytes(Math.abs(diff))})`;
  }
  if (curr !== undefined) return formatBytes(curr);
  return `was ${formatBytes(prev!)}`;
}

export const UpdatesModal: React.FC<UpdatesModalProps> = ({
  activeSet,
  catalogById,
  onInspect,
  onRefresh,
  onClose,
}) => {
  const [report, setReport] = useState<ModUpdateReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [rescanning, setRescanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<UpdatesScopeTab>('sinceLaunch');
  const [kindFilter, setKindFilter] = useState<'all' | ModChangeKind>('all');
  const [search, setSearch] = useState('');

  const loadUpdates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.getModUpdates();
      setReport(next);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getModUpdates()
      .then((next) => {
        if (!cancelled) setReport(next);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleRescanLibrary = async () => {
    setRescanning(true);
    setError(null);
    try {
      await onRefresh();
      const next = await api.getModUpdates();
      setReport(next);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRescanning(false);
    }
  };

  const activeEntries = useMemo(() => {
    if (!report) return [];
    return tab === 'sinceLaunch'
      ? report.sinceLastLaunch
      : tab === 'sinceScan'
        ? report.sincePreviousScan
        : [];
  }, [report, tab]);

  const kindCounts = useMemo(() => {
    const counts: Record<ModChangeKind, number> = {
      upstream_update: 0,
      local_edit: 0,
      generated_dds_only: 0,
      installed: 0,
      removed: 0,
    };
    for (const entry of activeEntries) {
      counts[entry.kind] = (counts[entry.kind] || 0) + 1;
    }
    return counts;
  }, [activeEntries]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeEntries.filter((entry) => {
      if (kindFilter !== 'all' && entry.kind !== kindFilter) return false;
      if (q) {
        const hay = `${entry.name} ${entry.packageId} ${entry.source} ${entry.reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeEntries, kindFilter, search]);

  const filteredHistory = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase();
    return Object.values(report.historyByPackageId)
      .filter((rec) => {
        if (!q) return true;
        const hay = `${rec.name} ${rec.packageId} ${rec.source}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const ta = Date.parse(a.removedAt || a.lastUpdatedAt || a.firstSeenAt) || 0;
        const tb = Date.parse(b.removedAt || b.lastUpdatedAt || b.firstSeenAt) || 0;
        if (tb !== ta) return tb - ta;
        return a.name.localeCompare(b.name);
      });
  }, [report, search]);

  const inspectAndClose = (idLower: string) => {
    onInspect(idLower);
    onClose();
  };

  return (
    <ModalShell
      title="Mod Update Tracker"
      subtitle={
        report
          ? `${report.totalTracked} tracked mod(s) · Last scan: ${formatDateTime(report.lastScanAt)}${
              report.lastLaunchAt
                ? ` · Last launch: ${formatDateTime(report.lastLaunchAt)}`
                : ''
            }`
          : 'Loading mod update history...'
      }
      maxWidth="max-w-4xl"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            disabled={loading || rescanning}
            onClick={() => void handleRescanLibrary()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 btn-transition"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${rescanning ? 'animate-spin' : ''}`}
            />
            {rescanning ? 'Rescanning...' : 'Rescan Library'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Close
          </button>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        {/* Scope Tabs */}
        <div
          className="flex flex-wrap border-b gap-1"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {(
            [
              [
                'sinceLaunch',
                `Since Last Launch${report ? ` (${report.sinceLastLaunch.length})` : ''}`,
              ],
              [
                'sinceScan',
                `Since Previous Scan${report ? ` (${report.sincePreviousScan.length})` : ''}`,
              ],
              [
                'history',
                `Tracked Dates${report ? ` (${Object.keys(report.historyByPackageId).length})` : ''}`,
              ],
            ] as Array<[UpdatesScopeTab, string]>
          ).map(([id, label]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="px-3 py-2 text-xs font-medium border-b-2 cursor-pointer btn-transition"
                style={{
                  borderColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        {loading && !report && (
          <div className="p-8 text-center" style={{ color: 'var(--text-secondary)' }}>
            Checking mod scan &amp; launch history...
          </div>
        )}

        {error && (
          <div
            className="rounded-md border p-3 flex items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--danger-bg)',
              borderColor: 'var(--danger)',
              color: 'var(--danger)',
            }}
          >
            <span>Failed to load update report: {error}</span>
            <button
              type="button"
              onClick={() => void loadUpdates()}
              className="px-2 py-1 rounded border text-[11px] cursor-pointer"
              style={{ borderColor: 'var(--danger)' }}
            >
              Retry
            </button>
          </div>
        )}

        {report && (
          <>
            {/* Scope Metadata Banner */}
            {tab === 'sinceLaunch' && (
              <div
                className="rounded-md border px-3 py-2 flex items-center gap-2"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                {report.lastLaunchAt ? (
                  <span>
                    Comparing current library against launch snapshot recorded at{' '}
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {formatDateTime(report.lastLaunchAt)}
                    </strong>
                    .
                  </span>
                ) : (
                  <span>
                    No game launch has been recorded via RimWebSort yet. Launch
                    RimWorld using <strong>Run</strong> to capture a baseline launch
                    snapshot.
                  </span>
                )}
              </div>
            )}

            {tab === 'sinceScan' && (
              <div
                className="rounded-md border px-3 py-2 flex items-center gap-2"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <span>
                  Previous scan:{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {formatDateTime(report.previousScanAt)}
                  </strong>{' '}
                  → Latest scan:{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {formatDateTime(report.lastScanAt)}
                  </strong>
                </span>
              </div>
            )}

            {/* Search + Kind Filter Pills */}
            <div className="space-y-2">
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by mod name, packageId, source, or change reason..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>

              {tab !== 'history' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {KIND_FILTERS.map((opt) => {
                    const active = kindFilter === opt.value;
                    const count =
                      opt.value === 'all'
                        ? activeEntries.length
                        : kindCounts[opt.value];
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setKindFilter(opt.value)}
                        className="px-2 py-1 rounded-full text-[11px] font-medium border cursor-pointer btn-transition tabular-nums"
                        style={{
                          backgroundColor: active
                            ? 'var(--bg-selected)'
                            : 'var(--bg-elevated)',
                          borderColor: active
                            ? 'var(--accent)'
                            : 'var(--border-subtle)',
                          color: active
                            ? 'var(--accent)'
                            : 'var(--text-secondary)',
                        }}
                      >
                        {opt.label} ({count})
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Change Entries List (Since Last Launch / Since Previous Scan) */}
            {tab !== 'history' &&
              (filteredEntries.length === 0 ? (
                <div
                  className="p-8 text-center rounded-md border"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  {tab === 'sinceLaunch' && !report.lastLaunchAt
                    ? 'Launch RimWorld through RimWebSort to start tracking changes since last launch.'
                    : activeEntries.length === 0
                      ? 'No mod additions, updates, local edits, DDS changes, or removals detected for this window.'
                      : 'No changes match the current filter.'}
                </div>
              ) : (
                <div className="space-y-1.5 max-h-[52vh] overflow-y-auto">
                  {filteredEntries.map((entry) => {
                    const meta = KIND_META[entry.kind];
                    const isActive = activeSet.has(entry.packageIdLower);
                    const isInstalled = Boolean(catalogById[entry.packageIdLower]);
                    const sizeDelta = formatSizeDelta(entry);

                    return (
                      <div
                        key={`${entry.modKey}-${entry.kind}`}
                        className="rounded-md border p-2.5 flex flex-wrap items-start justify-between gap-2"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold"
                              style={{ backgroundColor: meta.bg, color: meta.color }}
                            >
                              {meta.icon}
                              {meta.badge}
                            </span>
                            <span className="font-semibold">{entry.name}</span>
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] uppercase"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {entry.source}
                            </span>
                            {isActive && (
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                                style={{
                                  backgroundColor: 'var(--success-bg)',
                                  color: 'var(--success)',
                                }}
                              >
                                Active
                              </span>
                            )}
                          </div>

                          <div
                            className="text-[11px] font-mono truncate"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {entry.packageId}
                          </div>

                          <div style={{ color: 'var(--text-secondary)' }}>
                            {entry.reason}
                          </div>

                          <div
                            className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {entry.installedAt && (
                              <span>Installed: {formatDateTime(entry.installedAt)}</span>
                            )}
                            {entry.updatedAt && (
                              <span>Updated: {formatDateTime(entry.updatedAt)}</span>
                            )}
                            {entry.removedAt && (
                              <span>Removed: {formatDateTime(entry.removedAt)}</span>
                            )}
                            {sizeDelta && <span>Size: {sizeDelta}</span>}
                            {entry.managedDdsCount !== undefined &&
                              entry.managedDdsCount > 0 && (
                                <span>Managed DDS: {entry.managedDdsCount}</span>
                              )}
                          </div>
                        </div>

                        {isInstalled && (
                          <button
                            type="button"
                            onClick={() => inspectAndClose(entry.packageIdLower)}
                            className="px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer shrink-0"
                            style={{
                              backgroundColor: 'var(--info-bg)',
                              color: 'var(--info)',
                            }}
                          >
                            Inspect
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}

            {/* Tracked Dates Table */}
            {tab === 'history' &&
              (filteredHistory.length === 0 ? (
                <div
                  className="p-8 text-center rounded-md border"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  No tracked mod history records match the search.
                </div>
              ) : (
                <div
                  className="rounded-md border overflow-hidden max-h-[52vh] overflow-y-auto"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr
                        className="border-b sticky top-0"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <th className="px-2.5 py-2 font-semibold">Mod</th>
                        <th className="px-2.5 py-2 font-semibold">Installed</th>
                        <th className="px-2.5 py-2 font-semibold">Updated</th>
                        <th className="px-2.5 py-2 font-semibold">Removed</th>
                        <th className="px-2.5 py-2 font-semibold text-right">
                          Managed DDS
                        </th>
                        <th className="px-2.5 py-2 font-semibold text-right">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredHistory.map((rec: ModHistoryRecord) => {
                        const isInstalled = Boolean(
                          !rec.removedAt && catalogById[rec.packageIdLower]
                        );
                        const isActive = activeSet.has(rec.packageIdLower);
                        return (
                          <tr
                            key={rec.modKey}
                            className="border-b last:border-b-0"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              backgroundColor: 'var(--bg-surface)',
                            }}
                          >
                            <td className="px-2.5 py-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold">{rec.name}</span>
                                <span
                                  className="px-1 py-0.2 rounded text-[10px] uppercase"
                                  style={{
                                    backgroundColor: 'var(--bg-elevated)',
                                    color: 'var(--text-muted)',
                                  }}
                                >
                                  {rec.source}
                                </span>
                                {isActive && (
                                  <span
                                    className="px-1 py-0.2 rounded text-[10px]"
                                    style={{
                                      backgroundColor: 'var(--success-bg)',
                                      color: 'var(--success)',
                                    }}
                                  >
                                    Active
                                  </span>
                                )}
                              </div>
                              <div
                                className="font-mono text-[10px]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {rec.packageId}
                              </div>
                            </td>
                            <td
                              className="px-2.5 py-2 tabular-nums"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {formatDateTime(rec.firstSeenAt)}
                            </td>
                            <td
                              className="px-2.5 py-2 tabular-nums"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {rec.lastUpdatedAt
                                ? formatDateTime(rec.lastUpdatedAt)
                                : '—'}
                            </td>
                            <td
                              className="px-2.5 py-2 tabular-nums"
                              style={{
                                color: rec.removedAt
                                  ? 'var(--danger)'
                                  : 'var(--text-muted)',
                              }}
                            >
                              {rec.removedAt
                                ? formatDateTime(rec.removedAt)
                                : '—'}
                            </td>
                            <td className="px-2.5 py-2 text-right tabular-nums">
                              {rec.managedDdsCount}
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              {isInstalled && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    inspectAndClose(rec.packageIdLower)
                                  }
                                  className="px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer"
                                  style={{
                                    backgroundColor: 'var(--info-bg)',
                                    color: 'var(--info)',
                                  }}
                                >
                                  Inspect
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
          </>
        )}
      </div>
    </ModalShell>
  );
};
