import React, { useCallback, useEffect, useState } from 'react';
import {
  COLONY_TOGETHER_WORKSHOP_ID,
  DEFAULT_MPCOMPAT_BRANCH,
  DEFAULT_MPCOMPAT_REPO,
  HARMONY_PACKAGE_ID,
  parseGitHubRepoSlug,
} from '#shared';
import { RefreshCw, RotateCcw, Save } from 'lucide-react';
import { api } from '../../api';
import type { AppSettings, ColonyTogetherHostSettingsResponse, ModRecord } from '../../types';

interface MultiplayerSettingsPanelProps {
  visible: boolean;
  settings: AppSettings;
  activeSet: Set<string>;
  multiplayerMod?: ModRecord;
  harmonyMod?: ModRecord;
  onEnableMods: (ids: string[]) => void;
  onDisableMods: (ids: string[]) => void;
  onSettingsSaved: (next: AppSettings) => Promise<void>;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

interface HostFieldSpec {
  key: string;
  label: string;
  kind: 'boolean' | 'string' | 'number';
}

const HOST_GROUPS: Array<{ title: string; fields: HostFieldSpec[] }> = [
  {
    title: 'Server',
    fields: [
      { key: 'ServerName', label: 'Server Name', kind: 'string' },
      { key: 'Visibility', label: 'Visibility', kind: 'string' },
      { key: 'MaxPlayers', label: 'Max Players', kind: 'number' },
      { key: 'Port', label: 'Port', kind: 'number' },
      { key: 'UploadKiBPerSecond', label: 'Upload Cap (KiB/s)', kind: 'number' },
      { key: 'LanDiscovery', label: 'LAN Discovery', kind: 'boolean' },
      { key: 'RunInBackground', label: 'Run In Background', kind: 'boolean' },
      { key: 'Spectators', label: 'Allow Spectators', kind: 'boolean' },
    ],
  },
  {
    title: 'Colonies & Gameplay',
    fields: [
      { key: 'Colonies', label: 'Colonies Mode', kind: 'string' },
      { key: 'OwnClocks', label: 'Own Clocks', kind: 'boolean' },
      { key: 'ClockArrivals', label: 'Clock Arrivals', kind: 'string' },
      { key: 'IndependentProgression', label: 'Independent Progression', kind: 'string' },
      { key: 'SeparateResearch', label: 'Separate Research', kind: 'boolean' },
      { key: 'EventsPerColony', label: 'Events Per Colony', kind: 'boolean' },
      { key: 'ColonyThreats', label: 'Colony Threats', kind: 'boolean' },
      { key: 'ColonyAreas', label: 'Colony Areas', kind: 'boolean' },
      { key: 'IndividualStorytellers', label: 'Individual Storytellers', kind: 'boolean' },
      { key: 'IndividualIdeoligions', label: 'Individual Ideoligions', kind: 'boolean' },
      { key: 'IndividualScenarios', label: 'Individual Scenarios', kind: 'boolean' },
      { key: 'ColonyRelationships', label: 'Colony Relationships', kind: 'boolean' },
      { key: 'SharedQuests', label: 'Shared Quests', kind: 'boolean' },
      { key: 'QuestRewards', label: 'Quest Rewards', kind: 'string' },
      { key: 'SharedItems', label: 'Shared Items', kind: 'boolean' },
      { key: 'War', label: 'PvP War', kind: 'boolean' },
      { key: 'Vision', label: 'Vision Mode', kind: 'string' },
    ],
  },
  {
    title: 'Session & UI',
    fields: [
      { key: 'PauseOnDisconnect', label: 'Pause On Disconnect', kind: 'boolean' },
      { key: 'AutomaticPause', label: 'Automatic Pause', kind: 'string' },
      { key: 'SpareOfflineColonies', label: 'Spare Offline Colonies', kind: 'boolean' },
      { key: 'AllowColonyRestarts', label: 'Allow Colony Restarts', kind: 'boolean' },
      { key: 'Cheats', label: 'Cheats', kind: 'string' },
      { key: 'Cursors', label: 'Show Cursors', kind: 'boolean' },
      { key: 'Views', label: 'Show Views', kind: 'boolean' },
      { key: 'ColonistColors', label: 'Colonist Colors', kind: 'boolean' },
      { key: 'BuildingColors', label: 'Building Colors', kind: 'boolean' },
    ],
  },
];

export const MultiplayerSettingsPanel: React.FC<MultiplayerSettingsPanelProps> = ({
  visible,
  settings,
  activeSet,
  multiplayerMod,
  harmonyMod,
  onEnableMods,
  onDisableMods,
  onSettingsSaved,
  onToast,
}) => {
  const [repoInput, setRepoInput] = useState(settings.mpCompatRepo || DEFAULT_MPCOMPAT_REPO);
  const [branchInput, setBranchInput] = useState(settings.mpCompatBranch || DEFAULT_MPCOMPAT_BRANCH);
  const [savingRepo, setSavingRepo] = useState(false);

  const [hostData, setHostData] = useState<ColonyTogetherHostSettingsResponse | null>(null);
  const [hostDraft, setHostDraft] = useState<Record<string, unknown>>({});
  const [hostLoading, setHostLoading] = useState(false);
  const [hostSaving, setHostSaving] = useState(false);
  const [hostDirty, setHostDirty] = useState(false);

  useEffect(() => {
    setRepoInput(settings.mpCompatRepo || DEFAULT_MPCOMPAT_REPO);
    setBranchInput(settings.mpCompatBranch || DEFAULT_MPCOMPAT_BRANCH);
  }, [settings.mpCompatRepo, settings.mpCompatBranch]);

  const loadHostSettings = useCallback(async (signal?: AbortSignal) => {
    setHostLoading(true);
    try {
      const res = await api.getHostSettings(signal);
      if (signal?.aborted) return;
      setHostData(res);
      setHostDraft({});
      setHostDirty(false);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      onToast('error', `Failed to load host-settings.json: ${(err as Error).message}`);
    } finally {
      if (!signal?.aborted) setHostLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (!visible || hostData) return;
    const controller = new AbortController();
    void loadHostSettings(controller.signal);
    return () => controller.abort();
  }, [visible, hostData, loadHostSettings]);

  if (!visible) return null;

  const mpActive = Boolean(multiplayerMod && activeSet.has(multiplayerMod.packageIdLower));
  const harmonyActive = activeSet.has(HARMONY_PACKAGE_ID);

  const handleSaveRepo = async () => {
    const parsed = parseGitHubRepoSlug(repoInput);
    if (!parsed) {
      onToast('error', 'Enter a valid GitHub repo (owner/repo or https://github.com/owner/repo).');
      return;
    }
    const cleanBranch = branchInput.trim() || DEFAULT_MPCOMPAT_BRANCH;
    setSavingRepo(true);
    try {
      const saved = await api.saveSettings({
        ...settings,
        mpCompatRepo: parsed.slug,
        mpCompatBranch: cleanBranch,
      });
      await onSettingsSaved(saved);
      onToast('success', `Saved compat repo: ${parsed.slug}@${cleanBranch}`);
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingRepo(false);
    }
  };

  const setHostValue = (key: string, value: unknown) => {
    setHostDraft((prev) => ({ ...prev, [key]: value }));
    setHostDirty(true);
  };

  const getHostValue = (key: string) => {
    if (Object.hasOwn(hostDraft, key)) return hostDraft[key];
    return hostData?.settings?.[key];
  };

  const handleSaveHostSettings = async () => {
    if (!hostDirty || Object.keys(hostDraft).length === 0) return;
    setHostSaving(true);
    try {
      const res = await api.saveHostSettings(hostDraft);
      setHostData(res);
      setHostDraft({});
      setHostDirty(false);
      onToast(
        'success',
        res.backupFilename
          ? `Saved host-settings.json (backup: ${res.backupFilename}).`
          : 'Saved host-settings.json.'
      );
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setHostSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <section
        className="rounded-lg border p-3.5 space-y-2.5"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        <h3 className="text-xs font-semibold">Core Multiplayer Mods</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <ModToggleCard
            title={`RimWorld Multiplayer (${COLONY_TOGETHER_WORKSHOP_ID})`}
            subtitle={multiplayerMod ? multiplayerMod.packageId : 'Not installed'}
            installed={Boolean(multiplayerMod)}
            active={mpActive}
            onToggle={() => {
              if (!multiplayerMod) return;
              if (mpActive) onDisableMods([multiplayerMod.packageIdLower]);
              else onEnableMods([multiplayerMod.packageIdLower]);
            }}
          />
          <ModToggleCard
            title={`Harmony (${HARMONY_PACKAGE_ID})`}
            subtitle={harmonyMod ? harmonyMod.name : 'Not installed'}
            installed={Boolean(harmonyMod)}
            active={harmonyActive}
            onToggle={() => {
              if (!harmonyMod) return;
              if (harmonyActive) onDisableMods([HARMONY_PACKAGE_ID]);
              else onEnableMods([HARMONY_PACKAGE_ID]);
            }}
          />
        </div>
        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Toggles update your current draft load order. Click Save in the top bar to write ModsConfig.xml.
        </p>
      </section>

      <section
        className="rounded-lg border p-3.5 space-y-3"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold">Compat Fixes Repository</h3>
          <button
            type="button"
            onClick={() => {
              setRepoInput(DEFAULT_MPCOMPAT_REPO);
              setBranchInput(DEFAULT_MPCOMPAT_BRANCH);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
          >
            <RotateCcw className="w-3 h-3" />
            Reset to default
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <label className="space-y-1 md:col-span-2 block">
            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              GitHub Repository (owner/repo or URL)
            </span>
            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder={DEFAULT_MPCOMPAT_REPO}
              className="w-full px-2.5 py-1.5 rounded border outline-none font-mono text-xs"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>
          <label className="space-y-1 block">
            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Branch
            </span>
            <input
              type="text"
              value={branchInput}
              onChange={(e) => setBranchInput(e.target.value)}
              placeholder={DEFAULT_MPCOMPAT_BRANCH}
              className="w-full px-2.5 py-1.5 rounded border outline-none font-mono text-xs"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={savingRepo}
            onClick={() => void handleSaveRepo()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 btn-transition"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            <Save className="w-3.5 h-3.5" />
            Save Repository
          </button>
        </div>
      </section>

      <section
        className="rounded-lg border p-3.5 space-y-3"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold">ColonyTogether Host Settings</h3>
            {hostData?.path && (
              <div className="text-[10px] font-mono break-all" style={{ color: 'var(--text-muted)' }}>
                {hostData.path}
              </div>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={hostLoading}
              onClick={() => void loadHostSettings()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs border cursor-pointer disabled:opacity-50"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${hostLoading ? 'animate-spin' : ''}`} />
              Reload
            </button>
            <button
              type="button"
              disabled={hostSaving || !hostDirty || !hostData?.settings}
              onClick={() => void handleSaveHostSettings()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 btn-transition"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Save className="w-3.5 h-3.5" />
              Save Host Settings
            </button>
          </div>
        </div>

        {hostLoading && !hostData && (
          <div className="text-xs py-4 text-center" style={{ color: 'var(--text-secondary)' }}>
            Reading host-settings.json...
          </div>
        )}

        {hostData && !hostData.exists && (
          <div
            className="rounded-md border p-4 text-center text-xs"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <code>ColonyTogetherPrivate/host-settings.json</code> was not found. Host a session once in RimWorld to generate it.
          </div>
        )}

        {hostData?.error && (
          <div
            className="rounded-md border p-3 text-xs"
            style={{ backgroundColor: 'var(--danger-bg)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
          >
            {hostData.error}
          </div>
        )}

        {hostData?.settings && (
          <div className="space-y-4">
            {HOST_GROUPS.map((group) => {
              const present = group.fields.filter((f) => Object.hasOwn(hostData.settings!, f.key));
              if (present.length === 0) return null;
              return (
                <div key={group.title} className="space-y-2">
                  <div
                    className="text-[11px] font-semibold uppercase tracking-wide pb-1 border-b"
                    style={{ color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }}
                  >
                    {group.title}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {present.map((field) => {
                      const val = getHostValue(field.key);
                      if (field.kind === 'boolean') {
                        return (
                          <label
                            key={field.key}
                            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded border cursor-pointer text-xs"
                            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                          >
                            <span>{field.label}</span>
                            <input
                              type="checkbox"
                              checked={Boolean(val)}
                              onChange={(e) => setHostValue(field.key, e.target.checked)}
                            />
                          </label>
                        );
                      }
                      if (field.kind === 'number') {
                        return (
                          <label key={field.key} className="space-y-1 block">
                            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                              {field.label}
                            </span>
                            <input
                              type="number"
                              value={typeof val === 'number' ? val : Number(val ?? 0)}
                              onChange={(e) => setHostValue(field.key, Number(e.target.value))}
                              className="w-full px-2.5 py-1.5 rounded border outline-none text-xs tabular-nums"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            />
                          </label>
                        );
                      }
                      return (
                        <label key={field.key} className="space-y-1 block">
                          <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {field.label}
                          </span>
                          <input
                            type="text"
                            value={typeof val === 'string' ? val : String(val ?? '')}
                            onChange={(e) => setHostValue(field.key, e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded border outline-none text-xs"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Saving creates a timestamped backup in RimWebSort’s backups folder and preserves all other fields (such as preparation points and expansions). Restart RimWorld to apply changes.
            </p>
          </div>
        )}
      </section>
    </div>
  );
};

const ModToggleCard: React.FC<{
  title: string;
  subtitle: string;
  installed: boolean;
  active: boolean;
  onToggle: () => void;
}> = ({ title, subtitle, installed, active, onToggle }) => (
  <div
    className="rounded-md border p-2.5 flex items-center justify-between gap-2"
    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
  >
    <div className="min-w-0">
      <div className="text-xs font-medium truncate">{title}</div>
      <div className="text-[10px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
        {subtitle}
      </div>
    </div>
    {installed ? (
      <button
        type="button"
        aria-pressed={active}
        onClick={onToggle}
        className="px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer shrink-0 btn-transition"
        style={{
          backgroundColor: active ? 'var(--success-bg)' : 'var(--accent)',
          color: active ? 'var(--success)' : 'var(--accent-fg)',
        }}
      >
        {active ? 'Active' : 'Enable'}
      </button>
    ) : (
      <span
        className="px-2 py-0.5 rounded text-[10px] font-medium shrink-0"
        style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
      >
        Not installed
      </span>
    )}
  </div>
);
