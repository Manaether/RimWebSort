import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  COLONY_TOGETHER_WORKSHOP_ID,
  HARMONY_PACKAGE_ID,
  MULTIPLAYER_PACKAGE_ID,
} from '#shared';
import { RefreshCw, Server, Users } from 'lucide-react';
import { api } from '../../api';
import { useReport } from '../../hooks/useReport';
import { localMetrics } from '../../services/localMetrics';
import type { AppSettings, ModRecord } from '../../types';
import { PlayerSyncPanel, type PlayerSyncProps } from '../modals/PlayerSyncPanel';
import { ColonyTogetherAuditPanels, type AuditSubTab } from './ColonyTogetherAuditPanels';
import { CompatFixesPanel } from './CompatFixesPanel';
import { HostSettingsPanel } from './HostSettingsPanel';

export type MultiplayerTab =
  | 'compat'
  | 'host_settings'
  | 'sync'
  | 'diagnostics'
  | AuditSubTab;

type SectionId = 'compat' | 'host_settings' | 'sync' | 'diagnostics';

interface MultiplayerWorkspaceProps extends PlayerSyncProps {
  mods: ModRecord[];
  initialTab?: MultiplayerTab;
  settings: AppSettings;
  onSettingsSaved: (next: AppSettings) => void;
  onRefresh: () => Promise<void>;
  onInspect: (idLower: string) => void;
  onDisableMods: (ids: string[]) => void;
}

function isAuditSubTab(t: MultiplayerTab): t is AuditSubTab {
  return t === 'audit' || t === 'problems' || t === 'scan' || t === 'settings';
}

function formatTimestamp(mtimeMs: number): string {
  if (!mtimeMs) return 'n/a';
  return new Date(mtimeMs).toLocaleString();
}

export const MultiplayerWorkspace: React.FC<MultiplayerWorkspaceProps> = ({
  initialTab = 'compat',
  activeIds,
  mods,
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
  const [section, setSection] = useState<SectionId>(() =>
    isAuditSubTab(initialTab) || initialTab === 'diagnostics' ? 'diagnostics' : initialTab
  );
  const [auditTab, setAuditTab] = useState<AuditSubTab>(() =>
    isAuditSubTab(initialTab) ? initialTab : 'audit'
  );
  const [copyingWorkshop, setCopyingWorkshop] = useState(false);
  const [launchingServer, setLaunchingServer] = useState(false);
  const serverLaunchPending = useRef(false);

  useEffect(() => {
    if (isAuditSubTab(initialTab)) {
      setSection('diagnostics');
      setAuditTab(initialTab);
    } else if (initialTab === 'diagnostics') {
      setSection('diagnostics');
    } else {
      setSection(initialTab);
    }
  }, [initialTab]);

  const loadAudit = useCallback(
    (signal: AbortSignal) => api.getColonyTogetherReport(activeIds, signal),
    [activeIds]
  );
  const { report, loading, error, reload: loadReport } = useReport(loadAudit, 'Running multiplayer diagnostics…');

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

  const handleLaunchServer = async () => {
    if (serverLaunchPending.current) return;
    serverLaunchPending.current = true;
    setLaunchingServer(true);
    try {
      const { ok } = await api.launchDedicatedServer();
      if (!ok) throw new Error('Could not open the dedicated server launcher');
      onToast('info', 'Dedicated server launcher opened');
    } catch (error) {
      onToast('error', error instanceof Error ? error.message : 'Could not open the dedicated server launcher');
    } finally {
      serverLaunchPending.current = false;
      setLaunchingServer(false);
    }
  };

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

  const diagAlertCount = report?.available
    ? report.totals.activeHighRiskMods + report.problems.length
    : 0;
  const assessmentsCount = report ? Object.keys(report.modAssessments).length : 0;

  const sections: Array<[SectionId, string, number?]> = [
    ['compat', 'Compat Fixes'],
    ['host_settings', 'Host Settings'],
    ['sync', 'Player Sync'],
    ['diagnostics', 'Diagnostics', diagAlertCount > 0 ? diagAlertCount : undefined],
  ];

  const diagSubTabs: Array<[AuditSubTab, string]> = [
    ['audit', report?.available ? `Modpack Audit (${assessmentsCount})` : 'Modpack Audit'],
  ];
  if (report?.available) {
    diagSubTabs.push(
      ['problems', `Runtime Problems (${report.problems.length})`],
      ['scan', `Static Scan (${report.totals.modsWithScanFindings})`],
      ['settings', `Mod Settings Drift (${report.selfChangingSettings.length})`]
    );
  }

  return (
    <main className="flex-1 min-h-0 overflow-y-auto p-4">
      <div className="max-w-7xl mx-auto space-y-3 text-xs">
        {/* Single-row workspace header: title, core toggles, and 4 focused sections */}
        <header
          className="rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2.5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <Users className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <h2 className="text-sm font-bold leading-none">Multiplayer</h2>
            </div>

            <span className="h-4 w-px" style={{ backgroundColor: 'var(--border-strong)' }} />

            <CorePillToggle
              label="Multiplayer"
              installed={Boolean(multiplayerMod)}
              active={mpActive}
              onToggle={() => {
                if (!multiplayerMod) return;
                if (mpActive) onDisableMods([multiplayerMod.packageIdLower]);
                else onEnableMods([multiplayerMod.packageIdLower]);
              }}
            />

            <CorePillToggle
              label="Harmony"
              installed={Boolean(harmonyMod)}
              active={harmonyActive}
              onToggle={() => {
                if (!harmonyMod) return;
                if (harmonyActive) onDisableMods([HARMONY_PACKAGE_ID]);
                else onEnableMods([HARMONY_PACKAGE_ID]);
              }}
            />

            <button
              type="button"
              onClick={handleLaunchServer}
              disabled={launchingServer}
              aria-busy={launchingServer}
              title="Open the ColonyTogether dedicated server launcher"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer disabled:cursor-wait disabled:opacity-50 btn-transition whitespace-nowrap"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Server className="w-3 h-3" aria-hidden="true" />
              {launchingServer ? 'Opening launcher…' : 'Launch server'}
            </button>
          </div>

          <nav className="flex flex-wrap items-center gap-1" aria-label="Multiplayer sections">
            {sections.map(([id, label, badge]) => {
              const active = section === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (id === 'sync' && section !== 'sync') localMetrics.record('playerSync');
                    setSection(id);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer btn-transition whitespace-nowrap"
                  style={{
                    backgroundColor: active ? 'var(--bg-selected)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    border: `1px solid ${active ? 'var(--accent)' : 'transparent'}`,
                  }}
                >
                  <span>{label}</span>
                  {badge !== undefined && (
                    <span
                      className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums leading-none"
                      style={{
                        backgroundColor: 'var(--danger-bg)',
                        color: 'var(--danger)',
                      }}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </header>

        <CompatFixesPanel
          mods={mods}
          visible={section === 'compat'}
          activeIds={activeIds}
          catalogById={catalogById}
          settings={settings}
          onSettingsSaved={onSettingsSaved}
          onEnableMods={onEnableMods}
          onDisableMods={onDisableMods}
          onInspect={onInspect}
          onRefresh={onRefresh}
          onToast={onToast}
        />

        <HostSettingsPanel
          visible={section === 'host_settings'}
          onToast={onToast}
        />

        <PlayerSyncPanel
          visible={section === 'sync'}
          activeIds={activeIds}
          catalogById={catalogById}
          onEnableMods={onEnableMods}
          onApplyOrder={onApplyOrder}
          onToast={onToast}
          onCopyWorkshopIds={() => void handleCopyWorkshopIds()}
          copyingWorkshop={copyingWorkshop}
        />

        {section === 'diagnostics' && (
          <div className="space-y-3">
            {/* Diagnostics sub-bar with reload, role, and file timestamps */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-1" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex flex-wrap items-center gap-1">
                {diagSubTabs.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={auditTab === id}
                    onClick={() => setAuditTab(id)}
                    className="px-2.5 py-1.5 text-xs font-medium border-b-2 -mb-[5px] cursor-pointer btn-transition"
                    style={{
                      borderColor: auditTab === id ? 'var(--accent)' : 'transparent',
                      color: auditTab === id ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {report?.role && (
                  <span
                    className="px-1.5 py-0.5 rounded font-medium uppercase text-[10px]"
                    style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info)' }}
                  >
                    Role: {report.role}
                  </span>
                )}
                <button
                  type="button"
                  onClick={loadReport}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] border cursor-pointer disabled:opacity-50 btn-transition"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                  Reload audit
                </button>
              </div>
            </div>

            {fileTimestamps.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {fileTimestamps.map((ft) => (
                  <span key={ft.label}>
                    <span className="font-mono">{ft.label}:</span> {formatTimestamp(ft.mtimeMs)}
                  </span>
                ))}
              </div>
            )}

            {loading && !report && (
              <div className="p-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                Analyzing ColonyTogether diagnostic files...
              </div>
            )}

            {error && (
              <div className="rounded-md border p-3" style={{ backgroundColor: 'var(--danger-bg)', borderColor: 'var(--danger)', color: 'var(--danger)' }}>
                Failed to load ColonyTogether report: {error}
              </div>
            )}

            {report && !report.available && (
              <div className="rounded-lg border p-6 text-center space-y-2" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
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

            {report?.available && (
              <ColonyTogetherAuditPanels
                tab={auditTab}
                report={report}
                activeSet={activeSet}
                catalogById={catalogById}
                onInspect={onInspect}
                onEnableMods={onEnableMods}
                onDisableMods={onDisableMods}
              />
            )}
          </div>
        )}
      </div>
    </main>
  );
};

const CorePillToggle: React.FC<{
  label: string;
  installed: boolean;
  active: boolean;
  onToggle: () => void;
}> = ({ label, installed, active, onToggle }) => {
  if (!installed) {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium"
        style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
      >
        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--danger)' }} />
        {label}: Missing
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onToggle}
      title={active ? `Disable ${label} in draft` : `Enable ${label} in draft`}
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border cursor-pointer btn-transition"
      style={{
        backgroundColor: active ? 'var(--success-bg)' : 'var(--bg-elevated)',
        borderColor: active ? 'var(--success)' : 'var(--border-strong)',
        color: active ? 'var(--success)' : 'var(--text-secondary)',
      }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: active ? 'var(--success)' : 'var(--text-muted)' }}
      />
      <span>{label}</span>
    </button>
  );
};
