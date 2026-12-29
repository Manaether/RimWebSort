export const DEFAULT_MPCOMPAT_REPO = 'Manaether/ColonyTogether-MPCompat';
export const DEFAULT_MPCOMPAT_BRANCH = 'main';
export const COLONY_TOGETHER_WORKSHOP_ID = '3825809806';
export const MULTIPLAYER_PACKAGE_ID = 'rimworld.multiplayer';
export const HARMONY_PACKAGE_ID = 'brrainz.harmony';

export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  slug: string;
}

const REPO_SEGMENT_RE = /^[A-Za-z0-9_.-]+$/;

export function parseGitHubRepoSlug(input: string): ParsedGitHubRepo | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let pathPart = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return null;
    }
    if (url.hostname.toLowerCase() !== 'github.com') return null;
    pathPart = url.pathname;
  }

  pathPart = pathPart
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/i, '');

  const parts = pathPart.split('/');
  if (parts.length !== 2) return null;

  const [owner, repo] = parts;
  if (!owner || !repo) return null;
  if (owner === '.' || owner === '..' || repo === '.' || repo === '..') return null;
  if (!REPO_SEGMENT_RE.test(owner) || !REPO_SEGMENT_RE.test(repo)) return null;

  return { owner, repo, slug: `${owner}/${repo}` };
}

export type GithubModScope = 'multiplayer' | 'local';

// Standard MPCompat folders can be installed before the first Multiplayer sync.
// A compat.json file alone is also valid in ordinary local mods.
export function isMultiplayerFix(
  mod: { folderName: string; packageIdLower: string },
  multiplayerIds: ReadonlySet<string>,
): boolean {
  return multiplayerIds.has(mod.packageIdLower) || /^mpcompat_/i.test(mod.folderName)
    || mod.packageIdLower.startsWith('mpcompat.');
}

export interface MpCompatRepoSource {
  id: string;
  label?: string;
  repo: string;
  branch: string;
  enabled: boolean;
}

export const DEFAULT_MPCOMPAT_REPOS: MpCompatRepoSource[] = [
  {
    id: 'manaether/colonytogether-mpcompat',
    label: 'Manaether',
    repo: DEFAULT_MPCOMPAT_REPO,
    branch: DEFAULT_MPCOMPAT_BRANCH,
    enabled: true,
  },
];

export function normalizeMpCompatRepos(
  repos?: MpCompatRepoSource[],
  legacyRepo?: string,
  legacyBranch?: string
): MpCompatRepoSource[] {
  if (repos === undefined) {
    const parsedLegacy = legacyRepo ? parseGitHubRepoSlug(legacyRepo) : null;
    if (!parsedLegacy) {
      return DEFAULT_MPCOMPAT_REPOS.map((r) => ({ ...r }));
    }
    const branch = (legacyBranch || DEFAULT_MPCOMPAT_BRANCH).trim() || DEFAULT_MPCOMPAT_BRANCH;
    return [
      {
        id: `${parsedLegacy.slug.toLowerCase()}@${branch}`,
        label: parsedLegacy.owner,
        repo: parsedLegacy.slug,
        branch,
        enabled: true,
      },
    ];
  }

  const seen = new Set<string>();
  const normalized: MpCompatRepoSource[] = [];
  for (const item of repos) {
    if (!item || typeof item.repo !== 'string') continue;
    const parsed = parseGitHubRepoSlug(item.repo);
    if (!parsed) continue;
    const branch = (typeof item.branch === 'string' && item.branch.trim())
      ? item.branch.trim()
      : DEFAULT_MPCOMPAT_BRANCH;
    const key = `${parsed.slug.toLowerCase()}@${branch}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const id = (typeof item.id === 'string' && item.id.trim())
      ? item.id.trim()
      : key;
    const label = typeof item.label === 'string' && item.label.trim()
      ? item.label.trim()
      : undefined;
    normalized.push({
      id,
      ...(label ? { label } : {}),
      repo: parsed.slug,
      branch,
      enabled: Boolean(item.enabled),
    });
  }
  return normalized;
}

export interface MpCompatRepoStatus {
  id: string;
  label?: string;
  repo: string;
  branch: string;
  enabled: boolean;
  commitSha: string | null;
  fetchedAt: string;
  fromCache: boolean;
  fixCount: number;
  warnings: string[];
  error?: string;
}

export interface MpCompatAlternateSource {
  sourceId: string;
  sourceLabel?: string;
  repo: string;
  branch: string;
  folderName: string;
  treeSha: string;
}

export type MpCompatInstallStatus =
  | 'not_installed'
  | 'installed'
  | 'update_available'
  | 'installed_untracked';

export interface CompatBuild {
  packageId: string;
  version?: string;
  files: { path: string; sha256: string; assemblyMvid?: string }[];
}

export interface CompatBaseline {
  patchVersion: string;
  patchFiles?: CompatBuild['files'];
  rimworld: string;
  colonyTogether?: CompatBuild;
  multiplayerApi?: number;
  targets: CompatBuild[];
  offline: 'passed' | 'pending' | 'failed';
  live: 'confirmed' | 'pending' | 'failed';
  note?: string;
}

export type CompatVerdict = 'verified' | 'untested_update' | 'multiplayer_changed' | 'incompatible' | 'unknown';

export interface CompatAssessment {
  status: CompatVerdict;
  reasons: string[];
  /** Baseline selected for the installed patch, or the offered patch when absent. */
  baseline?: CompatBaseline;
  history: CompatBaseline[];
  installedVersion?: string;
  checkedVersion?: string;
  current: { packageId: string; version?: string; installed: boolean; hashes?: string[] }[];
  gameVersion?: string;
}

export interface MpCompatFixEntry {
  compatibility?: CompatAssessment;
  folderName: string;
  repoRoot?: boolean;
  packageId: string;
  packageIdLower: string;
  name: string;
  modVersion?: string;
  supportedVersions: string[];
  description: string;
  loadAfter: string[];
  targetModName: string;
  targetWorkshopId?: string;
  targetPackageIds: string[];
  status: string;
  covers: string;
  missing: string;
  repoTreeSha: string;
  repoFileCount: number;
  sourceId: string;
  sourceRepo: string;
  sourceBranch: string;
  sourceLabel?: string;
  installedFromRepo?: string;
  alternateSources?: MpCompatAlternateSource[];
  installStatus: MpCompatInstallStatus;
  installedSha?: string;
  installedAt?: string;
  installedActive: boolean;
  targetInstalled: boolean;
  targetActive: boolean;
  targetModIdLower?: string;
}

export interface MpCompatCatalogResponse {
  /** Local view only. Also exclude installed copies without a local repository. */
  multiplayerPackageIds?: string[];
  repo: string;
  branch: string;
  commitSha: string | null;
  fetchedAt: string;
  fromCache: boolean;
  localModsConfigured: boolean;
  repos: MpCompatRepoStatus[];
  fixes: MpCompatFixEntry[];
  warnings: string[];
  error?: string;
}

export interface MpCompatInstallTarget {
  folderName: string;
  repo?: string;
  branch?: string;
}

export interface InstallReview {
  folderName: string;
  repo: string;
  branch: string;
  commit: string;
  trust: 'built-in' | 'trusted' | 'unverified';
  replacing: boolean;
  destination: string;
  files: Array<{ name: string; sha256: string; size: number; kind: 'managed' | 'native' | 'unknown' | 'data' }>;
}

export interface MpCompatInstallRequest {
  scope?: GithubModScope;
  forceRefresh?: boolean;
  reviewId?: string;
  folders?: string[];
  items?: MpCompatInstallTarget[];
  repo?: string;
  branch?: string;
}

export interface LocalRemovalTarget {
  folderName: string;
  packageIdLower: string;
}

export interface LocalRemovalPreview {
  reviewId: string;
  backupRoot: string;
  rows: LocalRemovalTarget[];
}

export interface LocalRemovalResponse {
  backupRoot: string;
  results: (LocalRemovalTarget & { ok: boolean; backupName?: string; error?: string })[];
}

export interface MpCompatInstallItemResult {
  folderName: string;
  packageIdLower?: string;
  repo?: string;
  branch?: string;
  ok: boolean;
  action: 'installed' | 'updated' | 'failed';
  backupName?: string;
  error?: string;
}

export interface MpCompatInstallResponse {
  ok: boolean;
  repo: string;
  branch: string;
  results: MpCompatInstallItemResult[];
}

export interface ColonyTogetherHostSettingsResponse {
  exists: boolean;
  path: string;
  mtimeMs: number;
  settings: Record<string, unknown> | null;
  backupFilename?: string | null;
  error?: string;
}
