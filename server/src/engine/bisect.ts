import type { BisectSession, ModRecord, RimSortDbs, UserRulesFile } from '../types.js';
import { sortLoadOrder } from './sorter.js';

function expandWithDependencies(
  seedIds: string[],
  allowedUniverse: Set<string>,
  catalogById: Record<string, ModRecord>
): string[] {
  const result = new Set<string>();
  const queue = [...seedIds];
  while (queue.length > 0) {
    const id = queue.shift()!.toLowerCase();
    if (result.has(id)) continue;
    result.add(id);
    const mod = catalogById[id];
    if (!mod) continue;
    for (const dep of mod.dependencies) {
      if (allowedUniverse.has(dep.packageIdLower) && !result.has(dep.packageIdLower)) {
        queue.push(dep.packageIdLower);
      }
    }
  }
  return [...result];
}

export function startBisectSession(params: {
  activeIds: string[];
  pinnedIds: string[];
  catalogById: Record<string, ModRecord>;
  rimSortDbs: RimSortDbs;
  userRules: UserRulesFile;
}): BisectSession {
  const original = params.activeIds.map((id) => id.toLowerCase());
  const universe = new Set(original);

  const pinnedSet = new Set<string>(params.pinnedIds.map((id) => id.toLowerCase()));
  for (const id of original) {
    const mod = params.catalogById[id];
    if (mod?.source === 'official' || id === 'brrainz.harmony' || id === 'zetrith.prepatcher') {
      pinnedSet.add(id);
    }
  }

  const suspects = original.filter((id) => !pinnedSet.has(id));
  const halfCount = Math.max(1, Math.ceil(suspects.length / 2));
  const testHalf = suspects.slice(0, halfCount);
  const rawBatch = expandWithDependencies([...pinnedSet, ...testHalf], universe, params.catalogById);
  const sorted = sortLoadOrder({
    activeIds: rawBatch,
    catalogById: params.catalogById,
    rimSortDbs: params.rimSortDbs,
    userRules: params.userRules,
    tieBreaker: 'preserveOrder',
  }).sortedIds;

  return {
    active: suspects.length > 0,
    round: 1,
    originalActiveIds: original,
    pinnedIds: [...pinnedSet],
    suspects,
    currentBatchIds: sorted,
    history: [],
    culpritId: suspects.length === 1 ? suspects[0] : undefined,
    startedAt: new Date().toISOString(),
  };
}

export function stepBisectSession(params: {
  session: BisectSession;
  outcome: 'broken' | 'works';
  catalogById: Record<string, ModRecord>;
  rimSortDbs: RimSortDbs;
  userRules: UserRulesFile;
}): BisectSession {
  const { session, outcome } = params;
  const universe = new Set(session.originalActiveIds);
  const halfCount = Math.max(1, Math.ceil(session.suspects.length / 2));
  const testedHalf = session.suspects.slice(0, halfCount);
  const otherHalf = session.suspects.slice(halfCount);

  const nextSuspects = outcome === 'broken' ? testedHalf : otherHalf.length > 0 ? otherHalf : testedHalf;

  const history = [
    ...session.history,
    {
      round: session.round,
      testedCount: testedHalf.length,
      suspectCount: session.suspects.length,
      outcome,
    },
  ];

  if (nextSuspects.length <= 1) {
    const culpritId = nextSuspects[0];
    const finalBatch = sortLoadOrder({
      activeIds: expandWithDependencies(
        [...session.pinnedIds, ...(culpritId ? [culpritId] : [])],
        universe,
        params.catalogById
      ),
      catalogById: params.catalogById,
      rimSortDbs: params.rimSortDbs,
      userRules: params.userRules,
      tieBreaker: 'preserveOrder',
    }).sortedIds;

    return {
      ...session,
      active: false,
      round: session.round + 1,
      suspects: nextSuspects,
      currentBatchIds: finalBatch,
      history,
      culpritId,
    };
  }

  const nextHalfCount = Math.max(1, Math.ceil(nextSuspects.length / 2));
  const nextTestHalf = nextSuspects.slice(0, nextHalfCount);
  const rawBatch = expandWithDependencies(
    [...session.pinnedIds, ...nextTestHalf],
    universe,
    params.catalogById
  );
  const sorted = sortLoadOrder({
    activeIds: rawBatch,
    catalogById: params.catalogById,
    rimSortDbs: params.rimSortDbs,
    userRules: params.userRules,
    tieBreaker: 'preserveOrder',
  }).sortedIds;

  return {
    ...session,
    round: session.round + 1,
    suspects: nextSuspects,
    currentBatchIds: sorted,
    history,
  };
}
