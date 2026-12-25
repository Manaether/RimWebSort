import type {
  ModRecord,
  RimSortDbs,
  SortConstraint,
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
  const incoming = new Map<string, Map<string, SortConstraint>>();
  const inDegree = new Map<string, number>();
  const mergedMap = new Map<string, ReturnType<typeof resolveRules>>();

  for (const id of uniqueIds) {
    adj.set(id, new Set());
    incoming.set(id, new Map());
    inDegree.set(id, 0);
    const merged = resolveRules(id, params.catalogById[id], params.rimSortDbs, params.userRules);
    mergedMap.set(id, merged);
  }

  let ruleCount = 0;
  const constraints: SortConstraint[] = [];
  const addEdge = (
    before: string, after: string, reason: string,
    source: SortConstraint['source'] = 'builtin', editable?: SortConstraint['editable']
  ) => {
    if (before === after || !activeSet.has(before) || !activeSet.has(after)) return;
    // Each declaration deserves an explanation, but parallel rules impose
    // only one prerequisite and must be released together.
    const constraint = { before, after, source, reason, ...(editable ? { editable } : {}) };
    constraints.push(constraint);
    const neighbors = adj.get(before)!;
    if (!neighbors.has(after)) {
      neighbors.add(after);
      inDegree.set(after, (inDegree.get(after) || 0) + 1);
      incoming.get(after)!.set(before, constraint);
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
      // loadBefore Core is already recorded below under its actual source.
      if (PRE_CORE_IDS.has(id)) addEdge(id, CORE_ID, 'Pre-Core framework ordering');
      for (const { source, entry } of merged.origins) {
        if (entry.loadTop) addEdge(id, CORE_ID, 'Early loading (loadTop)', source,
          source === 'local' ? { modId: id, field: 'loadTop' } : undefined);
      }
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
    if (tier !== 5) continue;
    const bottomRules = merged.origins.filter(({ entry }) => entry.loadBottom);
    for (const other of uniqueIds) {
      const otherMerged = mergedMap.get(other)!;
      if (otherMerged.tier === 5 || explicitBeforeSet.has(other) || otherMerged.loadAfter.includes(id)) continue;
      for (const { source } of bottomRules) {
        addEdge(other, id, 'Late loading (loadBottom)', source,
          source === 'local' ? { modId: id, field: 'loadBottom' } : undefined);
      }
    }
  }

  for (const id of uniqueIds) {
    const mod = params.catalogById[id];
    const merged = mergedMap.get(id)!;

    for (const { source, entry, forced } of merged.origins) {
      for (const field of ['loadAfter', 'loadBefore'] as const) {
        const after = field === 'loadAfter';
        for (const target of new Set(entry[field])) {
          if (after && target === CORE_ID && !merged.loadAfter.includes(CORE_ID)) continue;
          const reason = forced ? (after ? 'forceLoadAfter' : 'forceLoadBefore') : field;
          addEdge(after ? target : id, after ? id : target, `Explicit ${reason} rule`, source,
            source === 'local' ? { modId: id, field, target } : undefined);
        }
      }
    }

    if (mod && !PRE_CORE_IDS.has(id)) {
      const explicitBeforeSet = new Set(merged.loadBefore);
      const seenDb = new Set<string>();
      resolveDependencies(mod, params.rimSortDbs, (depId, source) => {
        if (!activeSet.has(depId) || explicitBeforeSet.has(depId)) return;
        if (merged.tier < mergedMap.get(depId)!.tier) return;
        if (source === 'rimSortDb') {
          if (seenDb.has(depId)) return;
          seenDb.add(depId);
        }
        addEdge(depId, id, 'Dependency requirement', source);
      });
    }
  }

  const modName = (id: string) => params.catalogById[id]?.name || id;
  const compareNodes = (a: string, b: string): [number, string] => {
    const ta = mergedMap.get(a)!.tier;
    const tb = mergedMap.get(b)!.tier;
    if (ta !== tb) {
      const early = ta < tb ? a : b;
      const tier = Math.min(ta, tb);
      if (tier === 0 && PRE_CORE_IDS.has(early)) return [ta - tb, 'pre-Core framework priority'];
      if (tier === 0 && mergedMap.get(early)!.loadBefore.includes(CORE_ID)) return [ta - tb, 'loadBefore Core priority'];
      if (tier === 0 || tier === 3) return [ta - tb, 'loadTop priority'];
      return [ta - tb, 'load tier priority'];
    }

    if (ta === 0) {
      const pa = PRE_CORE_SUBORDER[a] ?? 50;
      const pb = PRE_CORE_SUBORDER[b] ?? 50;
      if (pa !== pb) return [pa - pb, 'pre-Core framework priority'];
    }

    if (ta === 2) {
      const oa = OFFICIAL_IDS.indexOf(a);
      const ob = OFFICIAL_IDS.indexOf(b);
      if (oa !== -1 && ob !== -1) return [oa - ob, 'official DLC order'];
    }

    if (params.tieBreaker === 'alphabetical') {
      const byName = modName(a).toLowerCase().localeCompare(modName(b).toLowerCase());
      if (byName) return [byName, 'alphabetical order'];
    }
    return [originalIndex.get(a)! - originalIndex.get(b)!, 'original draft order'];
  };

  const sortedIds: string[] = [];
  const cycles: string[][] = [];
  const breakers = new Set<string>();
  const decisions = new Map<string, string>();
  const priority = [...uniqueIds].sort((a, b) => compareNodes(a, b)[0]);

  // Priority never changes as prerequisites are released. Walk the ranked
  // candidates until we know the winner and its closest ready alternative.
  const remaining = new Set(priority);
  while (remaining.size > 0) {
    let next: string | undefined;
    for (const id of remaining) {
      if (inDegree.get(id) !== 0) continue;
      if (next !== undefined) {
        decisions.set(next, `Selected ahead of ${modName(id)} by ${compareNodes(next, id)[1]}.`);
        break;
      }
      next = id;
    }
    if (next === undefined) {
      const loops = blockingCycles(remaining, adj, incoming);
      next = loops[0][0];
      breakers.add(next);
      for (const loop of loops) cycles.push(loop);
    }
    remaining.delete(next);
    sortedIds.push(next);
    for (const neighbor of adj.get(next)!) {
      inDegree.set(neighbor, inDegree.get(neighbor)! - 1);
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

        const ruleReason = incoming.get(after)!.get(before)!.reason;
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

  const rank = new Map(sortedIds.map((id, i) => [id, i]));
  const explainMove = (id: string, from: number, to: number) => {
    // Pinned entries never move. Every other move crosses at least one
    // unlocked entry. Explain a real reversal, even for the mod moved later.
    const earlier = to < from;
    const crosses = (other: string) => !pinnedSet.has(other) && (earlier
      ? originalIndex.get(other)! < from && rank.get(other)! > rank.get(id)!
      : originalIndex.get(other)! > from && rank.get(other)! < rank.get(id)!);
    // Prefer a reversal directly required by this mod's own constraints.
    const related = earlier ? adj.get(id)! : incoming.get(id)!.keys();
    const peer = [...related].find(crosses) ?? uniqueIds.find(crosses)!;
    const first = earlier ? id : peer;
    const second = earlier ? peer : id;
    const reasons: string[] = [];
    if (breakers.has(first)) {
      reasons.push(`No mod was ready. ${modName(first)} was placed to break a cycle.`);
    } else {
      const requirements = incoming.get(second)!;
      const blocker = requirements.get(first) ?? [...requirements.values()].find(
        rule => rank.get(rule.before)! >= rank.get(first)!
      );
      if (blocker) {
        reasons.push(`${modName(second)} was blocked by ${modName(blocker.before)} (${blocker.reason}).`);
        if (earlier && decisions.has(id)) reasons.push(decisions.get(id)!);
      } else {
        reasons.push(`${modName(first)} ranked ahead of ${modName(second)} by ${compareNodes(first, second)[1]}.`);
      }
    }
    if (rank.get(id) !== to) reasons.push(`Pinned positions shifted ${modName(id)} from #${rank.get(id)! + 1} to #${to + 1}.`);
    return reasons.join(' ');
  };
  const moved: SortMovement[] = [];
  finalIds.forEach((id, toIndex) => {
    const fromIndex = originalIndex.get(id)!;
    if (fromIndex !== toIndex) {
      moved.push({
        packageIdLower: id,
        name: params.catalogById[id]?.name || id,
        fromIndex,
        toIndex,
        explanation: explainMove(id, fromIndex, toIndex),
      });
    }
  });

  return {
    sortedIds: finalIds,
    moved,
    cycles,
    constraints,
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

// With no ready nodes, every remaining mod has an unmet prerequisite.
// Follow blockers upstream until every incoming edge closes a real loop.
// This avoids breaking an unrelated downstream rule just because that mod
// sorts first. The BFS tree also supplies a shortest path for each loop.
function blockingCycles(
  remaining: Set<string>,
  adj: Map<string, Set<string>>,
  incoming: Map<string, Map<string, SortConstraint>>
): string[][] {
  let start = remaining.values().next().value!;
  while (true) {
    const parent = new Map([[start, start]]);
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      for (const next of adj.get(queue[i])!) {
        if (remaining.has(next) && !parent.has(next)) {
          parent.set(next, queue[i]);
          queue.push(next);
        }
      }
    }

    const blockers = [...incoming.get(start)!.keys()].filter(id => remaining.has(id));
    const upstream = blockers.find(id => !parent.has(id));
    if (upstream !== undefined) {
      start = upstream;
      continue;
    }
    return blockers.map(id => {
      const path = [id];
      while (path.at(-1) !== start) path.push(parent.get(path.at(-1)!)!);
      return [...path.reverse(), start];
    });
  }
}
