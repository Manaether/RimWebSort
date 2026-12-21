import type {
  DependencyGraphEdge,
  DependencyEdgeKind,
  DependencyEdgeSource,
  DependencyGraphMissingNode,
  DependencyGraphResponse,
  DependencyGraphNode,
} from '#shared';
import type { ModRecord, RimSortDbs, UserRulesFile } from '../types.js';
import { resolveDependencies } from './dependencies.js';
import { resolveRules } from './loadOrderRules.js';

const MAX_REPORTED_CYCLES = 50;

/**
 * Builds the full dependency graph using the same resolver as sorting:
 * About.xml declarations merged with RimSort Steam DB entries.
 * Dependency edges point from the dependent mod to its dependency.
 */
export function buildDependencyGraph(params: {
  catalogById: Record<string, ModRecord>;
  rimSortDbs: RimSortDbs;
  userRules?: UserRulesFile;
  activeIds: string[];
}): DependencyGraphResponse {
  const { catalogById, rimSortDbs, userRules = { rules: {}, ignoredMods: [] } } = params;
  const activeSet = new Set(params.activeIds.map((id) => id.toLowerCase()));
  const sortedIds = Object.keys(catalogById).sort();

  const nodes: DependencyGraphNode[] = sortedIds.map((id) => ({
    id,
    name: catalogById[id].name,
    workshopId: catalogById[id].workshopId,
    active: activeSet.has(id),
    modKey: catalogById[id].modKey,
    hasPreview: catalogById[id].hasPreview,
  }));

  const edges: DependencyGraphEdge[] = [];
  const missingById = new Map<string, DependencyGraphMissingNode>();
  const adjacency = new Map<string, string[]>();
  const seenPairs = new Map<string, DependencyGraphEdge>();

  const addEdge = (
    from: string,
    to: string,
    kind: DependencyEdgeKind,
    source: DependencyEdgeSource
  ): void => {
    if (from === to) return;
    const key = `${kind}:${from}\u0000${to}`;
    const existing = seenPairs.get(key);
    if (existing) {
      // The opposite side may declare the same conflict in About.xml.
      if (source === 'aboutXml') existing.source = source;
      return;
    }
    const edge = { from, to, kind, source };
    seenPairs.set(key, edge);
    edges.push(edge);
    if (kind === 'dependency') {
      const list = adjacency.get(from);
      if (list) list.push(to);
      else adjacency.set(from, [to]);
    }
  };

  for (const modId of sortedIds) {
    const mod = catalogById[modId];
    const aboutDepIds = new Set(mod.dependencies.map((dep) => dep.packageIdLower));
    for (const [depId, dep] of resolveDependencies(mod, rimSortDbs)) {
      addEdge(modId, depId, 'dependency', aboutDepIds.has(depId) ? 'aboutXml' : 'rimSortDb');
      if (!catalogById[depId]) {
        const existing = missingById.get(depId);
        if (existing) {
          existing.requiredBy.push(modId);
        } else {
          missingById.set(depId, {
            id: depId,
            name: dep.displayName,
            workshopId: dep.workshopId,
            requiredBy: [modId],
          });
        }
      }
    }
    const declared = new Set(mod.incompatibleWith);
    for (const raw of resolveRules(modId, mod, rimSortDbs, userRules).incompatibleWith) {
      const other = raw.toLowerCase();
      if (!other) continue;
      // Canonical orientation so both sides declare the same pair once.
      const from = modId < other ? modId : other;
      const to = modId < other ? other : modId;
      addEdge(from, to, 'incompatibility', declared.has(raw) ? 'aboutXml' : 'rules');
    }
  }

  const cycles = findCycles(adjacency, sortedIds);
  return { nodes, edges, missing: [...missingById.values()], cycles };
}

/**
 * Report a representative shortest cycle for each closing edge, up to the
 * display limit. Each search visits a node at most once and uses no recursion.
 * Sorting the neighbours stabilizes ties when XML declaration order changes.
 */
function findCycles(
  adjacency: Map<string, string[]>,
  sortedIds: string[]
): string[][] {
  const cycles: string[][] = [];
  const seenKeys = new Set<string>();
  const incoming = new Set<string>();
  for (const targets of adjacency.values()) {
    targets.sort();
    for (const id of targets) incoming.add(id);
  }

  for (const start of sortedIds) {
    if (!incoming.has(start) || !adjacency.has(start)) continue;
    const queue = [start];
    const parent = new Map([[start, start]]);
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];
      for (const next of adjacency.get(current) ?? []) {
        if (next !== start) {
          if (adjacency.has(next) && !parent.has(next)) {
            parent.set(next, current);
            queue.push(next);
          }
          continue;
        }

        // Rotate the distinct vertices first. Only the canonical first ID
        // should be repeated when closing the directed path.
        const path = [current];
        while (path.at(-1) !== start) path.push(parent.get(path.at(-1)!)!);
        path.reverse();
        const minId = path.reduce((min, id) => (id < min ? id : min));
        const offset = path.indexOf(minId);
        const cycle = [...path.slice(offset), ...path.slice(0, offset), minId];
        const key = JSON.stringify(cycle);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        cycles.push(cycle);
        if (cycles.length === MAX_REPORTED_CYCLES) return cycles;
      }
    }
  }
  return cycles;
}
