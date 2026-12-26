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

export type MpCompatInstallStatus =
  | 'not_installed'
  | 'installed'
  | 'update_available'
  | 'installed_untracked';

export interface MpCompatFixEntry {
  folderName: string;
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
  installStatus: MpCompatInstallStatus;
  installedSha?: string;
  installedAt?: string;
  installedActive: boolean;
  targetInstalled: boolean;
  targetActive: boolean;
  targetModIdLower?: string;
}

export interface MpCompatCatalogResponse {
  repo: string;
  branch: string;
  commitSha: string | null;
  fetchedAt: string;
  fromCache: boolean;
  localModsConfigured: boolean;
  fixes: MpCompatFixEntry[];
  warnings: string[];
  error?: string;
}

export interface MpCompatInstallRequest {
  folders: string[];
  repo?: string;
  branch?: string;
}

export interface MpCompatInstallItemResult {
  folderName: string;
  packageIdLower?: string;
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
