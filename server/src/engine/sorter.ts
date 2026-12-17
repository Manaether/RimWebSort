import type {
  ModRecord,
  RimSortDbs,
  SortMovement,
  SortPreviewResult,
  UserRulesFile,
} from '../types.js';

const OFFICIAL_DLC_ORDER = [
  'ludeon.rimworld',
  'ludeon.rimworld.royalty',
  'ludeon.rimworld.ideology',
  'ludeon.rimworld.biotech',
  'ludeon.rimworld.anomaly',
  'ludeon.rimworld.odyssey',
];

const PRE_CORE_DEFAULT_IDS = new Set([
  'zetrith.prepatcher',
  'concordlib.concord',
  'brrainz.harmony',
  'ilyvion.loadingprogress',
  'me.samboycoding.betterloading',
  'fish.prepatcher',
]);

const PRE_CORE_SUBORDER: Record<string, number> = {
  'concordlib.concord': 0,
  'zetrith.prepatcher': 1,
  'brrainz.harmony': 2,
  'ilyvion.loadingprogress': 3,
  'me.samboycoding.betterloading': 4,
};

const OFFICIAL_SET = new Set(OFFICIAL_DLC_ORDER);

function collectMergedLists(
  idLower: string,
  mod: ModRecord | undefined,
  rimSortDbs: RimSortDbs,
  userRules: UserRulesFile
) {
  const comm = rimSortDbs.communityRules[idLower];
  const rsUser = rimSortDbs.rimSortUserRules[idLower];
  const localUser = userRules.rules[idLower];

  const loadAfter = [
    ...(mod?.loadAfter || []),
    ...(mod?.forceLoadAfter || []),
    ...(comm?.loadAfter || []),
    ...(rsUser?.loadAfter || []),
    ...(localUser?.loadAfter || []),
  ];
  const loadBefore = [
    ...(mod?.loadBefore || []),
    ...(mod?.forceLoadBefore || []),
    ...(comm?.loadBefore || []),
    ...(rsUser?.loadBefore || []),
    ...(localUser?.loadBefore || []),
  ];

  return {
    loadAfter,
    loadBefore,
    isLoadTop: Boolean(localUser?.loadTop || rsUser?.loadTop || comm?.loadTop),
    isLoadBottom: Boolean(localUser?.loadBottom || rsUser?.loadBottom || comm?.loadBottom),
    localLoadAfter: localUser?.loadAfter || [],
  };
}

function getTier(
  idLower: string,
  mod: ModRecord | undefined,
  merged: ReturnType<typeof collectMergedLists>
): number {
  if (idLower === 'ludeon.rimworld') return 1;
  if (OFFICIAL_SET.has(idLower) || mod?.source === 'official') return 2;

  const hasLoadAfterOfficial = merged.loadAfter.some((t) => OFFICIAL_SET.has(t));
  const hasLoadBeforeCore = merged.loadBefore.includes('ludeon.rimworld');

  if (
    PRE_CORE_DEFAULT_IDS.has(idLower) ||
    hasLoadBeforeCore ||
    (merged.isLoadTop && !hasLoadAfterOfficial)
  ) {
    return 0;
  }
  if (merged.isLoadTop && hasLoadAfterOfficial) return 3;
  if (merged.isLoadBottom) return 5;
  return 4;
}

export function sortLoadOrder(params: {
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  rimSortDbs: RimSortDbs;
  userRules: UserRulesFile;
  tieBreaker: 'preserveOrder' | 'alphabetical';
}): SortPreviewResult {
  const uniqueIds: string[] = [];
  const originalIndex = new Map<string, number>();
  for (const raw of params.activeIds) {
    const id = raw.toLowerCase();
    if (!originalIndex.has(id)) {
      originalIndex.set(id, uniqueIds.length);
      uniqueIds.push(id);
    }
  }

  const activeSet = new Set(uniqueIds);
  const adj = new Map<string, Set<string>>();
  const inDegree = new Map<string, number>();
  const tierMap = new Map<string, number>();
  const mergedMap = new Map<string, ReturnType<typeof collectMergedLists>>();

  for (const id of uniqueIds) {
    adj.set(id, new Set());
    inDegree.set(id, 0);
    const merged = collectMergedLists(id, params.catalogById[id], params.rimSortDbs, params.userRules);
    mergedMap.set(id, merged);
    tierMap.set(id, getTier(id, params.catalogById[id], merged));
  }

  let ruleCount = 0;
  const addEdge = (before: string, after: string) => {
    if (before === after || !activeSet.has(before) || !activeSet.has(after)) return;
    const neighbors = adj.get(before)!;
    if (!neighbors.has(after)) {
      neighbors.add(after);
      inDegree.set(after, (inDegree.get(after) || 0) + 1);
      ruleCount++;
    }
  };

  const presentOfficial = OFFICIAL_DLC_ORDER.filter((id) => activeSet.has(id));
  for (let i = 1; i < presentOfficial.length; i++) {
    addEdge(presentOfficial[i - 1], presentOfficial[i]);
  }

  const corePresent = activeSet.has('ludeon.rimworld');
  for (const id of uniqueIds) {
    const tier = tierMap.get(id)!;
    const merged = mergedMap.get(id)!;
    const explicitBeforeSet = new Set(merged.loadBefore);

    if (tier === 0 && corePresent) addEdge(id, 'ludeon.rimworld');
    if (tier >= 3 && corePresent && !explicitBeforeSet.has('ludeon.rimworld')) {
      addEdge('ludeon.rimworld', id);
    }
    if (tier >= 3) {
      for (const dlc of presentOfficial) {
        if (dlc !== 'ludeon.rimworld' && !explicitBeforeSet.has(dlc)) {
          addEdge(dlc, id);
        }
      }
    }
    if (tier === 5) {
      for (const other of uniqueIds) {
        const otherTier = tierMap.get(other)!;
        if (otherTier < 5) {
          const otherMerged = mergedMap.get(other)!;
          if (!explicitBeforeSet.has(other) && !otherMerged.loadAfter.includes(id)) {
            addEdge(other, id);
          }
        }
      }
    }
  }

  for (const id of uniqueIds) {
    const mod = params.catalogById[id];
    const merged = mergedMap.get(id)!;

    for (const target of merged.loadAfter) {
      if (activeSet.has(target)) {
        if (tierMap.get(id) === 0 && target === 'ludeon.rimworld' && !merged.localLoadAfter.includes(target)) {
          continue;
        }
        addEdge(target, id);
      }
    }

    for (const target of merged.loadBefore) {
      if (activeSet.has(target)) {
        addEdge(id, target);
      }
    }

    if (mod && !PRE_CORE_DEFAULT_IDS.has(id)) {
      const explicitBeforeSet = new Set(merged.loadBefore);
      const depIds = new Set<string>(mod.dependencies.map((d) => d.packageIdLower));

      if (mod.workshopId && params.rimSortDbs.steamByWorkshopId[mod.workshopId]) {
        for (const sDep of params.rimSortDbs.steamByWorkshopId[mod.workshopId].dependencies) {
          const linked = params.rimSortDbs.steamByWorkshopId[sDep.workshopId];
          if (linked?.packageIdLower) {
            depIds.add(linked.packageIdLower);
          }
        }
      }

      for (const depId of depIds) {
        if (!activeSet.has(depId)) continue;
        if (explicitBeforeSet.has(depId)) continue;
        if (tierMap.get(id)! < tierMap.get(depId)!) continue;
        addEdge(depId, id);
      }
    }
  }

  const compareNodes = (a: string, b: string): number => {
    const ta = tierMap.get(a)!;
    const tb = tierMap.get(b)!;
    if (ta !== tb) return ta - tb;

    if (ta === 0) {
      const pa = PRE_CORE_SUBORDER[a] ?? 50;
      const pb = PRE_CORE_SUBORDER[b] ?? 50;
      if (pa !== pb) return pa - pb;
    }

    if (ta === 2) {
      const oa = OFFICIAL_DLC_ORDER.indexOf(a);
      const ob = OFFICIAL_DLC_ORDER.indexOf(b);
      if (oa !== -1 && ob !== -1) return oa - ob;
    }

    if (params.tieBreaker === 'alphabetical') {
      const na = (params.catalogById[a]?.name || a).toLowerCase();
      const nb = (params.catalogById[b]?.name || b).toLowerCase();
      return na.localeCompare(nb);
    }
    return originalIndex.get(a)! - originalIndex.get(b)!;
  };

  const sortedIds: string[] = [];
  const placed = new Set<string>();
  const cycles: string[][] = [];

  const remaining = new Set(uniqueIds);
  while (remaining.size > 0) {
    const ready = [...remaining].filter((id) => (inDegree.get(id) || 0) === 0);
    if (ready.length > 0) {
      ready.sort(compareNodes);
      const next = ready[0];
      remaining.delete(next);
      placed.add(next);
      sortedIds.push(next);
      for (const neighbor of adj.get(next)!) {
        inDegree.set(neighbor, (inDegree.get(neighbor) || 0) - 1);
      }
    } else {
      const candidates = [...remaining].sort(compareNodes);
      const breaker = candidates[0];
      const cycle = findCycleFrom(breaker, remaining, adj);
      if (cycle.length > 1) cycles.push(cycle);

      remaining.delete(breaker);
      placed.add(breaker);
      sortedIds.push(breaker);
      for (const neighbor of adj.get(breaker)!) {
        inDegree.set(neighbor, Math.max(0, (inDegree.get(neighbor) || 0) - 1));
      }
    }
  }

  const moved: SortMovement[] = [];
  sortedIds.forEach((id, toIndex) => {
    const fromIndex = originalIndex.get(id)!;
    if (fromIndex !== toIndex) {
      moved.push({
        packageIdLower: id,
        name: params.catalogById[id]?.name || id,
        fromIndex,
        toIndex,
      });
    }
  });

  return {
    sortedIds,
    moved,
    cycles,
    ruleCount,
    tieBreaker: params.tieBreaker,
  };
}

function findCycleFrom(
  start: string,
  allowed: Set<string>,
  adj: Map<string, Set<string>>
): string[] {
  const visited = new Set<string>();
  const stack: string[] = [];

  const dfs = (node: string): string[] | null => {
    visited.add(node);
    stack.push(node);
    for (const next of adj.get(node) || []) {
      if (!allowed.has(next)) continue;
      if (next === start && stack.length > 1) {
        return [...stack, start];
      }
      if (!visited.has(next)) {
        const res = dfs(next);
        if (res) return res;
      }
    }
    stack.pop();
    return null;
  };

  return dfs(start) || [start];
}
