import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  COLONY_TOGETHER_WORKSHOP_ID,
  HARMONY_PACKAGE_ID,
  MULTIPLAYER_PACKAGE_ID,
} from '#shared';
import { Copy, RefreshCw, Users } from 'lucide-react';
import { api } from '../../api';
import { useReport } from '../../hooks/useReport';
import { localMetrics } from '../../services/localMetrics';
import type { AppSettings } from '../../types';
import { PlayerSyncPanel, type PlayerSyncProps } from '../modals/PlayerSyncPanel';
import { ColonyTogetherAuditPanels, type AuditSubTab } from './ColonyTogetherAuditPanels';
import { CompatFixesPanel } from './CompatFixesPanel';
import { MultiplayerSettingsPanel } from './MultiplayerSettingsPanel';

export type MultiplayerTab =
  | 'compat'
  | 'mp_settings'
  | 'sync'
  | AuditSubTab;

interface MultiplayerWorkspaceProps extends PlayerSyncProps {
  initialTab?: MultiplayerTab;
  settings: AppSettings;
  onSettingsSaved: (next: AppSettings) => Promise<void>;
  onRefresh: () => Promise<void>;
  onInspect: (idLower: string) => void;
  onDisableMods: (ids: string[]) => void;
}

function formatTimestamp(mtimeMs: number): string {
  if (!mtimeMs) return 'n/a';
  return new Date(mtimeMs).toLocaleString();
}

export const MultiplayerWorkspace: React.FC<MultiplayerWorkspaceProps> = ({
  initialTab = 'compat',
  activeIds,
  catalogById,
  settings,
  onSettingsSaved,
  onRefresh,
  onInspect,
  onEnableMods,
  onDisableMods,
  onApplyOrder,
  onToast,
}) => {
  const [tab, setTab] = useState<MultiplayerTab>(initialTab);
  const [copyingWorkshop, setCopyingWorkshop] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAudit = useCallback(
    (signal: AbortSignal) => api.getColonyTogetherReport(activeIds, signal),
    [activeIds]
  );
  const { report, loading, error, reload: loadReport } = useReport(loadAudit);

  const activeSet = useMemo(
    () => new Set(activeIds.map((id) => id.toLowerCase())),
    [activeIds]
  );

  const multiplayerMod = useMemo(() => {
    if (catalogById[MULTIPLAYER_PACKAGE_ID]) return catalogById[MULTIPLAYER_PACKAGE_ID];
    return Object.values(catalogById).find(
      (mod) => mod.workshopId === COLONY_TOGETHER_WORKSHOP_ID
    );
  }, [catalogById]);

  const harmonyMod = catalogById[HARMONY_PACKAGE_ID];
  const mpActive = Boolean(multiplayerMod && activeSet.has(multiplayerMod.packageIdLower));
  const harmonyActive = activeSet.has(HARMONY_PACKAGE_ID);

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

  const fileTimestamps = useMemo(() => {
    if (!report) return [];
    const items: Array<{ label: string; mtimeMs: number }> = [];
    if (report.files.modScan.exists) items.push({ label: 'mod-scan', mtimeMs: report.files.modScan.mtimeMs });
    if (report.files.genericProblems.exists) items.push({ label: 'generic-problems', mtimeMs: report.files.genericProblems.mtimeMs });
    if (report.files.selfChangingSettings.exists) items.push({ label: 'self-changing-settings', mtimeMs: report.files.selfChangingSettings.mtimeMs });
    return items;
  }, [report]);

  const isAuditTab = tab === 'audit' || tab === 'problems' || tab === 'scan' || tab === 'settings';
  const assessmentsCount = report ? Object.keys(report.modAssessments).length : 0;

  const tabs: Array<[MultiplayerTab, string]> = [
    ['compat', 'Compat Fixes'],
    ['mp_settings', 'Settings'],
    ['sync', 'Player Sync'],
    ['audit', report?.available ? `Modpack Audit (${assessmentsCount})` : 'Modpack Audit'],
  ];
  if (report?.available) {
    tabs.push(
      ['problems', `Runtime Problems (${report.problems.length})`],
      ['scan', `Static Scan (${report.totals.modsWithScanFindings})`],
      ['settings', `Self-Changing Settings (${report.selfChangingSettings.length})`]
    );
  }

  return (
    <main className="flex-1 min-h-0 overflow-y-auto p-4">
      <div className="max-w-7xl mx-auto space-y-4 text-xs">
        <div
          className="rounded-lg border p-3.5 flex flex-wrap items-center justify-between gap-3"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <div>
                <h2 className="text-sm font-bold leading-tight">Multiplayer</h2>
                <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  ColonyTogether toggle, host settings, compat fixes, sync & diagnostics
                </div>
              </div>
            </div>

            <span style={{ color: 'var(--border-strong)' }}>|</span>

            <div className="flex items-center gap-1.5">
              <span className="font-semibold">RimWorld Multiplayer:</span>
              {multiplayerMod ? (
                <button
                  type="button"
                  aria-pressed={mpActive}
                  onClick={() =>
                    mpActive
                      ? onDisableMods([multiplayerMod.packageIdLower])
                      : onEnableMods([multiplayerMod.packageIdLower])
                  }
                  className="px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer btn-transition"
                  style={{
                    backgroundColor: mpActive ? 'var(--success-bg)' : 'var(--warning-bg)',
                    color: mpActive ? 'var(--success)' : 'var(--warning)',
                  }}
                >
                  {mpActive ? 'Active (Disable)' : 'Inactive (Enable)'}
                </button>
              ) : (
                <span className="px-1.5 py-0.5 rounded text-[11px] font-medium" style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}>
                  Not Installed
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="font-semibold">Harmony:</span>
              {harmonyActive ? (
                <span className="px-1.5 py-0.5 rounded text-[11px] font-medium" style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}>
                  Active
                </span>
              ) : harmonyMod ? (
                <button
                  type="button"
                  onClick={() => onEnableMods([HARMONY_PACKAGE_ID])}
                  className="px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer btn-transition"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                >
                  Enable
                </button>
              ) : (
                <span className="px-1.5 py-0.5 rounded text-[11px] font-medium" style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}>
                  Not Installed
                </span>
              )}
            </div>

            {report?.role && (
              <span className="px-1.5 py-0.5 rounded text-[11px] font-medium uppercase" style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info)' }}>
                Role: {report.role}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={copyingWorkshop || activeIds.length === 0}
              onClick={() => void handleCopyWorkshopIds()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium border cursor-pointer disabled:opacity-50 btn-transition"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            >
              <Copy className="w-3.5 h-3.5" />
              Copy Workshop IDs
            </button>
            <button
              type="button"
              onClick={loadReport}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] border cursor-pointer disabled:opacity-50 btn-transition"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)' }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Reload audit
            </button>
          </div>

          {fileTimestamps.length > 0 && (
            <div className="w-full flex flex-wrap items-center gap-3 text-[11px] pt-2 border-t" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
              {fileTimestamps.map((ft) => (
                <span key={ft.label}>
                  <span className="font-mono">{ft.label}:</span> {formatTimestamp(ft.mtimeMs)}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap border-b gap-1" style={{ borderColor: 'var(--border-subtle)' }}>
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (id === 'sync' && tab !== 'sync') localMetrics.record('playerSync');
                setTab(id);
              }}
              aria-pressed={tab === id}
              className="px-3 py-2 text-xs font-medium border-b-2 cursor-pointer btn-transition"
              style={{
                borderColor: tab === id ? 'var(--accent)' : 'transparent',
                color: tab === id ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <CompatFixesPanel
          visible={tab === 'compat'}
          activeIds={activeIds}
          catalogById={catalogById}
          repo={settings.mpCompatRepo}
          branch={settings.mpCompatBranch}
          onEnableMods={onEnableMods}
          onDisableMods={onDisableMods}
          onInspect={onInspect}
          onRefresh={onRefresh}
          onToast={onToast}
        />

        <MultiplayerSettingsPanel
          visible={tab === 'mp_settings'}
          settings={settings}
          activeSet={activeSet}
          multiplayerMod={multiplayerMod}
          harmonyMod={harmonyMod}
          onEnableMods={onEnableMods}
          onDisableMods={onDisableMods}
          onSettingsSaved={onSettingsSaved}
          onToast={onToast}
        />

        <PlayerSyncPanel
          visible={tab === 'sync'}
          activeIds={activeIds}
          catalogById={catalogById}
          onEnableMods={onEnableMods}
          onApplyOrder={onApplyOrder}
          onToast={onToast}
        />

        {isAuditTab && loading && !report && (
          <div className="p-8 text-center" style={{ color: 'var(--text-secondary)' }}>
            Analyzing ColonyTogether diagnostic files...
          </div>
        )}

        {isAuditTab && error && (
          <div className="rounded-md border p-3" style={{ backgroundColor: 'var(--danger-bg)', borderColor: 'var(--danger)', color: 'var(--danger)' }}>
            Failed to load ColonyTogether report: {error}
          </div>
        )}

        {isAuditTab && report && !report.available && (
          <div className="rounded-lg border p-6 text-center space-y-2" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
            <div className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
              No ColonyTogether Diagnostic Files Found
            </div>
            <p className="max-w-xl mx-auto">
              Diagnostic files appear in <code className="font-mono">ColonyTogetherPrivate/</code> and{' '}
              <code className="font-mono">NetworkEvidence/</code> after launching RimWorld with{' '}
              <strong>RimWorld Multiplayer ({COLONY_TOGETHER_WORKSHOP_ID})</strong>.
            </p>
            {report.dataRoot && (
              <div className="text-[11px] font-mono break-all" style={{ color: 'var(--text-muted)' }}>
                Checked under: {report.dataRoot}
              </div>
            )}
          </div>
        )}

        {isAuditTab && report?.available && (
          <ColonyTogetherAuditPanels
            tab={tab}
            report={report}
            activeSet={activeSet}
            catalogById={catalogById}
            onInspect={onInspect}
            onEnableMods={onEnableMods}
            onDisableMods={onDisableMods}
          />
        )}
      </div>
    </main>
  );
};
