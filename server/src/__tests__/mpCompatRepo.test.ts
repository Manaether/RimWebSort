import * as childProcess from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeMpCompatRepos, parseGitHubRepoSlug, type ModRecord } from '#shared';
import { DataStore } from '../config.js';
import { sha256 } from '../security/filesystem.js';
import {
  fetchMpCompatCatalog,
  installMpCompatFixes,
  isRuntimeModFile,
  MPCOMPAT_META_FILE,
} from '../services/mpCompatRepo.js';
import {
  readHostSettings,
  saveHostSettings,
} from '../services/colonyTogetherHostSettings.js';
import { registerMultiplayerRoutes } from '../routes/multiplayer.js';

vi.mock('node:child_process');

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeModRecord(partial: Partial<ModRecord> & { packageId: string; name: string }): ModRecord {
  const lower = partial.packageId.toLowerCase();
  return {
    modKey: partial.modKey ?? `ws:${partial.workshopId ?? lower}`,
    packageId: partial.packageId,
    packageIdLower: lower,
    name: partial.name,
    authors: partial.authors ?? ['Author'],
    description: partial.description ?? '',
    supportedVersions: partial.supportedVersions ?? ['1.7'],
    versionFolders: partial.versionFolders ?? ['1.7'],
    dependencies: partial.dependencies ?? [],
    loadBefore: partial.loadBefore ?? [],
    loadAfter: partial.loadAfter ?? [],
    forceLoadBefore: partial.forceLoadBefore ?? [],
    forceLoadAfter: partial.forceLoadAfter ?? [],
    incompatibleWith: partial.incompatibleWith ?? [],
    workshopId: partial.workshopId,
    source: partial.source ?? 'workshop',
    path: partial.path ?? '/fake/path',
    folderName: partial.folderName ?? lower,
    hasPreview: false,
    sizeBytes: 1024,
    mtimeMs: 0,
    contentFootprint: {
      hasAssemblies: true,
      assemblyCount: 1,
      assemblyNames: ['Test.dll'],
      hasPatches: false,
      hasDefs: false,
      hasLanguages: false,
    },
  };
}

function makeMockFetch(files: Record<string, string | Uint8Array>, treeSha = 'commit-1', folderShas: Record<string, string> = {}) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/commits/')) return Response.json({ sha: 'a'.repeat(40) });
    if (url.includes('/git/trees/')) {
      const folders = new Set(Object.keys(files).map((f) => f.split('/')[0]));
      const tree = [
        ...[...folders].map((folder) => ({
          path: folder,
          mode: '040000',
          type: 'tree' as const,
          sha: folderShas[folder] ?? `sha-${folder}`,
        })),
        ...Object.keys(files).map((rel) => ({
          path: rel,
          mode: '100644',
          type: 'blob' as const,
          sha: `blob-${rel}`,
        })),
      ];
      return new Response(JSON.stringify({ sha: treeSha, truncated: false, tree }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const rawMatch = url.match(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+\/(.+)$/);
    if (rawMatch) {
      const rel = rawMatch[1].split('/').map(decodeURIComponent).join('/');
      if (Object.hasOwn(files, rel)) {
        const content = files[rel];
        return new Response(
          typeof content === 'string' ? content : Buffer.from(content),
          { status: 200 }
        );
      }
      return new Response('Not Found', { status: 404 });
    }
    return new Response('Unexpected URL', { status: 500 });
  }) as unknown as typeof fetch;
}

const SAMPLE_ABOUT = `<?xml version="1.0" encoding="utf-8"?>
<ModMetaData>
  <name>[MPCompat] UI Rethemed - Quests</name>
  <packageId>mpcompat.lfs.quests</packageId>
  <modVersion>1.0.0</modVersion>
  <supportedVersions><li>1.7</li></supportedVersions>
  <description>Fixes quests UI.</description>
  <loadAfter>
    <li>brrainz.harmony</li>
    <li>Ludeon.RimWorld</li>
    <li>Rimworld.Multiplayer</li>
    <li>LazyFridayStudio.UIRethemed.Core</li>
    <li>LazyFridayStudio.UIRethemed.Quests</li>
  </loadAfter>
</ModMetaData>`;

const SAMPLE_COMPAT = JSON.stringify({
  mod: '[LFS] UI Rethemed - Quests',
  workshop: '3829391880',
  status: 'partial',
  covers: 'Filters quests per colony.',
  missing: 'Needs live 3-seat verification.',
  packageId: 'mpcompat.lfs.quests',
});

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('parseGitHubRepoSlug', () => {
  it('accepts owner/repo and github.com URLs', () => {
    expect(parseGitHubRepoSlug('Manaether/ColonyTogether-MPCompat')).toEqual({
      owner: 'Manaether',
      repo: 'ColonyTogether-MPCompat',
      slug: 'Manaether/ColonyTogether-MPCompat',
    });
    expect(parseGitHubRepoSlug('https://github.com/Manaether/ColonyTogether-MPCompat.git/')).toEqual({
      owner: 'Manaether',
      repo: 'ColonyTogether-MPCompat',
      slug: 'Manaether/ColonyTogether-MPCompat',
    });
  });

  it('rejects non-GitHub hosts, traversal segments, and malformed strings', () => {
    expect(parseGitHubRepoSlug('https://example.com/a/b')).toBeNull();
    expect(parseGitHubRepoSlug('../secret')).toBeNull();
    expect(parseGitHubRepoSlug('only-one-part')).toBeNull();
    expect(parseGitHubRepoSlug('a/b/c')).toBeNull();
    expect(parseGitHubRepoSlug('')).toBeNull();
  });
});

describe('isRuntimeModFile', () => {
  it('includes runtime mod files and excludes source/build artifacts', () => {
    expect(isRuntimeModFile('About/About.xml')).toBe(true);
    expect(isRuntimeModFile('Assemblies/MPCompat_LfsQuests.dll')).toBe(true);
    expect(isRuntimeModFile('LoadFolders.xml')).toBe(true);
    expect(isRuntimeModFile('compat.json')).toBe(true);
    expect(isRuntimeModFile('1.7/Assemblies/Mod.dll')).toBe(true);
    expect(isRuntimeModFile('Source/Startup.cs')).toBe(false);
    expect(isRuntimeModFile('Source/Mod.csproj')).toBe(false);
    expect(isRuntimeModFile('../escape.dll')).toBe(false);
    expect(isRuntimeModFile('About\\About.xml')).toBe(false);
  });
});

describe('fetchMpCompatCatalog', () => {
  it('rechecks builds on a cached catalog, including silent DLL replacements and prior patch releases', async () => {
    const dataDir = makeTempDir('rws-builds-');
    const localModsPath = makeTempDir('rws-local-');
    const catalogById: Record<string, ModRecord> = {};
    function install(packageId: string, version: string, bytes: string) {
      const location = path.join(localModsPath, packageId);
      fs.mkdirSync(path.join(location, 'About'), { recursive: true });
      fs.mkdirSync(path.join(location, 'Assemblies'), { recursive: true });
      fs.writeFileSync(path.join(location, 'About/About.xml'),
        `<ModMetaData><packageId>${packageId}</packageId><modVersion>${version}</modVersion></ModMetaData>`);
      fs.writeFileSync(path.join(location, 'Assemblies/Main.dll'), bytes);
      catalogById[packageId] = makeModRecord({ packageId, name: packageId, path: location });
    }
    const files = (bytes: string) => [{ path: 'Assemblies/Main.dll', sha256: sha256(bytes) }];
    const target = { packageId: 'target.mod', version: '2.0', files: files('release') };
    const ct = { packageId: 'rimworld.multiplayer', version: '0.63', files: files('framework') };
    const record = { patchVersion: '1.0.0', patchFiles: files('fix'), rimworld: '1.7.5041 rev1065',
      multiplayerApi: 11, colonyTogether: ct, targets: [target], offline: 'passed', live: 'pending' };
    const fetchFn = makeMockFetch({
      'MPCompat_LfsQuests/About/About.xml': SAMPLE_ABOUT,
      'MPCompat_LfsQuests/compat.json': JSON.stringify({ ...JSON.parse(SAMPLE_COMPAT), testedAgainst: record,
        compatibilityHistory: [
          { ...record, patchVersion: '0.9', patchFiles: files('old-fix'), live: 'failed' },
          { ...record, targets: [{ ...target, files: files('earlier') }], live: 'confirmed' },
        ] }),
    });
    const read = async (gameVersion = record.rimworld) => (await fetchMpCompatCatalog({
      catalogById, localModsPath, dataDir, activeIds: [], fetchFn, gameVersion,
    })).fixes[0].compatibility!;
    install(ct.packageId, ct.version, 'framework');
    expect(await read()).toMatchObject({ status: 'unknown', current: expect.arrayContaining([
      expect.objectContaining({ packageId: target.packageId, installed: false })]) });
    const requests = vi.mocked(fetchFn).mock.calls.length;
    install(target.packageId, target.version, 'release');
    expect(await read()).toMatchObject({ status: 'verified', checkedVersion: '1.0.0', baseline: { live: 'pending' } });
    expect((await read('1.7.5042')).status).toBe('untested_update');
    install(target.packageId, target.version, 'unannounced');
    expect((await read()).status).toBe('untested_update');
    install(ct.packageId, ct.version, 'changed');
    expect((await read()).status).toBe('multiplayer_changed');
    install(ct.packageId, ct.version, 'framework');
    install(target.packageId, target.version, 'earlier');
    expect(await read()).toMatchObject({ status: 'verified', baseline: { live: 'confirmed' } });
    install(target.packageId, target.version, 'release');
    install('mpcompat.lfs.quests', '0.8', 'unrecorded');
    expect((await read()).status).toBe('unknown');
    install('mpcompat.lfs.quests', '0.9', 'old-fix');
    expect(await read()).toMatchObject({ status: 'incompatible', installedVersion: '0.9', baseline: { live: 'failed' } });
    install('mpcompat.lfs.quests', '0.9', 'different');
    expect((await read()).status).toBe('unknown');
    expect(vi.mocked(fetchFn).mock.calls).toHaveLength(requests);
  });

  it('fetches repo tree, caches results, matches targets, and detects install statuses', async () => {
    const dataDir = makeTempDir('rws-mp-data-');
    const localModsPath = makeTempDir('rws-mp-mods-');
    const files = {
      'MPCompat_LfsQuests/About/About.xml': SAMPLE_ABOUT,
      'MPCompat_LfsQuests/compat.json': SAMPLE_COMPAT,
      'MPCompat_LfsQuests/LoadFolders.xml': '<loadFolders />',
      'MPCompat_LfsQuests/Assemblies/MPCompat_LfsQuests.dll': new Uint8Array([77, 90]),
      'MPCompat_LfsQuests/Source/Startup.cs': '// ignored source',
    };
    const mockFetch = makeMockFetch(files, 'abc1234', { MPCompat_LfsQuests: 'tree-v1' });

    const catalogById: Record<string, ModRecord> = {
      'lazyfridaystudio.uirethemed.quests': makeModRecord({
        packageId: 'LazyFridayStudio.UIRethemed.Quests',
        name: '[LFS] UI Rethemed - Quests',
        workshopId: '3829391880',
      }),
    };

    const first = await fetchMpCompatCatalog({
      dataDir,
      localModsPath,
      catalogById,
      activeIds: ['lazyfridaystudio.uirethemed.quests'],
      fetchFn: mockFetch,
    });

    expect(first.fromCache).toBe(false);
    expect(first.commitSha).toBe('a'.repeat(40));
    expect(first.fixes).toHaveLength(1);
    const fix = first.fixes[0];
    expect(fix.installStatus).toBe('not_installed');
    expect(fix.targetActive).toBe(true);
    expect(fix.targetPackageIds).toEqual(['lazyfridaystudio.uirethemed.quests']);
    expect(fix.repoFileCount).toBe(4);

    // Second call uses cache without hitting fetch.
    const cached = await fetchMpCompatCatalog({
      dataDir,
      localModsPath,
      catalogById,
      activeIds: ['lazyfridaystudio.uirethemed.quests'],
      fetchFn: mockFetch,
    });
    expect(cached.fromCache).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(4); // commit + tree + About.xml + compat.json

    // When GitHub fails on forced refresh, fall back to cache with warning.
    const failingFetch = vi.fn(async () => new Response('rate limit', { status: 403 })) as unknown as typeof fetch;
    const fallback = await fetchMpCompatCatalog({
      dataDir,
      localModsPath,
      catalogById,
      activeIds: ['lazyfridaystudio.uirethemed.quests'],
      forceRefresh: true,
      fetchFn: failingFetch,
    });
    expect(fallback.fromCache).toBe(true);
    expect(fallback.fixes).toHaveLength(1);
    expect(fallback.warnings[0]).toContain('cached catalog');
  });
});

describe('installMpCompatFixes', () => {
  it('installs runtime files only, writes metadata, updates with backup, and preserves folder on failure', async () => {
    const dataDir = makeTempDir('rws-mp-inst-data-');
    const localModsPath = makeTempDir('rws-mp-inst-mods-');
    const files = {
      'MPCompat_LfsQuests/About/About.xml': SAMPLE_ABOUT,
      'MPCompat_LfsQuests/compat.json': SAMPLE_COMPAT,
      'MPCompat_LfsQuests/Assemblies/MPCompat_LfsQuests.dll': new Uint8Array([1, 2, 3]),
      'MPCompat_LfsQuests/Source/Startup.cs': '// should never be written',
    };
    const mockFetchV1 = makeMockFetch(files, 'c1', { MPCompat_LfsQuests: 'tree-v1' });

    const installRes = await installMpCompatFixes({
      review: () => 'apply',
      folders: ['MPCompat_LfsQuests'],
      dataDir,
      localModsPath,
      fetchFn: mockFetchV1,
    });
    expect(installRes.ok).toBe(true);
    expect(installRes.results[0]).toMatchObject({
      folderName: 'MPCompat_LfsQuests',
      packageIdLower: 'mpcompat.lfs.quests',
      action: 'installed',
      ok: true,
    });
    expect(fs.existsSync(path.join(localModsPath, 'MPCompat_LfsQuests', 'Assemblies', 'MPCompat_LfsQuests.dll'))).toBe(true);
    expect(fs.existsSync(path.join(localModsPath, 'MPCompat_LfsQuests', 'Source'))).toBe(false);
    expect(fs.existsSync(path.join(localModsPath, 'MPCompat_LfsQuests', MPCOMPAT_META_FILE))).toBe(true);

    // Refresh catalog with a newer tree SHA -> update_available.
    const mockFetchV2 = makeMockFetch(
      { ...files, 'MPCompat_LfsQuests/Assemblies/MPCompat_LfsQuests.dll': new Uint8Array([4, 5, 6]) },
      'c2',
      { MPCompat_LfsQuests: 'tree-v2' }
    );
    const catalogV2 = await fetchMpCompatCatalog({
      dataDir,
      localModsPath,
      catalogById: {},
      activeIds: [],
      forceRefresh: true,
      fetchFn: mockFetchV2,
    });
    expect(catalogV2.fixes[0].installStatus).toBe('update_available');

    // Update overwrites and writes backup.
    const updateRes = await installMpCompatFixes({
      review: () => 'apply',
      folders: ['MPCompat_LfsQuests'],
      dataDir,
      localModsPath,
      fetchFn: mockFetchV2,
    });
    expect(updateRes.ok).toBe(true);
    expect(updateRes.results[0].action).toBe('updated');
    // Public repository downloads must not start a helper per file.
    for (const command of [childProcess.exec, childProcess.execFile, childProcess.spawn,
      childProcess.execSync, childProcess.execFileSync, childProcess.spawnSync]) {
      expect(command).not.toHaveBeenCalled();
    }
    expect(updateRes.results[0].backupName).toBeTruthy();
    expect(fs.existsSync(path.join(dataDir, 'mpcompat-backups', updateRes.results[0].backupName!))).toBe(true);
    expect(
      fs.readFileSync(path.join(localModsPath, 'MPCompat_LfsQuests', 'Assemblies', 'MPCompat_LfsQuests.dll'))
    ).toEqual(Buffer.from([4, 5, 6]));

    // Invalid folder traversal name is rejected cleanly.
    const badRes = await installMpCompatFixes({
      review: () => 'apply',
      folders: ['../evil'],
      dataDir,
      localModsPath,
      fetchFn: mockFetchV2,
    });
    expect(badRes.ok).toBe(false);
    expect(badRes.results[0].action).toBe('failed');

    // Download failure leaves the existing installed DLL intact.
    const brokenFetch = vi.fn(async () => new Response('boom', { status: 500 })) as unknown as typeof fetch;
    const failedUpdate = await installMpCompatFixes({
      review: () => 'apply',
      folders: ['MPCompat_LfsQuests'],
      dataDir,
      localModsPath,
      fetchFn: brokenFetch,
    });
    expect(failedUpdate.ok).toBe(false);
    expect(
      fs.readFileSync(path.join(localModsPath, 'MPCompat_LfsQuests', 'Assemblies', 'MPCompat_LfsQuests.dll'))
    ).toEqual(Buffer.from([4, 5, 6]));
  });
});

describe('normalizeMpCompatRepos', () => {
  it('migrates legacy repo/branch, falls back to default, validates and deduplicates arrays', () => {
    const def = normalizeMpCompatRepos(undefined);
    expect(def).toHaveLength(1);
    expect(def[0].repo).toBe('Manaether/ColonyTogether-MPCompat');

    const migrated = normalizeMpCompatRepos(undefined, 'https://github.com/Foo/Bar', 'dev');
    expect(migrated).toEqual([
      { id: 'foo/bar@dev', label: 'Foo', repo: 'Foo/Bar', branch: 'dev', enabled: true },
    ]);

    const deduped = normalizeMpCompatRepos([
      { id: 'a', label: 'Primary', repo: 'Owner/Repo', branch: 'main', enabled: true },
      { id: 'b', label: 'Dup', repo: 'owner/repo', branch: 'main', enabled: false },
      { id: 'c', label: 'Bad', repo: 'https://example.com/x/y', branch: 'main', enabled: true },
    ]);
    expect(deduped).toEqual([
      { id: 'a', label: 'Primary', repo: 'Owner/Repo', branch: 'main', enabled: true },
    ]);

    expect(normalizeMpCompatRepos([])).toEqual([]);
  });
});

describe('multi-repo fetch and install', () => {
  it('fetches multiple repos in parallel, deduplicates by priority, isolates failures, skips disabled, and installs targeted items', async () => {
    const dataDir = makeTempDir('rws-mp-multi-data-');
    const localModsPath = makeTempDir('rws-mp-multi-mods-');

    const secondAbout = SAMPLE_ABOUT
      .replace('[MPCompat] UI Rethemed - Quests', '[MPCompat] UI Rethemed - Quests (Community)');
    const uniqueAbout = `<?xml version="1.0" encoding="utf-8"?>
<ModMetaData>
  <name>[MPCompat] Extra Mod</name>
  <packageId>mpcompat.extra</packageId>
  <supportedVersions><li>1.7</li></supportedVersions>
  <loadAfter><li>some.extra</li></loadAfter>
</ModMetaData>`;

    const multiFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/repos/Broken/Repo/')) {
        return new Response('not found', { status: 404 });
      }
      if (url.includes('/commits/')) return Response.json({ sha: 'a'.repeat(40) });
      if (url.includes('/repos/Primary/Repo/git/trees/')) {
        return new Response(JSON.stringify({
          sha: 'c-primary',
          truncated: false,
          tree: [
            { path: 'MPCompat_LfsQuests', mode: '040000', type: 'tree', sha: 'p-tree-1' },
            { path: 'MPCompat_LfsQuests/About/About.xml', mode: '100644', type: 'blob', sha: 'b1' },
            { path: 'MPCompat_LfsQuests/Assemblies/Fix.dll', mode: '100644', type: 'blob', sha: 'b2' },
          ],
        }), { status: 200 });
      }
      if (url.includes('/repos/Community/Repo/git/trees/')) {
        return new Response(JSON.stringify({
          sha: 'c-community',
          truncated: false,
          tree: [
            { path: 'MPCompat_LfsQuests', mode: '040000', type: 'tree', sha: 'c-tree-1' },
            { path: 'MPCompat_LfsQuests/About/About.xml', mode: '100644', type: 'blob', sha: 'b3' },
            { path: 'MPCompat_Extra', mode: '040000', type: 'tree', sha: 'c-tree-2' },
            { path: 'MPCompat_Extra/About/About.xml', mode: '100644', type: 'blob', sha: 'b4' },
            { path: 'MPCompat_Extra/Assemblies/Extra.dll', mode: '100644', type: 'blob', sha: 'b5' },
          ],
        }), { status: 200 });
      }
      if (url.includes('/Primary/Repo/') && url.endsWith('MPCompat_LfsQuests/About/About.xml')) {
        return new Response(SAMPLE_ABOUT, { status: 200 });
      }
      if (url.includes('/Community/Repo/') && url.endsWith('MPCompat_LfsQuests/About/About.xml')) {
        return new Response(secondAbout, { status: 200 });
      }
      if (url.includes('/Community/Repo/') && url.endsWith('MPCompat_Extra/About/About.xml')) {
        return new Response(uniqueAbout, { status: 200 });
      }
      if (url.includes('/Community/Repo/') && url.endsWith('MPCompat_Extra/Assemblies/Extra.dll')) {
        return new Response(Buffer.from([9, 8, 7]), { status: 200 });
      }
      return new Response('unexpected: ' + url, { status: 404 });
    }) as unknown as typeof fetch;

    const catalog = await fetchMpCompatCatalog({
      repos: [
        { id: 'primary', label: 'Primary', repo: 'Primary/Repo', branch: 'main', enabled: true },
        { id: 'community', label: 'Community', repo: 'Community/Repo', branch: 'main', enabled: true },
        { id: 'broken', label: 'Broken', repo: 'Broken/Repo', branch: 'main', enabled: true },
        { id: 'disabled', label: 'Disabled', repo: 'Disabled/Repo', branch: 'main', enabled: false },
      ],
      dataDir,
      localModsPath,
      catalogById: {},
      activeIds: [],
      fetchFn: multiFetch,
    });

    expect(catalog.error).toBeUndefined();
    expect(catalog.repos).toHaveLength(4);
    expect(catalog.repos.find((r) => r.id === 'broken')?.error).toContain('404');
    expect(catalog.repos.find((r) => r.id === 'disabled')?.enabled).toBe(false);
    expect(catalog.fixes).toHaveLength(2);

    const quests = catalog.fixes.find((f) => f.packageIdLower === 'mpcompat.lfs.quests')!;
    expect(quests.sourceRepo).toBe('Primary/Repo');
    expect(quests.alternateSources).toHaveLength(1);
    expect(quests.alternateSources?.[0].repo).toBe('Community/Repo');

    const extra = catalog.fixes.find((f) => f.packageIdLower === 'mpcompat.extra')!;
    expect(extra.sourceRepo).toBe('Community/Repo');

    const installRes = await installMpCompatFixes({
      review: () => 'apply',
      items: [{ folderName: 'MPCompat_Extra', repo: 'Community/Repo', branch: 'main' }],
      dataDir,
      localModsPath,
      fetchFn: multiFetch,
    });
    expect(installRes.ok).toBe(true);
    expect(installRes.results[0]).toMatchObject({
      folderName: 'MPCompat_Extra',
      repo: 'Community/Repo',
      packageIdLower: 'mpcompat.extra',
      action: 'installed',
      ok: true,
    });
    expect(
      fs.readFileSync(path.join(localModsPath, 'MPCompat_Extra', 'Assemblies', 'Extra.dll'))
    ).toEqual(Buffer.from([9, 8, 7]));
  });
});

describe('local GitHub mods', () => {
  const source = { id: 'example/mods@main', repo: 'Example/Mods', branch: 'main', enabled: true };
  const about = '<ModMetaData><name>Example</name><packageId>sample.example</packageId>' +
    '<loadAfter><li>sample.other</li></loadAfter></ModMetaData>';

  function localOptions(files: Record<string, string>) {
    const root = makeTempDir('rws-local-source-');
    return {
      scope: 'local' as const, dataDir: path.join(root, 'data'), localModsPath: path.join(root, 'Mods'),
      catalogById: {}, activeIds: ['sample.example'], fetchFn: makeMockFetch(files),
    };
  }

  it('keeps new and cleared local settings empty and never contacts the default MP repository', async () => {
    const opts = localOptions({});
    const store = new DataStore(opts.dataDir);
    const settings = store.getSettings();
    expect(settings.localModRepos).toEqual([]);
    store.saveSettings({ ...settings, localModRepos: [source, source] });
    expect(store.getSettings().localModRepos).toEqual([source]);
    expect(store.getSettings().mpCompatRepos).toEqual(settings.mpCompatRepos);
    store.saveSettings({ ...settings, localModRepos: [] });
    expect(store.getSettings().localModRepos).toEqual([]);
    expect(await fetchMpCompatCatalog(opts)).toMatchObject({ repo: '', repos: [], fixes: [] });
    expect(await installMpCompatFixes({ ...opts, folders: ['Example'], review: () => 'preview' })).toMatchObject({ ok: false });
    expect(opts.fetchFn).not.toHaveBeenCalled();
  });

  it.each(['Example', '[Demo] Éditeurs'])('discovers %s independently of MPCompat without sharing the discovery cache', async folderName => {
    const opts = { ...localOptions({ [folderName + '/About/About.xml']: about }), repos: [source] };
    const local = await fetchMpCompatCatalog(opts);
    expect(local.fixes).toMatchObject([{ folderName, installedActive: true, targetPackageIds: [] }]);
    const mp = await fetchMpCompatCatalog({ ...opts, scope: 'multiplayer' });
    expect(mp.fixes).toEqual([]);
    expect(mp.fromCache).toBe(false);
    expect(await fetchMpCompatCatalog(opts)).toMatchObject({ fromCache: true, fixes: local.fixes });
  });

  it('previews and installs only runtime files of a single root mod, under its repository name', async () => {
    const opts = { ...localOptions({
      'About/About.xml': about, 'Source/Test.cs': 'internal class Test {}', 'Defs/Thing.xml': '<Defs/>',
    }), items: [{ ...source, folderName: 'Mods' }] };
    const review = vi.fn(() => 'preview' as const);
    expect((await installMpCompatFixes({ ...opts, review })).ok).toBe(true);
    expect(review).toHaveBeenCalledWith(expect.objectContaining({
      trust: 'unverified', files: [expect.objectContaining({ name: 'About/About.xml' }), expect.objectContaining({ name: 'Defs/Thing.xml' })],
    }));
    expect(fs.existsSync(path.join(opts.localModsPath, 'Mods'))).toBe(false);
    expect((await installMpCompatFixes({ ...opts, review: () => 'apply' })).ok).toBe(true);
    const installed = await fetchMpCompatCatalog({ ...opts, repos: [source] });
    expect(installed.fixes).toMatchObject([{ repoRoot: true, folderName: 'Mods', installStatus: 'installed' }]);
    expect(fs.readFileSync(path.join(opts.localModsPath, 'Mods', 'About', 'About.xml'), 'utf8')).toBe(about);
  });
});

describe('colonyTogetherHostSettings', () => {
  it('returns exists:false when missing, and merges + backs up when saving', () => {
    const root = makeTempDir('rws-host-');
    const configPath = path.join(root, 'Config', 'ModsConfig.xml');
    const backupsDir = path.join(root, 'backups');

    expect(readHostSettings(configPath).exists).toBe(false);
    expect(saveHostSettings({ configPath, backupsDir, patch: { OwnClocks: true } }).status).toBe(404);

    const ctDir = path.join(root, 'ColonyTogetherPrivate');
    fs.mkdirSync(ctDir, { recursive: true });
    const hostPath = path.join(ctDir, 'host-settings.json');
    fs.writeFileSync(hostPath, JSON.stringify({
      ServerName: 'Old',
      OwnClocks: false,
      PreparationPoints: { Total: 500 },
    }), 'utf8');

    const saved = saveHostSettings({
      configPath,
      backupsDir,
      patch: { ServerName: 'New Server', OwnClocks: true },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.backupFilename).toBeTruthy();
    expect(saved.body.settings).toEqual({
      ServerName: 'New Server',
      OwnClocks: true,
      PreparationPoints: { Total: 500 },
    });
    expect(fs.existsSync(path.join(backupsDir, saved.body.backupFilename!))).toBe(true);
  });
});

describe('multiplayer HTTP routes', () => {
  it('serves and updates host settings over Express', async () => {
    const root = makeTempDir('rws-mp-route-');
    const dataDir = path.join(root, 'data');
    const configPath = path.join(root, 'rw', 'Config', 'ModsConfig.xml');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, '<ModsConfigData />', 'utf8');

    const ctDir = path.join(root, 'rw', 'ColonyTogetherPrivate');
    fs.mkdirSync(ctDir, { recursive: true });
    fs.writeFileSync(path.join(ctDir, 'host-settings.json'), JSON.stringify({ ServerName: 'Test', MaxPlayers: 4 }), 'utf8');

    const store = new DataStore(dataDir);
    store.saveSettings({
      ...store.getSettings(),
      configPath,
      localModsPath: path.join(root, 'mods'),
    });

    const app = express();
    app.use(express.json());
    const router = express.Router();
    registerMultiplayerRoutes(router, {
      store,
      getState: () => ({
        mods: [],
        catalogById: {},
        modsByKey: {},
        brokenFolders: [],
        rimSortDbs: {} as never,
        gameVersion: { full: '1.7', majorMinor: '1.7' },
      }),
      rebuildCache: () => { throw new Error('unused'); },
      invalidateCache: () => {},
    });
    app.use('/api', router);

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const getRes = await fetch(`http://127.0.0.1:${port}/api/multiplayer/host-settings`);
      expect(getRes.status).toBe(200);
      const getBody = await getRes.json() as { settings: { ServerName: string } };
      expect(getBody.settings.ServerName).toBe('Test');

      const putRes = await fetch(`http://127.0.0.1:${port}/api/multiplayer/host-settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patch: { MaxPlayers: 8 } }),
      });
      expect(putRes.status).toBe(200);
      const putBody = await putRes.json() as { settings: { MaxPlayers: number; ServerName: string } };
      expect(putBody.settings).toEqual({ ServerName: 'Test', MaxPlayers: 8 });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
