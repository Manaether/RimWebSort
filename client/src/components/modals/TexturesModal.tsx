import { useEffect, useMemo, useState } from 'react';
import { type ModRecord, type TextureAction, type TextureOverview, type TextureProgress } from '#shared';
import { api } from '../../api';
import { ModalShell } from './ModalShell';

interface Props {
  mods: ModRecord[];
  activeIds: string[];
  catalog: Record<string, ModRecord>;
  onClose: () => void;
  onRefresh: () => Promise<void>;
}

const button = 'rounded border border-[var(--border-strong)] px-3 py-1.5 text-xs cursor-pointer disabled:opacity-40 disabled:cursor-default';

export function TexturesModal({ mods, activeIds, catalog, onClose, onRefresh }: Props) {
  const installed = useMemo(() => new Map(mods.filter(m => m.source !== 'official').map(m => [m.modKey, m])), [mods]);
  const active = useMemo(() => new Set(activeIds.map(id => catalog[id]?.modKey)), [activeIds, catalog]);
  const [selected, setSelected] = useState(() => new Set(active));
  const [query, setQuery] = useState('');
  const [overview, setOverview] = useState<TextureOverview | null>(null);
  const [job, setJob] = useState<TextureProgress | null>(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [revision, setRevision] = useState(0);
  const busy = starting || Boolean(job?.running);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function scan() {
      const current = await api.textureProgress();
      if (signal.aborted) return;
      setJob(current);
      if (current?.running) return;
      if (!installed.size) return;
      const result = await api.scanTextures([...installed.keys()], signal);
      if (!signal.aborted) setOverview(result);
    }
    setOverview(null);
    void scan().catch(e => { if (!signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [installed, revision]);

  useEffect(() => {
    if (!job?.running) return;
    let stopped = false;
    let timer: number;
    async function poll() {
      try {
        const current = await api.textureProgress();
        if (stopped) return;
        setJob(current);
        setError('');
        if (!current?.running) {
          setOverview(null);
          if (current?.changed) await onRefresh();
          setRevision(v => v + 1);
          return;
        }
      } catch (e) {
        if (!stopped) setError((e as Error).message);
      }
      if (!stopped) timer = window.setTimeout(poll, 600);
    }
    timer = window.setTimeout(poll, 400);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [job?.running, onRefresh]);

  const rows = useMemo(() => (overview?.mods ?? [])
    .filter(row => installed.has(row.modKey) && (row.pending || row.existing || row.error))
    .sort((a, b) => b.pending - a.pending), [overview, installed]);
  const visible = rows.filter(row => installed.get(row.modKey)!.name.toLowerCase().includes(query.trim().toLowerCase()));
  const chosen = rows.filter(row => !row.error && selected.has(row.modKey));
  const hidden = chosen.length - visible.filter(row => !row.error && selected.has(row.modKey)).length;
  const pending = chosen.reduce((sum, row) => sum + row.pending, 0);
  const managed = chosen.reduce((sum, row) => sum + row.managed, 0);

  async function start(action: TextureAction) {
    const keys = chosen.filter(row => action === 'optimize' ? row.pending : row.managed).map(row => row.modKey);
    if (!keys.length) return;
    if (action === 'restore' && !window.confirm('Remove unchanged DDS files created by RimWebSort for the selected mods?')) return;
    setStarting(true);
    setError('');
    try {
      setJob(await api.processTextures(action, keys));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  }

  return (
    <ModalShell title="Optimize textures" subtitle="todds · BC1 for opaque textures, BC7 for alpha · Mipmaps enabled"
      maxWidth="max-w-3xl" onClose={onClose}
      footer={<>
        {job?.running ? (
          <button className={button} disabled={job.cancelled}
            onClick={() => void api.cancelTextures().then(current => { if (current?.running) setJob(current); }).catch(e => setError(e.message))}>
            {job.cancelled ? 'Stopping after this batch…' : 'Stop'}
          </button>
        ) : <>
          <span className="mr-auto text-xs">{chosen.length} mods selected{hidden > 0 && ' (' + hidden + ' hidden)'}</span>
          <button className={button} disabled={busy || !managed} onClick={() => void start('restore')}>
            Remove generated DDS ({managed})
          </button>
          <button className={button} disabled={busy || !overview?.installed || !pending}
            style={{ background: 'var(--accent)', color: 'var(--accent-fg)' }} onClick={() => void start('optimize')}>
            Optimize {pending.toLocaleString()} textures
          </button>
        </>}
      </>}
    >
      <div className="space-y-3 text-xs">
        <p style={{ color: 'var(--text-secondary)' }}>
          Close RimWorld first. PNG originals and existing DDS files stay untouched. New DDS files use extra disk space.
          Workshop updates may replace them. Only mods with texture PNGs are listed.
        </p>
        {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
        {overview && !overview.installed && <p style={{ color: 'var(--warning)' }}>
          Install the encoder with <code>npm.cmd run install:todds</code> in the project folder, then rescan.
        </p>}
        {job && <div role="status" className="rounded p-3 space-y-2" style={{ background: 'var(--bg-elevated)' }}>
          <div className="flex justify-between gap-2">
            <strong className="truncate">{job.running ? job.current || 'Starting…' : job.cancelled ? 'Stopped' : 'Finished'}</strong>
            <span className="shrink-0">{job.completed}/{job.total} mods</span>
          </div>
          <progress className="w-full accent-[var(--accent)]" value={job.completed} max={job.total} />
          <p>{job.changed} DDS files {job.action === 'restore' ? 'removed' : 'created'} · {job.skipped} skipped · {job.errors.length} errors</p>
          {job.running && <p>Processing continues if you close this window.</p>}
          {job.errors.map((message, i) => <p key={i} className="break-all" style={{ color: 'var(--danger)' }}>{message}</p>)}
        </div>}
        {!busy && <>
          <div className="flex flex-wrap gap-2">
            <input className="min-w-0 flex-1 border rounded px-2" placeholder="Find a mod" value={query}
              style={{ borderColor: 'var(--border-strong)', background: 'var(--bg-surface)' }}
              onChange={e => setQuery(e.target.value)} />
            <button className={button} onClick={() => setSelected(new Set(active))}>Active mods</button>
            <button className={button} onClick={() => setSelected(new Set(visible.map(m => m.modKey)))}>Select visible</button>
            <button className={button} onClick={() => setSelected(new Set())}>Clear</button>
            <button className={button} onClick={() => { setError(''); setRevision(v => v + 1); }}>Rescan</button>
          </div>
          {!installed.size ? <p>No local or Workshop mods installed.</p>
            : !overview ? !error && <p>Scanning installed textures…</p>
            : !visible.length ? <p>No matching texture folders.</p>
            : <div className="overflow-auto max-h-[44vh]">
              <div className="sticky top-0 grid grid-cols-[1fr_80px_80px_80px] text-right p-2" style={{ background: 'var(--bg-elevated)' }}>
                <span className="text-left">Mod</span><span>To convert</span><span>Has DDS</span><span>Generated</span>
              </div>
              {visible.map(row => {
                const mod = installed.get(row.modKey)!;
                return <label key={row.modKey} className="grid grid-cols-[1fr_80px_80px_80px] items-center p-2 text-right border-b cursor-pointer hover:bg-white/5"
                  style={{ borderColor: 'var(--border-subtle)' }} title={mod.path}>
                  <span className="flex gap-2 items-center min-w-0 text-left">
                    <input type="checkbox" checked={!row.error && selected.has(row.modKey)} disabled={!!row.error}
                      onChange={() => setSelected(prev => {
                        const next = new Set(prev);
                        if (!next.delete(row.modKey)) next.add(row.modKey);
                        return next;
                      })} />
                    <span className="truncate">{mod.name}</span>
                    <small style={{ color: 'var(--text-muted)' }}>{mod.source}</small>
                  </span>
                  {row.error ? <span className="col-span-3 break-all" style={{ color: 'var(--danger)' }}>{row.error}</span>
                    : <><span>{row.pending}</span><span>{row.existing}</span><span>{row.managed}</span></>}
                </label>;
              })}
            </div>}
        </>}
      </div>
    </ModalShell>
  );
}
