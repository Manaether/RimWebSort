import type {
  ModRecord,
  RimSortDbs,
  SortLockConflict,
  SortMovement,
  SortPreviewResult,
  UserRulesFile,
} from '../types.js';
import { CORE_ID, OFFICIAL_IDS, PRE_CORE_IDS, PRE_CORE_SUBORDER, type SortOption } from '#shared';
import { resolveRules } from './loadOrderRules.js';
import { resolveDependencies } from './dependencies.js';

export function sortLoadOrder(params: {
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  rimSortDbs: RimSortDbs;
  userRules: UserRulesFile;
  tieBreaker: SortOption;
  pinnedIds?: string[];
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
  const mergedMap = new Map<string, ReturnType<typeof resolveRules>>();

  for (const id of uniqueIds) {
    adj.set(id, new Set());
    inDegree.set(id, 0);
    const merged = resolveRules(id, params.catalogById[id], params.rimSortDbs, params.userRules);
    mergedMap.set(id, merged);
  }

  let ruleCount = 0;
  const edgeReasons = new Map<string, string>();
  const addEdge = (before: string, after: string, reason: string) => {
    if (before === after || !activeSet.has(before) || !activeSet.has(after)) return;
    const neighbors = adj.get(before)!;
    if (!neighbors.has(after)) {
      neighbors.add(after);
      inDegree.set(after, (inDegree.get(after) || 0) + 1);
      edgeReasons.set(`${before}\0${after}`, reason);
      ruleCount++;
    }
  };

  const presentOfficial = OFFICIAL_IDS.filter((id) => activeSet.has(id));
  for (let i = 1; i < presentOfficial.length; i++) {
    addEdge(presentOfficial[i - 1], presentOfficial[i], 'Official DLC ordering');
  }

  const corePresent = activeSet.has(CORE_ID);
  for (const id of uniqueIds) {
    const merged = mergedMap.get(id)!;
    const { tier } = merged;
    const explicitBeforeSet = new Set(merged.loadBefore);

    if (tier === 0 && corePresent && !merged.loadAfter.includes(CORE_ID)) {
      addEdge(id, CORE_ID, 'Pre-Core framework ordering');
    }
    if (tier >= 3 && corePresent && !explicitBeforeSet.has(CORE_ID)) {
      addEdge(CORE_ID, id, 'Core must load before mods');
    }
    if (tier >= 3) {
      for (const dlc of presentOfficial) {
        if (dlc !== CORE_ID && !explicitBeforeSet.has(dlc)) {
          addEdge(dlc, id, 'Official DLCs must load before mods');
        }
      }
    }
    if (tier === 5) {
      for (const other of uniqueIds) {
        const otherTier = mergedMap.get(other)!.tier;
        if (otherTier < 5) {
          const otherMerged = mergedMap.get(other)!;
          if (!explicitBeforeSet.has(other) && !otherMerged.loadAfter.includes(id)) {
            addEdge(other, id, 'Late-load (loadBottom) ordering');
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
        addEdge(target, id, 'Explicit loadAfter rule');
      }
    }

    for (const target of merged.loadBefore) {
      if (activeSet.has(target)) {
        addEdge(id, target, 'Explicit loadBefore rule');
      }
    }

    if (mod && !PRE_CORE_IDS.has(id)) {
      const explicitBeforeSet = new Set(merged.loadBefore);
      for (const depId of resolveDependencies(mod, params.rimSortDbs).keys()) {
        if (!activeSet.has(depId)) continue;
        if (explicitBeforeSet.has(depId)) continue;
        if (merged.tier < mergedMap.get(depId)!.tier) continue;
        addEdge(depId, id, 'Dependency requirement');
      }
    }
  }

  const compareNodes = (a: string, b: string): number => {
    const ta = mergedMap.get(a)!.tier;
    const tb = mergedMap.get(b)!.tier;
    if (ta !== tb) return ta - tb;

    if (ta === 0) {
      const pa = PRE_CORE_SUBORDER[a] ?? 50;
      const pb = PRE_CORE_SUBORDER[b] ?? 50;
      if (pa !== pb) return pa - pb;
    }

    if (ta === 2) {
      const oa = OFFICIAL_IDS.indexOf(a);
      const ob = OFFICIAL_IDS.indexOf(b);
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

  const pinnedInput = new Set((params.pinnedIds || []).map((id) => id.toLowerCase()));
  const pinnedActiveIds = uniqueIds.filter((id) => pinnedInput.has(id));
  const pinnedSet = new Set(pinnedActiveIds);

  let finalIds = sortedIds;
  let lockConflicts: SortLockConflict[] | undefined;

  if (pinnedSet.size > 0) {
    const unlockedSorted = sortedIds.filter((id) => !pinnedSet.has(id));
    let unlockedCursor = 0;
    finalIds = uniqueIds.map((id) => (pinnedSet.has(id) ? id : unlockedSorted[unlockedCursor++]));

    const finalIndex = new Map<string, number>();
    finalIds.forEach((id, idx) => finalIndex.set(id, idx));

    const modName = (id: string) => params.catalogById[id]?.name || id;
    const seenConflicts = new Set<string>();
    lockConflicts = [];

    const recordConflict = (
      lockedModId: string,
      relatedModId: string,
      direction: 'mustLoadAfter' | 'mustLoadBefore',
      reason: string
    ) => {
      const key = `${lockedModId}\0${relatedModId}\0${direction}`;
      if (seenConflicts.has(key)) return;
      seenConflicts.add(key);
      lockConflicts!.push({
        lockedModId,
        lockedModName: modName(lockedModId),
        lockedIndex: finalIndex.get(lockedModId)!,
        relatedModId,
        relatedModName: modName(relatedModId),
        direction,
        reason,
      });
    };

    for (const [before, neighbors] of adj.entries()) {
      const beforeIdx = finalIndex.get(before)!;
      for (const after of neighbors) {
        const afterIdx = finalIndex.get(after)!;
        if (beforeIdx <= afterIdx) continue;
        if (!pinnedSet.has(before) && !pinnedSet.has(after)) continue;

        const ruleReason = edgeReasons.get(`${before}\0${after}`) || 'Load order rule';
        if (pinnedSet.has(after)) {
          recordConflict(
            after,
            before,
            'mustLoadAfter',
            `${modName(after)} is pinned before ${modName(before)} (${ruleReason})`
          );
        }
        if (pinnedSet.has(before)) {
          recordConflict(
            before,
            after,
            'mustLoadBefore',
            `${modName(before)} is pinned after ${modName(after)} (${ruleReason})`
          );
        }
      }
    }
  }

  const moved: SortMovement[] = [];
  finalIds.forEach((id, toIndex) => {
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
    sortedIds: finalIds,
    moved,
    cycles,
    ruleCount,
    tieBreaker: params.tieBreaker,
    ...(pinnedActiveIds.length > 0
      ? {
          pinnedIds: pinnedActiveIds,
          lockConflicts,
        }
      : {}),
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
