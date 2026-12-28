import { usePendingAction } from '../../hooks/usePendingAction';
import { LAUNCH_MODES, STEAM_APP_ID, type LaunchMode } from '#shared';
import React, { useState } from 'react';
import { FolderOpen, Save } from 'lucide-react';
import { api } from '../../api';
import type { AppSettings } from '../../types';
import { SecurityPanel } from './SecurityPanel';
import { ModalShell } from './ModalShell';

const launchLabels: Record<LaunchMode, string> = { steam: 'Steam Protocol', exe: 'RimWorldWin64.exe' };

interface SettingsModalProps {
  settings: AppSettings;
  gitCheckout: boolean;
  onSaved: (next: AppSettings) => Promise<void>;
  onOpenAppUpdate?: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ settings, gitCheckout, onSaved, onOpenAppUpdate, onClose }) => {
  const [form, setForm] = useState<AppSettings>(settings);
  const { busy, error, run, isPending } = usePendingAction();

  const requestClose = () => {
    if (!isPending()) onClose();
  };

  const handleSave = () => run('Could not save settings and rescan.', async () => {
    const saved = await api.saveSettings(form);
    await onSaved(saved);
    onClose();
  });

  return (
    <ModalShell
      title="Settings & Paths"
      subtitle="Auto-detected RimWorld, Steam Workshop, and RimSort paths."
      maxWidth="max-w-2xl"
      onClose={requestClose}
      footer={
        <>
          <button
            disabled={busy}
            onClick={requestClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Cancel
          </button>
          <button
            disabled={busy}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            <Save className="w-3.5 h-3.5" />
            Save & Rescan
          </button>
        </>
      }
    >
      {error && <p role="alert" className="mb-3 text-xs text-[var(--danger)]">{error}</p>}
      <fieldset disabled={busy} className="space-y-3 text-xs">
        <SecurityPanel />
        <Field
          label="RimWorld Install Path"
          value={form.rimWorldPath}
          onChange={(v) => setForm({ ...form, rimWorldPath: v })}
        />
        <Field
          label={`Steam Workshop Content (${STEAM_APP_ID})`}
          value={form.workshopPath}
          onChange={(v) => setForm({ ...form, workshopPath: v })}
        />
        <Field
          label="Local Mods Folder"
          value={form.localModsPath}
          onChange={(v) => setForm({ ...form, localModsPath: v })}
        />
        <Field
          label="ModsConfig.xml Path"
          value={form.configPath}
          onChange={(v) => setForm({ ...form, configPath: v })}
        />
        <Field
          label="Saves Folder (.rws)"
          value={form.savesPath}
          onChange={(v) => setForm({ ...form, savesPath: v })}
        />
        <Field
          label="Game Log Path (file or Logs folder)"
          value={form.playerLogPath}
          onChange={(v) => setForm({ ...form, playerLogPath: v })}
        />
        <Field
          label="RimSort Data Folder (Read-Only Interop)"
          value={form.rimSortDataPath}
          onChange={(v) => setForm({ ...form, rimSortDataPath: v })}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={form.useRimSortDbs}
              onChange={(e) => setForm({ ...form, useRimSortDbs: e.target.checked })}
            />
            <span>Use RimSort Community/Steam/NVW DBs</span>
          </label>

          <div className="flex items-center gap-2">
            <span style={{ color: 'var(--text-secondary)' }}>Launch via:</span>
            <select
              value={form.launchMode}
              onChange={(e) => setForm({ ...form, launchMode: e.target.value as LaunchMode })}
              className="px-2 py-1 rounded border"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              {LAUNCH_MODES.map(mode => <option key={mode} value={mode}>{launchLabels[mode]}</option>)}
            </select>
          </div>
        </div>

        <Field
          label="Launch Arguments (e.g. -quicktest -logfile ...)"
          value={form.launchArgs}
          onChange={(v) => setForm({ ...form, launchArgs: v })}
        />

        <div className="rounded-md border border-[var(--border-subtle)] p-3 space-y-1.5">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={!!form.autoRefreshLibrary}
              onChange={event => setForm({ ...form, autoRefreshLibrary: event.target.checked })} />
            Rescan automatically when mod files change
          </label>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            Wait for disk activity to settle, then refresh installed mods while keeping your draft load order.
          </p>
        </div>

        <div className="rounded-md border border-[var(--border-subtle)] p-3 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox" disabled={!gitCheckout} checked={gitCheckout && !!form.autoUpdateApp}
                onChange={event => setForm({ ...form, autoUpdateApp: event.target.checked })} />
              Update RimWebSort on startup
            </label>
            {onOpenAppUpdate && (
              <button
                type="button"
                onClick={onOpenAppUpdate}
                className="px-2.5 py-1 rounded text-[11px] font-medium border cursor-pointer"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)' }}
              >
                Check for updates…
              </button>
            )}
          </div>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            {gitCheckout
              ? 'The Windows launcher installs the latest commit from GitHub main before starting. Local changes pause updates. Your mods and saves are separate.'
              : 'Automatic updates require a Git clone of Manaether/RimWebSort. ZIP installations use manual updates.'}
          </p>
        </div>

        <div className="pt-2 flex flex-wrap gap-2">
          <span className="w-full font-semibold" style={{ color: 'var(--text-muted)' }}>
            Quick Open Folders
          </span>
          {(
            [
              ['config', 'Config/'],
              ['saves', 'Saves/'],
              ['localMods', 'Local Mods/'],
              ['workshop', 'Workshop/'],
            ] as const
          ).map(([kind, label]) => (
            <button
              key={kind}
              onClick={() => void run(`Could not open ${label}.`, () => api.openFolder(kind))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border cursor-pointer"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </fieldset>
    </ModalShell>
  );
};

const Field: React.FC<{ label: string; value: string; onChange: (v: string) => void }> = ({
  label,
  value,
  onChange,
}) => (
  <label className="block space-y-1">
    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
      {label}
    </span>
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full px-2.5 py-1.5 rounded border font-mono text-[11px] outline-none"
      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
    />
  </label>
);
