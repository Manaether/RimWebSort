export const DELETABLE_MOD_SOURCES = ['local', 'workshop'] as const;
export const MOD_SOURCES = ['official', ...DELETABLE_MOD_SOURCES] as const;
export type DeletableModSource = typeof DELETABLE_MOD_SOURCES[number];
export type ModSource = typeof MOD_SOURCES[number];
export const MOD_SOURCE_RANK: Record<ModSource, number> = { official: 0, local: 1, workshop: 2 };

export const LAUNCH_MODES = ['steam', 'exe'] as const;
export type LaunchMode = typeof LAUNCH_MODES[number];
export const FOLDER_KINDS = ['mod', 'config', 'saves', 'localMods', 'workshop'] as const;
export type FolderKind = typeof FOLDER_KINDS[number];
export const BISECT_OUTCOMES = ['broken', 'works'] as const;
export type BisectOutcome = typeof BISECT_OUTCOMES[number];

export const SORT_OPTIONS = ['preserveOrder', 'alphabetical'] as const;
export type SortOption = typeof SORT_OPTIONS[number];
export const EXPORT_FORMATS = ['markdown', 'xml', 'workshopIds', 'text'] as const;
export type ExportFormat = typeof EXPORT_FORMATS[number];
export const STEAM_ACTIONS = ['subscribe', 'unsubscribe'] as const;
export type SteamUgcAction = typeof STEAM_ACTIONS[number];
export type ModRemovalMode = 'unsubscribe' | 'delete';
export const STEAM_APP_ID = '294100';
export const MAX_WORKSHOP_IDS = 100;

export const OFFICIAL_DLC_NAMES: Record<string, { packageId: string; name: string }> = {
  core: { packageId: 'ludeon.rimworld', name: 'Core' },
  royalty: { packageId: 'ludeon.rimworld.royalty', name: 'Royalty' },
  ideology: { packageId: 'ludeon.rimworld.ideology', name: 'Ideology' },
  biotech: { packageId: 'ludeon.rimworld.biotech', name: 'Biotech' },
  anomaly: { packageId: 'ludeon.rimworld.anomaly', name: 'Anomaly' },
  odyssey: { packageId: 'ludeon.rimworld.odyssey', name: 'Odyssey' },
};
export const CORE_ID = OFFICIAL_DLC_NAMES.core.packageId;
export const OFFICIAL_IDS = Object.values(OFFICIAL_DLC_NAMES).map(({ packageId }) => packageId);
export const OFFICIAL_SET = new Set(OFFICIAL_IDS);

const PRE_CORE_MODS = [
  { id: 'concordlib.concord', rank: 0 },
  { id: 'zetrith.prepatcher', rank: 1, pinned: true },
  { id: 'brrainz.harmony', rank: 2, pinned: true },
  { id: 'ilyvion.loadingprogress', rank: 3 },
  { id: 'me.samboycoding.betterloading', rank: 4 },
  { id: 'fish.prepatcher', rank: 50 },
];

export const PRE_CORE_SUBORDER: Record<string, number> = Object.fromEntries(
  PRE_CORE_MODS.map(({ id, rank }) => [id, rank])
);
export const PRE_CORE_IDS = new Set(PRE_CORE_MODS.map(mod => mod.id));
export const BISECT_PINNED_IDS = new Set(PRE_CORE_MODS.filter(mod => mod.pinned).map(mod => mod.id));
