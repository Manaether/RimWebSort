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

export interface SortPreviewResult {
  sortedIds: string[];
  moved: SortMovement[];
  cycles: string[][];
  ruleCount: number;
  tieBreaker: SortOption;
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

export interface ModUserMeta {
  tags: string[];
  color?: string;
  notes?: string;
}

export interface AppSettings {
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
  userRules: UserRulesFile;
  modMeta: Record<string, ModUserMeta>;
  modLists: ModListEntry[];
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
