import { useMemo, useState } from 'react';
import type { StorageRow } from '#shared';
import { api } from '../../api';
import { useReport } from '../../hooks/useReport';
import { formatBytes } from '../../utils/format';

const columns = 'grid min-w-[704px] grid-cols-[minmax(160px,1fr)_84px_84px_84px_88px_72px_88px] items-center p-2 text-right tabular-nums';

function formatSize(bytes: number) {
  return bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(2) + ' GB' : formatBytes(bytes);
}

function rowTotal(row: StorageRow) {
  return row.textures + row.assemblies + row.generated + row.other;
}

export function StoragePanel() {
  const { report, loading, error, reload } = useReport(api.storage, 'Scanning mod storage…');
  const [query, setQuery] = useState('');

  const rows = useMemo(() => [...(report?.mods ?? [])].sort((a, b) => rowTotal(b) - rowTotal(a)), [report]);
  const search = query.trim().toLowerCase();
  const visible = rows.filter(row => row.name.toLowerCase().includes(search) || row.source.includes(search));

  const totals = useMemo(() => rows.reduce(
    (acc, row) => ({
      total: acc.total + rowTotal(row),
      generated: acc.generated + row.generated,
      duplicates: acc.duplicates + row.duplicates,
    }),
    { total: 0, generated: 0, duplicates: 0 },
  ), [rows]);

  return (
    <div className="space-y-3 text-xs">
      {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <input
          type="search"
          aria-label="Find a mod"
          placeholder="Find a mod"
          value={query}
          onChange={e => setQuery(e.target.value)}
          className="min-w-32 flex-1 rounded border border-[var(--border-strong)] bg-transparent px-2"
        />
        <button type="button" className="tool-button outlined" disabled={loading} onClick={reload}>
          Rescan
        </button>
      </div>
      {loading ? (
        <p role="status">Analyzing mod storage…</p>
      ) : report && (!rows.length ? (
        <p>No installed local, Workshop, or archived mods found.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-1 rounded bg-[var(--bg-elevated)] p-3">
            <span>Total <strong>{formatSize(totals.total)}</strong></span>
            <span>Generated DDS <strong>{formatSize(totals.generated)}</strong></span>
            <span>Duplicates <strong>{formatSize(totals.duplicates)}</strong></span>
            <span className="text-[var(--text-secondary)]">
              Duplicates are a subset of categories counting extra identical copies.
            </span>
          </div>
          {report.skipped > 0 && (
            <p className="text-[var(--warning)]">
              {report.skipped} entries could not be inspected and were skipped.
            </p>
          )}
          {!visible.length ? (
            <p>No matching mods.</p>
          ) : (
            <div className="max-h-[46vh] overflow-auto">
              <div className={columns + ' sticky top-0 bg-[var(--bg-elevated)]'}>
                <span className="text-left">Mod</span>
                <span>Total</span>
                <span>Textures</span>
                <span>Generated</span>
                <span>Assemblies</span>
                <span>Other</span>
                <span>Duplicates</span>
              </div>
              {visible.map(row => (
                <div key={row.modKey} className={columns + ' border-b border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'}>
                  <span className="min-w-0 text-left">
                    <span className="block truncate" title={row.name}>
                      {row.name} <small className="text-[var(--text-muted)]">{row.source}</small>
                    </span>
                    {row.frozenAt && (
                      <small className="text-[var(--text-muted)]">
                        Frozen {new Date(row.frozenAt).toLocaleDateString()}
                      </small>
                    )}
                  </span>
                  <span>{formatSize(rowTotal(row))}</span>
                  <span>{formatSize(row.textures)}</span>
                  <span>{formatSize(row.generated)}</span>
                  <span>{formatSize(row.assemblies)}</span>
                  <span>{formatSize(row.other)}</span>
                  <span>{row.duplicates ? formatSize(row.duplicates) : '—'}</span>
                </div>
              ))}
            </div>
          )}
        </>
      ))}
    </div>
  );
}
