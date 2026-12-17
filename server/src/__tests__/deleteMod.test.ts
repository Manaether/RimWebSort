import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runSteamUgcAction } from '../engine/steamworks.js';
import { DataStore } from '../config.js';
import { createApiRouter } from '../routes/api.js';

const tempDirs: string[] = [];

vi.mock('../engine/steamworks.js', () => ({ runSteamUgcAction: vi.fn() }));

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

async function withTestServer() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-del-'));
  tempDirs.push(root);

  const rwDir = path.join(root, 'RimWorld');
  const localDir = path.join(rwDir, 'Mods');
  const wsDir = path.join(root, 'Workshop');
  const dataDir = path.join(root, 'AppData');
  const outsideDir = path.join(root, 'OutsideImportant');

  fs.mkdirSync(path.join(rwDir, 'Data', 'Core', 'About'), { recursive: true });
  fs.writeFileSync(
    path.join(rwDir, 'Data', 'Core', 'About', 'About.xml'),
    '<ModMetaData><name>Core</name><packageId>ludeon.rimworld</packageId></ModMetaData>'
  );
  fs.mkdirSync(path.join(localDir, 'TestLocalMod', 'About'), { recursive: true });
  fs.writeFileSync(
    path.join(localDir, 'TestLocalMod', 'About', 'About.xml'),
    '<ModMetaData><name>Test Local</name><packageId>test.local</packageId></ModMetaData>'
  );
  fs.mkdirSync(path.join(wsDir, '123456789', 'About'), { recursive: true });
  fs.writeFileSync(
    path.join(wsDir, '123456789', 'About', 'About.xml'),
    '<ModMetaData><name>Test WS</name><packageId>test.ws</packageId></ModMetaData>'
  );
  fs.mkdirSync(path.join(wsDir, 'not-numeric'), { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });

  const store = new DataStore(dataDir);
  store.saveSettings({
    rimWorldPath: rwDir,
    workshopPath: wsDir,
    localModsPath: localDir,
    configPath: path.join(root, 'Config', 'ModsConfig.xml'),
    savesPath: path.join(root, 'Saves'),
    playerLogPath: path.join(root, 'Player.log'),
    rimSortDataPath: path.join(root, 'RimSort'),
    useRimSortDbs: false,
    launchMode: 'steam',
    launchArgs: '',
    tieBreaker: 'preserveOrder',
  });

  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(store));

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    localDir,
    wsDir,
    outsideDir,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

it('returns shared catalog fields on refresh and user state only on bootstrap', async () => {
  const ctx = await withTestServer();
  try {
    const initial = await (await fetch(ctx.baseUrl + '/api/bootstrap')).json();
    const refreshed = await (await fetch(ctx.baseUrl + '/api/refresh', { method: 'POST' })).json();
    for (const key of ['settings', 'userRules', 'modMeta', 'modLists', 'bisect']) {
      expect(initial).toHaveProperty(key);
      expect(refreshed).not.toHaveProperty(key);
    }
    for (const key of ['mods', 'modsConfig', 'diagnostics', 'brokenFolders', 'gameVersion', 'rimSortDbStatus']) {
      expect(refreshed).toHaveProperty(key);
      expect(refreshed[key]).toEqual(initial[key]);
    }
  } finally {
    await ctx.close();
  }
});

describe('delete-mod API', () => {
  it('invalidates cached catalog after deferred deletion and legacy deletion', async () => {
    const ctx = await withTestServer();
    const readIds = async () => {
      const snapshot = await (await fetch(`${ctx.baseUrl}/api/bootstrap`)).json();
      return snapshot.mods.map((mod: { packageId: string }) => mod.packageId);
    };
    try {
      expect(await readIds()).toEqual(expect.arrayContaining(['test.ws', 'test.local']));
      const deferred = await fetch(`${ctx.baseUrl}/api/actions/delete-mod`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'workshop', folderName: '123456789', skipRescan: true }),
      });
      expect(deferred.status).toBe(200);
      expect(await readIds()).not.toContain('test.ws');
      const legacy = await fetch(`${ctx.baseUrl}/api/actions/local-mod/TestLocalMod`, { method: 'DELETE' });
      expect(legacy.status).toBe(200);
      expect(await readIds()).not.toContain('test.local');
    } finally {
      await ctx.close();
    }
  });

  it('preserves ordinary files even on the legacy route', async () => {
    const ctx = await withTestServer();
    try {
      const file = path.join(ctx.localDir, 'notes.txt');
      fs.writeFileSync(file, 'notes');
      const response = await fetch(`${ctx.baseUrl}/api/actions/local-mod/notes.txt`, { method: 'DELETE' });
      expect(response.status).toBe(403);
      expect(fs.readFileSync(file, 'utf8')).toBe('notes');
    } finally {
      await ctx.close();
    }
  });

  it('returns 503 but removes only confirmed subscriptions on partial unsubscribe', async () => {
    const ctx = await withTestServer();
    try {
      fs.mkdirSync(path.join(ctx.wsDir, '222'));
      const results = [
        { workshopId: '123456789', ok: true, failed: false, timedOut: false },
        { workshopId: '222', ok: false, failed: true, timedOut: true },
      ];
      vi.mocked(runSteamUgcAction).mockResolvedValueOnce({
        ok: false, action: 'unsubscribe', results, error: 'Timed out',
      });
      await fetch(`${ctx.baseUrl}/api/bootstrap`);
      const response = await fetch(`${ctx.baseUrl}/api/actions/steam-ugc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'unsubscribe', workshopIds: ['123456789', '222'], skipRescan: true,
        }),
      });
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({
        ok: false, error: 'Timed out', results, deletedFolders: ['123456789'],
      });
      expect(fs.existsSync(path.join(ctx.wsDir, '222'))).toBe(true);
      expect(fs.existsSync(path.join(ctx.wsDir, '123456789'))).toBe(false);
      const snapshot = await (await fetch(`${ctx.baseUrl}/api/bootstrap`)).json();
      expect(snapshot.mods).not.toContainEqual(expect.objectContaining({ packageId: 'test.ws' }));
    } finally {
      await ctx.close();
    }
  });

  it('deletes local and workshop mod folders safely while rejecting invalid/traversal inputs', async () => {
    const ctx = await withTestServer();
    try {
      const resLocal = await fetch(`${ctx.baseUrl}/api/actions/delete-mod`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'local', folderName: 'TestLocalMod' }),
      });
      expect(resLocal.status).toBe(200);
      expect(fs.existsSync(path.join(ctx.localDir, 'TestLocalMod'))).toBe(false);

      const resWs = await fetch(`${ctx.baseUrl}/api/actions/delete-mod`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'workshop',
          folderName: '123456789',
          openSteamPage: false,
          skipRescan: true,
        }),
      });
      expect(resWs.status).toBe(200);
      expect(fs.existsSync(path.join(ctx.wsDir, '123456789'))).toBe(false);

      const resTraversal = await fetch(`${ctx.baseUrl}/api/actions/delete-mod`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'local', folderName: '../OutsideImportant' }),
      });
      expect(resTraversal.status).toBe(400);
      expect(fs.existsSync(ctx.outsideDir)).toBe(true);

      const resNonNum = await fetch(`${ctx.baseUrl}/api/actions/delete-mod`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'workshop', folderName: 'not-numeric' }),
      });
      expect(resNonNum.status).toBe(400);
      expect(fs.existsSync(path.join(ctx.wsDir, 'not-numeric'))).toBe(true);

      const resOfficial = await fetch(`${ctx.baseUrl}/api/actions/delete-mod`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'official', folderName: 'Core' }),
      });
      expect(resOfficial.status).toBe(400);
    } finally {
      await ctx.close();
    }
  });
});
