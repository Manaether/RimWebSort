import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CORE_ID, PORTABLE_PACK_FORMAT, type AppSettings, type PackExportRequest, type PortableModPack } from '#shared';
import { DataStore } from '../config.js';
import { createRouteContext } from '../services/catalog.js';
import { exportPack } from '../services/packExport.js';
import { createApiRouter } from '../routes/api.js';
import { readProfile, listProfiles, getActiveProfileId } from '../services/profiles.js';
import { parsePack } from '../services/portablePacks.js';
import { readModSettings } from '../services/configFiles.js';

let root: string;
let store: DataStore;
let settings: AppSettings;
const input: PackExportRequest = {
  name: 'Colony', description: 'Shared', modIds: ['Example.B', ' example.A ', 'example.b', 'missing'],
  settingsFiles: [],
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-pack-'));
  store = new DataStore(path.join(root, 'data'));
  settings = {
    rimWorldPath: root, localModsPath: path.join(root, 'Mods'), workshopPath: path.join(root, 'Workshop'),
    configPath: path.join(root, 'Config', 'ModsConfig.xml'), useRimSortDbs: false,
    rimSortDataPath: '', savesPath: '', playerLogPath: '', launchMode: 'steam', launchArgs: '', tieBreaker: 'preserveOrder',
  };
  vi.spyOn(store, 'getSettings').mockReturnValue(settings);
  fs.writeFileSync(path.join(root, 'Version.txt'), '1.6.1');
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

function install(folder: string, xml: string) {
  const about = path.join(folder, 'About');
  fs.mkdirSync(about, { recursive: true });
  fs.writeFileSync(path.join(about, 'About.xml'), '<ModMetaData>' + xml + '</ModMetaData>');
}

describe('portable modpack export', () => {
  it('previews a different library and stages only selected files and member rules in a new profile', async () => {
    install(path.join(settings.localModsPath, 'PrivateFolder'), '<packageId>sample.fork</packageId><name>Fork</name>');
    const config = path.dirname(settings.configPath);
    fs.mkdirSync(config);
    fs.writeFileSync(path.join(config, 'Mod_Option.xml'), '<sent/>');
    fs.writeFileSync(path.join(config, 'Mod_Omit.xml'), '<omit/>');
    fs.writeFileSync(path.join(config, 'Prefs.xml'), '<unrelated/>');
    store.saveUserRules({ rules: { 'sample.fork': { loadAfter: [CORE_ID], comment: 'personal' } }, ignoredMods: [] });
    const recipient = new DataStore(path.join(root, 'recipient'));
    const otherConfig = path.join(root, 'other');
    fs.mkdirSync(otherConfig);
    const otherSettings = { ...settings, configPath: path.join(otherConfig, 'ModsConfig.xml'),
      localModsPath: path.join(root, 'OtherMods') };
    vi.spyOn(recipient, 'getSettings').mockReturnValue(otherSettings);
    fs.writeFileSync(path.join(otherConfig, 'Mod_option.xml'), '<local/>');
    fs.writeFileSync(path.join(otherConfig, 'Mod_Unrelated.xml'), '<untouched/>');
    const original = readModSettings(otherSettings.configPath);
    recipient.saveModMeta({ 'sample.fork': { tags: ['local'] } });
    const rules = { rules: { 'sample.fork': { loadBottom: true, comment: 'keep' }, other: { loadTop: true } }, ignoredMods: [] };
    recipient.saveUserRules(rules);

    const app = express();
    app.use(express.json());
    app.use('/sender', createApiRouter(store));
    app.use('/recipient', createApiRouter(recipient));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as { port: number };
    async function call(side: 'sender' | 'recipient', action: string, body?: unknown, expected = 200) {
      const response = await fetch('http://127.0.0.1:' + port + '/' + side + '/mod-packs/' + action, body ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      } : {});
      const result = await response.json();
      expect(response.status, result.error).toBe(expected);
      return result;
    }
    try {
      const settingsFiles = await call('sender', 'settings');
      expect(settingsFiles).toEqual(['Mod_Omit.xml', 'Mod_Option.xml']);
      const modIds = [CORE_ID, 'sample.fork'];
      const pack = await call('sender', 'export', { ...input, modIds, settingsFiles });
      expect(JSON.stringify(pack)).not.toContain('personal');
      expect(pack.mods[1].source).toBe('local');
      expect(await call('recipient', 'preview', pack)).toEqual(pack);
      expect(listProfiles(recipient)).toEqual([]);
      const request = { pack, groups: [], settingsFiles: ['Mod_Option.xml'] };
      await call('recipient', 'profile', { ...request, settingsFiles: ['Mod_Unknown.xml'] }, 400);
      await call('recipient', 'profile', { ...request, pack: { ...pack, mods: pack.mods.slice(1) } }, 400);
      await call('recipient', 'profile', { ...request, pack: { ...pack, rules: { other: { loadTop: true } } } }, 400);
      expect(listProfiles(recipient)).toEqual([]);
      const saved = await call('recipient', 'profile', request);
      const staged = readProfile(recipient, saved.id);
      expect(staged.config.activeMods).toEqual(modIds);
      expect(staged.modSettings).toEqual({ ...original, 'Mod_option.xml': '<sent/>' });
      expect(staged.rules.rules).toEqual({ 'sample.fork': { loadAfter: [CORE_ID], comment: 'keep' }, other: { loadTop: true } });
      expect(staged.metadata).toEqual(recipient.getModMeta());
      const second = await call('recipient', 'profile', { pack, groups: [] });
      expect(second.id).not.toBe(saved.id);
      expect(readProfile(recipient, second.id).modSettings).toEqual(original);
      expect(recipient.getUserRules()).toEqual(rules);
      expect(readModSettings(otherSettings.configPath)).toEqual(original);
      expect(fs.existsSync(otherSettings.configPath)).toBe(false);
      expect(getActiveProfileId(recipient)).toBe('default');
      expect(recipient.getModPacks()).toEqual([]);
    } finally {
      server.close();
    }
  });

  it('rejects invalid and nonportable manifests before use', () => {
    const pack = exportPack(store, createRouteContext(store).getState(), input);
    const first = pack.mods[0];
    const invalid: Partial<PortableModPack>[] = [
      { description: 'Data stored under /home/example/file' },
      { mods: [first, { ...first, packageId: first.packageId.toUpperCase() }] },
      { mods: [{ ...first, workshopId: 'nonnumeric' }] },
      { modSettings: { 'Mod_X.xml': '<path>D:/Game/Mods</path>' } },
      { modSettings: { 'Mod_X.xml': '<bad>' } },
      { modSettings: { 'Prefs.xml': '<prefs/>' } },
      { rules: { [first.packageId]: { comment: 'private' } } },
    ];
    for (const patch of invalid) expect(() => parsePack({ ...pack, ...patch })).toThrow();
    expect(() => parsePack({ ...pack, format: 'unknown' })).toThrow();
    expect(() => parsePack({ ...pack, configPath: 'local' })).toThrow();
  });

  it('keeps normalized order and only shares portable metadata, direct requirements and member rules', () => {
    install(path.join(settings.localModsPath, 'PrivateFolder'), `
      <packageId>Example.B</packageId><name>Local B</name><description>Private</description>
      <supportedVersions><li>1.6</li></supportedVersions>
      <modDependencies>
        <li><packageId>Example.A</packageId></li>
        <li><packageId>Other</packageId><displayName>Other mod</displayName>
          <steamWorkshopUrl>https://steamcommunity.com/sharedfiles/filedetails/?id=456</steamWorkshopUrl>
        </li>
      </modDependencies>`);
    install(path.join(settings.workshopPath, '123'), '<packageId>Example.A</packageId><name>Workshop A</name>');
    store.saveUserRules({
      rules: {
        'Example.B': { loadAfter: ['example.a'], comment: 'Private' },
        'example.a': { comment: 'Private' },
        unrelated: { loadTop: true },
      },
      ignoredMods: ['unrelated'],
    });
    const state = createRouteContext(store).getState();
    state.rimSortDbs.steamByWorkshopId['123'] = {
      workshopId: '123', dependencies: [{ workshopId: '789', name: 'Linked', url: 'Private' }],
    };
    state.rimSortDbs.steamByWorkshopId['789'] = { workshopId: '789', packageIdLower: 'linked', dependencies: [] };
    state.rimSortDbs.steamByPackageId['example.b'] = { workshopId: '111', dependencies: [] };
    const result = exportPack(store, state, input);
    expect(result).toEqual({
      format: PORTABLE_PACK_FORMAT, name: 'Colony', description: 'Shared', gameVersion: '1.6.1',
      mods: [
        {
          packageId: 'example.b', source: 'local', name: 'Local B', supportedVersions: ['1.6'],
          dependencies: [
            { packageId: 'example.a', name: 'Workshop A', workshopId: '123' },
            { packageId: 'other', name: 'Other mod', workshopId: '456' },
          ],
        },
        {
          packageId: 'example.a', source: 'workshop', name: 'Workshop A', workshopId: '123',
          supportedVersions: [], dependencies: [{ packageId: 'linked', name: 'Linked', workshopId: '789' }],
        },
        { packageId: 'missing', name: 'missing', supportedVersions: [], dependencies: [] },
      ],
      rules: { 'example.b': { loadAfter: ['example.a'] } }, modSettings: {},
    });
    expect(fs.existsSync(path.dirname(settings.configPath))).toBe(false);
  });

  it('exports only explicitly chosen settings and rejects stale or invalid file choices', () => {
    const dir = path.dirname(settings.configPath);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'Mod_Chosen.xml'), '<chosen/>');
    fs.writeFileSync(path.join(dir, 'Mod_Private.xml'), '<private/>');
    fs.writeFileSync(path.join(dir, 'Mod_Broken.xml'), '<broken>');
    fs.writeFileSync(path.join(dir, 'Mod_NonUtf8.xml'), Buffer.from([0xff, 0xff]));
    fs.writeFileSync(path.join(dir, 'Prefs.xml'), '<preferences/>');
    const state = createRouteContext(store).getState();
    const select = (...settingsFiles: string[]) => exportPack(store, state, { ...input, settingsFiles });
    expect(select().modSettings).toEqual({});
    expect(select('Mod_Chosen.xml').modSettings).toEqual({ 'Mod_Chosen.xml': '<chosen/>' });
    expect(() => select('Mod_Chosen.xml', 'Mod_Gone.xml')).toThrow(/unavailable/);
    expect(() => select('Prefs.xml')).toThrow(/unavailable/);
    expect(() => select('Mod_Broken.xml')).toThrow(/Invalid XML/);
    expect(fs.readFileSync(path.join(dir, 'Mod_Private.xml'), 'utf8')).toBe('<private/>');
  });
});
