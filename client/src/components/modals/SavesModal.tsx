import React, { useEffect, useMemo, useState } from 'react';
import { useReport } from '../../hooks/useReport';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  ExternalLink,
  Folder,
  FolderOpen,
  HelpCircle,
  Layers,
  List,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { api } from '../../api';
import type { DiagnosticsResult, ModRecord, SaveFileSummary } from '../../types';
import {
  buildRestoreSaveOrderIds,
  compareSaveWithDraft,
  groupSavesByFolder,
  parseSaveFolderName,
  type RestoreSaveOrderMode,
  type SaveCompatibilityEntry,
  type SaveModCategory,
} from '../../utils/saveCompatibility';
import { ModalShell } from './ModalShell';

interface SavesModalProps {
  catalogById: Record<string, ModRecord>;
  activeIds?: string[];
  currentGameVersion?: string;
  diagnostics?: DiagnosticsResult | null;
  onLoadSaveMods: (modIds: string[], saveName: string) => void;
  onToast?: (kind: 'success' | 'error' | 'info', text: string) => void;
  onClose: () => void;
}

type CompatibilityTab = 'all' | SaveModCategory;

const CATEGORY_LABELS: Record<SaveModCategory, { label: string; color: string; bg: string }> = {
  missing: { label: 'Missing', color: 'var(--danger)', bg: 'var(--danger-bg)' },
  removed: { label: 'Removed', color: 'var(--warning)', bg: 'var(--warning-bg)' },
  added: { label: 'Added', color: 'var(--info)', bg: 'var(--info-bg)' },
  reordered: { label: 'Reordered', color: 'var(--accent)', bg: 'rgba(226, 160, 63, 0.14)' },
  matching: { label: 'Matching', color: 'var(--success)', bg: 'var(--success-bg)' },
};

export const SavesModal: React.FC<SavesModalProps> = ({
  catalogById,
  activeIds = [],
  currentGameVersion,
  diagnostics,
  onLoadSaveMods,
  onToast,
  onClose,
}) => {
  const { report: files, loading, error, reload } = useReport(api.listSaves, 'Reading RimWorld saves…');
  const saves = files ?? [];
  const [selectedSave, setSelectedSave] = useState<SaveFileSummary | null>(null);
  const [tab, setTab] = useState<CompatibilityTab>('all');
  const [restoreMode, setRestoreMode] = useState<RestoreSaveOrderMode>('installed_only');
  const [saveQuery, setSaveQuery] = useState('');
  const [folderView, setFolderView] = useState(true);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setSelectedSave(files?.[0] ?? null);
  }, [files]);

  const report = useMemo(() => {
    if (!selectedSave) return null;
    return compareSaveWithDraft({
      save: selectedSave,
      activeIds,
      catalogById,
      currentGameVersion,
      diagnostics,
    });
  }, [selectedSave, activeIds, catalogById, currentGameVersion, diagnostics]);

  const restoreIds = useMemo(() => {
    if (!selectedSave) return [];
    return buildRestoreSaveOrderIds(
      selectedSave.modIds,
      activeIds,
      catalogById,
      restoreMode
    );
  }, [selectedSave, activeIds, catalogById, restoreMode]);

  const filteredEntries = useMemo<SaveCompatibilityEntry[]>(() => {
    if (!report) return [];
    if (tab === 'all') return report.allEntries;
    if (tab === 'missing') return report.missingFromLibrary;
    if (tab === 'removed') return report.removedFromDraft;
    if (tab === 'added') return report.addedInDraft;
    if (tab === 'reordered') return report.reordered;
    return report.matching;
  }, [report, tab]);

  const handleCopyMissing = () => {
    if (!report || report.missingFromLibrary.length === 0) return;
    const text = report.missingFromLibrary
      .map((item) => `${item.packageIdLower} — ${item.name}`)
      .join('\n');
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        onToast?.(
          'success',
          `Copied ${report.missingFromLibrary.length} missing mod(s) to clipboard`
        );
      })
      .catch((err) => {
        onToast?.('error', (err as Error).message);
      });
  };

  const handleRestore = () => {
    if (!selectedSave) return;
    onLoadSaveMods(restoreIds, selectedSave.name);
    onClose();
  };

  const gameBannerStyle = useMemo(() => {
    if (!report) return null;
    if (
      report.gameVersionStatus === 'exact_match' ||
      report.gameVersionStatus === 'major_minor_match'
    ) {
      return {
        backgroundColor: 'var(--success-bg)',
        borderColor: 'transparent',
        color: 'var(--success)',
        icon: <CheckCircle2 className="w-4 h-4 shrink-0" />,
      };
    }
    if (report.gameVersionStatus === 'mismatch') {
      return {
        backgroundColor: 'var(--danger-bg)',
        borderColor: 'var(--danger)',
        color: 'var(--danger)',
        icon: <ShieldAlert className="w-4 h-4 shrink-0" />,
      };
    }
    return {
      backgroundColor: 'var(--warning-bg)',
      borderColor: 'transparent',
      color: 'var(--warning)',
      icon: <HelpCircle className="w-4 h-4 shrink-0" />,
    };
  }, [report]);

  const filteredSaves = useMemo(() => {
    const q = saveQuery.trim().toLowerCase();
    if (!q) return saves;
    return saves.filter((s) => {
      const parsed = parseSaveFolderName(s.name);
      return (
        s.name.toLowerCase().includes(q) ||
        parsed.displayName.toLowerCase().includes(q) ||
        (parsed.folder?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [saves, saveQuery]);

  const hasFolders = useMemo(
    () => saves.some((s) => parseSaveFolderName(s.name).folder !== null),
    [saves]
  );

  const folderGroups = useMemo(
    () => groupSavesByFolder(filteredSaves),
    [filteredSaves]
  );

  const selectedParsed = useMemo(
    () => (selectedSave ? parseSaveFolderName(selectedSave.name) : null),
    [selectedSave]
  );

  const toggleFolder = (key: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allCollapsed =
    folderGroups.length > 0 && folderGroups.every((g) => collapsedFolders.has(g.key));

  const toggleAllFolders = () => {
    setCollapsedFolders(
      allCollapsed ? new Set() : new Set(folderGroups.map((g) => g.key))
    );
  };

  const renderSaveButton = (s: SaveFileSummary, displayName: string, folderLabel: string | null) => {
    const active = selectedSave?.filename === s.filename;
    return (
      <button
        type="button"
        key={s.filename}
        title={s.name}
        onClick={() => {
          setSelectedSave(s);
          setTab('all');
        }}
        className="w-full text-left rounded-md border p-2 cursor-pointer btn-transition"
        style={{
          backgroundColor: active ? 'var(--bg-selected)' : 'var(--bg-elevated)',
          borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span className="font-semibold truncate">{displayName}</span>
          {folderLabel && (
            <span
              className="px-1.5 py-0.5 rounded text-[10px] shrink-0 max-w-[95px] truncate"
              style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-muted)' }}
            >
              {folderLabel}
            </span>
          )}
        </div>
        <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
          {s.modIds.length} mods · {s.gameVersion || 'Unknown version'}
        </div>
        <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
          {new Date(s.mtimeMs).toLocaleString()}
        </div>
      </button>
    );
  };

  return (
    <ModalShell
      title="Save Compatibility Checker (.rws)"
      subtitle="Compares save <meta> against your draft and installed library without editing the save file."
      maxWidth="max-w-5xl"
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 w-full">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Close
          </button>

          {selectedSave && (
            <>
              <select
                aria-label="Restore Save Order mode"
                value={restoreMode}
                onChange={(e) => setRestoreMode(e.target.value as RestoreSaveOrderMode)}
                className="px-2.5 py-1.5 rounded-md text-xs border outline-none cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="installed_only">Installed Mods Only</option>
                <option value="exact_save">Exact Save Order</option>
                <option value="reorder_common_only">Reorder Shared Mods Only</option>
              </select>

              <button
                type="button"
                onClick={handleRestore}
                disabled={restoreIds.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              >
                <Layers className="w-3.5 h-3.5" />
                Restore Save Order ({restoreIds.length})
              </button>
            </>
          )}
        </div>
      }
    >
      {loading ? (
        <div className="p-6 text-center text-xs">Scanning Saves folder...</div>
      ) : error ? (
        <div role="alert">{error} <button className="tool-button outlined" onClick={reload}>Retry</button></div>
      ) : saves.length === 0 ? (
        <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          No .rws save files found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-[270px_1fr] gap-3 text-xs">
          <div className="flex flex-col gap-2 min-h-0">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search
                  className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  type="text"
                  value={saveQuery}
                  onChange={(e) => setSaveQuery(e.target.value)}
                  placeholder="Filter saves or folders..."
                  className="w-full pl-7 pr-2 py-1 rounded border text-[11px] outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              {hasFolders && (
                <>
                  {folderView && folderGroups.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleAllFolders}
                      title={allCollapsed ? 'Expand all folders' : 'Collapse all folders'}
                      aria-label={allCollapsed ? 'Expand all folders' : 'Collapse all folders'}
                      className="p-1.5 rounded border cursor-pointer shrink-0 btn-transition"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {allCollapsed ? (
                        <ChevronsUpDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronsDownUp className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setFolderView((v) => !v)}
                    title={folderView ? 'Switch to flat list' : 'Group by save folder'}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] cursor-pointer shrink-0"
                    style={{
                      backgroundColor: folderView ? 'var(--bg-selected)' : 'var(--bg-elevated)',
                      borderColor: folderView ? 'var(--accent)' : 'var(--border-subtle)',
                      color: folderView ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {folderView ? <FolderOpen className="w-3.5 h-3.5" /> : <List className="w-3.5 h-3.5" />}
                    {folderView ? 'Folders' : 'Flat'}
                  </button>
                </>
              )}
            </div>

            <div className="space-y-1.5 max-h-[56vh] overflow-y-auto pr-1">
              {filteredSaves.length === 0 ? (
                <div className="p-4 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  No saves match &ldquo;{saveQuery}&rdquo;.
                </div>
              ) : folderView && hasFolders ? (
                folderGroups.map((group) => {
                  const isCollapsed = collapsedFolders.has(group.key);
                  return (
                    <div key={group.key || '__unfiled'} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => toggleFolder(group.key)}
                        className="w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded border text-[11px] font-semibold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: group.isUnfiled ? 'var(--text-muted)' : 'var(--text-primary)',
                        }}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          {isCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                          )}
                          {isCollapsed ? (
                            <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: group.isUnfiled ? 'var(--text-muted)' : 'var(--accent)' }} />
                          ) : (
                            <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: group.isUnfiled ? 'var(--text-muted)' : 'var(--accent)' }} />
                          )}
                          <span className="truncate">{group.label}</span>
                        </span>
                        <span
                          className="px-1.5 py-0.2 rounded text-[10px] tabular-nums shrink-0"
                          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                        >
                          {group.saves.length}
                        </span>
                      </button>
                      {!isCollapsed && (
                        <div className="space-y-1 pl-2">
                          {group.saves.map(({ save, parsed }) =>
                            renderSaveButton(save, parsed.displayName, null)
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                filteredSaves.map((s) => {
                  const parsed = parseSaveFolderName(s.name);
                  return renderSaveButton(s, parsed.displayName, parsed.folder);
                })
              )}
            </div>
          </div>

          {selectedSave && report && (
            <div className="space-y-3 min-w-0">
              {gameBannerStyle && (
                <div
                  className="rounded-md border px-3 py-2 flex items-start justify-between gap-2"
                  style={{
                    backgroundColor: gameBannerStyle.backgroundColor,
                    borderColor: gameBannerStyle.borderColor,
                    color: gameBannerStyle.color,
                  }}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    {gameBannerStyle.icon}
                    <div className="min-w-0">
                      <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                        <span>{selectedParsed?.displayName || selectedSave.name}</span>
                        {selectedParsed?.folder && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                            style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
                          >
                            {selectedParsed.folder}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--text-primary)' }}>
                        {report.gameVersionMessage}
                      </div>
                    </div>
                  </div>
                  {report.unknownVersionCount > 0 && (
                    <span
                      className="px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 tabular-nums"
                      style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--warning)' }}
                    >
                      {report.unknownVersionCount} Unknown ver
                    </span>
                  )}
                </div>
              )}

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center tabular-nums">
                <CountCard label="Matching" value={report.counts.matching} color="var(--success)" />
                <CountCard label="Reordered" value={report.counts.reordered} color="var(--accent)" />
                <CountCard label="Added" value={report.counts.added} color="var(--info)" />
                <CountCard label="Removed" value={report.counts.removed} color="var(--warning)" />
                <CountCard label="Missing" value={report.counts.missing} color="var(--danger)" />
                <CountCard label="Unknown Ver" value={report.counts.unknownVersions} color="var(--warning)" />
              </div>

              {report.missingFromLibrary.length > 0 && (
                <div
                  className="rounded-md border p-2.5 space-y-2"
                  style={{ backgroundColor: 'var(--danger-bg)', borderColor: 'transparent' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--danger)' }}>
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Find Missing Mods ({report.missingFromLibrary.length})
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyMissing}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <Copy className="w-3 h-3" />
                      Copy Missing List
                    </button>
                  </div>
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {report.missingFromLibrary.map((m) => (
                      <div
                        key={m.packageIdLower}
                        className="rounded border px-2.5 py-1.5 flex items-center justify-between gap-2"
                        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="min-w-0">
                          <div className="font-medium truncate">{m.name}</div>
                          <div className="font-mono text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                            {m.packageIdLower} · Save #{(m.saveIndex ?? 0) + 1}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {m.steamWebUrl && (
                            <a
                              href={m.steamWebUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold"
                              style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--info)' }}
                            >
                              <ExternalLink className="w-3 h-3" />
                              Workshop
                            </a>
                          )}
                          {m.steamClientUrl && (
                            <a
                              href={m.steamClientUrl}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium"
                              style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                            >
                              Steam Client
                            </a>
                          )}
                          {m.steamSearchUrl && (
                            <a
                              href={m.steamSearchUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold"
                              style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--info)' }}
                            >
                              <ExternalLink className="w-3 h-3" />
                              Search
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ['all', `All (${report.allEntries.length})`],
                      ['missing', `Missing (${report.counts.missing})`],
                      ['removed', `Removed (${report.counts.removed})`],
                      ['added', `Added (${report.counts.added})`],
                      ['reordered', `Reordered (${report.counts.reordered})`],
                      ['matching', `Matching (${report.counts.matching})`],
                    ] as Array<[CompatibilityTab, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTab(key)}
                      className="px-2 py-1 rounded border text-[11px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: tab === key ? 'var(--bg-selected)' : 'var(--bg-elevated)',
                        borderColor: tab === key ? 'var(--accent)' : 'var(--border-subtle)',
                        color: tab === key ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div
                  className="max-h-56 overflow-y-auto rounded border divide-y"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  {filteredEntries.length === 0 ? (
                    <div className="p-4 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      No mods in this category.
                    </div>
                  ) : (
                    filteredEntries.map((entry) => {
                      const badge = CATEGORY_LABELS[entry.category];
                      return (
                        <div
                          key={`${entry.category}:${entry.packageIdLower}`}
                          className="px-2.5 py-1.5 flex items-center justify-between gap-2"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0"
                                style={{ backgroundColor: badge.bg, color: badge.color }}
                              >
                                {badge.label}
                              </span>
                              <span className="font-medium truncate">{entry.name}</span>
                              {entry.modVersionStatus === 'unknown' && (
                                <span
                                  className="px-1 py-0.2 rounded text-[10px] font-medium shrink-0"
                                  style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                                >
                                  Unknown ver
                                </span>
                              )}
                              {entry.modVersionStatus === 'outdated' && (
                                <span
                                  className="px-1 py-0.2 rounded text-[10px] font-medium shrink-0"
                                  style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                                >
                                  Outdated
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                              {entry.packageIdLower}
                            </div>
                          </div>

                          <div className="text-[11px] tabular-nums shrink-0" style={{ color: 'var(--text-secondary)' }}>
                            {entry.saveIndex !== undefined && entry.draftIndex !== undefined
                              ? entry.saveIndex === entry.draftIndex
                                ? `#${entry.saveIndex + 1}`
                                : `Save #${entry.saveIndex + 1} → Draft #${entry.draftIndex + 1}`
                              : entry.saveIndex !== undefined
                                ? `Save #${entry.saveIndex + 1}`
                                : entry.draftIndex !== undefined
                                  ? `Draft #${entry.draftIndex + 1}`
                                  : ''}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
};

const CountCard: React.FC<{ label: string; value: number; color: string }> = ({
  label,
  value,
  color,
}) => (
  <div
    className="rounded border px-2 py-1.5"
    style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
  >
    <div className="text-sm font-bold" style={{ color }}>
      {value}
    </div>
    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
      {label}
    </div>
  </div>
);
