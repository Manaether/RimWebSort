import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Save, Search, Undo2 } from 'lucide-react';
import { api } from '../../api';
import type { ColonyTogetherHostSettingsResponse } from '../../types';

interface HostSettingsPanelProps {
  visible: boolean;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

interface HostFieldSpec {
  key: string;
  label: string;
  kind: 'boolean' | 'string' | 'number' | 'enum';
  options?: string[];
}

const HOST_GROUPS: Array<{ title: string; fields: HostFieldSpec[] }> = [
  {
    title: 'Server',
    fields: [
      { key: 'ServerName', label: 'Server Name', kind: 'string' },
      { key: 'Visibility', label: 'Visibility', kind: 'enum', options: ['Public', 'Private'] },
      { key: 'MaxPlayers', label: 'Max Players', kind: 'number' },
      { key: 'Port', label: 'Port', kind: 'number' },
      { key: 'UploadKiBPerSecond', label: 'Upload Cap (KiB/s)', kind: 'number' },
      { key: 'LanDiscovery', label: 'LAN Discovery', kind: 'boolean' },
      { key: 'RunInBackground', label: 'Run In Background', kind: 'boolean' },
      { key: 'Spectators', label: 'Allow Spectators', kind: 'boolean' },
      { key: 'Services', label: 'Services', kind: 'boolean' },
    ],
  },
  {
    title: 'Colonies & Gameplay',
    fields: [
      { key: 'Colonies', label: 'Colonies Mode', kind: 'enum', options: ['Shared', 'Separate', 'World'] },
      { key: 'ColonistsPerPlayer', label: 'Colonists Per Player', kind: 'number' },
      { key: 'UseScenarioPawnCount', label: 'Use Scenario Pawn Count', kind: 'boolean' },
      { key: 'RerollLimit', label: 'Reroll Limit', kind: 'number' },
      { key: 'OwnClocks', label: 'Own Clocks', kind: 'boolean' },
      { key: 'ClockArrivals', label: 'Clock Arrivals', kind: 'enum', options: ['Immediate', 'WaitOutside', 'Strict'] },
      { key: 'IndependentProgression', label: 'Independent Progression', kind: 'string' },
      { key: 'SeparateResearch', label: 'Separate Research', kind: 'boolean' },
      { key: 'EventsPerColony', label: 'Events Per Colony', kind: 'boolean' },
      { key: 'ColonyThreats', label: 'Colony Threats', kind: 'boolean' },
      { key: 'ColonyAreas', label: 'Colony Areas', kind: 'boolean' },
      { key: 'IndividualStorytellers', label: 'Individual Storytellers', kind: 'boolean' },
      { key: 'StorytellerChanges', label: 'Storyteller Changes', kind: 'string' },
      { key: 'IndividualIdeoligions', label: 'Individual Ideoligions', kind: 'boolean' },
      { key: 'IndividualScenarios', label: 'Individual Scenarios', kind: 'boolean' },
      { key: 'ColonyRelationships', label: 'Colony Relationships', kind: 'boolean' },
      { key: 'SharedQuests', label: 'Shared Quests', kind: 'boolean' },
      { key: 'QuestRewards', label: 'Quest Rewards', kind: 'enum', options: ['Once', 'AllColonies'] },
      { key: 'SharedItems', label: 'Shared Items', kind: 'boolean' },
      { key: 'War', label: 'PvP War', kind: 'boolean' },
      { key: 'WarArrivals', label: 'War Arrivals', kind: 'enum', options: ['Immediate', 'WaitOutside', 'Strict'] },
      { key: 'Vision', label: 'Vision Mode', kind: 'enum', options: ['Off', 'Rivals', 'Full', 'Rooms'] },
      { key: 'GravshipLeavesOthers', label: 'Gravship Leaves Others', kind: 'boolean' },
    ],
  },
  {
    title: 'Session & UI',
    fields: [
      { key: 'JoinAfterStart', label: 'Join After Start', kind: 'enum', options: ['Off', 'LeftOrNew', 'NewOnly'] },
      { key: 'JoinPlayedColonies', label: 'Join Played Colonies', kind: 'boolean' },
      { key: 'PauseOnDisconnect', label: 'Pause On Disconnect', kind: 'boolean' },
      { key: 'AutomaticPause', label: 'Automatic Pause', kind: 'enum', options: ['Never', 'MajorThreats', 'AnyThreat'] },
      { key: 'SpareOfflineColonies', label: 'Spare Offline Colonies', kind: 'boolean' },
      { key: 'SpareOfflineDefault', label: 'Spare Offline Default', kind: 'number' },
      { key: 'AllowColonyRestarts', label: 'Allow Colony Restarts', kind: 'boolean' },
      { key: 'PreparationBudget', label: 'Preparation Budget', kind: 'enum', options: ['Off', 'Combined', 'Separate', 'Improvements'] },
      { key: 'PrepTimerMinutes', label: 'Prep Timer (min)', kind: 'number' },
      { key: 'Cheats', label: 'Cheats', kind: 'enum', options: ['Off', 'Host', 'Admins', 'Everyone'] },
      { key: 'Cursors', label: 'Show Cursors', kind: 'boolean' },
      { key: 'Views', label: 'Show Views', kind: 'boolean' },
      { key: 'ColonistColors', label: 'Colonist Colors', kind: 'boolean' },
      { key: 'BuildingColors', label: 'Building Colors', kind: 'boolean' },
    ],
  },
];

export const HostSettingsPanel: React.FC<HostSettingsPanelProps> = ({ visible, onToast }) => {
  const [hostData, setHostData] = useState<ColonyTogetherHostSettingsResponse | null>(null);
  const [hostDraft, setHostDraft] = useState<Record<string, unknown>>({});
  const [hostLoading, setHostLoading] = useState(false);
  const [hostSaving, setHostSaving] = useState(false);
  const [search, setSearch] = useState('');

  const dirtyCount = Object.keys(hostDraft).length;
  const hostDirty = dirtyCount > 0;

  const loadHostSettings = useCallback(async (signal?: AbortSignal) => {
    setHostLoading(true);
    try {
      const res = await api.getHostSettings(signal);
      if (signal?.aborted) return;
      setHostData(res);
      setHostDraft({});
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

  const filteredGroups = useMemo(() => {
    if (!hostData?.settings) return [];
    const q = search.trim().toLowerCase();
    return HOST_GROUPS.map((group) => ({
      title: group.title,
      fields: group.fields.filter((f) => {
        if (!Object.hasOwn(hostData.settings!, f.key)) return false;
        if (!q) return true;
        return f.label.toLowerCase().includes(q) || f.key.toLowerCase().includes(q);
      }),
    })).filter((g) => g.fields.length > 0);
  }, [hostData, search]);

  if (!visible) return null;

  const setHostValue = (key: string, value: unknown) => {
    setHostDraft((prev) => {
      const original = hostData?.settings?.[key];
      if (Object.is(value, original)) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: value };
    });
  };

  const getHostValue = (key: string) => {
    if (Object.hasOwn(hostDraft, key)) return hostDraft[key];
    return hostData?.settings?.[key];
  };

  const handleSaveHostSettings = async () => {
    if (!hostDirty) return;
    setHostSaving(true);
    try {
      const res = await api.saveHostSettings(hostDraft);
      setHostData(res);
      setHostDraft({});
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
    <div className="space-y-3">
      {/* Compact toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search
            className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter host settings..."
            className="w-full pl-8 pr-2.5 py-1.5 rounded-md border outline-none text-xs"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
        </div>
        <button
          type="button"
          disabled={hostLoading}
          onClick={() => void loadHostSettings()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs border cursor-pointer disabled:opacity-50 btn-transition"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${hostLoading ? 'animate-spin' : ''}`} />
          Reload
        </button>
      </div>

      {/* Contextual unsaved bar */}
      {hostDirty && (
        <div
          className="rounded-md border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: 'var(--warning-bg)',
            borderColor: 'var(--warning)',
          }}
        >
          <span className="font-medium" style={{ color: 'var(--warning)' }}>
            {dirtyCount} unsaved change{dirtyCount === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={hostSaving}
              onClick={() => setHostDraft({})}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium border cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Undo2 className="w-3 h-3" />
              Discard
            </button>
            <button
              type="button"
              disabled={hostSaving}
              onClick={() => void handleSaveHostSettings()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer disabled:opacity-50 btn-transition"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Save className="w-3 h-3" />
              {hostSaving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      )}

      {hostLoading && !hostData && (
        <div className="text-xs py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
          Reading host-settings.json...
        </div>
      )}

      {hostData && !hostData.exists && (
        <div
          className="rounded-lg border p-6 text-center text-xs"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <code className="font-mono">ColonyTogetherPrivate/host-settings.json</code> was not found.
          Host a session once in RimWorld to generate it.
        </div>
      )}

      {hostData?.error && (
        <div
          className="rounded-md border p-3 text-xs"
          style={{
            backgroundColor: 'var(--danger-bg)',
            borderColor: 'var(--danger)',
            color: 'var(--danger)',
          }}
        >
          {hostData.error}
        </div>
      )}

      {hostData?.settings && filteredGroups.length === 0 && (
        <div className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          No host settings match "{search}".
        </div>
      )}

      {hostData?.settings && filteredGroups.length > 0 && (
        <div className="space-y-3">
          {filteredGroups.map((group) => (
            <section
              key={group.title}
              className="rounded-lg border p-3.5 space-y-2.5"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <h3
                className="text-[11px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--text-muted)' }}
              >
                {group.title}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {group.fields.map((field) => {
                  const val = getHostValue(field.key);
                  const isDirty = Object.hasOwn(hostDraft, field.key);

                  if (field.kind === 'boolean') {
                    const checked = Boolean(val);
                    return (
                      <div
                        key={field.key}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border text-xs"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: isDirty ? 'var(--accent)' : 'var(--border-subtle)',
                        }}
                      >
                        <span className="truncate">{field.label}</span>
                        <ToggleSwitch
                          checked={checked}
                          label={field.label}
                          onChange={(next) => setHostValue(field.key, next)}
                        />
                      </div>
                    );
                  }

                  if (field.kind === 'enum') {
                    const strVal = typeof val === 'string' ? val : String(val ?? '');
                    const baseOptions = field.options ?? [];
                    const options = strVal && !baseOptions.includes(strVal)
                      ? [strVal, ...baseOptions]
                      : baseOptions;
                    return (
                      <label key={field.key} className="space-y-1 block">
                        <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {field.label}
                        </span>
                        <select
                          value={strVal}
                          onChange={(e) => setHostValue(field.key, e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-md border outline-none text-xs cursor-pointer"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: isDirty ? 'var(--accent)' : 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {options.map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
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
                          className="w-full px-2.5 py-1.5 rounded-md border outline-none text-xs tabular-nums"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: isDirty ? 'var(--accent)' : 'var(--border-subtle)',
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
                        className="w-full px-2.5 py-1.5 rounded-md border outline-none text-xs"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: isDirty ? 'var(--accent)' : 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </label>
                  );
                })}
              </div>
            </section>
          ))}

          <p className="text-[11px] flex flex-wrap items-center justify-between gap-2 px-1" style={{ color: 'var(--text-muted)' }}>
            <span>
              Saving creates a backup and preserves complex fields (preparation points, blocked scenarios, expansions). Restart RimWorld to apply.
            </span>
            {hostData.path && (
              <span className="font-mono text-[10px] truncate max-w-full" title={hostData.path}>
                {hostData.path}
              </span>
            )}
          </p>
        </div>
      )}
    </div>
  );
};

export const ToggleSwitch: React.FC<{
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}> = ({ checked, label, disabled, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-40"
    style={{
      backgroundColor: checked ? 'var(--success)' : 'var(--bg-surface)',
      borderColor: checked ? 'var(--success)' : 'var(--border-strong)',
    }}
  >
    <span
      className="inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform"
      style={{
        transform: checked ? 'translateX(18px)' : 'translateX(2px)',
      }}
    />
  </button>
);
