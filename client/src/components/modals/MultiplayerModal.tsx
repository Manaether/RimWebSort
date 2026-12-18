import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { api } from '../../api';
import type {
  ColonyTogetherModAssessment,
  ColonyTogetherReport,
  ColonyTogetherRiskLevel,
  ModRecord,
} from '../../types';
import { ModalShell } from './ModalShell';

interface MultiplayerModalProps {
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  onInspect: (idLower: string) => void;
  onEnableMods: (ids: string[]) => void;
  onDisableMods: (ids: string[]) => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
  onClose: () => void;
}

type MultiplayerTab = 'audit' | 'problems' | 'scan' | 'settings';

const COLONY_TOGETHER_WORKSHOP_ID = '3825809806';
const MULTIPLAYER_PACKAGE_ID = 'rimworld.multiplayer';
const HARMONY_ID = 'brrainz.harmony';

const RISK_RANK: Record<ColonyTogetherRiskLevel, number> = {
  high: 0,
  warning: 1,
  info: 2,
  clean: 3,
};

const RISK_STYLES: Record<
  ColonyTogetherRiskLevel,
  { label: string; bg: string; color: string }
> = {
  high: { label: 'High', bg: 'var(--danger-bg)', color: 'var(--danger)' },
  warning: {
    label: 'Warning',
    bg: 'var(--warning-bg)',
    color: 'var(--warning)',
  },
  info: { label: 'Info', bg: 'var(--info-bg)', color: 'var(--info)' },
  clean: { label: 'Clean', bg: 'var(--success-bg)', color: 'var(--success)' },
};

const SEVERITY_STYLES: Record<
  'error' | 'warning' | 'info',
  { bg: string; color: string }
> = {
  error: { bg: 'var(--danger-bg)', color: 'var(--danger)' },
  warning: { bg: 'var(--warning-bg)', color: 'var(--warning)' },
  info: { bg: 'var(--info-bg)', color: 'var(--info)' },
};

function formatTimestamp(mtimeMs: number): string {
  if (!mtimeMs) return 'n/a';
  return new Date(mtimeMs).toLocaleString();
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  activeIds,
  catalogById,
  onInspect,
  onEnableMods,
  onDisableMods,
  onToast,
  onClose,
}) => {
  const [report, setReport] = useState<ColonyTogetherReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copyingWorkshop, setCopyingWorkshop] = useState(false);

  const [tab, setTab] = useState<MultiplayerTab>('audit');
  const [auditRiskFilter, setAuditRiskFilter] = useState<
    'all' | 'high' | 'warning' | 'clean'
  >('all');
  const [auditActiveOnly, setAuditActiveOnly] = useState(true);
  const [auditSearch, setAuditSearch] = useState('');
  const [expandedAuditIds, setExpandedAuditIds] = useState<Set<string>>(
    () => new Set()
  );

  const [problemKindFilter, setProblemKindFilter] = useState('all');
  const [problemSeverityFilter, setProblemSeverityFilter] = useState<
    'all' | 'error' | 'warning' | 'info'
  >('all');
  const [problemSearch, setProblemSearch] = useState('');

  const [scanCategoryFilter, setScanCategoryFilter] = useState('all');
  const [scanActiveOnly, setScanActiveOnly] = useState(true);
  const [scanSearch, setScanSearch] = useState('');
  const [expandedScanIds, setExpandedScanIds] = useState<Set<string>>(
    () => new Set()
  );

  const [settingsSearch, setSettingsSearch] = useState('');

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.getColonyTogetherReport(activeIds);
      setReport(next);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [activeIds]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getColonyTogetherReport(activeIds)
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
  }, [activeIds]);

  const activeSet = useMemo(
    () => new Set(activeIds.map((id) => id.toLowerCase())),
    [activeIds]
  );

  const multiplayerMod = useMemo(() => {
    if (catalogById[MULTIPLAYER_PACKAGE_ID]) {
      return catalogById[MULTIPLAYER_PACKAGE_ID];
    }
    return Object.values(catalogById).find(
      (mod) => mod.workshopId === COLONY_TOGETHER_WORKSHOP_ID
    );
  }, [catalogById]);

  const harmonyMod = catalogById[HARMONY_ID];
  const harmonyActive = activeSet.has(HARMONY_ID);

  const assessmentsList = useMemo(() => {
    if (!report) return [];
    return Object.values(report.modAssessments).sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      const riskDiff = RISK_RANK[a.riskLevel] - RISK_RANK[b.riskLevel];
      if (riskDiff !== 0) return riskDiff;
      if (b.runtimeHitTotal !== a.runtimeHitTotal) {
        return b.runtimeHitTotal - a.runtimeHitTotal;
      }
      if (b.scanTotal !== a.scanTotal) return b.scanTotal - a.scanTotal;
      return a.name.localeCompare(b.name);
    });
  }, [report]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return assessmentsList.filter((item) => {
      if (auditActiveOnly && !item.isActive) return false;
      if (auditRiskFilter !== 'all' && item.riskLevel !== auditRiskFilter) {
        return false;
      }
      if (q) {
        const hay = `${item.name} ${item.packageIdLower} ${item.problemKinds.join(' ')} ${Object.keys(item.scanCounts).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assessmentsList, auditActiveOnly, auditRiskFilter, auditSearch]);

  const problemKindOptions = useMemo(
    () => (report ? Object.keys(report.problemKinds).sort() : []),
    [report]
  );

  const filteredProblems = useMemo(() => {
    if (!report) return [];
    const q = problemSearch.trim().toLowerCase();
    return report.problems.filter((row) => {
      if (problemKindFilter !== 'all' && row.kind !== problemKindFilter) {
        return false;
      }
      if (
        problemSeverityFilter !== 'all' &&
        row.severity !== problemSeverityFilter
      ) {
        return false;
      }
      if (q) {
        const hay = `${row.kind} ${row.message} ${row.example} ${row.rawMod || ''} ${row.attributedModNames.join(' ')} ${row.attributedModIds.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [report, problemKindFilter, problemSeverityFilter, problemSearch]);

  const scanCategoryOptions = useMemo(
    () => (report ? Object.keys(report.scanCategories).sort() : []),
    [report]
  );

  const filteredScanMods = useMemo(() => {
    const q = scanSearch.trim().toLowerCase();
    return assessmentsList.filter((item) => {
      if (item.scanTotal === 0) return false;
      if (scanActiveOnly && !item.isActive) return false;
      if (
        scanCategoryFilter !== 'all' &&
        !(item.scanCounts[scanCategoryFilter] > 0)
      ) {
        return false;
      }
      if (q) {
        const hay = `${item.name} ${item.packageIdLower} ${Object.keys(item.scanCounts).join(' ')} ${item.scanExamples.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assessmentsList, scanActiveOnly, scanCategoryFilter, scanSearch]);

  const filteredSettings = useMemo(() => {
    if (!report) return [];
    const q = settingsSearch.trim().toLowerCase();
    return report.selfChangingSettings.filter((entry) => {
      if (!q) return true;
      const modName = catalogById[entry.packageIdLower]?.name || '';
      const hay = `${entry.packageIdLower} ${modName} ${entry.modClass} ${entry.keys.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [report, settingsSearch, catalogById]);

  const handleCopyWorkshopIds = async () => {
    setCopyingWorkshop(true);
    try {
      const res = await api.exportModList('workshopIds', activeIds);
      await navigator.clipboard.writeText(res.content);
      onToast('success', 'Copied active Workshop IDs for friends to clipboard');
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setCopyingWorkshop(false);
    }
  };

  const toggleExpanded = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const inspectAndClose = (idLower: string) => {
    onInspect(idLower);
    onClose();
  };

  const fileTimestamps = useMemo(() => {
    if (!report) return [];
    const items: Array<{ label: string; mtimeMs: number }> = [];
    if (report.files.modScan.exists) {
      items.push({ label: 'mod-scan', mtimeMs: report.files.modScan.mtimeMs });
    }
    if (report.files.genericProblems.exists) {
      items.push({
        label: 'generic-problems',
        mtimeMs: report.files.genericProblems.mtimeMs,
      });
    }
    if (report.files.selfChangingSettings.exists) {
      items.push({
        label: 'self-changing-settings',
        mtimeMs: report.files.selfChangingSettings.mtimeMs,
      });
    }
    return items;
  }, [report]);

  return (
    <ModalShell
      title="ColonyTogether Multiplayer Audit"
      subtitle="Network evidence, static C# compatibility scan, and self-changing mod settings"
      maxWidth="max-w-5xl"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={() => void loadReport()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs border cursor-pointer disabled:opacity-50"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Reload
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
      <div className="space-y-4 text-xs">
        {/* Header Status Strip */}
        <div
          className="rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span className="font-semibold">
                RimWorld Multiplayer ({COLONY_TOGETHER_WORKSHOP_ID}):
              </span>
              {report?.multiplayerModActive || (multiplayerMod && activeSet.has(multiplayerMod.packageIdLower)) ? (
                <span
                  className="px-1.5 py-0.5 rounded text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--success-bg)',
                    color: 'var(--success)',
                  }}
                >
                  Active
                </span>
              ) : report?.multiplayerModInstalled || Boolean(multiplayerMod) ? (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="px-1.5 py-0.5 rounded text-[11px] font-medium"
                    style={{
                      backgroundColor: 'var(--warning-bg)',
                      color: 'var(--warning)',
                    }}
                  >
                    Installed (Inactive)
                  </span>
                  {multiplayerMod && (
                    <button
                      type="button"
                      onClick={() => onEnableMods([multiplayerMod.packageIdLower])}
                      className="px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer btn-transition"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: 'var(--accent-fg)',
                      }}
                    >
                      Enable
                    </button>
                  )}
                </span>
              ) : (
                <span
                  className="px-1.5 py-0.5 rounded text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--danger-bg)',
                    color: 'var(--danger)',
                  }}
                >
                  Not Installed
                </span>
              )}
            </div>

            <span style={{ color: 'var(--border-strong)' }}>|</span>

            <div className="flex items-center gap-1.5">
              <span className="font-semibold">Harmony ({HARMONY_ID}):</span>
              {harmonyActive ? (
                <span
                  className="px-1.5 py-0.5 rounded text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--success-bg)',
                    color: 'var(--success)',
                  }}
                >
                  Active
                </span>
              ) : harmonyMod ? (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="px-1.5 py-0.5 rounded text-[11px] font-medium"
                    style={{
                      backgroundColor: 'var(--warning-bg)',
                      color: 'var(--warning)',
                    }}
                  >
                    Installed (Inactive)
                  </span>
                  <button
                    type="button"
                    onClick={() => onEnableMods([HARMONY_ID])}
                    className="px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer btn-transition"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-fg)',
                    }}
                  >
                    Enable
                  </button>
                </span>
              ) : (
                <span
                  className="px-1.5 py-0.5 rounded text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--danger-bg)',
                    color: 'var(--danger)',
                  }}
                >
                  Not Installed
                </span>
              )}
            </div>

            {report?.role && (
              <>
                <span style={{ color: 'var(--border-strong)' }}>|</span>
                <span
                  className="px-1.5 py-0.5 rounded text-[11px] font-medium uppercase"
                  style={{
                    backgroundColor: 'var(--info-bg)',
                    color: 'var(--info)',
                  }}
                >
                  Role: {report.role}
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            disabled={copyingWorkshop || activeIds.length === 0}
            onClick={() => void handleCopyWorkshopIds()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium border cursor-pointer disabled:opacity-50 btn-transition"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Copy className="w-3.5 h-3.5" />
            Copy Workshop IDs for Friends
          </button>

          {fileTimestamps.length > 0 && (
            <div
              className="w-full flex flex-wrap items-center gap-3 text-[11px] pt-1 border-t"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              {fileTimestamps.map((ft) => (
                <span key={ft.label}>
                  <span className="font-mono">{ft.label}:</span>{' '}
                  {formatTimestamp(ft.mtimeMs)}
                </span>
              ))}
            </div>
          )}
        </div>

        {loading && !report && (
          <div className="p-8 text-center" style={{ color: 'var(--text-secondary)' }}>
            Analyzing ColonyTogether diagnostic files...
          </div>
        )}

        {error && (
          <div
            className="rounded-md border p-3"
            style={{
              backgroundColor: 'var(--danger-bg)',
              borderColor: 'var(--danger)',
              color: 'var(--danger)',
            }}
          >
            Failed to load ColonyTogether report: {error}
          </div>
        )}

        {report && !report.available && (
          <div
            className="rounded-lg border p-6 text-center space-y-2"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <div className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
              No ColonyTogether Diagnostic Files Found
            </div>
            <p className="max-w-xl mx-auto">
              Diagnostic files appear in{' '}
              <code className="font-mono">ColonyTogetherPrivate/</code> and{' '}
              <code className="font-mono">NetworkEvidence/</code> after launching
              RimWorld with{' '}
              <strong>RimWorld Multiplayer ({COLONY_TOGETHER_WORKSHOP_ID})</strong>.
            </p>
            {report.dataRoot && (
              <div
                className="text-[11px] font-mono break-all"
                style={{ color: 'var(--text-muted)' }}
              >
                Checked under: {report.dataRoot}
              </div>
            )}
          </div>
        )}

        {report && report.available && (
          <>
            {/* Summary Stat Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              <StatCard
                label="Active High Risk"
                value={String(report.totals.activeHighRiskMods)}
                color={
                  report.totals.activeHighRiskMods > 0
                    ? 'var(--danger)'
                    : 'var(--text-primary)'
                }
                bg={
                  report.totals.activeHighRiskMods > 0
                    ? 'var(--danger-bg)'
                    : 'var(--bg-elevated)'
                }
              />
              <StatCard
                label="Active Warnings"
                value={String(report.totals.activeWarningMods)}
                color={
                  report.totals.activeWarningMods > 0
                    ? 'var(--warning)'
                    : 'var(--text-primary)'
                }
                bg={
                  report.totals.activeWarningMods > 0
                    ? 'var(--warning-bg)'
                    : 'var(--bg-elevated)'
                }
              />
              <StatCard
                label="Active Clean"
                value={String(report.totals.activeCleanMods)}
                color="var(--success)"
                bg="var(--success-bg)"
              />
              <StatCard
                label="Runtime Problems"
                value={`${report.totals.runtimeDistinct} / ${report.totals.runtimeEvents}`}
                sublabel="distinct / events"
                color={
                  report.totals.runtimeDistinct > 0
                    ? 'var(--info)'
                    : 'var(--text-primary)'
                }
                bg="var(--bg-elevated)"
              />
              <StatCard
                label="Self-Changing Settings"
                value={String(report.totals.selfChangingMods)}
                sublabel="mod(s)"
                color="var(--text-primary)"
                bg="var(--bg-elevated)"
              />
            </div>

            {/* Tabs */}
            <div
              className="flex flex-wrap border-b gap-1"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {(
                [
                  ['audit', `Modpack Audit (${assessmentsList.length})`],
                  ['problems', `Runtime Problems (${report.problems.length})`],
                  [
                    'scan',
                    `Static Scan (${report.totals.modsWithScanFindings})`,
                  ],
                  [
                    'settings',
                    `Self-Changing Settings (${report.selfChangingSettings.length})`,
                  ],
                ] as Array<[MultiplayerTab, string]>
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
                      color: active
                        ? 'var(--text-primary)'
                        : 'var(--text-muted)',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Modpack Audit */}
            {tab === 'audit' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search
                      className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: 'var(--text-muted)' }}
                    />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Filter assessed mods by name, packageId, or finding..."
                      className="w-full pl-8 pr-2.5 py-1.5 rounded border outline-none"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                  <select
                    value={auditRiskFilter}
                    onChange={(e) =>
                      setAuditRiskFilter(
                        e.target.value as 'all' | 'high' | 'warning' | 'clean'
                      )
                    }
                    className="px-2.5 py-1.5 rounded border cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="all">All Risk Levels</option>
                    <option value="high">High Risk</option>
                    <option value="warning">Warning</option>
                    <option value="clean">Clean</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 px-2 py-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={auditActiveOnly}
                      onChange={(e) => setAuditActiveOnly(e.target.checked)}
                    />
                    <span>Active only</span>
                  </label>
                </div>

                {filteredAudit.length === 0 ? (
                  <div
                    className="p-6 text-center"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    No mods match the current audit filters.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {filteredAudit.map((item) => (
                      <AuditModRow
                        key={item.packageIdLower}
                        item={item}
                        installed={Boolean(catalogById[item.packageIdLower])}
                        expanded={expandedAuditIds.has(item.packageIdLower)}
                        onToggleExpand={() =>
                          toggleExpanded(setExpandedAuditIds, item.packageIdLower)
                        }
                        onInspect={() => inspectAndClose(item.packageIdLower)}
                        onEnable={() => onEnableMods([item.packageIdLower])}
                        onDisable={() => onDisableMods([item.packageIdLower])}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Runtime Problems */}
            {tab === 'problems' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search
                      className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: 'var(--text-muted)' }}
                    />
                    <input
                      type="text"
                      value={problemSearch}
                      onChange={(e) => setProblemSearch(e.target.value)}
                      placeholder="Filter runtime problems by message, example, kind, or mod..."
                      className="w-full pl-8 pr-2.5 py-1.5 rounded border outline-none"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                  <select
                    value={problemKindFilter}
                    onChange={(e) => setProblemKindFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded border cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="all">
                      All Kinds ({report.problems.length})
                    </option>
                    {problemKindOptions.map((kind) => (
                      <option key={kind} value={kind}>
                        {kind} ({report.problemKinds[kind]})
                      </option>
                    ))}
                  </select>
                  <select
                    value={problemSeverityFilter}
                    onChange={(e) =>
                      setProblemSeverityFilter(
                        e.target.value as 'all' | 'error' | 'warning' | 'info'
                      )
                    }
                    className="px-2.5 py-1.5 rounded border cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="all">All Severities</option>
                    <option value="error">Error</option>
                    <option value="warning">Warning</option>
                    <option value="info">Info</option>
                  </select>
                </div>

                {filteredProblems.length === 0 ? (
                  <div
                    className="p-6 text-center"
                    style={{ color: 'var(--success)' }}
                  >
                    No matching runtime problems found.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredProblems.map((row) => {
                      const sevStyle = SEVERITY_STYLES[row.severity];
                      const activeAttributed = row.attributedModIds.filter((id) =>
                        activeSet.has(id)
                      );
                      return (
                        <div
                          key={row.id}
                          className="rounded-md border p-2.5 space-y-1.5"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase"
                                style={{
                                  backgroundColor: sevStyle.bg,
                                  color: sevStyle.color,
                                }}
                              >
                                {row.severity}
                              </span>
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-mono"
                                style={{
                                  backgroundColor: 'var(--bg-surface)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {row.kind}
                              </span>
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] tabular-nums"
                                style={{
                                  backgroundColor: 'var(--bg-surface)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                ×{row.count}
                              </span>
                              {row.attributedModIds.map((id, idx) => (
                                <button
                                  key={id}
                                  type="button"
                                  onClick={() => inspectAndClose(id)}
                                  className="px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer hover:underline"
                                  style={{
                                    backgroundColor: 'var(--info-bg)',
                                    color: 'var(--info)',
                                  }}
                                  title={`Inspect ${id}`}
                                >
                                  {row.attributedModNames[idx] || id}
                                </button>
                              ))}
                            </div>
                            {activeAttributed.length > 0 && (
                              <button
                                type="button"
                                onClick={() => onDisableMods(activeAttributed)}
                                className="px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer btn-transition"
                                style={{
                                  backgroundColor: 'var(--danger-bg)',
                                  color: 'var(--danger)',
                                }}
                              >
                                Disable ({activeAttributed.length})
                              </button>
                            )}
                          </div>
                          <div
                            className="font-mono text-[11px] whitespace-pre-wrap break-words"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {row.message}
                          </div>
                          {row.example && (
                            <pre
                              className="font-mono text-[11px] whitespace-pre-wrap break-all rounded p-2 border"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {row.example}
                            </pre>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Tab 3: Static Scan */}
            {tab === 'scan' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search
                      className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: 'var(--text-muted)' }}
                    />
                    <input
                      type="text"
                      value={scanSearch}
                      onChange={(e) => setScanSearch(e.target.value)}
                      placeholder="Filter static scan findings by mod or C# symbol..."
                      className="w-full pl-8 pr-2.5 py-1.5 rounded border outline-none"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                  <select
                    value={scanCategoryFilter}
                    onChange={(e) => setScanCategoryFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded border cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="all">All Categories</option>
                    {scanCategoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat} ({report.scanCategories[cat]})
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1.5 px-2 py-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={scanActiveOnly}
                      onChange={(e) => setScanActiveOnly(e.target.checked)}
                    />
                    <span>Active only</span>
                  </label>
                </div>

                {filteredScanMods.length === 0 ? (
                  <div
                    className="p-6 text-center"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    No static scan findings match the current filter.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {filteredScanMods.map((item) => {
                      const expanded = expandedScanIds.has(item.packageIdLower);
                      return (
                        <div
                          key={item.packageIdLower}
                          className="rounded-md border p-2.5 space-y-2"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 flex items-center gap-2 flex-wrap">
                              <span className="font-semibold">{item.name}</span>
                              <span
                                className="font-mono text-[11px]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {item.packageIdLower}
                              </span>
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px]"
                                style={{
                                  backgroundColor: item.isActive
                                    ? 'var(--success-bg)'
                                    : 'var(--bg-surface)',
                                  color: item.isActive
                                    ? 'var(--success)'
                                    : 'var(--text-muted)',
                                }}
                              >
                                {item.isActive ? 'Active' : 'Inactive'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {item.scanExamples.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    toggleExpanded(
                                      setExpandedScanIds,
                                      item.packageIdLower
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border cursor-pointer"
                                  style={{
                                    backgroundColor: 'var(--bg-surface)',
                                    borderColor: 'var(--border-subtle)',
                                  }}
                                >
                                  {expanded ? (
                                    <ChevronDown className="w-3 h-3" />
                                  ) : (
                                    <ChevronRight className="w-3 h-3" />
                                  )}
                                  Examples ({item.scanExamples.length})
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => inspectAndClose(item.packageIdLower)}
                                className="px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--info-bg)',
                                  color: 'var(--info)',
                                }}
                              >
                                Inspect
                              </button>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {Object.entries(item.scanCounts).map(([cat, count]) => (
                              <span
                                key={cat}
                                className="px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums"
                                style={{
                                  backgroundColor: 'var(--bg-surface)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {cat}: {count}
                              </span>
                            ))}
                          </div>

                          {expanded && item.scanExamples.length > 0 && (
                            <div
                              className="rounded border p-2 space-y-1 font-mono text-[11px]"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {item.scanExamples.map((ex, i) => (
                                <div key={i} className="break-all">
                                  {ex}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Tab 4: Self-Changing Settings */}
            {tab === 'settings' && (
              <div className="space-y-3">
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{ color: 'var(--text-muted)' }}
                  />
                  <input
                    type="text"
                    value={settingsSearch}
                    onChange={(e) => setSettingsSearch(e.target.value)}
                    placeholder="Filter self-changing settings by packageId, class, or setting key..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>

                {filteredSettings.length === 0 ? (
                  <div
                    className="p-6 text-center"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    No matching self-changing mod settings found.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {filteredSettings.map((entry) => {
                      const isActive = activeSet.has(entry.packageIdLower);
                      const modName =
                        catalogById[entry.packageIdLower]?.name ||
                        entry.packageIdLower;
                      return (
                        <div
                          key={entry.rawKey}
                          className="rounded-md border p-2.5 space-y-1.5"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <SlidersHorizontal
                                className="w-3.5 h-3.5"
                                style={{ color: 'var(--warning)' }}
                              />
                              <span className="font-semibold">{modName}</span>
                              <span
                                className="font-mono text-[11px]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {entry.packageIdLower}
                              </span>
                              {entry.modClass && (
                                <span
                                  className="px-1.5 py-0.5 rounded text-[10px] font-mono"
                                  style={{
                                    backgroundColor: 'var(--bg-surface)',
                                    color: 'var(--text-secondary)',
                                  }}
                                >
                                  {entry.modClass}
                                </span>
                              )}
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px]"
                                style={{
                                  backgroundColor: isActive
                                    ? 'var(--success-bg)'
                                    : 'var(--bg-surface)',
                                  color: isActive
                                    ? 'var(--success)'
                                    : 'var(--text-muted)',
                                }}
                              >
                                {isActive ? 'Active' : 'Inactive'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => inspectAndClose(entry.packageIdLower)}
                              className="px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer"
                              style={{
                                backgroundColor: 'var(--info-bg)',
                                color: 'var(--info)',
                              }}
                            >
                              Inspect
                            </button>
                          </div>
                          {entry.keys.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {entry.keys.map((key) => (
                                <span
                                  key={key}
                                  className="px-1.5 py-0.5 rounded text-[10px] font-mono"
                                  style={{
                                    backgroundColor: 'var(--bg-surface)',
                                    color: 'var(--text-primary)',
                                  }}
                                >
                                  {key}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </ModalShell>
  );
};

const StatCard: React.FC<{
  label: string;
  value: string;
  sublabel?: string;
  color: string;
  bg: string;
}> = ({ label, value, sublabel, color, bg }) => (
  <div
    className="rounded-md border px-3 py-2"
    style={{ backgroundColor: bg, borderColor: 'var(--border-subtle)' }}
  >
    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
      {label}
    </div>
    <div className="text-sm font-bold tabular-nums" style={{ color }}>
      {value}
      {sublabel && (
        <span
          className="ml-1 text-[10px] font-normal"
          style={{ color: 'var(--text-muted)' }}
        >
          {sublabel}
        </span>
      )}
    </div>
  </div>
);

const AuditModRow: React.FC<{
  item: ColonyTogetherModAssessment;
  installed: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onInspect: () => void;
  onEnable: () => void;
  onDisable: () => void;
}> = ({
  item,
  installed,
  expanded,
  onToggleExpand,
  onInspect,
  onEnable,
  onDisable,
}) => {
  const risk = RISK_STYLES[item.riskLevel];
  const scanEntries = Object.entries(item.scanCounts);

  return (
    <div
      className="rounded-md border p-2.5 space-y-2"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex flex-wrap items-center gap-1.5">
          <span
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase"
            style={{ backgroundColor: risk.bg, color: risk.color }}
          >
            {item.riskLevel === 'high' ? (
              <ShieldAlert className="w-3 h-3" />
            ) : item.riskLevel === 'warning' ? (
              <AlertTriangle className="w-3 h-3" />
            ) : (
              <CheckCircle2 className="w-3 h-3" />
            )}
            {risk.label}
          </span>
          <span className="font-semibold">{item.name}</span>
          <span
            className="font-mono text-[11px]"
            style={{ color: 'var(--text-muted)' }}
          >
            {item.packageIdLower}
          </span>
          <span
            className="px-1.5 py-0.5 rounded text-[10px]"
            style={{
              backgroundColor: item.isActive
                ? 'var(--success-bg)'
                : 'var(--bg-surface)',
              color: item.isActive ? 'var(--success)' : 'var(--text-muted)',
            }}
          >
            {item.isActive ? 'Active' : 'Inactive'}
          </span>
          {item.runtimeProblemCount > 0 && (
            <span
              className="px-1.5 py-0.5 rounded text-[10px] tabular-nums"
              style={{
                backgroundColor: 'var(--danger-bg)',
                color: 'var(--danger)',
              }}
            >
              {item.runtimeProblemCount} runtime ({item.runtimeHitTotal} hits)
            </span>
          )}
          {item.selfChangingSettingKeys.length > 0 && (
            <span
              className="px-1.5 py-0.5 rounded text-[10px] tabular-nums"
              style={{
                backgroundColor: 'var(--warning-bg)',
                color: 'var(--warning)',
              }}
            >
              {item.selfChangingSettingKeys.length} self-changing setting(s)
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {item.scanExamples.length > 0 && (
            <button
              type="button"
              onClick={onToggleExpand}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {expanded ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
              C# Examples ({item.scanExamples.length})
            </button>
          )}
          <button
            type="button"
            onClick={onInspect}
            className="px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--info-bg)',
              color: 'var(--info)',
            }}
          >
            Inspect
          </button>
          {item.isActive ? (
            <button
              type="button"
              onClick={onDisable}
              className="px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--danger-bg)',
                color: 'var(--danger)',
              }}
            >
              Disable
            </button>
          ) : (
            installed && (
              <button
                type="button"
                onClick={onEnable}
                className="px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                Enable
              </button>
            )
          )}
        </div>
      </div>

      {scanEntries.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {scanEntries.map(([cat, count]) => (
            <span
              key={cat}
              className="px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
              }}
            >
              {cat}: {count}
            </span>
          ))}
        </div>
      )}

      {expanded && item.scanExamples.length > 0 && (
        <div
          className="rounded border p-2 space-y-1 font-mono text-[11px]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          {item.scanExamples.map((ex, i) => (
            <div key={i} className="break-all">
              {ex}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
