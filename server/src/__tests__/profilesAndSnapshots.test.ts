import fs from 'node:fs';
import os from 'node:os';
import express from 'express';
import { once } from 'node:events';
import { registerProfileRoutes } from '../routes/profiles.js';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CORE_ID, type ProfileContents } from '#shared';
import { DataStore } from '../config.js';
import { readModsConfig, serializeModsConfigXml } from '../parsers/modsConfigParser.js';
import { createRouteContext } from '../services/catalog.js';
import { readModSettings } from '../services/configFiles.js';
import {
  applyContents, capture, getActiveProfileId, listProfiles, preview, readProfile, saveProfile,
} from '../services/profiles.js';
import {
  createSnapshot, listSnapshots, previewSnapshot, readSnapshot, saveRecovery, snapshotPath,
} from '../services/snapshots.js';

const disk = { version: '1.7', activeMods: [CORE_ID], knownExpansions: ['ludeon.rimworld.royalty'] };
const draft = {
  activeIds: [CORE_ID, 'demo.local', 'demo.missing'],
  groups: [{ id: 'local', name: 'Local', modIds: ['demo.local'], collapsed: true }],
};
const target: ProfileContents = {
  config: { version: '1.6', activeMods: [CORE_ID, 'demo.other'], knownExpansions: [] },
  tieBreaker: 'alphabetical',
  groups: [{ id: 'other', name: 'Other', modIds: ['demo.other'], collapsed: false }],
  rules: { rules: { 'demo.other': { loadAfter: [CORE_ID] } }, ignoredMods: [] },
  metadata: { 'demo.other': { tags: ['other'], favorite: true } },
  modSettings: { 'Mod_Shared.xml': '<new/>', 'Mod_Other.xml': '<other/>', 'Mod_Same.xml': '<same/>' },
};

let root: string;
let store: DataStore;
let config: string;
let configPath: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'rimwebsort-profiles-'));
  store = new DataStore(path.join(root, 'data'));
  config = path.join(root, 'Config');
  fs.mkdirSync(config);
  configPath = path.join(config, 'ModsConfig.xml');
  store.saveSettings({
    ...store.getSettings(), configPath, useRimSortDbs: false,
    rimWorldPath: path.join(root, 'game'), localModsPath: path.join(root, 'mods'),
    workshopPath: path.join(root, 'workshop'), rimSortDataPath: path.join(root, 'db'),
    savesPath: path.join(root, 'saves'), playerLogPath: path.join(root, 'Player.log'),
  });
  fs.writeFileSync(configPath, serializeModsConfigXml(disk));
  fs.writeFileSync(path.join(config, 'Mod_Shared.xml'), '<old/>');
  fs.writeFileSync(path.join(config, 'Mod_Local.xml'), '<local/>');
  fs.writeFileSync(path.join(config, 'Mod_Same.xml'), '<same/>');
  fs.writeFileSync(path.join(config, 'Prefs.xml'), '<preferences/>');
  store.saveModGroups({ default: draft.groups });
  store.saveUserRules({ rules: { 'demo.local': { loadBottom: true } }, ignoredMods: [] });
  store.saveModMeta({ 'demo.local': { tags: ['local'] } });
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it('round trips a portable profile, refuses stale switches and restores the outgoing profile via HTTP', async () => {
  const app = express();
  app.use(express.json());
  const router = express.Router();
  registerProfileRoutes(router, createRouteContext(store));
  app.use('/api', router);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  async function call(route: string, body?: unknown, expected = 200) {
    const response = await fetch('http://127.0.0.1:' + port + '/api/' + route, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await response.json();
    expect(response.status, data.error).toBe(expected);
    return data;
  }
  try {
    const first = await call('profiles', { ...draft, name: 'First' });
    const portable = await call('profiles/' + first.id + '/export');
    expect(portable.id).toBeUndefined();
    expect(JSON.stringify(portable)).not.toContain('ModsConfig.xml');
    for (const notes of ['D:\\Games\\Mods', '/custom/location/file', '\\\\server\\share']) {
      await call('profiles/import', { ...portable, metadata: { demo: { notes, tags: [] } } }, 400);
    }
    const second = await call('profiles/import', { ...portable, ...target, name: 'Second', id: first.id });
    expect(second.id).not.toBe(first.id);
    const prefix = 'profiles/' + second.id + '/';
    const initial = await call(prefix + 'preview', draft);
    fs.writeFileSync(path.join(config, 'Mod_Local.xml'), '<edited/>');
    await call(prefix + 'apply', { ...draft, token: initial.token }, 400);
    expect(await call('snapshots')).toEqual([]);
    const fresh = await call(prefix + 'preview', draft);
    await call(prefix + 'apply', { ...draft, token: fresh.token });
    expect(getActiveProfileId(store)).toBe(second.id);
    const [backup] = await call('snapshots');
    expect(backup.recovery).toBe(true);
    const recovery = 'snapshots/' + backup.id + '/';
    const current = { activeIds: target.config.activeMods, groups: target.groups };
    const review = await call(recovery + 'preview', current);
    await call(recovery + 'apply', { ...current, token: review.token });
    expect(getActiveProfileId(store)).toBe('default');
    expect(readModSettings(configPath)['Mod_Local.xml']).toBe('<edited/>');
    expect(store.getModGroups()[second.id]).toEqual(target.groups);
    expect(readModsConfig(configPath).activeMods).toEqual(draft.activeIds);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}, 20_000);

describe('playthrough profiles', () => {
  it('saves the unsaved draft, updates only the selected copy and leaves the current configuration alone', () => {
    const before = capture(store, draft, disk.version);
    expect(before.config).toEqual({ ...disk, activeMods: draft.activeIds });
    expect(before.modSettings).toEqual({
      'Mod_Shared.xml': '<old/>', 'Mod_Local.xml': '<local/>', 'Mod_Same.xml': '<same/>',
    });
    const first = saveProfile(store, 'Colony', before);
    const second = saveProfile(store, 'Copy', before);
    expect(saveProfile(store, 'Updated', target, second.id)).toMatchObject({
      id: second.id, current: false, modCount: 2, settingsCount: 3,
    });
    expect(listProfiles(store)).toHaveLength(2);
    expect(readProfile(store, first.id)).toMatchObject(before);
    expect(readProfile(store, second.id)).toMatchObject(target);
    expect(getActiveProfileId(store)).toBe('default');
    expect(readModsConfig(configPath)).toEqual(disk);
    expect(capture(store, draft, disk.version)).toEqual(before);
  });

  it('previews only changed settings and invalidates the token after a draft, target or disk edit', () => {
    const before = capture(store, draft, disk.version);
    const plan = preview(store, before, target);
    expect(plan).toMatchObject({
      activeMods: target.config.activeMods, rulesCount: 1, metadataCount: 1, groupCount: 1,
      writeFiles: ['Mod_Shared.xml', 'Mod_Other.xml'], removeFiles: ['Mod_Local.xml'],
    });
    expect(preview(store, before, target).token).toBe(plan.token);
    expect(preview(store, { ...before, groups: [] }, target).token).not.toBe(plan.token);
    expect(preview(store, before, { ...target, metadata: {} }).token).not.toBe(plan.token);
    fs.writeFileSync(configPath, serializeModsConfigXml({ ...disk, activeMods: draft.activeIds }));
    expect(preview(store, before, target).token).not.toBe(plan.token);
  });

  it('applies a profile and restores the previous draft and preferences from its recovery snapshot', () => {
    const before = capture(store, draft, disk.version);
    const profile = saveProfile(store, 'Other', target);
    const recovery = saveRecovery(store, before, createRouteContext(store).getState());
    expect(recovery).toMatchObject({ recovery: true, copied: 0, modCount: 3 });
    applyContents(store, readProfile(store, profile.id), profile.id);
    expect(listProfiles(store)[0].current).toBe(true);
    expect(readModsConfig(configPath)).toEqual({ ...disk, activeMods: target.config.activeMods });
    expect(readModSettings(configPath)).toEqual(target.modSettings);
    expect(store.getModGroups()).toEqual({ default: draft.groups, [profile.id]: target.groups });
    expect(store.getUserRules()).toEqual(target.rules);
    expect(store.getModMeta()).toEqual(target.metadata);
    expect(store.getSettings().tieBreaker).toBe(target.tieBreaker);
    const backups = path.join(store.dataDir, 'backups');
    expect(readModsConfig(path.join(backups, fs.readdirSync(backups)[0]))).toEqual(disk);

    applyContents(store, readSnapshot(store, recovery.id).contents, 'default');
    expect(readModsConfig(configPath)).toEqual(before.config);
    expect(getActiveProfileId(store)).toBe('default');
    expect(store.getModGroups().default).toEqual(draft.groups);
    expect(capture(store, draft, disk.version)).toEqual(before);
    expect(fs.readFileSync(path.join(config, 'Prefs.xml'), 'utf8')).toBe('<preferences/>');
  });

  it('rolls back files, editor state and active profile if writing the game backup fails', () => {
    const before = capture(store, draft, disk.version);
    const profile = saveProfile(store, 'Other', target);
    // Block the last persistence step after the profile and settings files have been switched.
    const backups = path.join(store.dataDir, 'backups');
    fs.rmdirSync(backups);
    fs.writeFileSync(backups, 'blocked');
    expect(() => applyContents(store, target, profile.id)).toThrow();
    expect(getActiveProfileId(store)).toBe('default');
    expect(store.getModGroups()).toEqual({ default: draft.groups });
    expect(capture(store, draft, disk.version)).toEqual(before);
    expect(readModsConfig(configPath)).toEqual(disk);
    expect(fs.readdirSync(config).filter(name => name.startsWith('.rimwebsort-'))).toEqual([]);
  });

  it.each<Record<string, string>>([
    { 'Prefs.xml': '<not-a-mod/>' },
    { 'Mod_Dupe.xml': '<one/>', 'mod_dupe.xml': '<two/>' },
    { 'Mod_Broken.xml': '<mismatched></tag>' },
    { 'Mod_Invalid.xml': '<!DOCTYPE xml><doc/>' },
  ])('rejects invalid mod settings before saving or applying them (%#)', modSettings => {
    const before = capture(store, draft, disk.version);
    const invalid = { ...target, modSettings };
    expect(() => saveProfile(store, 'Invalid', invalid)).toThrow(/filename|XML/);
    expect(() => applyContents(store, invalid, 'default')).toThrow(/filename|XML/);
    expect(listProfiles(store)).toEqual([]);
    expect(capture(store, draft, disk.version)).toEqual(before);
    expect(fs.readFileSync(path.join(config, 'Prefs.xml'), 'utf8')).toBe('<preferences/>');
  });
});

function installMod(folder: string, id: string) {
  const file = path.join(folder, 'About', 'About.xml');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '<ModMetaData><name>Test</name><packageId>' + id + '</packageId></ModMetaData>');
  return file;
}

describe('snapshots', () => {
  it('archives only installed nonofficial files and reports changed and missing records without overwriting them', async () => {
    const settings = store.getSettings();
    installMod(path.join(settings.rimWorldPath, 'Data', 'Core'), CORE_ID);
    const file = installMod(path.join(settings.localModsPath, 'Local'), 'demo.local');
    const original = fs.readFileSync(file);
    const context = createRouteContext(store);
    const contents = capture(store, draft, disk.version);
    const summary = await createSnapshot(store, 'First', contents, context.getState(), true);
    expect(summary).toMatchObject({ copied: 1, bytes: original.length, modCount: 3, recovery: false });
    expect(listSnapshots(store)).toEqual([summary]);
    const saved = readSnapshot(store, summary.id);
    expect(saved.contents).toEqual(contents);
    expect(saved.mods.map(mod => mod.id)).toEqual(draft.activeIds);
    expect(saved.mods[1].archive).toBeDefined();
    const archived = path.join(snapshotPath(store, summary.id), 'mods', saved.mods[1].archive!, 'About', 'About.xml');
    fs.appendFileSync(file, '\n<!-- updated -->');
    const plan = previewSnapshot(store, target, saved, context.rebuildCache());
    expect(plan.mods.map(mod => mod.status)).toEqual(['match', 'changed', 'missing']);
    expect(fs.readFileSync(archived)).toEqual(original);
    expect(fs.readFileSync(file, 'utf8')).toContain('updated');
  });

  it('cleans up a partially copied snapshot without removing previous snapshots', async () => {
    const settings = store.getSettings();
    installMod(path.join(settings.localModsPath, 'Local'), 'demo.local');
    const second = path.join(settings.localModsPath, 'Second');
    installMod(second, 'demo.missing');
    const state = createRouteContext(store).getState();
    const contents = capture(store, draft, disk.version);
    const original = await createSnapshot(store, 'Metadata only', contents, state, false);
    expect(original).toMatchObject({ bytes: 0, copied: 0 });
    fs.renameSync(second, path.join(root, 'moved'));
    await expect(createSnapshot(store, 'Interrupted', contents, state, true))
      .rejects.toMatchObject({ code: 'ENOENT' });
    expect(listSnapshots(store)).toEqual([original]);
    expect(fs.readdirSync(path.dirname(snapshotPath(store, original.id)))).toEqual([original.id]);
  });
});
