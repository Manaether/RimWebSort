import { runActivity } from '../../services/activity';
import { useEffect, useRef, useState } from 'react';
import { Download, Plus, Upload } from 'lucide-react';
import type { PortableProfile, ProfilePreview, ProfileSummary } from '#shared';
import { request } from '../../api';
import { downloadJson } from '../../services/downloadJson';
import { SwitchPreview, type RestoreProps } from './SwitchPreview';
import { ModalShell } from './ModalShell';

type ProfilesModalProps = RestoreProps & { profileId: string };

type Review =
  | { action: 'Update profile'; profile: ProfileSummary }
  | { action: 'Import copy'; profile: PortableProfile }
  | { action: 'Switch profile'; profile: ProfileSummary; preview: ProfilePreview };

export function ProfilesModal({
  activeIds, catalogById, profileId, groups, onClose, onApplied, onToast,
}: ProfilesModalProps) {
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [name, setName] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    request<ProfileSummary[]>('/api/profiles', { signal })
      .then(rows => { if (!signal.aborted) setProfiles(rows); })
      .catch(err => { if (!signal.aborted) setError(err.message); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  async function run(label: string, task: () => Promise<void>) {
    setError('');
    setBusy(true);
    try {
      await runActivity(label, task);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Profile operation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function saveProfile(existing?: ProfileSummary) {
    const saved = await request<ProfileSummary>('/api/profiles', {
      method: 'POST',
      body: JSON.stringify({ name: existing?.name ?? name.trim(), id: existing?.id, activeIds, groups }),
    });
    setProfiles(rows => [saved, ...rows.filter(row => row.id !== saved.id)]);
    if (!existing) setName('');
    setReview(null);
    onToast('success', 'Saved profile “' + saved.name + '”.');
  }

  async function readImport(file: File) {
    const text = await file.text();
    let profile: PortableProfile;
    try {
      profile = JSON.parse(text);
    } catch {
      throw new Error('The selected file is not valid JSON.');
    }
    if (profile?.format !== 'rimwebsort-profile-v1' || typeof profile.name !== 'string'
      || !Array.isArray(profile.config?.activeMods) || !profile.modSettings) {
      throw new Error('Choose a RimWebSort profile JSON file.');
    }
    setReview({ action: 'Import copy', profile });
  }

  async function exportProfile(id: string) {
    const profile = await request<PortableProfile>('/api/profiles/' + encodeURIComponent(id) + '/export');
    downloadJson(profile.name, profile, true);
  }

  async function previewSwitch(profile: ProfileSummary) {
    const preview = await request<ProfilePreview>('/api/profiles/' + encodeURIComponent(profile.id) + '/preview', {
      method: 'POST', body: JSON.stringify({ activeIds, groups }),
    });
    setReview({ action: 'Switch profile', profile, preview });
  }

  async function confirmReview() {
    if (!review) return;
    if (review.action === 'Update profile') return saveProfile(review.profile);
    if (review.action === 'Import copy') {
      const imported = await request<ProfileSummary>('/api/profiles/import', {
        method: 'POST', body: JSON.stringify(review.profile),
      });
      setProfiles(rows => [imported, ...rows]);
      setReview(null);
      onToast('success', 'Imported “' + imported.name + '”. Preview the switch to apply it.');
      return;
    }
    await request('/api/profiles/' + encodeURIComponent(review.profile.id) + '/apply', {
      method: 'POST', body: JSON.stringify({ activeIds, groups, token: review.preview.token }),
    });
    setReview(null);
    await onApplied();
    onClose();
  }

  return (
    <ModalShell
      title={review?.action ?? 'Playthrough profiles'}
      onClose={() => { if (!busy) onClose(); }}
      footer={review && <>
        <button className="tool-button outlined" disabled={busy} onClick={() => { setReview(null); setError(''); }}>Back</button>
        <button className="tool-button primary" disabled={busy} onClick={() => run(review.action === 'Switch profile' ? 'Switching profiles…' : 'Saving profile…', confirmReview)}>{review.action}</button>
      </>}
    >
      <div className="space-y-3 text-xs">
        {loading && <p role="status">Loading profiles…</p>}
        {busy && <p role="status">Working…</p>}
        {error && <p role="alert" className="break-words text-[var(--danger)]">{error}</p>}
        {review ? <>
          <h3 className="text-sm font-semibold break-words">{review.profile.name}</h3>
          {review.action === 'Update profile' && (
            <p>Replace this saved profile ({review.profile.modCount} mods) with the current draft
              ({activeIds.length} mods), rules, groups, metadata and mod settings? This overwrites the saved copy.</p>
          )}
          {review.action === 'Import copy' && <>
            <p>{review.profile.config.activeMods.length} mods · {Object.keys(review.profile.modSettings).length} settings files</p>
            <p>Only import files you trust. This creates a new profile and leaves the active configuration unchanged.</p>
          </>}
          {review.action === 'Switch profile' && (
            <SwitchPreview preview={review.preview} activeIds={activeIds} catalogById={catalogById} />
          )}
        </> : <>
          <p className="text-[var(--text-secondary)]">
            Save manually to capture the draft load order, rules, groups, metadata and Mod_*.xml settings.
            Saving a copy keeps the current profile active.
          </p>
          <form className="flex flex-wrap gap-2" onSubmit={event => {
            event.preventDefault();
            if (!loading && !busy && name.trim()) void run('Saving profile…', () => saveProfile());
          }}>
            <input
              className="min-w-32 flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1.5"
              placeholder="New profile name" aria-label="New profile name" value={name}
              onChange={event => setName(event.target.value)} disabled={busy} maxLength={100}
            />
            <button type="submit" className="tool-button primary" disabled={loading || busy || !name.trim()}>
              <Plus size={14} /> Save copy
            </button>
            <input type="file" ref={fileInput} hidden accept=".json,application/json" onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void run('Reading profile…', () => readImport(file));
            }} />
            <button type="button" className="tool-button outlined" disabled={loading || busy} onClick={() => fileInput.current?.click()}>
              <Upload size={14} /> Import
            </button>
          </form>
          {!loading && !busy && !error && !profiles.length && <p>No saved profiles yet. Save your draft or import a profile.</p>}
          {profiles.map(profile => (
            <div key={profile.id} className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
              <div className="min-w-40 flex-1">
                <p className="font-semibold break-words">
                  {profile.name}
                  {profile.id === profileId && <span className="ml-2 text-[var(--accent)]">Current</span>}
                </p>
                <p className="text-[var(--text-secondary)]">
                  Mods {profile.modCount} · Settings files {profile.settingsCount} · {new Date(profile.updatedAt).toLocaleString()}
                </p>
              </div>
              <button className="tool-button" disabled={busy} onClick={() => run('Exporting profile…', () => exportProfile(profile.id))}>
                <Download size={14} /> Export
              </button>
              {!profile.recovery && <button className="tool-button outlined" disabled={busy} onClick={() => {
                setError('');
                setReview({ action: 'Update profile', profile });
              }}>Update</button>}
              <button className="tool-button outlined" disabled={busy} onClick={() => run('Comparing profiles…', () => previewSwitch(profile))}>
                Preview switch
              </button>
            </div>
          ))}
          <p className="text-[var(--text-secondary)]">Exports include settings. Absolute paths block export. Review the JSON before sharing.</p>
        </>}
      </div>
    </ModalShell>
  );
}
