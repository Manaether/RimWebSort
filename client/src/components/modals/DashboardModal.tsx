import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Gauge,
  HardDrive,
  HardDriveDownload,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { api } from '../../api';
import type { DiagnosticsResult, ModRecord } from '../../types';
import { useReport } from '../../hooks/useReport';
import { formatBytes } from '../../utils/format';
import { buildDashboardSummary } from '../../utils/dashboardSummary';
import { ModalShell } from './ModalShell';
import { LocalMetrics } from '../LocalMetrics';
import type { UpdatesView } from './UpdatesModal';

interface DashboardModalProps {
  catalogById: Record<string, ModRecord>;
  activeIds: string[];
  brokenFolderCount: number;
  diagnostics: DiagnosticsResult | null;
  onClose: () => void;
  onOpenIssues: (filter?: string) => void;
  onOpenGraph: () => void;
  onOpenSort: () => void;
  onOpenConflicts: () => void;
  onOpenUpdates: (view?: UpdatesView) => void;
  onOpenStorage: () => void;
}

const cardStyle: React.CSSProperties = {
  backgroundColor: 'var(--bg-elevated)',
  borderColor: 'var(--border-subtle)',
};

const SectionCard: React.FC<{
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, icon, children }) => (
  <section
    className="rounded-lg border p-3 flex flex-col gap-2 min-w-0"
    style={cardStyle}
  >
    <h3 className="text-xs font-semibold uppercase tracking-wide flex items-center gap-1.5"
      style={{ color: 'var(--text-secondary)' }}>
      {icon}
      {title}
    </h3>
    {children}
  </section>
);

const StatRow: React.FC<{
  label: string;
  value: React.ReactNode;
  onClick?: () => void;
  danger?: boolean;
  warning?: boolean;
}> = ({ label, value, onClick, danger, warning }) => (
  <button
    type="button"
    disabled={!onClick}
    onClick={onClick}
    className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md text-xs ${
      onClick ? 'cursor-pointer hover:brightness-110 btn-transition text-left' : 'text-left'
    }`}
    style={{ color: danger ? 'var(--danger)' : warning ? 'var(--warning)' : 'var(--text-secondary)' }}
  >
    <span>{label}</span>
    <span className="font-semibold" style={{ color: danger ? 'var(--danger)' : warning ? 'var(--warning)' : 'var(--text-primary)' }}>
      {value}
    </span>
  </button>
);

export const DashboardModal: React.FC<DashboardModalProps> = ({
  catalogById,
  activeIds,
  brokenFolderCount,
  diagnostics,
  onClose,
  onOpenIssues,
  onOpenGraph,
  onOpenSort,
  onOpenConflicts,
  onOpenUpdates,
  onOpenStorage,
}) => {
  const { report, loading: loadingUpdates, error: updateError } = useReport(api.getModUpdates);
  // undefined while checking, null if the check failed.
  const [cycleCount, setCycleCount] = useState<number | null>();

  // Cycles live on the dependency graph endpoint; diagnostics never emits them.
  useEffect(() => {
    let cancelled = false;
    setCycleCount(undefined);
    api
      .dependencyGraph(activeIds)
      .then((data) => {
        if (cancelled) return;
        setCycleCount(data.cycles.length);
      })
      .catch(() => {
        if (!cancelled) setCycleCount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeIds, catalogById]);

  const summary = useMemo(
    () =>
      buildDashboardSummary({
        catalogById,
        activeIds,
        brokenFolderCount,
        diagnostics,
        updateReport: report,
        updateError,
        cycleCount,
      }),
    [catalogById, activeIds, brokenFolderCount, diagnostics, report, updateError, cycleCount]
  );

  const { health, updates, conflicts, storage } = summary;
  const launch = updates.sinceLastLaunch;
  const scan = updates.sincePreviousScan;

  return (
    <ModalShell
      title="Dashboard"
      subtitle={`${health.activeMods} of ${health.totalMods} mods active · ${formatBytes(health.activeBytes)} active storage`}
      maxWidth="max-w-4xl"
      onClose={onClose}
      footer={
        <button
          onClick={onClose}
          className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer btn-transition border"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          Close
        </button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <SectionCard title="Library health" icon={<Gauge className="w-3.5 h-3.5" />}>
          <StatRow label="Active mods" value={health.activeMods} />
          <StatRow label="Inactive mods" value={health.inactiveMods} />
          <StatRow label="Broken folders" value={health.brokenFolders}
            danger={health.brokenFolders > 0}
            onClick={diagnostics && health.brokenFolders > 0 ? () => onOpenIssues('broken') : undefined} />
          <StatRow label="Errors" value={diagnostics?.counts.errors ?? '—'}
            danger={(diagnostics?.counts.errors ?? 0) > 0}
            onClick={diagnostics ? () => onOpenIssues('errors') : undefined} />
          <StatRow label="Warnings" value={diagnostics?.counts.warnings ?? '—'}
            warning={(diagnostics?.counts.warnings ?? 0) > 0}
            onClick={diagnostics ? () => onOpenIssues('warnings') : undefined} />
        </SectionCard>

        <SectionCard title="Pending updates" icon={<HardDriveDownload className="w-3.5 h-3.5" />}>
          {loadingUpdates && (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Loading update history…</p>
          )}
          {!loadingUpdates && updates.error && (
            <p className="text-xs" style={{ color: 'var(--danger)' }}>{updates.error}</p>
          )}
          {!loadingUpdates && !updates.error && (
            <>
              {!updates.lastLaunchAt ? (
                <p className="text-xs text-[var(--text-secondary)]">No recorded launch to compare yet.</p>
              ) : (
                <>
                  <StatRow label="Updated since last launch" value={launch.updated}
                    onClick={launch.updated > 0 ? () => onOpenUpdates({ scope: 'sinceLaunch', filter: 'upstream_update' }) : undefined} />
                  <StatRow label="Installed since last launch" value={launch.installed}
                    onClick={launch.installed > 0 ? () => onOpenUpdates({ scope: 'sinceLaunch', filter: 'installed' }) : undefined} />
                  <StatRow label="Local edits since last launch" value={launch.localEdits}
                    warning={launch.localEdits > 0}
                    onClick={launch.localEdits > 0 ? () => onOpenUpdates({ scope: 'sinceLaunch', filter: 'local_edit' }) : undefined} />
                  <StatRow label="Removed since last launch" value={launch.removed}
                    danger={launch.removed > 0}
                    onClick={launch.removed > 0 ? () => onOpenUpdates({ scope: 'sinceLaunch', filter: 'removed' }) : undefined} />
                </>
              )}
              <StatRow label="Changes since previous scan" value={scan.total}
                onClick={() => onOpenUpdates({ scope: 'sinceScan' })} />
            </>
          )}
          <button
            onClick={() => onOpenUpdates(updates.lastLaunchAt ? undefined : { scope: 'sinceScan' })}
            className="mt-1 inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer btn-transition border"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <RefreshCw className="w-3 h-3" />
            Open update tracker
          </button>
        </SectionCard>

        <SectionCard title="Conflicts & issues" icon={<ShieldAlert className="w-3.5 h-3.5" />}>
          {summary.isClean && (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No issues in dependency and load order checks.</p>
          )}
          <StatRow label="Dependency cycles"
            value={conflicts.cycles ?? (cycleCount === undefined ? 'Checking…' : 'Unavailable')}
            danger={(conflicts.cycles ?? 0) > 0}
            onClick={cycleCount === null || (cycleCount ?? 0) > 0 ? onOpenGraph : undefined} />
          <StatRow label="Incompatibilities" value={diagnostics ? conflicts.incompatibilities : '—'}
            danger={conflicts.incompatibilities > 0}
            onClick={conflicts.incompatibilities > 0 ? () => onOpenIssues('incompatibility') : undefined} />
          <StatRow label="Load order problems" value={diagnostics ? conflicts.loadOrder : '—'}
            warning={conflicts.loadOrder > 0}
            onClick={conflicts.loadOrder > 0 ? () => onOpenIssues('load_order') : undefined} />
          <StatRow label="Active duplicate packages" value={diagnostics ? conflicts.duplicates : '—'}
            warning={conflicts.duplicates > 0}
            onClick={conflicts.duplicates > 0 ? () => onOpenIssues('duplicate') : undefined} />
          <StatRow label="Missing dependencies" value={diagnostics ? conflicts.missingDeps : '—'}
            danger={conflicts.missingDeps > 0}
            onClick={conflicts.missingDeps > 0 ? () => onOpenIssues('missing_dependency') : undefined} />
          <StatRow label="Inactive dependencies" value={diagnostics ? conflicts.inactiveDeps : '—'}
            warning={conflicts.inactiveDeps > 0}
            onClick={conflicts.inactiveDeps > 0 ? () => onOpenIssues('inactive_dependency') : undefined} />
          <StatRow label="Outdated versions" value={diagnostics ? conflicts.outdated : '—'}
            onClick={conflicts.outdated > 0 ? () => onOpenIssues('outdated_version') : undefined} />
          <StatRow label="Suggested upgrades" value={diagnostics ? conflicts.replacements : '—'}
            onClick={conflicts.replacements > 0 ? () => onOpenIssues('replacement') : undefined} />
          <button type="button" className="tool-button outlined self-start" onClick={onOpenConflicts}>
            Scan active mod files for conflicts
          </button>
          {conflicts.loadOrder > 0 && (
            <button type="button" onClick={onOpenSort}
              className="mt-1 inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer btn-transition border"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
              <ArrowUpDown className="w-3 h-3" />
              Preview automatic load order
            </button>
          )}
        </SectionCard>

        <SectionCard title="Storage" icon={<HardDrive className="w-3.5 h-3.5" />}>
          <StatRow label="Workshop content" value={formatBytes(storage.workshopBytes)} />
          <StatRow label="Local content" value={formatBytes(storage.localBytes)} />
          <StatRow label="Official content" value={formatBytes(storage.officialBytes)} />
          {storage.duplicateMods.length > 0 && (
            <details className="px-2 py-1 text-xs">
              <summary className="cursor-pointer" style={{ color: 'var(--warning)' }}>
                Library packages with duplicate copies ({storage.duplicateMods.length})
              </summary>
              <ul className="mt-1 max-h-36 overflow-y-auto">
                {storage.duplicateMods.map(mod => (
                  <li key={mod.id} title={mod.id}>{mod.name} · {mod.copies} copies</li>
                ))}
              </ul>
            </details>
          )}
          {storage.topActive.length > 0 && (
            <div className="flex flex-col gap-1 mt-1">
              <span className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Largest active mods
              </span>
              {storage.topActive.map((mod) => (
                <div key={mod.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate" style={{ color: 'var(--text-secondary)' }}>{mod.name}</span>
                  <span className="font-semibold shrink-0" style={{ color: 'var(--text-primary)' }}>
                    {formatBytes(mod.sizeBytes)}
                  </span>
                </div>
              ))}
            </div>
          )}
          <button
            onClick={onOpenStorage}
            className="mt-1 inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer btn-transition border"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <HardDrive className="w-3 h-3" />
            Analyze storage
          </button>
        </SectionCard>
      </div>
      <LocalMetrics />
    </ModalShell>
  );
};
