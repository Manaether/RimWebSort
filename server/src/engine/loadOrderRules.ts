import { CORE_ID, OFFICIAL_SET, PRE_CORE_IDS } from '#shared';
import type { ModRecord, ModRuleEntry, RimSortDbs, SortConstraintSource, UserRulesFile } from '../types.js';

interface RuleOrigin {
  source: SortConstraintSource;
  entry: ModRuleEntry;
  forced?: boolean;
}

export function resolveRules(
  idLower: string,
  mod: ModRecord | undefined,
  rimSortDbs: RimSortDbs,
  userRules: UserRulesFile
) {
  const comm = rimSortDbs.communityRules[idLower];
  const rsUser = rimSortDbs.rimSortUserRules[idLower];
  const localUser = userRules.rules[idLower];

  // Keep the declarations beside the merged rules so explanations and
  // diagnostics cannot silently disagree about which sources participate.
  const origins: RuleOrigin[] = [];
  if (mod) {
    origins.push({ source: 'aboutXml', entry: mod });
    origins.push({
      source: 'aboutXml', forced: true,
      entry: { loadAfter: mod.forceLoadAfter, loadBefore: mod.forceLoadBefore },
    });
  }
  if (comm) origins.push({ source: 'community', entry: comm });
  if (rsUser) origins.push({ source: 'rimSortUser', entry: rsUser });
  if (localUser) origins.push({ source: 'local', entry: localUser });

  const merged = {
    loadAfter: origins.flatMap(({ entry }) => entry.loadAfter ?? []),
    loadBefore: origins.flatMap(({ entry }) => entry.loadBefore ?? []),
    isLoadTop: origins.some(({ entry }) => entry.loadTop),
    isLoadBottom: origins.some(({ entry }) => entry.loadBottom),
    incompatibleWith: origins.flatMap(({ entry }) => entry.incompatibleWith ?? []),
  };
  const tier = getTier(idLower, mod, merged);
  // Only an explicit local override can force a pre-Core mod to follow Core.
  if (tier === 0 && !localUser?.loadAfter?.includes(CORE_ID)) {
    merged.loadAfter = merged.loadAfter.filter((id) => id !== CORE_ID);
  }
  return { ...merged, tier, origins };
}

function getTier(
  idLower: string,
  mod: ModRecord | undefined,
  merged: { loadAfter: string[]; loadBefore: string[]; isLoadTop: boolean; isLoadBottom: boolean }
): number {
  if (idLower === CORE_ID) return 1;
  if (OFFICIAL_SET.has(idLower) || mod?.source === 'official') return 2;

  const hasLoadAfterOfficial = merged.loadAfter.some((t) => OFFICIAL_SET.has(t));
  const hasLoadBeforeCore = merged.loadBefore.includes(CORE_ID);

  if (
    PRE_CORE_IDS.has(idLower) ||
    hasLoadBeforeCore ||
    (merged.isLoadTop && !hasLoadAfterOfficial)
  ) {
    return 0;
  }
  if (merged.isLoadTop && hasLoadAfterOfficial) return 3;
  if (merged.isLoadBottom) return 5;
  return 4;
}
