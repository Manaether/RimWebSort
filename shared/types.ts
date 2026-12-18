import type { LaunchMode, BisectOutcome, ModSource, SortOption, SteamUgcAction, DeletableModSource } from './constants.js';

export interface ModDependency {
  packageId: string;
  packageIdLower: string;
  displayName?: string;
  steamWorkshopUrl?: string;
  downloadUrl?: string;
  workshopId?: string;
}

export interface ModContentFootprint {
  hasAssemblies: boolean;
  assemblyCount: number;
  assemblyNames: string[];
  hasPatches: boolean;
  hasDefs: boolean;
  hasLanguages: boolean;
}

export interface ModRecord {
  modKey: string;
  packageId: string;
  packageIdLower: string;
  name: string;
  authors: string[];
  description: string;
  supportedVersions: string[];
  versionFolders: string[];
  dependencies: ModDependency[];
  loadBefore: string[];
  loadAfter: string[];
  forceLoadBefore: string[];
  forceLoadAfter: string[];
  incompatibleWith: string[];
  url?: string;
  steamAppId?: string;
  workshopId?: string;
  source: ModSource;
  path: string;
  folderName: string;
  hasPreview: boolean;
  sizeBytes: number;
  mtimeMs: number;
  contentFootprint: ModContentFootprint;
  duplicatePaths?: string[];
}

export interface FrozenRevision {
  workshopId: string;
  name: string;
  packageId: string;
  frozenAt: string;
  sizeBytes: number;
  current: boolean;
  path: string;
}

export interface BrokenModFolder {
  folderName: string;
  path: string;
  source: ModSource;
  reason: string;
}

export type IssueSeverity = 'error' | 'warning' | 'info';

export type IssueCategory =
  | 'missing_dependency'
  | 'inactive_dependency'
  | 'outdated_version'
  | 'missing_version'
  | 'folder_version_mismatch'
  | 'incompatibility'
  | 'load_order'
  | 'duplicate'
  | 'replacement'
  | 'cycle'
  | 'unknown_active';

export interface ResolvedMissingDep {
  packageId: string;
  packageIdLower: string;
  displayName: string;
  requiredBy: string[];
  workshopId?: string;
  steamWebUrl?: string;
  steamClientUrl?: string;
  searchUrl: string;
}

export interface ResolvedInactiveDep {
  packageId: string;
  packageIdLower: string;
  name: string;
  requiredBy: string[];
}

export interface ReplacementHint {
  oldPackageIdLower: string;
  oldWorkshopId?: string;
  newWorkshopId: string;
  newName: string;
  newAuthor: string;
  newPackageId: string;
  newVersions: string[];
  steamWebUrl: string;
  steamClientUrl: string;
}

export type VersionCompatibilityStatus =
  | 'compatible'
  | 'nvw_ok'
  | 'outdated'
  | 'missing_version';

export interface DiagnosticIssue {
  id: string;
  severity: IssueSeverity;
  category: IssueCategory;
  modId: string;
  modName: string;
  targetModId?: string;
  targetModName?: string;
  message: string;
  workshopId?: string;
  steamWebUrl?: string;
  steamClientUrl?: string;
  searchUrl?: string;
}

export interface DiagnosticsResult {
  issues: DiagnosticIssue[];
  counts: {
    errors: number;
    warnings: number;
    info: number;
    missingDeps: number;
    inactiveDeps: number;
    outdated: number;
    incompatibilities: number;
    loadOrder: number;
    duplicates: number;
    replacements: number;
  };
  issuesByMod: Record<string, DiagnosticIssue[]>;
  versionStatusByMod: Record<string, VersionCompatibilityStatus>;
  missingDeps: ResolvedMissingDep[];
  inactiveDeps: ResolvedInactiveDep[];
  transitiveInactiveDeps: string[];
  dependentsByMod: Record<string, string[]>;
  replacementsByMod: Record<string, ReplacementHint>;
}

export interface SortMovement {
  packageIdLower: string;
  name: string;
  fromIndex: number;
  toIndex: number;
}

export interface SortLockConflict {
  lockedModId: string;
  lockedModName: string;
  lockedIndex: number;
  relatedModId: string;
  relatedModName: string;
  direction: 'mustLoadAfter' | 'mustLoadBefore';
  reason: string;
}

export interface SortPreviewResult {
  sortedIds: string[];
  moved: SortMovement[];
  cycles: string[][];
  ruleCount: number;
  tieBreaker: SortOption;
  pinnedIds?: string[];
  lockConflicts?: SortLockConflict[];
  beforeLoadOrderIssues?: number;
  afterLoadOrderIssues?: number;
  remainingLoadOrderIssues?: DiagnosticIssue[];
}

export interface ModRuleEntry {
  loadAfter?: string[];
  loadBefore?: string[];
  loadTop?: boolean;
  loadBottom?: boolean;
  incompatibleWith?: string[];
  comment?: string;
}

export interface UserRulesFile {
  rules: Record<string, ModRuleEntry>;
  ignoredMods: string[];
  ignoredReplacements?: string[];
}

export interface RimSortDbStatus {
  enabled: boolean;
  communityRulesCount: number;
  steamDbCount: number;
  noVersionWarningCount: number;
  useThisInsteadCount: number;
  rimSortUserRulesCount: number;
  rimSortModlistsCount: number;
  warnings: string[];
}

export interface ModListEntry {
  id: string;
  name: string;
  description: string;
  tags: string[];
  gameVersion: string;
  activeMods: string[];
  createdAt: string;
  updatedAt: string;
  source?: 'local' | 'rimsort' | 'save' | 'xml';
}

export interface SaveFileSummary {
  filename: string;
  name: string;
  mtimeMs: number;
  sizeBytes: number;
  gameVersion: string;
  modIds: string[];
  modNames: string[];
}

export interface ModProtection {
  lockMove?: boolean;
  lockDeactivate?: boolean;
  lockDelete?: boolean;
}

export interface ModUserMeta {
  tags: string[];
  color?: string;
  notes?: string;
  favorite?: boolean;
  protection?: ModProtection;
}

export interface ModGroup {
  id: string;
  name: string;
  color?: string;
  collapsed: boolean;
  modIds: string[];
}

export type ModGroupsByProfile = Record<string, ModGroup[]>;

export interface AppSettings {
  autoUpdateApp?: boolean;
  autoRefreshLibrary?: boolean;
  rimWorldPath: string;
  workshopPath: string;
  localModsPath: string;
  configPath: string;
  savesPath: string;
  playerLogPath: string;
  rimSortDataPath: string;
  useRimSortDbs: boolean;
  launchMode: LaunchMode;
  launchArgs: string;
  tieBreaker: SortOption;
}

export interface ModsConfigData {
  version: string;
  activeMods: string[];
  knownExpansions: string[];
}

export interface BackupEntry {
  filename: string;
  createdAt: string;
  sizeBytes: number;
  activeCount: number;
}

export interface LogEntryItem {
  id: string;
  level: 'error' | 'warning' | 'info';
  message: string;
  count: number;
  attributedMods: Array<{ packageIdLower: string; name: string }>;
  rawSnippet: string;
}

export interface ParsedLogResult {
  exists: boolean;
  path: string;
  sizeBytes: number;
  mtimeMs: number;
  entries: LogEntryItem[];
  summary: {
    errors: number;
    warnings: number;
    uniqueEntries: number;
  };
}

export interface BisectSession {
  active: boolean;
  round: number;
  originalActiveIds: string[];
  pinnedIds: string[];
  suspects: string[];
  currentBatchIds: string[];
  history: Array<{
    round: number;
    testedCount: number;
    suspectCount: number;
    outcome: BisectOutcome;
  }>;
  culpritId?: string;
  startedAt: string;
}

export interface RefreshResponse {
  gameVersion: { full: string; majorMinor: string };
  mods: ModRecord[];
  brokenFolders: BrokenModFolder[];
  modsConfig: ModsConfigData;
  diagnostics: DiagnosticsResult;
  rimSortDbStatus: RimSortDbStatus;
}

export interface BootstrapResponse extends RefreshResponse {
  activeProfileId: string;
  gitCheckout: boolean;
  userRules: UserRulesFile;
  modMeta: Record<string, ModUserMeta>;
  modLists: ModListEntry[];
  modGroups: ModGroupsByProfile;
  modPacks: ModPack[];
  settings: AppSettings;
  bisect: BisectSession | null;
}

export interface DeleteModRequest {
  source: DeletableModSource;
  folderName: string;
}

export interface SteamUgcRequest {
  action: SteamUgcAction;
  workshopIds: string[];
  deleteLocalFolder?: boolean;
}

export interface SteamUgcItemResult {
  workshopId: string;
  ok: boolean;
  failed: boolean;
  timedOut: boolean;
}

export interface SteamUgcResponse {
  ok: boolean;
  action: SteamUgcAction;
  results: SteamUgcItemResult[];
  deletedFolders: string[];
  error?: string;
}

export type ColonyTogetherRiskLevel = 'clean' | 'info' | 'warning' | 'high';

export interface ColonyTogetherProblemRow {
  id: string;
  kind: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  rawMod: string | null;
  attributedModIds: string[];
  attributedModNames: string[];
  count: number;
  first: number;
  last: number;
  example: string;
}

export interface ColonyTogetherSelfChangingSetting {
  rawKey: string;
  packageIdLower: string;
  modClass: string;
  keys: string[];
}

export interface ColonyTogetherModAssessment {
  packageIdLower: string;
  name: string;
  isActive: boolean;
  riskLevel: ColonyTogetherRiskLevel;
  runtimeProblemCount: number;
  runtimeHitTotal: number;
  scanTotal: number;
  scanCounts: Record<string, number>;
  scanExamples: string[];
  selfChangingSettingKeys: string[];
  problemKinds: string[];
}

export interface ColonyTogetherReport {
  available: boolean;
  multiplayerModInstalled: boolean;
  multiplayerModActive: boolean;
  dataRoot: string;
  files: {
    modScan: { exists: boolean; path: string; mtimeMs: number };
    genericProblems: { exists: boolean; path: string; mtimeMs: number };
    selfChangingSettings: { exists: boolean; path: string; mtimeMs: number };
  };
  role?: string;
  totals: {
    runtimeEvents: number;
    runtimeDistinct: number;
    scannedMods: number;
    modsWithScanFindings: number;
    selfChangingMods: number;
    activeHighRiskMods: number;
    activeWarningMods: number;
    activeCleanMods: number;
  };
  scanCategories: Record<string, number>;
  problemKinds: Record<string, number>;
  problems: ColonyTogetherProblemRow[];
  selfChangingSettings: ColonyTogetherSelfChangingSetting[];
  modAssessments: Record<string, ColonyTogetherModAssessment>;
}

export interface ModPack {
  id: string;
  name: string;
  description: string;
  modIds: string[];
  color?: string;
  createdAt: string;
  updatedAt: string;
}

export type ModChangeKind =
  | 'installed'
  | 'upstream_update'
  | 'local_edit'
  | 'generated_dds_only'
  | 'removed';

export interface ModHistoryRecord {
  modKey: string;
  packageId: string;
  packageIdLower: string;
  name: string;
  source: ModSource;
  sizeBytes: number;
  mtimeMs: number;
  supportedVersions: string[];
  managedDdsCount: number;
  managedDdsHash: string;
  firstSeenAt: string;
  lastSeenAt: string;
  lastUpdatedAt?: string;
  removedAt?: string;
}

export interface ModChangeEntry {
  modKey: string;
  packageId: string;
  packageIdLower: string;
  name: string;
  source: ModSource;
  kind: ModChangeKind;
  reason: string;
  installedAt?: string;
  updatedAt?: string;
  removedAt?: string;
  previousMtimeMs?: number;
  currentMtimeMs?: number;
  previousSizeBytes?: number;
  currentSizeBytes?: number;
  managedDdsCount?: number;
}

export interface ModHistoryFile {
  lastScanAt?: string;
  previousScanAt?: string;
  lastLaunchAt?: string;
  entries: Record<string, ModHistoryRecord>;
  previousScanChanges: ModChangeEntry[];
  launchSnapshot?: Record<
    string,
    Pick<
      ModHistoryRecord,
      | 'modKey'
      | 'packageId'
      | 'packageIdLower'
      | 'name'
      | 'source'
      | 'sizeBytes'
      | 'mtimeMs'
      | 'supportedVersions'
      | 'managedDdsCount'
      | 'managedDdsHash'
    >
  >;
}

export interface ModUpdateReport {
  lastScanAt?: string;
  previousScanAt?: string;
  lastLaunchAt?: string;
  totalTracked: number;
  sincePreviousScan: ModChangeEntry[];
  sinceLastLaunch: ModChangeEntry[];
  historyByPackageId: Record<string, ModHistoryRecord>;
}
