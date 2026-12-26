import fs from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import {
  DEFAULT_MPCOMPAT_BRANCH,
  DEFAULT_MPCOMPAT_REPO,
  HARMONY_PACKAGE_ID,
  MULTIPLAYER_PACKAGE_ID,
  normalizeMpCompatRepos,
  parseGitHubRepoSlug,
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
import { isWithinRoot } from './paths.js';

export const MPCOMPAT_META_FILE = '.rimwebsort-mpcompat.json';
const CACHE_TTL_MS = 10 * 60 * 1000;
const BRANCH_RE = /^[A-Za-z0-9._/-]+$/;
const FOLDER_RE = /^[A-Za-z0-9._-]+$/;
const LFS_CORE_ID = 'lazyfridaystudio.uirethemed.core';

const xmlParser = new XMLParser({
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
  if (segments.some((s) => !s || s === '.' || s === '..')) {
    return false;
  }
  const lowerSegments = segments.map((s) => s.toLowerCase());
  if (lowerSegments.some((s) => s === 'source' || s === 'bin' || s === 'obj' || s === '.git')) {
    return false;
  }
  const fileName = lowerSegments[lowerSegments.length - 1];
  if (fileName.endsWith('.csproj') || fileName.endsWith('.sln') || fileName.endsWith('.cs')) {
    return false;
  }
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
    const parsed = xmlParser.parse(xml) as { ModMetaData?: Record<string, unknown> };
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
  if (!localModsPath || !FOLDER_RE.test(folderName)) return null;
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
  activeIds: string[]
): MpCompatFixEntry[] {
  const activeSet = new Set(activeIds.map((id) => id.toLowerCase()));
  return entries.map((entry) => {
    const targetPackageIds = deriveTargetPackageIds(entry.loadAfter);
    const targetMod = matchTargetMod(entry, targetPackageIds, catalogById);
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
      packageId: entry.packageId,
      packageIdLower: entry.packageIdLower,
      name: entry.name,
      modVersion: entry.modVersion,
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
): Promise<{ commitSha: string | null; items: GitHubTreeItem[]; truncated: boolean }> {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
  const res = await fetchFn(url, {
    headers: {
      'User-Agent': 'RimWebSort',
      Accept: 'application/vnd.github+json',
    },
  });
  if (!res.ok) {
    throw new Error(`GitHub tree request failed (HTTP ${res.status})`);
  }
  const data = (await res.json()) as GitHubTreeResponse;
  return {
    commitSha: typeof data.sha === 'string' ? data.sha : null,
    items: Array.isArray(data.tree) ? data.tree : [],
    truncated: Boolean(data.truncated),
  };
}

async function fetchRawText(
  owner: string,
  repo: string,
  ref: string,
  relPath: string,
  fetchFn: typeof fetch
): Promise<string> {
  const url = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}/${encodeGitHubPath(relPath)}`;
  const res = await fetchFn(url, { headers: { 'User-Agent': 'RimWebSort' } });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${relPath} (HTTP ${res.status})`);
  }
  return await res.text();
}

async function fetchRawBytes(
  owner: string,
  repo: string,
  ref: string,
  relPath: string,
  fetchFn: typeof fetch
): Promise<Buffer> {
  const url = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}/${encodeGitHubPath(relPath)}`;
  const res = await fetchFn(url, { headers: { 'User-Agent': 'RimWebSort' } });
  if (!res.ok) {
    throw new Error(`Failed to download ${relPath} (HTTP ${res.status})`);
  }
  return Buffer.from(await res.arrayBuffer());
}

interface DiscoveredFolder {
  folderName: string;
  treeSha: string;
  hasCompatJson: boolean;
  hasAboutXml: boolean;
  runtimeFiles: string[];
}

function discoverModFolders(items: GitHubTreeItem[]): DiscoveredFolder[] {
  const treeShaByFolder = new Map<string, string>();
  const filesByFolder = new Map<string, string[]>();

  for (const item of items) {
    if (!item || typeof item.path !== 'string') continue;
    if (item.type === 'tree' && !item.path.includes('/')) {
      treeShaByFolder.set(item.path, item.sha);
      continue;
    }
    if (item.type !== 'blob') continue;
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
    if (!FOLDER_RE.test(folderName)) continue;
    const lowerFiles = new Set(files.map((f) => f.toLowerCase()));
    const hasAboutXml = lowerFiles.has('about/about.xml');
    const hasCompatJson = lowerFiles.has('compat.json');
    if (!hasAboutXml) continue;
    if (!hasCompatJson && !/^mpcompat_/i.test(folderName)) continue;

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

function getCachePath(dataDir: string): string {
  return path.join(dataDir, 'mpcompat-cache.json');
}

function readCacheStore(dataDir: string): MpCompatCacheStoreV2 {
  const raw = readJsonSafe<unknown>(getCachePath(dataDir), null);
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

function writeRepoCache(dataDir: string, entry: MpCompatCacheFile): void {
  const store = readCacheStore(dataDir);
  store.repos[repoCacheKey(entry.repo, entry.branch)] = entry;
  writeJsonAtomic(getCachePath(dataDir), store);
}

export interface FetchCatalogOptions {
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
  opts: FetchCatalogOptions
): Promise<SingleRepoFetchResult> {
  const fetchFn = opts.fetchFn ?? fetch;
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
        opts.activeIds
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
    const { commitSha, items, truncated } = await fetchRepoTree(owner, repo, branch, fetchFn);
    const ref = commitSha || branch;
    const discovered = discoverModFolders(items);
    const prevByFolder = new Map<string, CachedRepoEntry>();
    if (cached) {
      for (const entry of cached.entries) {
        prevByFolder.set(entry.folderName, entry);
      }
    }

    const warnings: string[] = [];
    if (truncated) {
      warnings.push(`${slug}: GitHub returned a truncated file tree; some compatibility fixes may be missing.`);
    }

    const entries: CachedRepoEntry[] = [];
    for (const folder of discovered) {
      const prev = prevByFolder.get(folder.folderName);
      if (prev && folder.treeSha && prev.treeSha === folder.treeSha) {
        entries.push({ ...prev, runtimeFiles: folder.runtimeFiles });
        continue;
      }

      const aboutXml = await fetchRawText(owner, repo, ref, `${folder.folderName}/About/About.xml`, fetchFn);
      const about = parseAboutXml(aboutXml, folder.folderName);

      let compat: Record<string, unknown> = {};
      if (folder.hasCompatJson) {
        try {
          const compatText = await fetchRawText(owner, repo, ref, `${folder.folderName}/compat.json`, fetchFn);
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

      entries.push({
        folderName: folder.folderName,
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
      opts.activeIds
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
    const message = (err as Error).message || 'Failed to fetch MPCompat catalog from GitHub.';
    if (cached) {
      const fixes = enrichEntries(
        cached.entries,
        normalizedSource,
        opts.localModsPath,
        opts.catalogById,
        opts.activeIds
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

export async function fetchMpCompatCatalog(opts: FetchCatalogOptions): Promise<MpCompatCatalogResponse> {
  const localModsConfigured = Boolean(opts.localModsPath && opts.localModsPath.trim());
  let repoSources: MpCompatRepoSource[];
  if (opts.repos !== undefined) {
    repoSources = normalizeMpCompatRepos(opts.repos);
  } else {
    const { slug, branch } = resolveRepoAndBranch(opts.repoInput, opts.branch);
    repoSources = normalizeMpCompatRepos(undefined, slug, branch);
  }

  const cacheStore = readCacheStore(opts.dataDir);
  const enabledSources = repoSources.filter((r) => r.enabled);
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
    writeJsonAtomic(getCachePath(opts.dataDir), cacheStore);
  }

  const resultById = new Map<string, SingleRepoFetchResult>();
  enabledSources.forEach((src, i) => resultById.set(src.id, enabledResults[i]));

  const repoStatuses: MpCompatRepoStatus[] = repoSources.map((src) => {
    const res = resultById.get(src.id);
    if (res) return res.status;
    const cached = cacheStore.repos[repoCacheKey(src.repo, src.branch)];
    return {
      id: src.id,
      ...(src.label ? { label: src.label } : {}),
      repo: src.repo,
      branch: src.branch,
      enabled: false,
      commitSha: cached?.commitSha ?? null,
      fetchedAt: cached?.fetchedAt ?? '',
      fromCache: Boolean(cached),
      fixCount: cached?.entries.length ?? 0,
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

  const primaryStatus = repoStatuses.find((r) => r.enabled) ?? repoStatuses[0];
  const allEnabledFailed =
    enabledResults.length > 0 &&
    enabledResults.every((r) => Boolean(r.status.error) && r.fixes.length === 0);

  return {
    repo: primaryStatus?.repo ?? DEFAULT_MPCOMPAT_REPO,
    branch: primaryStatus?.branch ?? DEFAULT_MPCOMPAT_BRANCH,
    commitSha: primaryStatus?.commitSha ?? null,
    fetchedAt: primaryStatus?.fetchedAt || new Date().toISOString(),
    fromCache: enabledResults.length > 0 && enabledResults.every((r) => r.status.fromCache),
    localModsConfigured,
    repos: repoStatuses,
    fixes: mergedFixes,
    warnings,
    ...(allEnabledFailed ? { error: enabledResults[0].status.error } : {}),
  };
}

export interface InstallFixesOptions {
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
  const modsRoot = path.resolve(opts.localModsPath);
  ensureDir(modsRoot);

  const rawTargets: MpCompatInstallTarget[] =
    opts.items && opts.items.length > 0
      ? opts.items
      : (opts.folders ?? []).map((folderName) => ({
          folderName,
          repo: opts.repoInput,
          branch: opts.branch,
        }));

  const defaultRepo = opts.repoInput || DEFAULT_MPCOMPAT_REPO;
  const defaultBranch = opts.branch || DEFAULT_MPCOMPAT_BRANCH;

  const uniqueTargets: Array<{ folderName: string; owner: string; repo: string; slug: string; branch: string }> = [];
  const seenTargets = new Set<string>();
  const results: MpCompatInstallItemResult[] = [];

  for (const raw of rawTargets) {
    const folderName = (raw.folderName ?? '').trim();
    if (!folderName) continue;
    if (!FOLDER_RE.test(folderName) || folderName === '.' || folderName === '..') {
      results.push({ folderName, ok: false, action: 'failed', error: 'Invalid folder name.' });
      continue;
    }
    let resolved: ReturnType<typeof resolveRepoAndBranch>;
    try {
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
    throw new Error('No compatibility fix folders were requested.');
  }

  const cacheStore = readCacheStore(opts.dataDir);
  const stagingRoot = path.join(opts.dataDir, 'mpcompat-staging');
  const backupsRoot = path.join(opts.dataDir, 'mpcompat-backups');
  ensureDir(stagingRoot);
  ensureDir(backupsRoot);

  const ensureRepoCache = async (slug: string, branch: string): Promise<MpCompatCacheFile> => {
    const key = repoCacheKey(slug, branch);
    const existing = cacheStore.repos[key];
    if (existing) return existing;

    const refreshed = await fetchSingleRepo(
      { id: key, repo: slug, branch, enabled: true },
      undefined,
      {
        dataDir: opts.dataDir,
        localModsPath: opts.localModsPath,
        catalogById: {},
        activeIds: [],
        forceRefresh: true,
        fetchFn,
      }
    );
    if (refreshed.status.error || !refreshed.cacheEntry) {
      throw new Error(refreshed.status.error || `Failed to load catalog for ${slug}@${branch}.`);
    }
    cacheStore.repos[key] = refreshed.cacheEntry;
    writeRepoCache(opts.dataDir, refreshed.cacheEntry);
    return refreshed.cacheEntry;
  };

  for (const target of uniqueTargets) {
    const { folderName, owner, repo, slug, branch } = target;
    let cache: MpCompatCacheFile;
    try {
      cache = await ensureRepoCache(slug, branch);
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

    const entry = cache.entries.find((e) => e.folderName === folderName);
    if (!entry) {
      results.push({
        folderName,
        repo: slug,
        branch,
        ok: false,
        action: 'failed',
        error: `Fix folder not found in ${slug}@${branch} catalog.`,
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
        error: 'No installable runtime files found for this fix.',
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

    const existingStat = fs.lstatSync(targetDir, { throwIfNoEntry: false });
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

    const ref = cache.commitSha || branch;
    const stageDir = path.join(stagingRoot, `${folderName}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    let backupDir: string | null = null;
    let backupName: string | undefined;
    let movedOld = false;

    try {
      ensureDir(stageDir);

      for (const relPath of runtimeFiles) {
        const dest = path.resolve(stageDir, relPath);
        if (!isWithinRoot(dest, stageDir)) {
          throw new Error(`Refusing unsafe relative file path: ${relPath}`);
        }
        const bytes = await fetchRawBytes(owner, repo, ref, `${folderName}/${relPath}`, fetchFn);
        ensureDir(path.dirname(dest));
        fs.writeFileSync(dest, bytes);
      }

      const meta: InstalledMetaFile = {
        repo: slug,
        branch,
        folderName,
        treeSha: entry.treeSha,
        commitSha: cache.commitSha ?? null,
        installedAt: new Date().toISOString(),
      };
      writeJsonAtomic(path.join(stageDir, MPCOMPAT_META_FILE), meta);

      const aboutPath = path.join(stageDir, 'About', 'About.xml');
      const about = fs.existsSync(aboutPath)
        ? parseAboutXml(fs.readFileSync(aboutPath, 'utf8'), folderName)
        : null;
      const packageIdLower = (about?.packageId || entry.packageId).toLowerCase();

      if (existingStat) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        backupName = `${folderName}-${stamp}`;
        backupDir = path.join(backupsRoot, backupName);
        fs.cpSync(targetDir, backupDir, { recursive: true });
        fs.rmSync(targetDir, { recursive: true, force: true });
        movedOld = true;
      }

      fs.cpSync(stageDir, targetDir, { recursive: true });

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
      if (movedOld && backupDir && fs.existsSync(backupDir) && !fs.existsSync(targetDir)) {
        try {
          fs.cpSync(backupDir, targetDir, { recursive: true });
        } catch {
          // Leave backup intact in backupsRoot for manual recovery.
        }
      }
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
        fs.rmSync(stageDir, { recursive: true, force: true });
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
