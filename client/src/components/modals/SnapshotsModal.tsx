import { runActivity } from '../../services/activity';
import { useEffect, useState } from 'react';
import { Archive, FolderOpen } from 'lucide-react';
import type { SnapshotPreview, SnapshotSummary } from '#shared';
import { request } from '../../api';
import { formatBytes } from '../../utils/format';
import { ModalShell } from './ModalShell';
import { SwitchPreview, type RestoreProps } from './SwitchPreview';

export function SnapshotsModal({
  activeIds, groups, gameVersion, catalogById, onApplied, onClose, onToast,
}: RestoreProps & { gameVersion: string }) {
  const [name, setName] = useState('');
  const [copyFiles, setCopyFiles] = useState(false);
  const [rows, setRows] = useState<SnapshotSummary[]>([]);
  const [review, setReview] = useState<{ row: SnapshotSummary; preview: SnapshotPreview }>();
  const [busy, setBusy] = useState('Loading snapshots…');
  const [error, setError] = useState('');
  const mods = activeIds.map(id => catalogById[id.toLowerCase()]).filter(mod => mod?.source !== 'official');
  const bytes = mods.reduce((sum, mod) => sum + (mod?.sizeBytes ?? 0), 0);
  const partial = mods.some(mod => mod?.sizeBytes == null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    request<SnapshotSummary[]>('/api/snapshots', { signal })
      .then(data => { if (!signal.aborted) setRows(data); })
      .catch(err => { if (!signal.aborted) setError(err.message); })
      .finally(() => { if (!signal.aborted) setBusy(''); });
    return () => controller.abort();
  }, []);

  async function run(label: string, operation: () => Promise<void>) {
    setError('');
    setBusy(label);
    try { await runActivity(label, operation); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(''); }
  }

  function post<T>(path: string, options = {}) {
    return request<T>('/api/snapshots' + path, {
      method: 'POST', body: JSON.stringify({ activeIds, groups, ...options }),
    });
  }

  async function create() {
    const saved = await post<SnapshotSummary>('', { name, copyFiles });
    setRows(current => [saved, ...current]);
    setName('');
    setCopyFiles(false);
    onToast('success', 'Saved snapshot “' + saved.name + '”.');
  }

  async function restore() {
    if (!review) return;
    await post('/' + review.row.id + '/apply', { token: review.preview.token });
    await onApplied();
  }

  const uncertain = review?.preview.mods.filter(mod => mod.status !== 'match') ?? [];
  return (
    <ModalShell title={review ? 'Restore snapshot' : 'Snapshots & rollback'}
      onClose={() => { if (!busy) onClose(); }}
      footer={review && <>
        <button className="tool-button outlined" disabled={!!busy} onClick={() => { setReview(undefined); setError(''); }}>Back</button>
        <button className="tool-button primary" disabled={!!busy} onClick={() => run('Restoring…', restore)}>Restore configuration</button>
      </>}>
      <div className="space-y-3 text-xs">
        {busy && <p role="status">{busy}</p>}
        {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
        {review ? <>
          <h3 className="text-sm font-semibold break-words">{review.row.name}</h3>
          {review.row.version !== gameVersion && <p className="text-[var(--warning)]">Installed game version {gameVersion} differs from this snapshot.</p>}
          <SwitchPreview preview={review.preview} activeIds={activeIds} catalogById={catalogById} />
          <p>Restoring returns to the original profile and leaves installed mods untouched. Use the snapshot folder to recover archived files manually.</p>
          <details open={uncertain.length > 0}>
            <summary className="cursor-pointer">Version check · {uncertain.length} missing, changed or unverified</summary>
            <p className="my-2 text-[var(--text-secondary)]">Matches use source, file dates, sizes and supported game versions.</p>
            <ul className="max-h-44 overflow-auto space-y-1">
              {review.preview.mods.map((mod, i) => <li key={i} className={mod.status === 'match' ? '' : 'text-[var(--warning)]'}>
                {mod.name} · {mod.status} · {mod.archive ? 'archived in mods/' + mod.archive : 'no archived files'}
              </li>)}
            </ul>
          </details>
        </> : <>
          <p>Capture the draft, rules, groups, metadata, mod settings and available version information. Snapshots stay on disk until you remove their folders.</p>
          {copyFiles && <p className="text-[var(--warning)]">Large mods may exceed the scan estimate. For duplicates, only the primary catalog copy is archived.</p>}
          <form className="space-y-2" onSubmit={event => {
            event.preventDefault();
            if (!busy && name.trim()) void run('Creating snapshot…', create);
          }}>
            <div className="flex flex-wrap gap-2">
              <input className="flex-1 rounded border border-[var(--border-strong)] bg-transparent px-2 py-1.5"
                value={name} onChange={event => setName(event.target.value)} maxLength={100} disabled={!!busy}
                aria-label="Snapshot name" placeholder="Snapshot name" />
              <button className="tool-button primary" disabled={!!busy || !name.trim()}><Archive size={14} /> Create snapshot</button>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={copyFiles} disabled={!!busy} onChange={event => setCopyFiles(event.target.checked)} />
              Include installed non-official mod files (estimated {formatBytes(bytes)}{partial && ', some sizes unknown'})
            </label>
          </form>
          {!busy && !rows.length && !error && <p>No snapshots yet.</p>}
          {rows.map(row => (
            <div key={row.id} className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
              <div className="min-w-40 flex-1">
                <p className="font-semibold break-words">{row.recovery && 'Recovery · '}{row.name}</p>
                <p className="text-[var(--text-secondary)]">
                  {new Date(row.createdAt).toLocaleString()} · {row.modCount} {row.modCount === 1 ? 'mod' : 'mods'}
                  {!!row.copied && ' · ' + row.copied + ' archived (' + formatBytes(row.bytes) + ')'}
                </p>
              </div>
              <button className="tool-button" disabled={!!busy} onClick={() => run('Opening folder…', async () => {
                await post('/' + row.id + '/open');
              })}><FolderOpen size={14} /> Folder</button>
              <button className="tool-button outlined" disabled={!!busy} onClick={() => run('Comparing…', async () => {
                const preview = await post<SnapshotPreview>('/' + row.id + '/preview');
                setReview({ row, preview });
              })}>Preview restore</button>
            </div>
          ))}
        </>}
      </div>
    </ModalShell>
  );
}
