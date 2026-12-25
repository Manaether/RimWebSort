import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Loader2,
  Network,
  RefreshCw,
} from 'lucide-react';
import type { DependencyGraphResponse } from '#shared';
import { api } from '../../api';
import {
  computeLayers,
  layoutRadial,
  ringColor,
  selectFocusSubgraph,
} from '../../utils/dependencyGraphView';
import { tierLabel } from '../../utils/dependencyWheel';
import { GraphCanvas } from './GraphCanvas';
import { ModalShell } from './ModalShell';

export type GraphEvidence = { type: 'cycle'; ids: string[] } | { type: 'conflict'; ids: string[]; key: string };

interface DependencyGraphModalProps {
  activeIds: string[];
  focusIds: string[];
  evidence?: GraphEvidence;
  onExplain: (id?: string) => void;
  onAnalyze: (id?: string) => void;
  onClose: () => void;
  onInspect: (id: string) => void;
}

export const DependencyGraphModal: React.FC<DependencyGraphModalProps> = ({
  activeIds,
  focusIds,
  evidence,
  onExplain,
  onAnalyze,
  onClose,
  onInspect,
}) => {
  const [graph, setGraph] = useState<DependencyGraphResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState('');
  const [focusMode, setFocusMode] = useState(Boolean(evidence));
  const [hidden, setHidden] = useState<Set<number>>(() => new Set());
  const toggleTier = (layer: number) => setHidden(prev => {
    const next = new Set(prev);
    if (next.has(layer)) next.delete(layer);
    else next.add(layer);
    return next;
  });

  // Refetch whenever the active set changes; reloading on demand via reloadKey.
  const activeKey = activeIds.join('\u0000');
  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .dependencyGraph(activeIds)
      .then((result) => {
        if (!cancelled) setGraph(result);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey, activeKey]);

  // focusIds arrives as a fresh array from the dashboard each render; keying
  // the memo on content stops the canvas from resetting its view every time
  // the parent re-renders with a structurally identical selection.
  const focusKey = focusIds.join('\u0000');
  const scopedIds = useMemo(() => {
    if (!graph) return new Set<string>();
    if (focusMode) {
      const sub = selectFocusSubgraph(graph, focusIds);
      if (sub.size > 0) return sub;
    }
    return new Set(graph.nodes.map((n) => n.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, focusMode, focusKey]);

  const layers = useMemo(
    () => (graph ? computeLayers(graph, scopedIds) : new Map<string, number>()),
    [graph, scopedIds]
  );
  const layout = useMemo(
    () => layoutRadial(scopedIds, layers, graph?.edges ?? [], hidden),
    [graph, scopedIds, layers, hidden]
  );
  const visibleIds = useMemo(() => new Set(layout.positions.keys()), [layout]);

  const normalizedQuery = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!graph) return null;
    if (!normalizedQuery) return evidence && focusMode ? new Set(focusIds) : null;
    const set = new Set<string>();
    for (const n of graph.nodes) {
      if (!visibleIds.has(n.id)) continue;
      const haystack = `${n.id} ${n.name} ${n.workshopId ?? ''}`.toLowerCase();
      if (haystack.includes(normalizedQuery)) set.add(n.id);
    }
    return set;
  }, [normalizedQuery, graph, visibleIds, evidence, focusMode, focusKey]);

  const visibleEdges = useMemo(() => {
    if (!graph) return [];
    return graph.edges.filter(
      (e) => visibleIds.has(e.from) && visibleIds.has(e.to)
    );
  }, [graph, visibleIds]);

  return (
    <ModalShell
      title="Dependency Graph"
      subtitle={
        graph
          ? `${visibleIds.size} of ${graph.nodes.length} mods · ${visibleEdges.length} links`
          : 'Resolving catalog…'
      }
      maxWidth="max-w-6xl"
      resizable
      fluid
      onClose={onClose}
    >
      {error && (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <AlertTriangle size={28} style={{ color: 'var(--danger)' }} />
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="rounded-md border px-3 py-1.5 text-xs font-medium"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <RefreshCw size={12} className="inline mr-1" /> Retry
          </button>
        </div>
      )}

      {!error && !graph && (
        <div className="flex items-center justify-center gap-2 py-10 text-sm" style={{ color: 'var(--text-muted)' }}>
          <Loader2 size={16} className="animate-spin" /> Building graph…
        </div>
      )}

      {!error && graph && (
        <>
          {evidence && focusMode && (
            <div className="mb-2 flex items-center gap-2 text-xs">
              {evidence.type === 'cycle' ? (
                <span className="font-medium text-[var(--warning)]">Sort cycle · orange arrows mean “must load before”</span>
              ) : (
                <span className="max-w-[50%] truncate font-medium text-[var(--accent)]" title={evidence.key}>
                  Shared content · {evidence.key}
                </span>
              )}
              <span className="truncate text-[var(--text-secondary)]" title={focusIds.join(' · ')}>
                {focusIds.join(' · ')}
              </span>
            </div>
          )}
          <div className="flex shrink-0 flex-wrap items-center gap-2 pb-3">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, package ID or Workshop ID…"
              className="flex-1 rounded-md border bg-transparent px-3 py-1.5 text-sm outline-none"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
            {focusIds.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setHidden(new Set());
                  setFocusMode((f) => !f);
                }}
                className="rounded-md border px-3 py-1.5 text-xs font-medium"
                style={{
                  borderColor: 'var(--border-subtle)',
                  background: focusMode ? 'var(--accent)' : 'transparent',
                  color: focusMode ? 'var(--accent-fg)' : 'var(--text-secondary)',
                }}
              >
                <Network size={12} className="inline mr-1" />
                Focus selection ({focusIds.length})
              </button>
            )}
            <button type="button" className="tool-button outlined" onClick={() => onAnalyze()}>
              Scan conflicts
            </button>
            <button type="button" className="tool-button outlined" onClick={() => onExplain()}>
              Explain order
            </button>
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="rounded-md border px-3 py-1.5 text-xs font-medium"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <RefreshCw size={12} />
            </button>
          </div>

          {layout.bands.length > 0 && (
            <div className="flex shrink-0 items-center gap-2 pb-2" role="group" aria-label="Visible tiers">
              <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto">
                {layout.bands.map(({ layer, ids }) => {
                  const shown = !hidden.has(layer);
                  const Icon = shown ? Eye : EyeOff;
                  const color = ringColor(layer);
                  return (
                    <button key={layer} type="button" aria-pressed={shown}
                      aria-label={tierLabel(layer)} title={`${shown ? 'Hide' : 'Show'} ${tierLabel(layer)}`}
                      onClick={() => toggleTier(layer)}
                      className="flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
                      style={{
                        borderColor: shown ? color + '88' : 'var(--border-subtle)',
                        background: shown ? color + '14' : 'transparent',
                        color: shown ? 'var(--text-primary)' : 'var(--text-muted)',
                      }}>
                      <Icon size={13} color={shown ? color : undefined} />
                      {tierLabel(layer)}
                      <span style={{ color: 'var(--text-muted)' }}>{ids.length}</span>
                    </button>
                  );
                })}
              </div>
              <button type="button" className="shrink-0 rounded px-2 py-1 text-xs disabled:opacity-40"
                style={{ color: 'var(--text-secondary)' }} disabled={!hidden.size}
                onClick={() => setHidden(new Set())}>Show all</button>
            </div>
          )}

          {layout.bands.length === 0 ? (
            <div
              className="rounded-lg border py-10 text-center text-sm"
              style={{
                borderColor: 'var(--border-subtle)',
                background: 'var(--bg-elevated)',
                color: 'var(--text-muted)',
              }}
            >
              {focusMode && focusIds.length > 0
                ? 'No linked mods found for the selection.'
                : 'No mods in the catalog.'}
            </div>
          ) : (
            <GraphCanvas
              graph={graph}
              visibleIds={visibleIds}
              layout={layout}
              hidden={hidden}
              onRevealTier={toggleTier}
              matches={matches}
              sortCycle={evidence?.type === 'cycle' && focusMode ? evidence.ids : undefined}
              onExplain={onExplain}
              onAnalyze={onAnalyze}
              onInspect={onInspect}
              onClose={onClose}
            />
          )}

          {(graph.missing.length > 0 || graph.cycles.length > 0) && (
            <div className="flex flex-wrap gap-x-5 gap-y-1 pt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
              {graph.missing.length > 0 && (
                <span>
                  <AlertTriangle size={12} className="inline mr-1" style={{ color: 'var(--danger)' }} />
                  {graph.missing.length} missing {graph.missing.length === 1 ? 'dependency' : 'dependencies'}
                </span>
              )}
              {graph.cycles.length > 0 && (
                <span>
                  <AlertTriangle size={12} className="inline mr-1" style={{ color: 'var(--warning)' }} />
                  {graph.cycles.length} dependency cycle{graph.cycles.length === 1 ? '' : 's'}
                </span>
              )}
              <span className="ml-auto">Edges point from a mod to its dependency · click a node for details</span>
            </div>
          )}
        </>
      )}
    </ModalShell>
  );
};
