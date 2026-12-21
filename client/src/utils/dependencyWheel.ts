import type { DependencyGraphEdge } from '#shared';
import type { GraphLayout, GraphNodePosition } from './dependencyGraphView';

export interface TierBand {
  layer: number;
  inner: number;
  outer: number;
  ids: string[];
}

export interface WheelLayout extends GraphLayout {
  layers: Map<string, number>;
  bands: TierBand[];
  parents: Map<string, string>;
  /** Angle of the shared spoke beside a stack of siblings. */
  stems: Map<string, number>;
}

const ROW = 68;
const PITCH = 76;
const SWEEP = Math.PI * 1.77; // Leave the top clear for the tier labels.
const START = Math.PI / 2 - SWEEP / 2;

/**
 * Use the most specific requirement as the parent. A common framework is
 * less informative than a mod-specific library at the same depth. Secondary
 * dependencies are still routed, but cannot pull a branch out of its sector.
 */
function chooseParents(edges: DependencyGraphEdge[], ids: Set<string>, layers: Map<string, number>) {
  const options = new Map<string, Set<string>>();
  const usage = new Map<string, number>();
  for (const { from, to, kind } of edges) {
    if (kind !== 'dependency' || !ids.has(from) || !ids.has(to)) continue;
    if (layers.get(to)! >= layers.get(from)!) continue;
    const set = options.get(from) ?? new Set<string>();
    if (!set.has(to)) usage.set(to, (usage.get(to) ?? 0) + 1);
    set.add(to);
    options.set(from, set);
  }
  const parents = new Map<string, string>();
  for (const [id, targets] of options) {
    const [parent] = [...targets].sort((a, b) =>
      layers.get(b)! - layers.get(a)! || usage.get(a)! - usage.get(b)! || (a < b ? -1 : 1)
    );
    parents.set(id, parent);
  }
  return parents;
}

/** Pack a forest into angular sectors. All passes are iterative, even for long chains. */
export function layoutRadial(
  scopedIds: Set<string>,
  layers: Map<string, number>,
  edges: DependencyGraphEdge[],
  hidden = new Set<number>()
): WheelLayout {
  // Keep the original depth for labels and toggles. Only visible tiers
  // occupy radial space or participate in choosing the routing forest.
  const visibleIds = new Set([...scopedIds].filter(id => !hidden.has(layers.get(id)!)));
  const parents = chooseParents(edges, visibleIds, layers);
  const positions = new Map<string, GraphNodePosition>();
  const stems = new Map<string, number>();
  const children = new Map<string | undefined, string[]>();
  const bands: TierBand[] = [];
  for (const id of [...scopedIds].sort()) {
    const layer = layers.get(id)!;
    const band = bands[layer] ??= { layer, inner: 0, outer: 0, ids: [] };
    band.ids.push(id);
    if (!visibleIds.has(id)) continue;
    const parent = parents.get(id);
    const group = children.get(parent) ?? [];
    group.push(id);
    children.set(parent, group);
  }

  // Size each band independently. A dense outer tier should never push
  // the frameworks out of the centre. Weight the roots by their descendants.
  const weights = new Map<string, number>();
  for (let i = bands.length - 1; i >= 0; i--) {
    for (const id of bands[i].ids) {
      const weight = children.get(id)?.reduce((sum, child) => sum + weights.get(child)!, 0) ?? 0;
      weights.set(id, Math.max(1, weight));
    }
  }

  let radius = 0;
  const angles = new Map<string, number>();
  for (const band of bands) {
    if (hidden.has(band.layer)) continue;
    // Hiding an intermediate tier can leave both new roots and branches
    // attached to a more distant requirement in the same visible band.
    const families = new Map<string | undefined, string[]>();
    for (const id of band.ids) {
      const parent = parents.get(id);
      const family = families.get(parent) ?? [];
      family.push(id);
      families.set(parent, family);
    }
    const targetAngle = (parent?: string) => parent === undefined ? START + SWEEP : angles.get(parent)!;
    const groups = [...families].sort(([a], [b]) => targetAngle(a) - targetAngle(b)).map(([parent, ids]) => {
      const branches = ids.filter(id => children.has(id));
      const leaves = ids.filter(id => !children.has(id));
      const columns = branches.map(id => [id]);
      const capacity = Math.ceil(Math.sqrt(band.ids.length / 4));
      const height = Math.min(capacity, Math.max(1, Math.ceil(leaves.length / 2)));
      // Shorter stacks at the ends break up the silhouette of large families.
      for (let i = 0; i < leaves.length;) {
        const n = Math.max(1, height - (columns.length % 3 === 0 && height >= 3 ? 1 : 0));
        columns.push(leaves.slice(i, i + n));
        i += n;
      }
      return { parent, columns };
    });

    const columns = groups.flatMap(group => group.columns);
    const rows = columns.reduce((max, col) => Math.max(max, col.length), 1);
    band.inner = radius;
    const minRadius = radius + (radius === 0 ? 110 : 92);
    // Keep continuing branches near the next tier. Shorter terminal
    // stacks sit closer to the incoming lane, away from those branches.
    const back = (col: string[]) =>
      ROW * (rows - col.length) * (children.has(col[0]) ? 1 : 0.35);
    // Find the smallest starting radius with enough circumference for
    // every column, accounting for the shorter stacks starting farther out.
    let lo = minRadius;
    let hi = Math.max(lo, Math.ceil(columns.length * PITCH / SWEEP));
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      const span = columns.reduce((sum, col) => sum + PITCH / (mid + back(col)), 0);
      if (span <= SWEEP) hi = mid;
      else lo = mid + 1;
    }
    const firstRadius = (col: string[]) => lo + back(col);
    radius = lo + ROW * (rows - 1) + 38;
    band.outer = radius;
    const width = (col: string[]) => PITCH / firstRadius(col);
    const free = SWEEP - columns.reduce((sum, col) => sum + width(col), 0);
    const total = band.ids.reduce((sum, id) => sum + weights.get(id)!, 0);

    // Pack in parent order. Clamp each family's desired centre between
    // its previous neighbour and the space reserved for remaining families.
    let cursor = START;
    let slack = free;
    for (const { parent, columns: family } of groups) {
      const span = family.reduce((sum, col) => sum + width(col), 0);
      const gap = parent === undefined ? 0 : Math.min(0.06, free * 0.45 / columns.length);
      const offset = parent === undefined ? 0 : angles.get(parent)! - cursor - (span + gap * family.length) / 2;
      const shift = Math.max(0, Math.min(offset, slack - gap * family.length));
      cursor += shift;
      slack -= shift;
      for (const col of family) {
        const extra = parent === undefined
          ? Math.min(slack, free * col.reduce((sum, id) => sum + weights.get(id)!, 0) / total)
          : Math.min(slack, gap);
        const step = width(col) + extra;
        const mid = cursor + step / 2;
        const stacked = col.length > 1 && parent !== undefined;
        col.forEach((id, i) => {
          const r = firstRadius(col) + ROW * i;
          const theta = stacked ? mid + 10 / r : mid;
          if (stacked) stems.set(id, mid - 21 / firstRadius(col));
          angles.set(id, theta);
          positions.set(id, { x: r * Math.cos(theta), y: r * Math.sin(theta) });
        });
        cursor += step;
        slack -= extra;
      }
    }
  }
  const size = radius * 2;
  return { positions, width: size, height: size, bands, parents, stems, layers };
}

export const tierLabel = (layer: number) => layer === 0 ? 'Base' : `Tier ${layer}`;
