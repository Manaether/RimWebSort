import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CORE_ID, SYNC_LIST_FORMAT, type AppSettings, type SyncListManifest } from '#shared';
import { DataStore } from '../config.js';
import { history } from '../security/history.js';
import { createRouteContext } from '../services/catalog.js';
import { runSteamUgcAction } from '../engine/steamworks.js';
import { SyncLists } from '../services/syncedLists.js';
import { syncGitMods } from '../services/syncGitMods.js';
import { parseList } from '../services/syncManifest.js';

vi.mock('../engine/steamworks.js', () => ({ runSteamUgcAction: vi.fn() }));

let root: string, store: DataStore, settings: AppSettings, sync: SyncLists;
let manifest: SyncListManifest, requests: string[], steam: string[];
const location = { repo: 'team/lists', branch: 'main', path: 'sets/Colony.json' };
const sha = 'a'.repeat(40);
const git = { repo: 'team/mods', branch: 'release', commit: 'b'.repeat(40) };
const xml = (id: string) => '<ModMetaData><name>Test</name><packageId>' + id + '</packageId><modVersion>2</modVersion></ModMetaData>';
function mod(dir: string, id: string) {
  fs.mkdirSync(path.join(dir, 'About'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'About', 'About.xml'), xml(id));
}
let files: Record<string, string>;
const network: typeof fetch = async input => {
  const url = String(input);
  requests.push(url);
  if (url === 'https://api.github.com/repos/team/lists/commits/main') return Response.json({ sha });
  if (url === 'https://raw.githubusercontent.com/team/lists/' + sha + '/sets/Colony.json') return Response.json(manifest);
  if (url === 'https://api.github.com/repos/team/mods/git/trees/' + git.commit + '?recursive=1')
    return Response.json({ tree: Object.entries(files).map(([name, body]) => ({
      type: 'blob', path: name, mode: '100644',
      sha: createHash('sha1').update('blob ' + Buffer.byteLength(body) + '\0' + body).digest('hex'),
    })) });
  const base = 'https://raw.githubusercontent.com/team/mods/' + git.commit + '/';
  if (url.startsWith(base) && Object.hasOwn(files, url.slice(base.length))) return new Response(files[url.slice(base.length)]);
  throw new Error('Unexpected request ' + url);
};
beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'rws-sync-'));
  settings = {
    rimWorldPath: path.join(root, 'Game'), localModsPath: path.join(root, 'Game/Mods'),
    workshopPath: path.join(root, 'Workshop'), configPath: path.join(root, 'ModsConfig.xml'),
    savesPath: '', playerLogPath: '', rimSortDataPath: '', useRimSortDbs: false,
    launchMode: 'steam', launchArgs: '', tieBreaker: 'preserveOrder',
    mpCompatRepos: [], localModRepos: [{ id: 'keep', repo: 'my/other', branch: 'main', enabled: true }],
  };
  mod(path.join(settings.rimWorldPath, 'Data/Core'), CORE_ID);
  mod(path.join(settings.localModsPath, 'Extra'), 'extra');
  fs.mkdirSync(settings.workshopPath);
  fs.writeFileSync(settings.configPath, 'saved config sentinel');
  store = new DataStore(path.join(root, 'data'));
  store.saveSettings(settings);
  requests = []; steam = [];
  files = { 'Tools/About/About.xml': xml('tools'), 'MPCompat_Gear/About/About.xml': xml('mpcompat.gear') };
  manifest = { format: SYNC_LIST_FORMAT, name: 'Colony', gameVersion: '1.7', mods: [
    { source: 'official', name: 'Core', packageId: CORE_ID },
    { source: 'workshop', name: 'Gear', packageId: 'gear', workshopId: '123', version: '1' },
    { source: 'local', ...git, folderName: 'Tools', packageId: 'tools', name: 'Tools' },
    { source: 'multiplayer', ...git, folderName: 'MPCompat_Gear', packageId: 'mpcompat.gear', name: 'Gear fix' },
  ] };
  let subscribed = false;
  vi.mocked(runSteamUgcAction).mockImplementation(async ({ action, workshopIds }) => {
    steam.push(action);
    expect(workshopIds).toEqual(['123']);
    if (action === 'subscribe') {
      subscribed = true;
      mod(path.join(settings.workshopPath, '123'), 'gear');
      return { action, ok: true, results: [{ workshopId: '123', ok: true, failed: false, timedOut: false }] };
    }
    if (action !== 'item-state') throw new Error('Unexpected Steam action ' + action);
    return { action, ok: true, items: [{ workshopId: '123', subscribed, installed: subscribed, state: 0,
      downloading: false, needsUpdate: false, bytesDownloaded: null, bytesTotal: null }] };
  });
  sync = new SyncLists(createRouteContext(store), network);
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { force: true, recursive: true });
});

async function finished(id: string) {
  await vi.waitFor(() => expect(sync.job(id).state).not.toBe('running'), { timeout: 5000, interval: 10 });
  return sync.job(id);
}

describe('versioned mod lists', () => {
  it('previews, syncs both repository scopes, flags updated Steam content and returns only a draft', async () => {
    const sub = sync.save(location);
    expect(new SyncLists(createRouteContext(store), network).list()).toEqual([sub]);
    const preview = await finished(sync.preview(sub.id).id);
    expect(preview.state, preview.error).toBe('ready');
    expect(preview.review).toMatchObject({ commit: sha, subscribe: ['123'] });
    expect(preview.review?.installs).toHaveLength(2);
    expect(steam).toEqual(['item-state']);
    expect(fs.readdirSync(settings.localModsPath)).toEqual(['Extra']);
    expect(store.getSettings().mpCompatRepos).toEqual([]);
    const run = sync.apply(preview.id);
    expect(() => sync.apply(preview.id)).toThrow();
    const final = await finished(run.id);
    expect(final.state, final.error).toBe('complete');
    expect(final.result?.activeIds).toEqual([CORE_ID, 'gear', 'tools', 'mpcompat.gear']);
    expect(final.result?.warnings.join(' ')).toMatch(/Gear.*1.*2/);
    expect(steam).toContain('subscribe');
    expect(fs.readFileSync(settings.configPath, 'utf8')).toBe('saved config sentinel');
    expect(fs.existsSync(path.join(settings.localModsPath, 'Extra', 'About/About.xml'))).toBe(true);
    expect(store.getSettings().localModRepos?.map(s => s.repo)).toEqual(['my/other', 'team/mods']);
    expect(store.getSettings().mpCompatRepos?.map(s => s.repo)).toEqual(['team/mods']);
    expect(sync.list()[0].lastCommit).toBe(sha);
    const exported = sync.exportList('Colony', final.result!.activeIds);
    expect(exported.mods[2]).toMatchObject({ ...git, source: 'local' });
    expect(exported.mods[3]).toMatchObject({ ...git, source: 'multiplayer' });
    expect(JSON.stringify(exported)).not.toContain('rws-sync-');
    const again = await finished(sync.preview(sub.id).id);
    expect(again.review?.installs).toEqual([]);
    expect(again.review?.subscribe).toEqual([]);
    sync.forget(sub.id);
    expect(sync.list()).toEqual([]);
    expect(fs.readdirSync(settings.localModsPath)).toHaveLength(3);
    expect(steam.filter(x => x !== 'item-state')).toEqual(['subscribe']);
  });

  async function installedList() {
    files['Tools/Assemblies/Tools.dll'] = 'original';
    const sub = sync.save(location);
    const ready = await finished(sync.preview(sub.id).id);
    expect((await finished(sync.apply(ready.id).id)).state).toBe('complete');
    sync = new SyncLists(createRouteContext(store), network);
    requests = [];
    return sub;
  }

  it('checks both scopes against one pinned tree, then reuses the tree and rechecks local bytes', async () => {
    const sub = await installedList();
    const again = await finished(sync.preview(sub.id).id);
    expect(again.review?.installs).toEqual([]);
    expect(requests.filter(r => r.includes('team/mods/'))).toEqual([
      'https://api.github.com/repos/team/mods/git/trees/' + git.commit + '?recursive=1',
    ]);
    requests = [];
    const warm = await finished(sync.preview(sub.id).id);
    expect(warm.review?.installs).toEqual([]);
    expect(requests.filter(r => r.includes('team/mods/'))).toEqual([]);
    fs.writeFileSync(path.join(settings.localModsPath, 'Tools/Assemblies/Tools.dll'), 'modified');
    const failed = await finished(sync.apply(warm.id).id);
    expect(failed.error).toContain('Could not verify Tools');
    expect(failed.result).toBeUndefined();
    const changed = await finished(sync.preview(sub.id).id);
    expect(changed.review?.installs.map(r => r.folderName)).toEqual(['Tools']);
    expect(requests.filter(r => r.includes('team/mods/'))).toEqual([
      'https://raw.githubusercontent.com/team/mods/' + git.commit + '/Tools/Assemblies/Tools.dll',
    ]);
    expect((await finished(sync.apply(changed.id).id)).state).toBe('complete');
    expect(fs.readFileSync(path.join(settings.localModsPath, 'Tools/Assemblies/Tools.dll'), 'utf8')).toBe('original');
  });

  it('allows the event loop to deliver cancellation during a fully cached local review', async () => {
    await installedList();
    const mods = manifest.mods.filter(m => m.source === 'local' || m.source === 'multiplayer');
    const controller = new AbortController();
    const mode = { trees: new Map() };
    await syncGitMods(mods, settings, store.dataDir, network, () => {}, controller.signal, mode);
    requests = [];
    const run = syncGitMods(mods, settings, store.dataDir, network, (_phase, done) => {
      if (done === 0) setImmediate(() => controller.abort());
    }, controller.signal, mode);
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(requests).toEqual([]);
  });

  it('still reviews missing files and stale receipts, and enforces blocks on cached commits', async () => {
    const sub = await installedList();
    fs.unlinkSync(path.join(settings.localModsPath, 'Tools/Assemblies/Tools.dll'));
    const receipt = path.join(settings.localModsPath, 'MPCompat_Gear/.rimwebsort-mpcompat.json');
    fs.writeFileSync(receipt, JSON.stringify({ ...JSON.parse(fs.readFileSync(receipt, 'utf8')), commitSha: sha }));
    const changed = await finished(sync.preview(sub.id).id);
    expect(changed.review?.installs.map(r => r.folderName)).toEqual(['Tools', 'MPCompat_Gear']);
    expect(requests.filter(r => r.includes('raw.githubusercontent.com/team/mods/'))).toHaveLength(2);
    history(store.dataDir).save({ events: [], retention: 30, sources: { 'team/mods': 'blocked' } });
    expect((await finished(sync.preview(sub.id).id)).error).toMatch(/blocked/i);
  });

  it('pins list files, rejects changed reviewed bytes and never returns a partial draft', async () => {
    const sub = sync.save({ ...location, pin: sha });
    const preview = await finished(sync.preview(sub.id).id);
    expect(preview.state, preview.error).toBe('ready');
    expect(requests.some(r => r.includes('commits/'))).toBe(false);
    files['Tools/About/About.xml'] += ' ';
    const failed = await finished(sync.apply(preview.id).id);
    expect(failed.state).toBe('failed');
    expect(failed.result).toBeUndefined();
    expect(sync.list()[0].lastCommit).toBeUndefined();
    expect(store.getSettings().mpCompatRepos).toEqual([]);
  });

  it('rejects unsafe locations and malformed, duplicate or unpinned manifests before taking action', async () => {
    for (const bad of [{ path: '../escape.json' }, { repo: 'https://other.invalid/repo/path' }, { pin: 'short' }, { branch: '..' }])
      expect(() => sync.save({ ...location, ...bad })).toThrow();
    expect(() => parseList({ ...manifest, mods: [...manifest.mods, manifest.mods[0]] })).toThrow();
    expect(() => parseList({ ...manifest, mods: [manifest.mods[1]] })).toThrow();
    Object.assign(manifest.mods[2], { commit: 'main' });
    const sub = sync.save(location);
    const failed = await finished(sync.preview(sub.id).id);
    expect(failed.state).toBe('failed');
    expect(steam).toEqual([]);
  });

  it('cancels a review without installing or applying anything', async () => {
    const sub = sync.save(location);
    const job = sync.preview(sub.id);
    sync.cancel(job.id);
    expect((await finished(job.id)).state).toBe('cancelled');
    expect(() => sync.apply(job.id)).toThrow();
    expect(steam).toEqual([]);
  });

  it('interrupts a pending GitHub file download when a review is cancelled', async () => {
    let download: AbortSignal | undefined;
    sync = new SyncLists(createRouteContext(store), (url, options) => {
      if (!String(url).endsWith('Tools/About/About.xml')) return network(url, options);
      download = options?.signal ?? undefined;
      return new Promise((_resolve, reject) => {
        download?.addEventListener('abort', () => reject(new Error('Cancelled')));
      });
    });
    const job = sync.preview(sync.save(location).id);
    await vi.waitFor(() => expect(download).toBeDefined());
    sync.cancel(job.id);
    expect(download?.aborted).toBe(true);
    expect((await finished(job.id)).state).toBe('cancelled');
    expect(steam).toEqual(['item-state']);
  });

  it('requires review again after a source edit and follows the branch after clearing a pin', async () => {
    const sub = sync.save({ ...location, pin: sha });
    const ready = await finished(sync.preview(sub.id).id);
    sync.save({ ...location, id: sub.id });
    expect(sync.list()[0].pin).toBeUndefined();
    expect((await finished(sync.apply(ready.id).id)).state).toBe('failed');
    expect(steam).toEqual(['item-state']);
    await finished(sync.preview(sub.id).id);
    expect(requests.some(r => r.includes('commits/main'))).toBe(true);
  });

  it('reviews a replacement if extra runtime files have appeared next to a matching receipt', async () => {
    const sub = sync.save(location);
    const ready = await finished(sync.preview(sub.id).id);
    expect((await finished(sync.apply(ready.id).id)).state).toBe('complete');
    const extra = path.join(settings.localModsPath, 'Tools/Assemblies/Old.dll');
    fs.mkdirSync(path.dirname(extra));
    fs.writeFileSync(extra, 'old');
    const again = await finished(sync.preview(sub.id).id);
    expect(again.review?.installs.map(f => f.folderName)).toEqual(['Tools']);
    expect(fs.readFileSync(extra, 'utf8')).toBe('old');
  });

  it('rejects a list missing a declared dependency and keeps the previous saved configuration', async () => {
    files['Tools/About/About.xml'] = xml('tools').replace('</ModMetaData>',
      '<modDependencies><li><packageId>required.extra</packageId></li></modDependencies></ModMetaData>');
    const ready = await finished(sync.preview(sync.save(location).id).id);
    const final = await finished(sync.apply(ready.id).id);
    expect(final.error).toContain('required.extra');
    expect(final.result).toBeUndefined();
    expect(fs.readFileSync(settings.configPath, 'utf8')).toBe('saved config sentinel');
    expect(() => sync.exportList('Incomplete', manifest.mods.map(m => m.packageId))).toThrow('required.extra');
  });
});
