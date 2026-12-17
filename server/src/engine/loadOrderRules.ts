import { CORE_ID, OFFICIAL_SET, PRE_CORE_IDS } from '#shared';
import type { ModRecord, RimSortDbs, UserRulesFile } from '../types.js';

export function resolveRules(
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

  const merged = {
    loadAfter,
    loadBefore,
    isLoadTop: Boolean(localUser?.loadTop || rsUser?.loadTop || comm?.loadTop),
    isLoadBottom: Boolean(localUser?.loadBottom || rsUser?.loadBottom || comm?.loadBottom),
    incompatibleWith: [
      ...(mod?.incompatibleWith || []),
      ...(comm?.incompatibleWith || []),
      ...(rsUser?.incompatibleWith || []),
      ...(localUser?.incompatibleWith || []),
    ],
  };
  const tier = getTier(idLower, mod, merged);
  // Only an explicit local override can force a pre-Core mod to follow Core.
  if (tier === 0 && !localUser?.loadAfter?.includes(CORE_ID)) {
    merged.loadAfter = loadAfter.filter((id) => id !== CORE_ID);
  }
  return { ...merged, tier };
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
