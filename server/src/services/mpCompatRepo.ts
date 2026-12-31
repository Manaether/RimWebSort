import { classify, sourceTrust, download } from '../security/downloads.js';
import { confinedFile, directoryVersion, localPath, safeName, safeXml, sha256, writeRoot } from '../security/filesystem.js';
import type { InstallReview } from '#shared';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { XMLParser } from 'fast-xml-parser';
import {
  DEFAULT_MPCOMPAT_BRANCH,
  DEFAULT_MPCOMPAT_REPO,
  HARMONY_PACKAGE_ID,
  MULTIPLAYER_PACKAGE_ID,
  isMultiplayerFix,
  normalizeMpCompatRepos,
  parseGitHubRepoSlug,
  type GithubModScope,
  type ModRecord,
  type MpCompatAlternateSource,
  type MpCompatCatalogResponse,
  type MpCompatFixEntry,
  type MpCompatInstallItemResult,
  type MpCompatInstallResponse,
  type MpCompatInstallStatus,
  type MpCompatInstallTarget,
  type MpCompatRepoSource,
  type MpCompatRepoStatus,
} from '#shared';
import { ensureDir, readJsonSafe, writeJsonAtomic } from '../config.js';
import { resolveAboutXmlPath } from '../parsers/aboutParser.js';
import { privateGithubFetch } from './privateGithub.js';
import { isWithinRoot } from './paths.js';
import { assessCompatibility, evidenceFor, readBaselines } from './compatibility.js';

export const MPCOMPAT_META_FILE = '.rimwebsort-mpcompat.json';
const CACHE_TTL_MS = 10 * 60 * 1000;
const BRANCH_RE = /^[A-Za-z0-9._/-]+$/;
const FOLDER_RE = /^[A-Za-z0-9._-]+$/;
const LOCAL_FOLDER_RE = /^[\p{L}\p{N}_.()[\] -]+$/u;

function validModFolder(name: string, local: boolean): boolean {
  return safeName(name) && name === name.trim() && !name.startsWith('.')
    && (local ? LOCAL_FOLDER_RE : FOLDER_RE).test(name);
}
const LFS_CORE_ID = 'lazyfridaystudio.uirethemed.core';

const xmlParser = new XMLParser({
  maxNestedTags: 96,
  ignoreAttributes: true,
  trimValues: true,
  parseTagValue: false,
});

interface GitHubTreeItem {
  path: string;
  mode: string;
  type: 'blob' | 'tree';
  sha: string;
  size?: number;
}

interface GitHubTreeResponse {
  sha?: string;
  truncated?: boolean;
  tree?: GitHubTreeItem[];
}

interface CachedRepoEntry {
  // Absent in older caches. An empty array records a legacy or invalid manifest.
  builds?: ReturnType<typeof readBaselines>;
  repoRoot?: boolean;
  folderName: string;
  treeSha: string;
  runtimeFiles: string[];
  packageId: string;
  packageIdLower: string;
  name: string;
  modVersion?: string;
  supportedVersions: string[];
  description: string;
  loadAfter: string[];
  targetModName: string;
  targetWorkshopId?: string;
  status: string;
  covers: string;
  missing: string;
}

interface MpCompatCacheFile {
  repo: string;
  branch: string;
  commitSha: string | null;
  fetchedAt: string;
  entries: CachedRepoEntry[];
}

interface MpCompatCacheStoreV2 {
  version: 2;
  repos: Record<string, MpCompatCacheFile>;
}

interface InstalledMetaFile {
  scope?: GithubModScope;
  repo: string;
  branch: string;
  folderName: string;
  treeSha: string;
  commitSha: string | null;
  installedAt: string;
}

export function isRuntimeModFile(relPath: string): boolean {
  if (!relPath || relPath.includes('\\') || relPath.includes('\0') || relPath.startsWith('/')) {
    return false;
  }
  const segments = relPath.split('/');
  if (segments.some((s) => !safeName(s) || s.startsWith('.'))) {
    return false;
  }
  const lowerSegments = segments.map((s) => s.toLowerCase());
  if (lowerSegments.some((s) => s === 'source' || s === 'bin' || s === 'obj' || s === '.git')) {
    return false;
  }
  const fileName = lowerSegments[lowerSegments.length - 1];
  if (!/\.(?:xml|json|txt|png|jpe?g|dds|wav|ogg|mp3|dll)$/i.test(fileName)) return false;
  if (fileName.endsWith('.dll') && lowerSegments.at(-2) !== 'assemblies') return false;
  const top = lowerSegments[0];
  if (segments.length === 1) {
    return top === 'loadfolders.xml' || top === 'compat.json';
  }
  if (
    top === 'about' ||
    top === 'assemblies' ||
    top === 'defs' ||
    top === 'patches' ||
    top === 'languages' ||
    top === 'textures' ||
    top === 'sounds' ||
    top === 'common'
  ) {
    return true;
  }
  return /^\d+\.\d+$/.test(top);
}

function asStringArray(value: unknown): string[] {
  if (!value) return [];
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean);
  }
  if (typeof value === 'object' && value !== null && 'li' in value) {
    return asStringArray((value as { li?: unknown }).li);
  }
  return [];
}

interface ParsedAboutMeta {
  packageId: string;
  name: string;
  modVersion?: string;
  supportedVersions: string[];
  description: string;
  loadAfter: string[];
}

function parseAboutXml(xml: string, fallbackFolder: string): ParsedAboutMeta {
  try {
    const parsed = xmlParser.parse(safeXml(xml)) as { ModMetaData?: Record<string, unknown> };
    const meta = parsed?.ModMetaData ?? {};
    const packageId = typeof meta.packageId === 'string' && meta.packageId.trim()
      ? meta.packageId.trim()
      : fallbackFolder.toLowerCase();
    const name = typeof meta.name === 'string' && meta.name.trim()
      ? meta.name.trim()
      : fallbackFolder;
    const modVersion = typeof meta.modVersion === 'string' && meta.modVersion.trim()
      ? meta.modVersion.trim()
      : undefined;
    const description = typeof meta.description === 'string' ? meta.description.trim() : '';
    const supportedVersions = asStringArray(meta.supportedVersions);
    const loadAfter = asStringArray(meta.loadAfter);
    return { packageId, name, modVersion, supportedVersions, description, loadAfter };
  } catch {
    return {
      packageId: fallbackFolder.toLowerCase(),
      name: fallbackFolder,
      supportedVersions: [],
      description: '',
      loadAfter: [],
    };
  }
}

function resolveRepoAndBranch(repoInput?: string, branchInput?: string) {
  const parsed = parseGitHubRepoSlug(repoInput || DEFAULT_MPCOMPAT_REPO);
  if (!parsed) {
    throw new Error(`Invalid GitHub repository: "${repoInput}". Use owner/repo or a github.com URL.`);
  }
  const branch = (branchInput || DEFAULT_MPCOMPAT_BRANCH).trim();
  if (!branch || branch.includes('..') || !BRANCH_RE.test(branch)) {
    throw new Error(`Invalid branch name: "${branch}".`);
  }
  return { ...parsed, branch };
}

function deriveTargetPackageIds(loadAfter: string[]): string[] {
  const normalized = loadAfter
    .map((id) => id.trim().toLowerCase())
    .filter((id) => id && id !== HARMONY_PACKAGE_ID && id !== 'ludeon.rimworld' && id !== MULTIPLAYER_PACKAGE_ID);

  const hasSpecificLfs = normalized.some(
    (id) => id.startsWith('lazyfridaystudio.uirethemed.') && id !== LFS_CORE_ID
  );
  if (hasSpecificLfs) {
    return normalized.filter((id) => id !== LFS_CORE_ID);
  }
  return normalized;
}

function readInstalledMeta(localModsPath: string, folderName: string): InstalledMetaFile | null {
  if (!localModsPath || !validModFolder(folderName, true)) return null;
  const metaPath = path.join(localModsPath, folderName, MPCOMPAT_META_FILE);
  if (!isWithinRoot(metaPath, localModsPath)) return null;
  const data = readJsonSafe<Partial<InstalledMetaFile> | null>(metaPath, null);
  if (!data || typeof data.treeSha !== 'string' || typeof data.repo !== 'string') {
    return null;
  }
  return {
    repo: data.repo,
    branch: typeof data.branch === 'string' ? data.branch : DEFAULT_MPCOMPAT_BRANCH,
    folderName: typeof data.folderName === 'string' ? data.folderName : folderName,
    treeSha: data.treeSha,
    commitSha: typeof data.commitSha === 'string' ? data.commitSha : null,
    installedAt: typeof data.installedAt === 'string' ? data.installedAt : '',
  };
}

function matchTargetMod(
  entry: CachedRepoEntry,
  targetPackageIds: string[],
  catalogById: Record<string, ModRecord>
): ModRecord | undefined {
  if (entry.targetWorkshopId) {
    const byWorkshop = Object.values(catalogById).find(
      (mod) => mod.workshopId === entry.targetWorkshopId
    );
    if (byWorkshop) return byWorkshop;
  }
  for (const id of targetPackageIds) {
    if (catalogById[id]) return catalogById[id];
  }
  return undefined;
}

function repoCacheKey(slug: string, branch: string): string {
  return `${slug.toLowerCase()}@${branch}`;
}

function enrichEntries(
  entries: CachedRepoEntry[],
  source: { id: string; repo: string; branch: string; label?: string },
  localModsPath: string,
  catalogById: Record<string, ModRecord>,
  activeIds: string[],
  scope?: GithubModScope
): MpCompatFixEntry[] {
  const activeSet = new Set(activeIds.map((id) => id.toLowerCase()));
  return entries.map((entry) => {
    const targetPackageIds = scope === 'local' ? [] : entry.builds?.[0]?.targets.map(t => t.packageId.toLowerCase())
      ?? deriveTargetPackageIds(entry.loadAfter);
    const targetMod = scope === 'local' ? undefined : matchTargetMod(entry, targetPackageIds, catalogById);
    const installedMod = catalogById[entry.packageIdLower];
    const localFolder = localModsPath ? path.join(localModsPath, entry.folderName) : '';
    const folderExists = Boolean(
      localFolder &&
      isWithinRoot(localFolder, localModsPath) &&
      fs.existsSync(localFolder)
    );
    const meta = readInstalledMeta(localModsPath, entry.folderName);

    let installStatus: MpCompatInstallStatus = 'not_installed';
    if (meta && meta.repo.toLowerCase() === source.repo.toLowerCase()) {
      installStatus = meta.treeSha === entry.treeSha ? 'installed' : 'update_available';
    } else if (folderExists || installedMod) {
      installStatus = 'installed_untracked';
    }

    return {
      folderName: entry.folderName,
      repoRoot: entry.repoRoot,
      packageId: entry.packageId,
      packageIdLower: entry.packageIdLower,
      name: entry.name,
      modVersion: entry.modVersion,
      ...(scope === 'local' ? {} : { compatibility: evidenceFor(entry.builds) }),
      supportedVersions: entry.supportedVersions,
      description: entry.description,
      loadAfter: entry.loadAfter,
      targetModName: entry.targetModName || targetMod?.name || targetPackageIds[0] || entry.folderName,
      targetWorkshopId: entry.targetWorkshopId,
      targetPackageIds,
      status: entry.status,
      covers: entry.covers,
      missing: entry.missing,
      repoTreeSha: entry.treeSha,
      repoFileCount: entry.runtimeFiles.length,
      sourceId: source.id,
      sourceRepo: source.repo,
      sourceBranch: source.branch,
      ...(source.label ? { sourceLabel: source.label } : {}),
      ...(meta?.repo ? { installedFromRepo: meta.repo } : {}),
      installStatus,
      installedSha: meta?.treeSha,
      installedAt: meta?.installedAt,
      installedActive: activeSet.has(entry.packageIdLower),
      targetInstalled: Boolean(targetMod),
      targetActive: Boolean(targetMod && activeSet.has(targetMod.packageIdLower)),
      targetModIdLower: targetMod?.packageIdLower,
    };
  });
}

function encodeGitHubPath(relPath: string): string {
  return relPath.split('/').map(encodeURIComponent).join('/');
}

async function fetchRepoTree(
  owner: string,
  repo: string,
  branch: string,
  fetchFn: typeof fetch
): Promise<{ commitSha: string; items: GitHubTreeItem[] }> {
  const api = 'https://api.github.com/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo);
  const commit = await download(api + '/commits/' + encodeURIComponent(branch), fetchFn, 4 * 1024 ** 2);
  const commitSha = JSON.parse(commit.toString('utf8')).sha;
  return { commitSha, items: await fetchCommitTree(owner, repo, commitSha, fetchFn) };
}

// Per SyncLists instance. Only immutable commit trees, never branch heads or mod contents.
export type ReviewTrees = Map<string, GitHubTreeItem[]>;

async function fetchCommitTree(
  owner: string,
  repo: string,
  commitSha: string,
  fetchFn: typeof fetch,
  signal?: AbortSignal,
  cache?: { trees: ReviewTrees; key: string },
): Promise<GitHubTreeItem[]> {
  if (typeof commitSha !== 'string' || !/^[a-f0-9]{40}$/.test(commitSha)) throw new Error('Invalid commit ID.');
  signal?.throwIfAborted();
  const cached = cache?.trees.get(cache.key);
  if (cached) return cached;
  const api = 'https://api.github.com/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo);
  const tree = await download(api + '/git/trees/' + commitSha + '?recursive=1', fetchFn, 8 * 1024 ** 2, signal);
  const data = JSON.parse(tree.toString('utf8')) as GitHubTreeResponse;
  if (data.truncated || !Array.isArray(data.tree)) throw new Error('Incomplete GitHub file tree.');
  if (cache && tree.length <= 1024 ** 2) {
    if (cache.trees.size >= 16) cache.trees.delete(cache.trees.keys().next().value!);
    cache.trees.set(cache.key, data.tree);
  }
  return data.tree;
}

// Git identifies a blob by its header and exact bytes, independent of the working tree.
function matchingBlob(root: string, name: string, sha: string | undefined) {
  if (!sha || !/^[a-f0-9]{40}$/.test(sha)) return;
  const file = path.join(root, name);
  if (!fs.existsSync(file)) return;
  const bytes = fs.readFileSync(confinedFile(root, file, 32 * 1024 ** 2));
  const actual = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  if (actual === sha) return bytes;
}

async function fetchRawText(
  owner: string,
  repo: string,
  ref: string,
  relPath: string,
  fetchFn: typeof fetch
): Promise<string> {
  const url = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}/${encodeGitHubPath(relPath)}`;
  return (await download(url, fetchFn, 4 * 1024 ** 2)).toString('utf8');
}

async function fetchRawBytes(
  owner: string,
  repo: string,
  ref: string,
  relPath: string,
  fetchFn: typeof fetch,
  signal?: AbortSignal
): Promise<Buffer> {
  const url = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}/${encodeGitHubPath(relPath)}`;
  return download(url, fetchFn, 32 * 1024 ** 2, signal);
}

interface DiscoveredFolder {
  repoRoot?: boolean;
  folderName: string;
  treeSha: string;
  hasCompatJson: boolean;
  hasAboutXml: boolean;
  runtimeFiles: string[];
}

function discoverModFolders(items: GitHubTreeItem[], root?: { name: string; sha: string }): DiscoveredFolder[] {
  // A root mod owns the repository. Never treat its version folders as standalone mods.
  const blobs = items.filter(item => item?.type === 'blob' && typeof item.path === 'string'
    && ['100644', '100755'].includes(item.mode));
  if (root && blobs.some(item => item.path.toLowerCase() === 'about/about.xml')) {
    if (!validModFolder(root.name, true)) return [];
    const runtimeFiles = blobs.map(item => item.path).filter(isRuntimeModFile).sort();
    return [{
      folderName: root.name, repoRoot: true, treeSha: root.sha, runtimeFiles,
      hasCompatJson: runtimeFiles.some(name => name.toLowerCase() === 'compat.json'),
      hasAboutXml: true,
    }];
  }
  const treeShaByFolder = new Map<string, string>();
  const filesByFolder = new Map<string, string[]>();

  for (const item of items) {
    if (!item || typeof item.path !== 'string') continue;
    if (item.type === 'tree' && !item.path.includes('/')) {
      treeShaByFolder.set(item.path, item.sha);
      continue;
    }
    if (item.type !== 'blob' || !['100644', '100755'].includes(item.mode)) continue;
    const slash = item.path.indexOf('/');
    if (slash <= 0) continue;
    const folder = item.path.slice(0, slash);
    const rel = item.path.slice(slash + 1);
    const list = filesByFolder.get(folder) ?? [];
    list.push(rel);
    filesByFolder.set(folder, list);
  }

  const discovered: DiscoveredFolder[] = [];
  for (const [folderName, files] of filesByFolder.entries()) {
    if (!validModFolder(folderName, !!root)) continue;
    const lowerFiles = new Set(files.map((f) => f.toLowerCase()));
    const hasAboutXml = lowerFiles.has('about/about.xml');
    const hasCompatJson = lowerFiles.has('compat.json');
    if (!hasAboutXml) continue;
    if (!root && !hasCompatJson && !/^mpcompat_/i.test(folderName)) continue;

    const runtimeFiles = files.filter(isRuntimeModFile).sort();
    discovered.push({
      folderName,
      treeSha: treeShaByFolder.get(folderName) ?? '',
      hasCompatJson,
      hasAboutXml,
      runtimeFiles,
    });
  }

  return discovered.sort((a, b) => a.folderName.localeCompare(b.folderName));
}

function getCachePath(dataDir: string, scope?: GithubModScope): string {
  return path.join(dataDir, scope === 'local' ? 'local-mod-commits.json' : 'mpcompat-commits.json');
}

function readCacheStore(dataDir: string, scope?: GithubModScope): MpCompatCacheStoreV2 {
  const raw = readJsonSafe<unknown>(getCachePath(dataDir, scope), null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { version: 2, repos: {} };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version === 2 && obj.repos && typeof obj.repos === 'object' && !Array.isArray(obj.repos)) {
    const repos: Record<string, MpCompatCacheFile> = {};
    for (const [k, v] of Object.entries(obj.repos as Record<string, unknown>)) {
      const entry = v as Partial<MpCompatCacheFile> | null;
      if (entry && typeof entry.repo === 'string' && Array.isArray(entry.entries)) {
        const branch = typeof entry.branch === 'string' ? entry.branch : DEFAULT_MPCOMPAT_BRANCH;
        repos[k] = {
          repo: entry.repo,
          branch,
          commitSha: typeof entry.commitSha === 'string' ? entry.commitSha : null,
          fetchedAt: typeof entry.fetchedAt === 'string' ? entry.fetchedAt : '',
          entries: entry.entries,
        };
      }
    }
    return { version: 2, repos };
  }
  // Transparently migrate legacy v1 single-repo cache.
  if (typeof obj.repo === 'string' && Array.isArray(obj.entries)) {
    const branch = typeof obj.branch === 'string' ? obj.branch : DEFAULT_MPCOMPAT_BRANCH;
    const key = repoCacheKey(obj.repo, branch);
    return {
      version: 2,
      repos: {
        [key]: {
          repo: obj.repo,
          branch,
          commitSha: typeof obj.commitSha === 'string' ? obj.commitSha : null,
          fetchedAt: typeof obj.fetchedAt === 'string' ? obj.fetchedAt : '',
          entries: obj.entries as CachedRepoEntry[],
        },
      },
    };
  }
  return { version: 2, repos: {} };
}

function writeRepoCache(dataDir: string, entry: MpCompatCacheFile, scope?: GithubModScope): void {
  const store = readCacheStore(dataDir, scope);
  store.repos[repoCacheKey(entry.repo, entry.branch)] = entry;
  writeJsonAtomic(getCachePath(dataDir, scope), store);
}

export interface FetchCatalogOptions {
  gameVersion?: string;
  scope?: GithubModScope;
  multiplayerRepos?: MpCompatRepoSource[];
  repos?: MpCompatRepoSource[];
  repoInput?: string;
  branch?: string;
  dataDir: string;
  localModsPath: string;
  catalogById: Record<string, ModRecord>;
  activeIds: string[];
  forceRefresh?: boolean;
  fetchFn?: typeof fetch;
}

interface SingleRepoFetchResult {
  status: MpCompatRepoStatus;
  fixes: MpCompatFixEntry[];
  cacheEntry?: MpCompatCacheFile;
}

async function fetchSingleRepo(
  source: MpCompatRepoSource,
  cached: MpCompatCacheFile | undefined,
  opts: FetchCatalogOptions,
  requireFresh = false,
): Promise<SingleRepoFetchResult> {
  let owner: string;
  let repo: string;
  let slug: string;
  let branch: string;
  try {
    const resolved = resolveRepoAndBranch(source.repo, source.branch);
    owner = resolved.owner;
    repo = resolved.repo;
    slug = resolved.slug;
    branch = resolved.branch;
  } catch (err) {
    const message = (err as Error).message;
    return {
      status: {
        id: source.id,
        ...(source.label ? { label: source.label } : {}),
        repo: source.repo,
        branch: source.branch,
        enabled: true,
        commitSha: null,
        fetchedAt: new Date().toISOString(),
        fromCache: false,
        fixCount: 0,
        warnings: [],
        error: message,
      },
      fixes: [],
    };
  }

  const normalizedSource = { id: source.id, repo: slug, branch, label: source.label };

  if (!opts.forceRefresh && cached) {
    const ageMs = Date.now() - Date.parse(cached.fetchedAt);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < CACHE_TTL_MS) {
      const fixes = enrichEntries(
        cached.entries,
        normalizedSource,
        opts.localModsPath,
        opts.catalogById,
        opts.activeIds, opts.scope
      );
      return {
        status: {
          id: source.id,
          ...(source.label ? { label: source.label } : {}),
          repo: slug,
          branch,
          enabled: true,
          commitSha: cached.commitSha,
          fetchedAt: cached.fetchedAt,
          fromCache: true,
          fixCount: fixes.length,
          warnings: [],
        },
        fixes,
      };
    }
  }

  try {
    const fetchFn = privateGithubFetch(opts.dataDir, slug, branch, opts.fetchFn ?? fetch);
    const { commitSha, items } = await fetchRepoTree(owner, repo, branch, fetchFn);
    const ref = commitSha;
    const discovered = discoverModFolders(items, opts.scope === 'local' ? { name: repo, sha: commitSha } : undefined);
    const prevByFolder = new Map<string, CachedRepoEntry>();
    if (cached) {
      for (const entry of cached.entries) {
        prevByFolder.set(entry.folderName, entry);
      }
    }

    const warnings: string[] = [];
    if (discovered.length > 500) throw new Error('Too many mod folders.');

    const entries: CachedRepoEntry[] = [];
    for (const folder of discovered) {
      const prev = prevByFolder.get(folder.folderName);
      if (prev && folder.treeSha && prev.treeSha === folder.treeSha
          && (opts.scope === 'local' || prev.builds !== undefined)) {
        entries.push({ ...prev, runtimeFiles: folder.runtimeFiles });
        continue;
      }

      const prefix = folder.repoRoot ? '' : folder.folderName + '/';
      const aboutFile = folder.runtimeFiles.find(name => name.toLowerCase() === 'about/about.xml')!;
      const aboutXml = await fetchRawText(owner, repo, ref, prefix + aboutFile, fetchFn);
      const about = parseAboutXml(aboutXml, folder.folderName);

      let compat: Record<string, unknown> = {};
      if (folder.hasCompatJson) {
        try {
          const compatText = await fetchRawText(owner, repo, ref, prefix + folder.runtimeFiles.find(name => name.toLowerCase() === 'compat.json')!, fetchFn);
          const parsedCompat: unknown = JSON.parse(compatText);
          if (parsedCompat && typeof parsedCompat === 'object' && !Array.isArray(parsedCompat)) {
            compat = parsedCompat as Record<string, unknown>;
          }
        } catch {
          warnings.push(`${slug}: Could not parse compat.json for ${folder.folderName}.`);
        }
      }

      const packageId = typeof compat.packageId === 'string' && compat.packageId.trim()
        ? compat.packageId.trim()
        : about.packageId;

      const builds = opts.scope === 'local' ? [] : readBaselines(compat, about.modVersion);
      if (opts.scope !== 'local' && 'testedAgainst' in compat && !builds.length) {
        warnings.push(`${folder.folderName}: invalid or mismatched compatibility baseline.`);
      }
      entries.push({
        builds,
        folderName: folder.folderName,
        repoRoot: folder.repoRoot,
        treeSha: folder.treeSha,
        runtimeFiles: folder.runtimeFiles,
        packageId,
        packageIdLower: packageId.toLowerCase(),
        name: about.name,
        modVersion: about.modVersion,
        supportedVersions: about.supportedVersions,
        description: about.description,
        loadAfter: about.loadAfter,
        targetModName: typeof compat.mod === 'string' ? compat.mod.trim() : '',
        targetWorkshopId: typeof compat.workshop === 'string' && /^\d+$/.test(compat.workshop.trim())
          ? compat.workshop.trim()
          : undefined,
        status: typeof compat.status === 'string' ? compat.status.trim() : 'unknown',
        covers: typeof compat.covers === 'string' ? compat.covers.trim() : '',
        missing: typeof compat.missing === 'string' ? compat.missing.trim() : '',
      });
    }

    const cacheEntry: MpCompatCacheFile = {
      repo: slug,
      branch,
      commitSha,
      fetchedAt: new Date().toISOString(),
      entries,
    };
    const fixes = enrichEntries(
      entries,
      normalizedSource,
      opts.localModsPath,
      opts.catalogById,
      opts.activeIds, opts.scope
    );
    return {
      status: {
        id: source.id,
        ...(source.label ? { label: source.label } : {}),
        repo: slug,
        branch,
        enabled: true,
        commitSha,
        fetchedAt: cacheEntry.fetchedAt,
        fromCache: false,
        fixCount: fixes.length,
        warnings,
      },
      fixes,
      cacheEntry,
    };
  } catch (err) {
    const message = (err as Error).message || 'Failed to fetch the GitHub catalog.';
    if (cached && !requireFresh) {
      const fixes = enrichEntries(
        cached.entries,
        normalizedSource,
        opts.localModsPath,
        opts.catalogById,
        opts.activeIds, opts.scope
      );
      return {
        status: {
          id: source.id,
          ...(source.label ? { label: source.label } : {}),
          repo: slug,
          branch,
          enabled: true,
          commitSha: cached.commitSha,
          fetchedAt: cached.fetchedAt,
          fromCache: true,
          fixCount: fixes.length,
          warnings: [`${slug}: Using cached catalog because GitHub could not be reached: ${message}`],
        },
        fixes,
      };
    }
    return {
      status: {
        id: source.id,
        ...(source.label ? { label: source.label } : {}),
        repo: slug,
        branch,
        enabled: true,
        commitSha: null,
        fetchedAt: new Date().toISOString(),
        fromCache: false,
        fixCount: 0,
        warnings: [],
        error: message,
      },
      fixes: [],
    };
  }
}

// Opening Local Mods must not fetch Multiplayer repositories or scan their builds.
function cachedMultiplayerIds(dataDir: string, sources: MpCompatRepoSource[]): Set<string> {
  const cache = readCacheStore(dataDir, 'multiplayer');
  const ids = new Set<string>();
  for (const source of sources) {
    if (!source.enabled || sourceTrust(dataDir, source.repo, source.branch) === 'blocked') continue;
    const cached = cache.repos[repoCacheKey(source.repo, source.branch)];
    for (const entry of cached?.entries ?? []) {
      if (entry?.packageIdLower) ids.add(entry.packageIdLower);
    }
  }
  return ids;
}

export async function fetchMpCompatCatalog(opts: FetchCatalogOptions): Promise<MpCompatCatalogResponse> {
  const localModsConfigured = Boolean(opts.localModsPath && opts.localModsPath.trim());
  let repoSources: MpCompatRepoSource[];
  if (opts.repos !== undefined) {
    repoSources = normalizeMpCompatRepos(opts.repos);
  } else if (opts.scope === 'local' && !opts.repoInput) {
    repoSources = [];
  } else {
    const { slug, branch } = resolveRepoAndBranch(opts.repoInput, opts.branch);
    repoSources = normalizeMpCompatRepos(undefined, slug, branch);
  }

  const cacheStore = readCacheStore(opts.dataDir, opts.scope);
  const enabledSources = repoSources.filter((r) => r.enabled && sourceTrust(opts.dataDir, r.repo, r.branch) !== 'blocked');
  const enabledResults = await Promise.all(
    enabledSources.map((source) =>
      fetchSingleRepo(source, cacheStore.repos[repoCacheKey(source.repo, source.branch)], opts)
    )
  );

  let cacheDirty = false;
  for (const res of enabledResults) {
    if (res.cacheEntry) {
      cacheStore.repos[repoCacheKey(res.cacheEntry.repo, res.cacheEntry.branch)] = res.cacheEntry;
      cacheDirty = true;
    }
  }
  if (cacheDirty) {
    writeJsonAtomic(getCachePath(opts.dataDir, opts.scope), cacheStore);
  }

  const multiplayerIds = opts.scope === 'local' ? cachedMultiplayerIds(opts.dataDir, opts.multiplayerRepos ?? []) : undefined;
  if (multiplayerIds) {
    for (const result of enabledResults) {
      result.fixes = result.fixes.filter(fix => !isMultiplayerFix(fix, multiplayerIds));
      result.status.fixCount = result.fixes.length;
    }
  }
  const resultById = new Map<string, SingleRepoFetchResult>();
  enabledSources.forEach((src, i) => resultById.set(src.id, enabledResults[i]));

  const repoStatuses: MpCompatRepoStatus[] = repoSources.map((src) => {
    const res = resultById.get(src.id);
    if (res) return res.status;
    const blocked = sourceTrust(opts.dataDir, src.repo, src.branch) === 'blocked';
    const cached = blocked ? undefined : cacheStore.repos[repoCacheKey(src.repo, src.branch)];
    return {
      id: src.id,
      ...(src.label ? { label: src.label } : {}),
      repo: src.repo,
      branch: src.branch,
      enabled: false,
      ...(blocked ? { error: 'Repository blocked in Security.' } : {}),
      commitSha: cached?.commitSha ?? null,
      fetchedAt: cached?.fetchedAt ?? '',
      fromCache: Boolean(cached),
      fixCount: cached?.entries.filter(entry => !multiplayerIds || !isMultiplayerFix(entry, multiplayerIds)).length ?? 0,
      warnings: [],
    };
  });

  // Merge fixes in repo priority order; subsequent repos providing the same packageId become alternateSources.
  const mergedFixes: MpCompatFixEntry[] = [];
  const primaryByPkg = new Map<string, MpCompatFixEntry>();
  const warnings: string[] = [];

  for (const res of enabledResults) {
    warnings.push(...res.status.warnings);
    if (res.status.error && enabledResults.length > 1) {
      warnings.push(`${res.status.repo}: ${res.status.error}`);
    }
    for (const fix of res.fixes) {
      const existing = primaryByPkg.get(fix.packageIdLower);
      if (!existing) {
        primaryByPkg.set(fix.packageIdLower, fix);
        mergedFixes.push(fix);
      } else {
        const alt: MpCompatAlternateSource = {
          sourceId: fix.sourceId,
          ...(fix.sourceLabel ? { sourceLabel: fix.sourceLabel } : {}),
          repo: fix.sourceRepo,
          branch: fix.sourceBranch,
          folderName: fix.folderName,
          treeSha: fix.repoTreeSha,
        };
        existing.alternateSources = [...(existing.alternateSources ?? []), alt];
      }
    }
  }

  if (opts.scope !== 'local') {
    await assessCompatibility(mergedFixes, opts.catalogById, opts.gameVersion);
  }
  const primaryStatus = repoStatuses.find((r) => r.enabled) ?? repoStatuses[0];
  const allEnabledFailed =
    enabledResults.length > 0 &&
    enabledResults.every((r) => Boolean(r.status.error) && r.fixes.length === 0);

  return {
    repo: primaryStatus?.repo ?? (opts.scope === 'local' ? '' : DEFAULT_MPCOMPAT_REPO),
    branch: primaryStatus?.branch ?? DEFAULT_MPCOMPAT_BRANCH,
    commitSha: primaryStatus?.commitSha ?? null,
    fetchedAt: primaryStatus?.fetchedAt || new Date().toISOString(),
    fromCache: enabledResults.length > 0 && enabledResults.every((r) => r.status.fromCache),
    localModsConfigured,
    ...(multiplayerIds ? { multiplayerPackageIds: [...multiplayerIds] } : {}),
    repos: repoStatuses,
    fixes: mergedFixes,
    warnings,
    ...(allEnabledFailed ? { error: enabledResults[0].status.error } : {}),
  };
}

export interface InstallFixesOptions {
  scope?: GithubModScope;
  forceRefresh?: boolean;
  review: (review: InstallReview) => 'preview' | 'apply';
  onStart?: (folderName: string) => void;
  signal?: AbortSignal;
  // Internal callers supply exact folder names from the validated synchronization list.
  pins?: ReadonlyMap<string, { commit: string; packageId: string }>;
  pinReview?: {
    trees: ReviewTrees;
    matchesReceipt: (folderName: string, targetDir: string) => boolean;
  };
  folders?: string[];
  items?: MpCompatInstallTarget[];
  repoInput?: string;
  branch?: string;
  dataDir: string;
  localModsPath: string;
  fetchFn?: typeof fetch;
}

export async function installMpCompatFixes(opts: InstallFixesOptions): Promise<MpCompatInstallResponse> {
  const fetchFn = opts.fetchFn ?? fetch;

  if (!opts.localModsPath || !opts.localModsPath.trim()) {
    throw new Error('Local Mods Folder is not configured in Settings.');
  }
  const modsRoot = writeRoot(opts.localModsPath);
  if (isWithinRoot(opts.dataDir, modsRoot)) throw new Error('Choose a separate Local Mods Folder.');
  let remaining = 128 * 1024 ** 2;
  let fileBudget = 1000;

  const rawTargets: MpCompatInstallTarget[] =
    opts.items && opts.items.length > 0
      ? opts.items
      : (opts.folders ?? []).map((folderName) => ({
          folderName,
          repo: opts.repoInput,
          branch: opts.branch,
        }));

  const defaultRepo = opts.repoInput || (opts.scope === 'local' ? '' : DEFAULT_MPCOMPAT_REPO);
  const defaultBranch = opts.branch || DEFAULT_MPCOMPAT_BRANCH;

  const uniqueTargets: Array<{ folderName: string; owner: string; repo: string; slug: string; branch: string }> = [];
  const seenTargets = new Set<string>();
  const results: MpCompatInstallItemResult[] = [];

  for (const raw of rawTargets) {
    const folderName = (raw.folderName ?? '').trim();
    if (!folderName) continue;
    if (!validModFolder(folderName, opts.scope === 'local')) {
      results.push({ folderName, ok: false, action: 'failed', error: 'Invalid folder name.' });
      continue;
    }
    let resolved: ReturnType<typeof resolveRepoAndBranch>;
    try {
      if (!raw.repo && !defaultRepo) throw new Error('Select a GitHub repository.');
      resolved = resolveRepoAndBranch(raw.repo || defaultRepo, raw.branch || defaultBranch);
    } catch (err) {
      results.push({ folderName, ok: false, action: 'failed', error: (err as Error).message });
      continue;
    }
    const targetKey = `${resolved.slug.toLowerCase()}@${resolved.branch}/${folderName}`;
    if (seenTargets.has(targetKey)) continue;
    seenTargets.add(targetKey);
    uniqueTargets.push({ folderName, ...resolved });
  }

  if (uniqueTargets.length === 0 && results.length === 0) {
    throw new Error('No mod folders were requested.');
  }

  const cacheStore = opts.pins ? undefined : readCacheStore(opts.dataDir, opts.scope);
  const backupsRoot = localPath(path.join(opts.dataDir, 'mpcompat-backups'));
  const destinationCounts = new Map<string, number>();
  const destinationKey = (folderName: string) => process.platform === 'win32' || process.platform === 'darwin'
    ? folderName.toLowerCase() : folderName;
  for (const { folderName } of uniqueTargets) {
    const key = destinationKey(folderName);
    destinationCounts.set(key, (destinationCounts.get(key) ?? 0) + 1);
  }

  const repoLoads = new Map<string, Promise<MpCompatCacheFile>>();
  const pinnedLoads = new Map<string, Promise<{ folders: DiscoveredFolder[]; blobs?: Map<string, string> }>>();
  const loadRepoCache = async (slug: string, branch: string): Promise<MpCompatCacheFile> => {
    const key = repoCacheKey(slug, branch);
    const existing = cacheStore?.repos[key];
    if (existing && !opts.forceRefresh) return existing;

    const refreshed = await fetchSingleRepo(
      { id: key, repo: slug, branch, enabled: true },
      existing,
      {
        dataDir: opts.dataDir,
        localModsPath: opts.localModsPath,
        catalogById: {},
        activeIds: [],
        scope: opts.scope,
        forceRefresh: true,
        fetchFn,
      },
      true,
    );
    if (refreshed.status.error || !refreshed.cacheEntry) {
      throw new Error(refreshed.status.error || `Failed to load catalog for ${slug}@${branch}.`);
    }
    writeRepoCache(opts.dataDir, refreshed.cacheEntry, opts.scope);
    return refreshed.cacheEntry;
  };

  for (const target of uniqueTargets) {
    const { folderName, owner, repo, slug, branch } = target;
    opts.onStart?.(folderName);
    // Cached reviews may have no network waits to service progress and cancellation.
    if (opts.pinReview) {
      await setImmediate();
      opts.signal?.throwIfAborted();
    }
    let ref: string | null;
    let entry: Pick<CachedRepoEntry, 'repoRoot' | 'treeSha' | 'runtimeFiles' | 'packageIdLower'> | undefined;
    let expectedPackageId: string | undefined;
    let blobs: Map<string, string> | undefined;
    try {
      if (destinationCounts.get(destinationKey(folderName)) !== 1) {
        throw new Error('Multiple selected sources install into the same local folder.');
      }
      if (sourceTrust(opts.dataDir, slug, branch) === 'blocked') throw new Error('Repository blocked in Security.');
      const key = repoCacheKey(slug, branch);
      if (opts.pins) {
        const pin = opts.pins.get(folderName);
        if (!pin || !/^[a-f0-9]{40}$/.test(pin.commit) || !pin.packageId.trim()) {
          throw new Error('Pinned install requires a commit and package ID for the requested folder.');
        }
        expectedPackageId = pin.packageId.trim().toLowerCase();
        ref = pin.commit;
        const pinKey = `${key}/${pin.commit}`;
        let pinnedLoad = pinnedLoads.get(pinKey);
        if (!pinnedLoad) {
          const reader = privateGithubFetch(opts.dataDir, slug, branch, fetchFn);
          const cache = opts.pinReview && { trees: opts.pinReview.trees, key: pinKey };
          pinnedLoad = fetchCommitTree(owner, repo, pin.commit, reader, opts.signal, cache).then(items => ({
            folders: discoverModFolders(items, opts.scope === 'local' ? { name: repo, sha: pin.commit } : undefined),
            blobs: cache && new Map(items.filter(item => item?.type === 'blob').map(item => [item.path, item.sha])),
          }));
          pinnedLoads.set(pinKey, pinnedLoad);
        }
        const pinned = await pinnedLoad;
        blobs = pinned.blobs;
        const folder = pinned.folders.find(item => item.folderName === folderName);
        if (folder) entry = { ...folder, packageIdLower: expectedPackageId };
      } else {
        let repoLoad = repoLoads.get(key);
        if (!repoLoad) {
          repoLoad = loadRepoCache(slug, branch);
          repoLoads.set(key, repoLoad);
        }
        const cache = await repoLoad;
        ref = cache.commitSha;
        entry = cache.entries.find(e => e.folderName === folderName);
      }
    } catch (err) {
      results.push({
        folderName,
        repo: slug,
        branch,
        ok: false,
        action: 'failed',
        error: (err as Error).message,
      });
      continue;
    }

    if (!entry) {
      results.push({
        folderName,
        repo: slug,
        branch,
        ok: false,
        action: 'failed',
        error: opts.pins
          ? `Mod folder not found at pinned commit ${ref} in ${slug}.`
          : `Mod folder not found in ${slug}@${branch} catalog.`,
      });
      continue;
    }

    const runtimeFiles = entry.runtimeFiles.filter(isRuntimeModFile);
    if (runtimeFiles.length === 0) {
      results.push({
        folderName,
        repo: slug,
        branch,
        ok: false,
        action: 'failed',
        error: 'No installable runtime files found for this mod.',
      });
      continue;
    }

    const targetDir = path.resolve(modsRoot, folderName);
    if (path.dirname(targetDir) !== modsRoot) {
      results.push({
        folderName,
        repo: slug,
        branch,
        ok: false,
        action: 'failed',
        error: 'Target path outside Local Mods Folder.',
      });
      continue;
    }

    const existingStat = fs.lstatSync(localPath(targetDir), { throwIfNoEntry: false });
    if (existingStat && (!existingStat.isDirectory() || existingStat.isSymbolicLink())) {
      results.push({
        folderName,
        repo: slug,
        branch,
        ok: false,
        action: 'failed',
        error: 'Existing target is not a regular directory.',
      });
      continue;
    }

    let work: string | undefined;
    let backupName: string | undefined;
    try {
      if (!ref || !/^[a-f0-9]{40}$/.test(ref)) throw new Error('Refresh the repository first.');
      const version = directoryVersion(targetDir);
      const existingAbout = existingStat && resolveAboutXmlPath(targetDir, true);
      const existingPackageId = existingAbout
        ? parseAboutXml(fs.readFileSync(confinedFile(targetDir, existingAbout, 4 * 1024 ** 2), 'utf8'), '').packageId.toLowerCase()
        : '';
      if (expectedPackageId && existingStat && existingPackageId !== expectedPackageId) {
        throw new Error('The local folder does not have the pinned mod package ID.');
      }
      const files: InstallReview['files'] = [];
      const contents = new Map<string, Buffer>();
      const names = new Set<string>();
      const reader = privateGithubFetch(opts.dataDir, slug, branch, fetchFn);
      const reuse = existingStat && blobs && opts.pinReview?.matchesReceipt(folderName, targetDir);
      for (const name of runtimeFiles) {
        opts.signal?.throwIfAborted();
        if (--fileBudget < 0 || names.has(name.toLowerCase())) throw new Error('Too many files or duplicate filename.');
        names.add(name.toLowerCase());
        const relative = entry.repoRoot ? name : folderName + '/' + name;
        const local = reuse ? matchingBlob(targetDir, name, blobs?.get(relative)) : undefined;
        const bytes = local ?? await fetchRawBytes(owner, repo, ref, relative, reader, opts.signal);
        if ((remaining -= bytes.length) < 0) throw new Error('Installation exceeds 128 MiB.');
        if (/\.xml$/i.test(name)) safeXml(bytes.toString('utf8'));
        files.push({ name, sha256: sha256(bytes), size: bytes.length, kind: classify(name, bytes) });
        contents.set(name, bytes);
      }
      const aboutFile = runtimeFiles.find(name => name.toLowerCase() === 'about/about.xml');
      const downloadedPackageId = aboutFile
        ? parseAboutXml(contents.get(aboutFile)!.toString('utf8'), '').packageId.toLowerCase()
        : '';
      if (expectedPackageId && downloadedPackageId !== expectedPackageId) {
        throw new Error('Downloaded About.xml does not have the pinned mod package ID.');
      }
      if (existingPackageId && existingPackageId !== downloadedPackageId) {
        throw new Error('The local folder belongs to a different mod package.');
      }
      const trust = sourceTrust(opts.dataDir, slug, branch);
      if (trust === 'blocked') throw new Error('Repository blocked in Security.');
      const review = { folderName, repo: slug, branch, commit: ref, trust, files,
        replacing: !!existingStat, destination: sha256(JSON.stringify([targetDir, version])) };
      const decision = opts.review(review);
      if (decision === 'preview') continue;
      if (decision !== 'apply' || opts.pinReview) throw new Error('Review required.');
      if (directoryVersion(targetDir) !== version) throw new Error('Destination changed. Review again.');
      ensureDir(modsRoot);
      work = fs.mkdtempSync(path.join(modsRoot, '.rimwebsort-'));
      const stageDir = path.join(work, 'new');
      const old = path.join(work, 'previous');
      for (const file of files) {
        const dest = path.join(stageDir, file.name);
        ensureDir(path.dirname(dest));
        fs.writeFileSync(dest, contents.get(file.name)!, { flag: 'wx' });
        if (sha256(fs.readFileSync(dest)) !== file.sha256) throw new Error('Staged content changed.');
      }

      const meta: InstalledMetaFile = {
        scope: opts.scope ?? 'multiplayer',
        repo: slug,
        branch,
        folderName,
        treeSha: entry.treeSha,
        commitSha: ref,
        installedAt: new Date().toISOString(),
      };
      writeJsonAtomic(path.join(stageDir, MPCOMPAT_META_FILE), meta);

      const packageIdLower = downloadedPackageId || (aboutFile ? folderName.toLowerCase() : entry.packageIdLower);

      if (existingStat) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        backupName = `${folderName}-${stamp}`;
        ensureDir(localPath(backupsRoot));
        fs.cpSync(targetDir, path.join(backupsRoot, backupName), { recursive: true, force: false, errorOnExist: true });
        if (directoryVersion(targetDir) !== version) throw new Error('Destination changed during backup.');
        fs.renameSync(targetDir, old);
      }
      try {
        fs.renameSync(stageDir, targetDir);
      } catch (error) {
        if (existingStat) {
          try { fs.renameSync(old, targetDir); }
          catch { work = undefined; throw new Error('Restore failed. Previous files retained in staging and backup.'); }
        }
        throw error;
      }

      results.push({
        folderName,
        packageIdLower,
        repo: slug,
        branch,
        ok: true,
        action: existingStat ? 'updated' : 'installed',
        backupName,
      });
    } catch (err) {
      results.push({
        folderName,
        repo: slug,
        branch,
        ok: false,
        action: 'failed',
        backupName,
        error: (err as Error).message,
      });
    } finally {
      try {
        if (work) fs.rmSync(work, { recursive: true, force: true });
      } catch {
        // Ignore cleanup failures in staging.
      }
    }
  }

  const firstTarget = uniqueTargets[0];
  return {
    ok: results.every((r) => r.ok),
    repo: firstTarget?.slug ?? defaultRepo,
    branch: firstTarget?.branch ?? defaultBranch,
    results,
  };
}
