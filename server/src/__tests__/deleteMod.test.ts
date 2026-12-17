import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { DataStore } from '../config.js';
import { createApiRouter } from '../routes/api.js';

const tempDirs: string[] = [];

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

describe('delete-mod API', () => {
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
