import { useCallback, useMemo, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Files, Network, RefreshCw, X } from 'lucide-react';
import type { ContentConflict, ContentConflictKind, ModRecord } from '#shared';
import { api } from '../../api';
import { useReport } from '../../hooks/useReport';
import { CONFLICT_LABELS, filterConflicts, type ConflictFilter } from '../../utils/contentConflicts';
import { ModalShell } from './ModalShell';

interface ConflictAnalyzerProps {
  activeIds: string[];
  catalogById: Record<string, Pick<ModRecord, 'name'>>;
  initialFocusId?: string;
  dismissed: ReadonlySet<string>;
  onToggleDismissed: (id: string) => void;
  onOpenGraph: (ids: string[], label: string) => void;
  onInspect: (id: string) => void;
  onClose: () => void;
}

const PAGE_SIZE = 60;
const kinds = Object.keys(CONFLICT_LABELS) as ContentConflictKind[];

export function ConflictAnalyzerModal({
  activeIds, catalogById, initialFocusId, dismissed, onToggleDismissed, onOpenGraph, onInspect, onClose,
}: ConflictAnalyzerProps) {
  // A library refresh can change content without changing the draft.
  const scan = useCallback((signal: AbortSignal) =>
    api.contentConflicts(activeIds, signal), [activeIds, catalogById]);
  const { report, loading, error, reload } = useReport(scan, 'Scanning for mod conflicts…');
  const [filter, setFilter] = useState<ConflictFilter>({
    kind: 'all', query: '', focusId: initialFocusId, showDismissed: false,
  });
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<string>();
  const { rows, counts, total, hidden } = useMemo(() =>
    filterConflicts(report?.conflicts ?? [], catalogById, dismissed, filter),
    [report, catalogById, dismissed, filter]);
  const maxPage = Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1);
  const current = Math.min(maxPage, page);
  const visible = rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const selected = visible.find(row => row.id === selection) ?? visible[0];
  const positions = useMemo(() => new Map(activeIds.map((id, i) => [id, i + 1])), [activeIds]);
  function change(patch: Partial<ConflictFilter>) {
    setFilter(prev => ({ ...prev, ...patch }));
    setPage(0);
    setSelection(undefined);
  }
  return (
    <ModalShell title="Conflict analyzer" maxWidth="max-w-6xl" fluid resizable onClose={onClose}
      subtitle="Static comparison of active mod files in draft order">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="mr-auto text-[var(--text-secondary)]" role="status">
          {loading ? 'Scanning active mods…' : report
            ? `${report.scannedMods} mods · ${report.scannedFiles} files · ${report.conflicts.length} overlaps`
            : 'Scan unavailable'}
        </span>
        <button type="button" className="tool-button outlined" disabled={loading} onClick={reload}>
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Rescan
        </button>
        <button type="button" className="tool-button" onClick={onClose}>{loading ? 'Cancel scan' : 'Close'}</button>
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-[var(--danger)]">{error}</p>}
      {report && !loading && (
        <>
          {(report.truncated || report.warnings.length > 0) && (
            <details className="my-2 max-h-32 shrink-0 overflow-auto rounded-md bg-[var(--warning-bg)] p-2 text-xs text-[var(--warning)]">
              <summary className="cursor-pointer">Scan limitations ({report.warnings.length}){report.truncated && ' · Partial results'}</summary>
              <ul className="mt-1 list-disc pl-5">{report.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </details>
          )}
          <div className="my-2 flex flex-wrap items-center gap-2">
            {filter.focusId && (
              <button className="tool-button outlined" onClick={() => change({ focusId: undefined })} title="Include all active mods">
                {catalogById[filter.focusId]?.name ?? filter.focusId} <X size={14} />
              </button>
            )}
            <input type="search" aria-label="Filter overlaps" placeholder="Search mod, file, definition or patch target"
              className="min-w-40 flex-1 rounded-md border border-[var(--border-subtle)] bg-transparent px-3 py-1.5 text-xs"
              value={filter.query} onChange={event => change({ query: event.target.value })} />
            <button type="button" className="tool-button outlined" aria-pressed={filter.showDismissed}
              onClick={() => change({ showDismissed: !filter.showDismissed, kind: 'all' })}>
              {filter.showDismissed ? 'Back to open findings' : `Dismissed (${hidden})`}
            </button>
          </div>
          <div className="mb-3 flex flex-wrap gap-1">
            {(['all', ...kinds] as const).map(kind => (
              <button type="button" key={kind} aria-pressed={kind === filter.kind}
                className="tool-button aria-pressed:bg-[var(--bg-selected)] aria-pressed:text-[var(--accent)]"
                onClick={() => change({ kind })}>
                {kind === 'all' ? `All (${total})` : `${CONFLICT_LABELS[kind]} (${counts[kind] ?? 0})`}
              </button>
            ))}
          </div>
          {!selected ? (
            <p className="my-auto text-center text-sm text-[var(--text-secondary)]">
              {report.conflicts.length ? 'No findings in this view.' : 'No overlapping items found in the files scanned.'}
            </p>
          ) : (
            <div className="grid min-h-0 flex-1 gap-3 grid-rows-[2fr_3fr] md:grid-cols-[2fr_3fr] md:grid-rows-1">
              <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)]">
                <div className="min-h-0 flex-1 overflow-y-auto" key={current}>
                  {visible.map(({ id, match }) => (
                    <button key={id} type="button" aria-pressed={selected.id === id}
                      className="block w-full border-b border-[var(--border-subtle)] p-3 text-left hover:bg-[var(--bg-hover)] aria-pressed:bg-[var(--bg-selected)]"
                      onClick={() => setSelection(id)}>
                      <span className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                        {match.severity === 'warning'
                          ? <AlertTriangle size={13} className="text-[var(--warning)]" aria-label="Warning" />
                          : <Files size={13} />}
                        {CONFLICT_LABELS[match.kind]} · {match.participants.length} mods
                      </span>
                      <span className="mt-1 block truncate text-xs font-medium">{match.key}</span>
                    </button>
                  ))}
                </div>
                {maxPage > 0 && (
                  <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-2 text-xs">
                    <button className="tool-button" disabled={!current} aria-label="Previous results" onClick={() => setPage(current - 1)}><ChevronLeft size={16} /></button>
                    {current + 1} / {maxPage + 1}
                    <button className="tool-button" disabled={current === maxPage} aria-label="Next results" onClick={() => setPage(current + 1)}><ChevronRight size={16} /></button>
                  </div>
                )}
              </div>
              <ConflictEvidence key={selected.id} match={selected.match} positions={positions} catalogById={catalogById}
                onInspect={onInspect} onOpenGraph={onOpenGraph} dismissed={filter.showDismissed}
                onToggle={() => onToggleDismissed(selected.id)} />
            </div>
          )}
        </>
      )}
    </ModalShell>
  );
}

function ConflictEvidence({ match, positions, catalogById, onInspect, onOpenGraph, dismissed, onToggle }:
  Pick<ConflictAnalyzerProps, 'catalogById' | 'onInspect' | 'onOpenGraph'> & {
    match: ContentConflict; positions: Map<string, number>; dismissed: boolean; onToggle: () => void;
  }) {
  return (
    <section className="min-h-0 min-w-0 space-y-3 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 text-xs">
      <p className="font-semibold" style={{ color: match.severity === 'warning' ? 'var(--warning)' : 'var(--text-secondary)' }}>
        {match.severity === 'warning' ? 'Potential conflict' : 'Possible intentional overlap'}
      </p>
      <h3 className="break-all text-sm font-semibold">{match.key}</h3>
      <p className="leading-relaxed">{match.reason}</p>
      <p className="text-[var(--text-secondary)]">
        {match.likelyWinner ? 'The predicted override depends on the draft order. Runtime behavior can differ.'
          : 'File inspection alone cannot establish a winner.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <button className="tool-button outlined" type="button"
          onClick={() => onOpenGraph(match.participants.map(p => p.id), match.key)}>
          <Network size={14} /> Show in graph
        </button>
        <button className="tool-button" type="button" onClick={onToggle}>{dismissed ? 'Restore finding' : 'Dismiss for this session'}</button>
      </div>
      <ol className="space-y-2">
        {match.participants.map(({ id, files }) => (
          <li key={id} className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="tabular-nums text-[var(--text-muted)]">#{positions.get(id)}</span>
              <button className="break-all text-left font-semibold hover:underline" onClick={() => onInspect(id)}>
                {catalogById[id]?.name ?? id}
              </button>
              {match.likelyWinner === id && <span className="text-[var(--accent)]">Likely override</span>}
            </div>
            <p className="my-1 break-all text-[var(--text-muted)]">{id}</p>
            {files.map(file => <code key={file} className="block break-all text-[11px]">{file}</code>)}
          </li>
        ))}
      </ol>
    </section>
  );
}
