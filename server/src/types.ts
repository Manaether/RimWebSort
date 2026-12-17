import type { ModRuleEntry, ReplacementHint, RimSortDbStatus } from '#shared';

export type * from '#shared';

export interface SteamDbEntry {
  workshopId: string;
  packageId?: string;
  packageIdLower?: string;
  name?: string;
  url?: string;
  authors?: string;
  dependencies: Array<{
    workshopId: string;
    name: string;
    url: string;
  }>;
}

export interface RimSortDbs {
  communityRules: Record<string, ModRuleEntry>;
  steamByWorkshopId: Record<string, SteamDbEntry>;
  steamByPackageId: Record<string, SteamDbEntry>;
  noVersionWarning: Set<string>;
  replacementsByPackageId: Record<string, ReplacementHint>;
  replacementsByWorkshopId: Record<string, ReplacementHint>;
  rimSortUserRules: Record<string, ModRuleEntry>;
  ignoredMods: Set<string>;
  status: RimSortDbStatus;
}
