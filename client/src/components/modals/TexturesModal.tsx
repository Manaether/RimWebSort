import { useCallback, useEffect, useMemo, useState } from 'react';
import { HardDrive, Images } from 'lucide-react';
import {
  DEFAULT_TEXTURE_OPTIONS, sameTextureOptions,
  type ModRecord, type TextureAction, type TextureProgress, type TextureScan,
} from '#shared';
import { api } from '../../api';
import { useReport } from '../../hooks/useReport';
import { formatBytes } from '../../utils/format';
import { ModalShell } from './ModalShell';
import { StoragePanel } from './StoragePanel';
import { TextureSettings, type TexturePreset } from './TextureSettings';

interface Props {
  mods: ModRecord[];
  activeIds: string[];
  catalog: Record<string, ModRecord>;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  initialStorage?: boolean;
}

const tabs = [
  { storage: false, label: 'Optimize textures', icon: Images },
  { storage: true, label: 'Storage analyzer', icon: HardDrive },
];
const columns = 'grid min-w-[704px] grid-cols-[minmax(140px,1fr)_52px_68px_80px_54px_60px_190px] items-center p-2 text-right tabular-nums';
const pastTense = { optimize: 'created', rebuild: 'rebuilt', restore: 'removed' };

function count(row: TextureScan, action: TextureAction) {
  switch (action) {
    case 'optimize': return row.pending;
    case 'rebuild': return row.stale + row.missing;
    case 'restore': return row.managed;
  }
}

function estimate({ sourceBytes, encodedBytes }: Pick<TextureScan, 'sourceBytes' | 'encodedBytes'>) {
  return sourceBytes ? formatBytes(sourceBytes) + ' → ' + formatBytes(encodedBytes) : '—';
}

export function TexturesModal({ mods, activeIds, catalog, onClose, onRefresh, initialStorage = false }: Props) {
  const installed = useMemo(() => new Map(mods.filter(m => m.source !== 'official').map(m => [m.modKey, m])), [mods]);
  const active = useMemo(() => new Set(activeIds.map(id => catalog[id]?.modKey)), [activeIds, catalog]);
  const [storage, setStorage] = useState(initialStorage);
  const [selected, setSelected] = useState(() => new Set(active));
  const [query, setQuery] = useState('');
  const [preset, setPreset] = useState<TexturePreset>('Balanced');
  const [draft, setDraft] = useState(DEFAULT_TEXTURE_OPTIONS);
  const [options, setOptions] = useState(DEFAULT_TEXTURE_OPTIONS);
  const [job, setJob] = useState<TextureProgress | null>(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const busy = starting || Boolean(job?.running);
  const dirty = !sameTextureOptions(draft, options);

  // Editing several encoder controls should not trigger a full scan for every change.
  const scan = useCallback(async (signal: AbortSignal) => {
    const current = await api.textureProgress();
    if (signal.aborted) return null;
    setJob(current);
    if (current?.running || !installed.size) return null;
    const overview = await api.scanTextures([...installed.keys()], signal, options);
    return { options, overview };
  }, [installed, options]);
  const { report, loading, error: scanError, reload } = useReport(storage || busy || dirty ? null : scan, 'Scanning textures…');
  const overview = !busy && !dirty && !loading && report?.options === options ? report.overview : null;

  useEffect(() => {
    if (!job?.running) return;
    let stopped = false;
    let timer: number;
    async function poll() {
      try {
        const current = await api.textureProgress();
        if (stopped) return;
        setError('');
        if (!current?.running) {
          // Let the catalog refresh before enabling the next scan.
          try {
            if (current?.changed) await onRefresh();
          } finally {
            if (!stopped) setJob(current);
          }
          return;
        }
        setJob(current);
      } catch (e) {
        if (!stopped) setError((e as Error).message);
      }
      if (!stopped) timer = window.setTimeout(poll, 600);
    }
    timer = window.setTimeout(poll, 400);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [job?.running, onRefresh]);

  const rows = useMemo(() => (overview?.mods ?? [])
    .filter(row => installed.has(row.modKey) && (row.pending || row.existing || row.missing || row.unknown || row.error))
    .sort((a, b) => (b.pending + b.stale + b.missing) - (a.pending + a.stale + a.missing)), [overview, installed]);
  const search = query.trim().toLowerCase();
  const visible = rows.filter(row => installed.get(row.modKey)!.name.toLowerCase().includes(search));
  const chosen = rows.filter(row => !row.error && selected.has(row.modKey));
  const hidden = chosen.length - visible.filter(row => !row.error && selected.has(row.modKey)).length;
  const total = (action: TextureAction) => chosen.reduce((sum, row) => sum + count(row, action), 0);
  const pending = total('optimize');
  const rebuild = total('rebuild');
  const managed = total('restore');
  const vram = estimate({
    sourceBytes: chosen.reduce((sum, row) => sum + row.sourceBytes, 0),
    encodedBytes: chosen.reduce((sum, row) => sum + row.encodedBytes, 0),
  });

  async function start(action: TextureAction) {
    const keys = chosen.filter(row => count(row, action)).map(row => row.modKey);
    if (!keys.length) return;
    if (action === 'restore' && !window.confirm(
      'Remove ' + managed + ' unchanged DDS files created by RimWebSort across ' + keys.length + ' selected mods? PNG originals stay intact.'
    )) return;
    if (action === 'rebuild' && !window.confirm(
      'Rebuild ' + rebuild + ' stale or missing DDS files across ' + keys.length + ' selected mods using the previewed settings? Only unchanged RimWebSort files can be replaced.'
    )) return;
    setStarting(true);
    setError('');
    try {
      setJob(await api.processTextures(action, keys, options));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  }

  return (
    <ModalShell title="Textures and storage" maxWidth="max-w-5xl" resizable onClose={onClose}
      footer={!storage && (
        <div className="flex w-full flex-wrap items-center justify-end gap-2 text-xs">
          {job?.running ? (
            <button className="tool-button outlined" disabled={job.cancelled}
              onClick={() => void api.cancelTextures().then(current => { if (current?.running) setJob(current); }).catch(e => setError(e.message))}>
              {job.cancelled ? 'Stopping after this batch…' : 'Stop'}
            </button>
          ) : starting ? 'Starting…' : dirty ? (
            <>
              <span className="mr-auto">Settings changed. Update the preview to check counts and VRAM.</span>
              <button className="tool-button primary" onClick={() => { setError(''); setOptions(draft); reload(); }}>Update preview</button>
            </>
          ) : overview && (
            <>
              <div className="mr-auto">
                <p>{chosen.length} mods selected{hidden > 0 && ' (' + hidden + ' hidden)'}</p>
                <strong>Est. VRAM {vram}</strong>
              </div>
              <button className="tool-button outlined" disabled={!managed} onClick={() => void start('restore')}>
                Remove generated DDS ({managed})
              </button>
              <button className="tool-button outlined" disabled={!overview.installed || !rebuild} onClick={() => void start('rebuild')}>
                Rebuild stale or missing ({rebuild})
              </button>
              <button className="tool-button primary" disabled={!overview.installed || !pending} onClick={() => void start('optimize')}>
                Optimize {pending.toLocaleString()} new textures
              </button>
            </>
          )}
        </div>
      )}
    >
      <nav aria-label="Textures and storage" className="mb-3 flex flex-wrap gap-1 border-b border-[var(--border-subtle)] pb-2">
        {tabs.map(({ storage: target, label, icon: Icon }) => (
          <button type="button" className="tool-button" key={label} aria-pressed={storage === target} disabled={busy && target}
            style={storage === target ? { background: 'var(--bg-selected)', color: 'var(--accent)' } : undefined}
            onClick={() => setStorage(target)}>
            <Icon size={15} /> {label}
          </button>
        ))}
      </nav>
      {storage ? <StoragePanel /> : (
        <div className="space-y-3 text-xs">
          {(error || scanError) && <p role="alert" className="text-[var(--danger)]">{error || scanError}</p>}
          {overview && !overview.installed && <p className="text-[var(--warning)]">
            Install the encoder with <code>npm.cmd run install:todds</code> in the project folder, then rescan.
          </p>}
          {job && <div role="status" className="space-y-2 rounded bg-[var(--bg-elevated)] p-3">
            <div className="flex justify-between gap-2">
              <strong className="truncate">{job.running ? job.current || 'Starting…' : job.cancelled ? 'Stopped' : 'Finished'}</strong>
              <span className="shrink-0">{job.completed}/{job.total} mods</span>
            </div>
            {job.running && <progress className="w-full accent-[var(--accent)]" value={job.completed} max={job.total} />}
            <p>{job.changed} DDS files {pastTense[job.action]} · {job.skipped} skipped · {job.errors.length} errors</p>
            {job.running && <p>Processing continues if you close this window.</p>}
            {job.errors.map((message, i) => <p key={i} className="break-all text-[var(--danger)]">{message}</p>)}
          </div>}
          {!busy && (!installed.size ? <p>No local or Workshop mods installed.</p> : <>
            <TextureSettings preset={preset} options={draft} onChange={(name, next) => { setPreset(name); setDraft(next); }} />
            <p className="text-[var(--text-secondary)]">
              Close RimWorld first. Original PNGs, author DDS and modified DDS stay intact. New files use extra disk space.
              Workshop updates may replace them. Rebuild covers missing outputs and generated files with changed PNGs, different settings or unknown history.
            </p>
            {!dirty && <>
              <div className="flex flex-wrap gap-2">
                <input type="search" aria-label="Find a mod" placeholder="Find a mod" value={query} onChange={e => setQuery(e.target.value)}
                  className="min-w-32 flex-1 rounded border border-[var(--border-strong)] bg-transparent px-2" />
                <button className="tool-button outlined" onClick={() => setSelected(new Set(active))}>Active mods</button>
                <button className="tool-button outlined" disabled={!visible.length}
                  onClick={() => setSelected(new Set(visible.map(m => m.modKey)))}>Select visible</button>
                <button className="tool-button outlined" onClick={() => setSelected(new Set())}>Clear</button>
                <button className="tool-button outlined" disabled={loading} onClick={() => { setError(''); reload(); }}>Rescan</button>
              </div>
              {loading ? <p role="status">Scanning installed textures…</p>
                : overview && (!visible.length ? <p>No matching texture folders.</p> : <>
                  <p className="text-[var(--text-secondary)]">
                    Estimated VRAM compares RGBA32 with the chosen DDS format across all eligible PNGs, including managed files.
                    Both assume {options.mipmaps ? 'full mip chains' : 'no mipmaps'}. Alpha is inferred from PNG headers. Actual game usage varies.
                  </p>
                  <div className="max-h-[42vh] overflow-auto">
                    <div className={columns + ' sticky top-0 bg-[var(--bg-elevated)]'}>
                      <span className="text-left">Mod</span><span>New</span><span>Has DDS</span><span>Generated</span>
                      <span>Stale</span><span>Missing</span><span>Est. VRAM · RGBA → DDS</span>
                    </div>
                    {visible.map(row => {
                      const mod = installed.get(row.modKey)!;
                      return <label key={row.modKey} className={columns + ' cursor-pointer border-b border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'}>
                        <span className="flex min-w-0 items-center gap-2 text-left">
                          <input type="checkbox" checked={!row.error && selected.has(row.modKey)} disabled={!!row.error}
                            onChange={() => setSelected(prev => {
                              const next = new Set(prev);
                              if (!next.delete(row.modKey)) next.add(row.modKey);
                              return next;
                            })} />
                          <span className="min-w-0">
                            <span className="block truncate" title={mod.name}>{mod.name} <small className="text-[var(--text-muted)]">{mod.source}</small></span>
                            {!!row.protected && <span className="text-[var(--warning)]">{row.protected} modified DDS protected. </span>}
                            {!!row.unknown && <span className="text-[var(--warning)]">{row.unknown} unreadable PNGs skipped.</span>}
                          </span>
                        </span>
                        {row.error ? <span className="col-span-6 break-all text-[var(--danger)]">{row.error}</span>
                          : <><span>{row.pending}</span><span>{row.existing}</span><span>{row.managed}</span>
                            <span>{row.stale}</span><span>{row.missing}</span><span>{estimate(row)}</span></>}
                      </label>;
                    })}
                  </div>
                </>)}
            </>}
          </>)}
        </div>
      )}
    </ModalShell>
  );
}
