import { BISECT_PINNED_IDS } from '#shared';
import type { BisectOutcome, BisectSession, ModRecord, RimSortDbs, UserRulesFile } from '../types.js';
import { sortLoadOrder } from './sorter.js';
import { expandWithDependencies } from './dependencies.js';

interface BisectContext {
  catalogById: Record<string, ModRecord>;
  rimSortDbs: RimSortDbs;
  userRules: UserRulesFile;
}

function prepareBatch(seedIds: string[], universe: Set<string>, context: BisectContext): string[] {
  return sortLoadOrder({
    ...context,
    activeIds: expandWithDependencies(seedIds, (id) => universe.has(id), context),
    tieBreaker: 'preserveOrder',
  }).sortedIds;
}

export function startBisectSession(params: BisectContext & {
  activeIds: string[];
  pinnedIds: string[];
}): BisectSession {
  const original = params.activeIds.map((id) => id.toLowerCase());
  const universe = new Set(original);

  const pinnedSet = new Set<string>(params.pinnedIds.map((id) => id.toLowerCase()));
  for (const id of original) {
    const mod = params.catalogById[id];
    if (mod?.source === 'official' || BISECT_PINNED_IDS.has(id)) {
      pinnedSet.add(id);
    }
  }

  const suspects = original.filter((id) => !pinnedSet.has(id));
  const halfCount = Math.max(1, Math.ceil(suspects.length / 2));
  const testHalf = suspects.slice(0, halfCount);
  const sorted = prepareBatch([...pinnedSet, ...testHalf], universe, params);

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

export function stepBisectSession(params: BisectContext & {
  session: BisectSession;
  outcome: BisectOutcome;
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
    const finalBatch = prepareBatch([...session.pinnedIds, ...nextSuspects], universe, params);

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
  const sorted = prepareBatch([...session.pinnedIds, ...nextTestHalf], universe, params);

  return {
    ...session,
    round: session.round + 1,
    suspects: nextSuspects,
    currentBatchIds: sorted,
    history,
  };
}
