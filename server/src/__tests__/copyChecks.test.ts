import { EventEmitter, once } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COLONY_TOGETHER_WORKSHOP_ID, CORE_ID, MULTIPLAYER_PACKAGE_ID, type AppSettings } from '#shared';
import { DataStore } from '../config.js';
import { serializeModsConfigXml } from '../parsers/modsConfigParser.js';
import { registerActionsRoutes } from '../routes/actions.js';
import { registerGameFilesRoutes } from '../routes/gameFiles.js';
import { createRouteContext } from '../services/catalog.js';
import { openPathWithShell } from '../services/paths.js';

vi.mock('../services/paths.js', async importOriginal => ({
  ...await importOriginal<typeof import('../services/paths.js')>(),
  openPathWithShell: vi.fn(),
}));
vi.mock('node:child_process', () => ({ execFile: vi.fn(), spawn: vi.fn() }));

let root: string;
let settings: AppSettings;
let server: ReturnType<express.Express['listen']>;
let url: string;

function install(dir: string, folder: string, id: string) {
  const about = path.join(dir, folder, 'About');
  fs.mkdirSync(about, { recursive: true });
  fs.writeFileSync(path.join(about, 'About.xml'),
    '<ModMetaData><name>' + id + '</name><packageId>' + id + '</packageId></ModMetaData>');
}

function save(activeMods: string[]) {
  fs.writeFileSync(settings.configPath, serializeModsConfigXml({ activeMods, knownExpansions: [], version: '1.6' }));
}

async function post(action: string, body: unknown, status = 200) {
  const response = await fetch(url + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  expect(response.status, result.error).toBe(status);
  return result;
}

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'rws-copy-check-'));
  settings = {
    rimWorldPath: path.join(root, 'Game'), localModsPath: path.join(root, 'Game', 'Mods'),
    workshopPath: path.join(root, 'Workshop'), configPath: path.join(root, 'ModsConfig.xml'),
    savesPath: '', playerLogPath: '', rimSortDataPath: '', useRimSortDbs: false,
    launchMode: 'steam', launchArgs: '', tieBreaker: 'preserveOrder',
  };
  install(path.join(settings.rimWorldPath, 'Data'), 'Core', CORE_ID);
  install(settings.localModsPath, 'Local', 'sample.local');
  install(settings.workshopPath, '123', 'sample.remote');
  save([CORE_ID, 'sample.remote']);
  const store = new DataStore(path.join(root, 'data'));
  vi.spyOn(store, 'getSettings').mockReturnValue(settings);
  const app = express();
  const router = express.Router();
  const context = createRouteContext(store);
  registerActionsRoutes(router, context);
  registerGameFilesRoutes(router, context);
  app.use('/api', express.json(), router);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/api/actions/';
});

afterEach(() => {
  server?.close();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  if (root) fs.rmSync(root, { recursive: true, force: true });
});

describe('dedicated server shortcut', () => {
  const action = 'launch-dedicated-server';

  function serverFiles(id: string = MULTIPLAYER_PACKAGE_ID) {
    install(settings.workshopPath, COLONY_TOGETHER_WORKSHOP_ID, id);
    const folder = path.join(settings.workshopPath, COLONY_TOGETHER_WORKSHOP_ID, 'Server');
    fs.mkdirSync(folder, { recursive: true });
    const exe = path.join(folder, 'Start-Server.exe');
    fs.writeFileSync(exe, 'fixture');
    return exe;
  }

  function fakeLauncher(event: 'spawn' | 'error') {
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
    vi.mocked(spawn).mockImplementationOnce(() => {
      queueMicrotask(() => child.emit(event, new Error('private path')));
      return child as unknown as ChildProcess;
    });
    return child;
  }

  beforeEach(() => {
    vi.spyOn(os, 'platform').mockReturnValue('win32');
  });

  it('only opens the Workshop launcher and leaves the saved list and game arguments alone', async () => {
    const exe = serverFiles();
    settings.launchArgs = '-noSound';
    const saved = fs.readFileSync(settings.configPath, 'utf8');
    const child = fakeLauncher('spawn');
    expect(await post(action, {})).toEqual({ ok: true });
    expect(spawn).toHaveBeenCalledWith(exe, [], {
      cwd: path.dirname(exe), detached: true, stdio: 'ignore', shell: false,
    });
    expect(child.unref).toHaveBeenCalledOnce();
    await post(action, {}, 409);
    expect(spawn).toHaveBeenCalledOnce();
    child.emit('close', 0);
    fakeLauncher('spawn');
    await post(action, {});
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(openPathWithShell).not.toHaveBeenCalled();
    expect(fs.readFileSync(settings.configPath, 'utf8')).toBe(saved);
  });

  it('refuses custom commands, missing files, other packages and unsupported systems', async () => {
    await post(action, { exe: 'other.exe', args: ['--test'] }, 400);
    await post(action, {}, 404);
    serverFiles('another.package');
    await post(action, {}, 409);
    serverFiles();
    vi.mocked(os.platform).mockReturnValue('linux');
    await post(action, {}, 400);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('rejects a redirected Server folder', async () => {
    install(settings.workshopPath, COLONY_TOGETHER_WORKSHOP_ID, MULTIPLAYER_PACKAGE_ID);
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'Start-Server.exe'), 'fixture');
    fs.symlinkSync(outside, path.join(settings.workshopPath, COLONY_TOGETHER_WORKSHOP_ID, 'Server'), 'junction');
    await post(action, {}, 409);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('reports spawn errors without exposing paths and allows a retry', async () => {
    serverFiles();
    fakeLauncher('error');
    const result = await post(action, {}, 500);
    expect(result.error).not.toContain('private path');
    fakeLauncher('spawn');
    await post(action, {});
  });
});

describe('launch copy checks', () => {
  it('distinguishes draft and saved duplicates without any managed history and stops at preview', async () => {
    install(settings.localModsPath, 'Other', 'Sample.Local');
    install(settings.localModsPath, 'Remote fork', 'sample.remote');
    const result = await post('launch-check', { activeIds: [CORE_ID, 'sample.local'] });
    expect(result.savedIds).toEqual([CORE_ID, 'sample.remote']);
    expect(result.issues).toHaveLength(2);
    expect(result.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ inDraft: true, inSaved: false, available: 'ambiguous' }),
      expect.objectContaining({
        inDraft: false, inSaved: true, available: 'ambiguous',
        candidates: expect.arrayContaining([
          expect.objectContaining({ source: 'local', path: path.join(settings.localModsPath, 'Remote fork') }),
          expect.objectContaining({ source: 'workshop', path: path.join(settings.workshopPath, '123') }),
        ]),
      }),
    ]));
    expect(openPathWithShell).not.toHaveBeenCalled();
  });

  it('rejects a new duplicate after preview, then accepts the freshly reviewed saved order', async () => {
    const body = { activeIds: [CORE_ID, 'sample.local'] };
    const preview = await post('launch-check', body);
    expect(preview.issues).toEqual([]);
    install(settings.localModsPath, 'New fork', 'sample.remote');
    await post('launch-game', { token: preview.savedToken }, 409);
    expect(openPathWithShell).not.toHaveBeenCalled();
    const fresh = await post('launch-check', body);
    expect(fresh.issues).toHaveLength(1);
    await post('launch-game', { token: fresh.savedToken });
    expect(openPathWithShell).toHaveBeenCalledTimes(1);
  });

  it('requires the exact reviewed order on disk and accepts the draft token after saving', async () => {
    const activeIds = [CORE_ID, 'sample.local', 'sample.remote'];
    const preview = await post('launch-check', { activeIds });
    save([CORE_ID, 'sample.remote', 'sample.local']);
    await post('launch-game', { token: preview.savedToken }, 409);
    await post('launch-game', { token: preview.draftToken }, 409);
    expect(openPathWithShell).not.toHaveBeenCalled();
    const fresh = await post('launch-check', { activeIds });
    await post('../mods-config/save', { activeMods: activeIds, launchReview: fresh });
    await post('launch-game', { token: preview.draftToken });
    expect(openPathWithShell).toHaveBeenCalledTimes(1);
  });

  it('invalidates only the affected order when a draft-only mod gains a duplicate', async () => {
    const activeIds = [CORE_ID, 'sample.local'];
    const preview = await post('launch-check', { activeIds });
    install(settings.workshopPath, '456', 'sample.local');
    const changed = await post('launch-check', { activeIds });
    expect(changed.savedToken).toBe(preview.savedToken);
    expect(changed.draftToken).not.toBe(preview.draftToken);
    const original = fs.readFileSync(settings.configPath, 'utf8');
    await post('../mods-config/save', { activeMods: activeIds, launchReview: preview }, 409);
    expect(fs.readFileSync(settings.configPath, 'utf8')).toBe(original);
    await post('launch-game', { token: preview.draftToken }, 409);
    expect(openPathWithShell).not.toHaveBeenCalled();
  });
});
