import { useEffect, useMemo, useRef, useState } from 'react';
import { History, Snowflake } from 'lucide-react';
import type { CopyInventory, FrozenComparison, FrozenCopyCheck, FrozenRevision, ModRecord } from '#shared';
import { api } from '../../api';
import { compareFrozenCopy, switchFrozenCopy } from '../../services/frozenMods';
import { runBulkQueue, type BulkQueueItemStatus } from '../../utils/bulkOperations';
import { formatBytes } from '../../utils/format';
import { ModalShell } from './ModalShell';

interface Props {
  mods: ModRecord[];
  activeIds: string[];
  initialModKey?: string;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

interface RowResult {
  status: BulkQueueItemStatus;
  detail?: string;
}

const statusLabels = { running: 'Copying…', done: 'Frozen', skipped: 'Stopped', error: 'Failed' };

function totalSize(items: { sizeBytes: number }[]) {
  return formatBytes(items.reduce((sum, item) => sum + item.sizeBytes, 0));
}

export function InstalledCopies({ check }: { check: FrozenCopyCheck }) {
  const { candidates, available } = check;
  if (!candidates.length) return <p>No installed copy found.</p>;
  return (
    <div className="space-y-1">
      {available === 'ambiguous' && (
        <p className="text-[var(--warning)]">Multiple copies share this package ID. RimWorld’s choice is unknown.</p>
      )}
      {available === 'other' && <p>The installed copy does not match the managed versions.</p>}
      <details>
        <summary className="cursor-pointer font-medium">Review installed folders ({candidates.length})</summary>
        <ul className="mt-1 space-y-1 text-[var(--text-primary)]">
          {candidates.map(copy => (
            <li key={copy.path} className="rounded bg-[var(--bg-surface)] p-2">
              <span className="font-semibold capitalize">{copy.source}</span>
              {copy.workshopId && <> · Workshop ID {copy.workshopId}</>}
              {copy.frozenAt && <> · Frozen {new Date(copy.frozenAt).toLocaleString()}</>}
              {copy.source === 'local' && !copy.frozenAt && <> · Unmanaged</>}
              <code className="block break-all select-all text-[var(--text-secondary)]">{copy.path}</code>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Inventory({ label, copy }: { label: string; copy: CopyInventory }) {
  return (
    <div className="min-w-0 p-3 rounded-md bg-[var(--bg-elevated)] space-y-1">
      <h3 className="font-semibold">{label}</h3>
      <p>{formatBytes(copy.sizeBytes)} · {copy.fileCount.toLocaleString()} files</p>
      <p>Last modified {new Date(copy.latestFileMs).toLocaleString()}</p>
      <p>RimWorld {copy.supportedVersions.join(', ') || 'versions unspecified'}</p>
      <p className="break-all text-[var(--text-secondary)]">{copy.path}</p>
    </div>
  );
}

interface PreviewProps extends Pick<Props, 'onClose' | 'onRefresh' | 'onToast'> {
  revision: FrozenRevision;
}

function FrozenCopyPreview({ revision, onClose, onRefresh, onToast }: PreviewProps) {
  const [preview, setPreview] = useState<FrozenComparison>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void compareFrozenCopy(revision, controller.signal).then(setPreview).catch(err => {
      if (!controller.signal.aborted) setError((err as Error).message);
    });
    return () => controller.abort();
  }, [revision]);

  async function apply() {
    if (!preview || busy) return;
    setBusy(true);
    try {
      await switchFrozenCopy({
        workshopId: preview.revision.workshopId, frozenAt: preview.revision.frozenAt,
        target: preview.revision.current ? 'workshop' : 'frozen',
        expectedCurrent: preview.current?.frozenAt ?? null,
      });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
      return;
    }
    onToast('success', preview.revision.current ? 'Local version archived. Workshop copy retained.' : 'Frozen version restored.');
    try {
      await onRefresh();
    } catch (err) {
      onToast('error', 'Copy changed, but the library could not refresh. ' + (err as Error).message);
    } finally {
      onClose();
    }
  }

  const diff = preview?.differences;
  const canSwitch = preview && !preview.blocked && !error && (!preview.revision.current || !!preview.workshop);
  return (
    <ModalShell title={revision.name} subtitle={revision.packageId} maxWidth="max-w-2xl"
      onClose={() => { if (!busy) onClose(); }}
      footer={<>
        <button className="tool-button outlined" disabled={busy} onClick={onClose}>Back to history</button>
        {preview && canSwitch && <button className="tool-button primary" disabled={busy} onClick={() => void apply()}>
          {busy ? 'Switching…' : preview.revision.current ? 'Archive local and keep Workshop' : 'Restore this version'}
        </button>}
      </>}>
      <div className="text-xs space-y-3 leading-relaxed">
        {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
        {!error && !preview && <p role="status">Comparing file contents…</p>}
        {preview && <>
          <div className="grid gap-2 sm:grid-cols-2">
            <Inventory label={`Frozen ${new Date(revision.frozenAt).toLocaleString()}`} copy={preview.frozen} />
            {preview.workshop ? <Inventory label="Workshop" copy={preview.workshop} /> : <p>Workshop copy unavailable.</p>}
          </div>
          {diff && <p>{diff.added || diff.removed || diff.changed
            ? `Workshop compared with frozen · ${diff.added} added · ${diff.removed} removed · ${diff.changed} changed`
            : 'Workshop and frozen file contents match.'}</p>}
          <InstalledCopies check={preview.check} />
          {preview.blocked && <p role="alert" className="text-[var(--danger)]">{preview.blocked}</p>}
          {canSwitch && <div className="space-y-1 border-t border-[var(--border-subtle)] pt-3">
            <p>Close RimWorld first. Steam files and subscriptions will stay unchanged.</p>
            {preview.current && <p>The local version frozen {new Date(preview.current.frozenAt).toLocaleString()} will move to history.</p>}
            {!preview.revision.current && <>
              <p className="break-all">This version will return to {preview.localPath}.</p>
              {preview.workshop && <p>Both copies will be installed. Verify the loaded version in RimWorld.</p>}
            </>}
          </div>}
        </>}
      </div>
    </ModalShell>
  );
}

export function FrozenModsModal({ mods, activeIds, initialModKey, onClose, onRefresh, onToast }: Props) {
  // The primary catalog entry can already be a local copy. Always copy the Workshop source.
  const sources = useMemo(() => {
    const active = new Set(activeIds.map(id => id.toLowerCase()));
    return mods.filter(mod => mod.source === 'workshop' &&
      (initialModKey ? mod.modKey === initialModKey : active.has(mod.packageIdLower))
    ).sort((a, b) => a.name.localeCompare(b.name));
  }, [mods, activeIds, initialModKey]);
  const [selected, setSelected] = useState(() => new Set(initialModKey ? [initialModKey] : []));
  const [batch, setBatch] = useState<ModRecord[] | null>(null);
  const [results, setResults] = useState<Record<string, RowResult>>({});
  const [running, setRunning] = useState(false);
  const stop = useRef(false);
  const [history, setHistory] = useState<FrozenRevision[] | null>(null);
  const [historyError, setHistoryError] = useState('');
  const [revision, setRevision] = useState(0);
  const [preview, setPreview] = useState<FrozenRevision>();

  useEffect(() => {
    let cancelled = false;
    setHistoryError('');
    setHistory(null);
    void api.frozenHistory().then(rows => {
      if (!cancelled) setHistory(rows.sort((a, b) => b.frozenAt.localeCompare(a.frozenAt)));
    }).catch(error => {
      if (!cancelled) setHistoryError((error as Error).message);
    });
    return () => { cancelled = true; };
  }, [revision]);

  const rows = batch ?? sources;
  const versions = (history ?? []).filter(row =>
    !initialModKey || row.workshopId === rows[0]?.folderName
  );
  const chosen = sources.filter(mod => selected.has(mod.modKey));
  const completed = Object.values(results).filter(row => row.status !== 'running').length;
  useEffect(() => () => { stop.current = true; }, []);

  async function freeze() {
    if (running || !chosen.length) return;
    // Keep the confirmed list stable even if an automatic rescan changes the catalog.
    setBatch(chosen);
    setRunning(true);
    stop.current = false;
    try {
      const batchId = chosen.length > 1 ? crypto.randomUUID() : undefined;
      const report = await runBulkQueue(chosen, async mod => {
        await api.freezeMod(mod.modKey, batchId);
      }, {
        isCancelled: () => stop.current,
        onItemUpdate: (index, status, detail) => {
          const key = chosen[index].modKey;
          setResults(prev => ({ ...prev, [key]: { status, detail } }));
        },
      });
      if (report.succeeded) {
        setRevision(value => value + 1);
        await onRefresh();
      }
      onToast(report.failed ? 'error' : report.skipped ? 'info' : 'success',
        `${report.succeeded} frozen · ${report.failed} failed · ${report.skipped} skipped`);
    } catch (error) {
      onToast('error', (error as Error).message);
    } finally {
      setRunning(false);
    }
  }

  if (preview) return (
    <FrozenCopyPreview revision={preview} onToast={onToast} onClose={() => setPreview(undefined)}
      onRefresh={async () => {
        setRevision(value => value + 1);
        await onRefresh();
      }} />
  );

  return (
    <ModalShell title="Frozen mods" maxWidth="max-w-2xl" onClose={() => { if (!running) onClose(); }}
      footer={
        <div className="flex items-center flex-wrap gap-2 w-full text-xs">
          <div className="mr-auto tabular-nums" role="status">
            {batch
              ? `${completed} / ${batch.length} processed`
              : <>{chosen.length} selected · <strong>{totalSize(chosen)}</strong> estimated extra space</>}
          </div>
          {running ? (
            <button className="tool-button outlined" onClick={() => { stop.current = true; }}>
              Stop after current mod
            </button>
          ) : <>
            <button className="tool-button outlined" onClick={onClose}>Close</button>
            {!batch && (
              <button className="tool-button primary" disabled={!chosen.length} onClick={() => void freeze()}>
                <Snowflake size={14} /> Freeze selected
              </button>
            )}
          </>}
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        <p className="text-[var(--text-secondary)] leading-relaxed">
          Close RimWorld before freezing a Workshop version in your local Mods folder.
          Freezing again archives the previous frozen copy. Other local copies are protected.
          The library scan can underestimate disk space for very large mods.
        </p>
        <section>
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="font-semibold">
              {batch ? 'Freeze results' : initialModKey ? 'Workshop source' : 'Active Workshop mods'} ({rows.length})
            </h3>
            {!batch && !initialModKey && sources.length > 0 && (
              <button className="tool-button outlined" onClick={() =>
                setSelected(new Set(chosen.length === sources.length ? [] : sources.map(mod => mod.modKey)))
              }>
                {chosen.length === sources.length ? 'Clear selection' : 'Select all active'}
              </button>
            )}
          </div>
          {!rows.length ? <p>No matching Workshop copies are installed.</p> : (
            <div className="max-h-[30vh] overflow-y-auto rounded-md border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
              {rows.map(mod => {
                const result = results[mod.modKey];
                return (
                  <label key={mod.modKey} className="flex gap-2 items-center p-2 hover:bg-[var(--bg-hover)]">
                    {!batch && !initialModKey && (
                      <input type="checkbox" checked={selected.has(mod.modKey)} onChange={() =>
                        setSelected(prev => {
                          const next = new Set(prev);
                          if (!next.delete(mod.modKey)) next.add(mod.modKey);
                          return next;
                        })
                      } />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate" title={mod.path}>{mod.name}</span>
                      <span className="block truncate text-[11px] text-[var(--text-secondary)]">{mod.packageId} · {mod.folderName}</span>
                      {result?.status === 'error' && <span className="block break-words text-[var(--danger)]">{result.detail}</span>}
                    </span>
                    {batch && <span className={result?.status === 'done' ? 'text-[var(--success)]' : ''}>
                      {result ? statusLabels[result.status] : 'Queued'}
                    </span>}
                    <span className="tabular-nums">{formatBytes(mod.sizeBytes)}</span>
                  </label>
                );
              })}
            </div>
          )}
        </section>
        <section>
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="font-semibold flex items-center gap-1.5"><History size={14} /> Version history</h3>
            {history && <span className="tabular-nums">{versions.length} {versions.length === 1 ? 'copy' : 'copies'} · {totalSize(versions)} at freeze time</span>}
          </div>
          {historyError ? (
            <div role="alert" className="text-[var(--danger)]">
              {historyError} <button className="tool-button" onClick={() => setRevision(value => value + 1)}>Retry</button>
            </div>
          ) : !history ? <p>Loading history…</p> : !versions.length ? <p>No frozen copies yet.</p> : (
            <div className="max-h-[22vh] overflow-y-auto rounded-md bg-[var(--bg-elevated)] divide-y divide-[var(--border-subtle)]">
              {versions.map(row => (
                <div key={row.path} className="flex items-center gap-2 p-2" title={row.path}>
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{row.name}</div>
                    <time className="text-[11px] text-[var(--text-secondary)]" dateTime={row.frozenAt}>
                      {new Date(row.frozenAt).toLocaleString()}
                    </time>
                  </div>
                  <span className={row.current ? 'text-[var(--success)]' : 'text-[var(--text-secondary)]'}>
                    {row.current ? 'Current' : 'Archived'}
                  </span>
                  <span className="tabular-nums">{formatBytes(row.sizeBytes)}</span>
                  <button className="tool-button outlined" disabled={running} onClick={() => setPreview(row)}>
                    Compare
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </ModalShell>
  );
}
