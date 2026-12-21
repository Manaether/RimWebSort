import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataStore } from '../config.js';
import { createApiRouter } from '../routes/api.js';
import { listWorkshopFolders, scanWorkshopSync } from '../engine/workshopSync.js';
import { runSteamUgcAction } from '../engine/steamworks.js';

vi.mock('../engine/steamworks.js', () => ({ runSteamUgcAction: vi.fn() }));

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function tempRoot(prefix: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(root);
  return root;
}

function writeMod(folderPath: string, name: string): void {
  fs.mkdirSync(path.join(folderPath, 'About'), { recursive: true });
  fs.writeFileSync(
    path.join(folderPath, 'About', 'About.xml'),
    `<ModMetaData><name>${name}</name><packageId>test.${name.toLowerCase()}</packageId></ModMetaData>`
  );
}

describe('scanWorkshopSync', () => {
  it('classifies subscribed folders with content as in sync without listing them', () => {
    const root = tempRoot('rws-sync-');
    const workshopPath = path.join(root, 'Workshop');
    writeMod(path.join(workshopPath, '111'), 'Alpha');

    const { entries, summary } = scanWorkshopSync({ subscribedIds: ['111'], workshopPath });
    expect(entries).toEqual([]);
    expect(summary).toEqual({
      inSync: 1,
      pendingDownload: 0,
      unsubscribedLeftover: 0,
      missingFiles: 0,
    });
  });

  it('reports subscribed items without a folder as pending downloads', () => {
    const root = tempRoot('rws-sync-');
    const { entries, summary } = scanWorkshopSync({
      subscribedIds: ['222'],
      workshopPath: path.join(root, 'Workshop'),
    });
    expect(entries).toEqual([
      { workshopId: '222', category: 'pendingDownload', subscribed: true, installed: false },
    ]);
    expect(summary.pendingDownload).toBe(1);
  });

  it('reports subscribed items with an empty folder as missing files', () => {
    const root = tempRoot('rws-sync-');
    const workshopPath = path.join(root, 'Workshop');
    fs.mkdirSync(path.join(workshopPath, '333'), { recursive: true });

    const { entries, summary } = scanWorkshopSync({ subscribedIds: ['333'], workshopPath });
    expect(entries).toEqual([
      { workshopId: '333', category: 'missingFiles', subscribed: true, installed: true },
    ]);
    expect(summary.missingFiles).toBe(1);
  });

  it('reports folders that are no longer subscribed as leftovers', () => {
    const root = tempRoot('rws-sync-');
    const workshopPath = path.join(root, 'Workshop');
    writeMod(path.join(workshopPath, '444'), 'Beta');

    const { entries, summary } = scanWorkshopSync({ subscribedIds: [], workshopPath });
    expect(entries).toEqual([
      { workshopId: '444', category: 'unsubscribedLeftover', subscribed: false, installed: true },
    ]);
    expect(summary.unsubscribedLeftover).toBe(1);
  });

  it('ignores non-numeric folders and files, and tolerates a missing root', () => {
    const root = tempRoot('rws-sync-');
    const workshopPath = path.join(root, 'Workshop');
    fs.mkdirSync(path.join(workshopPath, 'not-numeric'), { recursive: true });
    fs.writeFileSync(path.join(workshopPath, '555'), 'not a directory');
    writeMod(path.join(workshopPath, '666'), 'Gamma');

    expect(listWorkshopFolders(workshopPath)).toEqual(['666']);
    expect(listWorkshopFolders('')).toEqual([]);
    expect(listWorkshopFolders(path.join(root, 'missing'))).toEqual([]);

    const { entries } = scanWorkshopSync({ subscribedIds: ['666'], workshopPath });
    expect(entries.map((entry) => entry.workshopId)).toEqual([]);
    expect(scanWorkshopSync({ subscribedIds: [], workshopPath: '' }).entries).toEqual([]);
  });

  it('attaches catalog names and mixes all categories deterministically', () => {
    const root = tempRoot('rws-sync-');
    const workshopPath = path.join(root, 'Workshop');
    writeMod(path.join(workshopPath, '10'), 'Ten');
    fs.mkdirSync(path.join(workshopPath, '2'), { recursive: true }); // empty
    writeMod(path.join(workshopPath, '300'), 'Old');

    const names = new Map([
      ['2', 'Two Name'],
      ['300', 'Old Name'],
      ['5000', 'Pending Name'],
    ]);
    const { entries, summary } = scanWorkshopSync({
      subscribedIds: ['2', '10', '5000'],
      workshopPath,
      names,
    });
    expect(entries).toEqual([
      { workshopId: '2', category: 'missingFiles', subscribed: true, installed: true, name: 'Two Name' },
      { workshopId: '300', category: 'unsubscribedLeftover', subscribed: false, installed: true, name: 'Old Name' },
      { workshopId: '5000', category: 'pendingDownload', subscribed: true, installed: false, name: 'Pending Name' },
    ]);
    expect(summary).toEqual({
      inSync: 1,
      pendingDownload: 1,
      unsubscribedLeftover: 1,
      missingFiles: 1,
    });
  });
});

describe('GET /api/workshop/sync', () => {
  async function withServer(store: DataStore, run: (baseUrl: string) => Promise<void>) {
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter(store));
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as { port: number };
    try {
      await run(`http://127.0.0.1:${addr.port}`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  function fixtureStore(): { store: DataStore; workshopPath: string } {
    const root = tempRoot('rws-sync-route-');
    const workshopPath = path.join(root, 'Workshop');
    const store = new DataStore(path.join(root, 'data'));
    store.saveSettings({
      rimWorldPath: path.join(root, 'RimWorld'),
      workshopPath,
      localModsPath: path.join(root, 'Mods'),
      configPath: path.join(root, 'Config', 'ModsConfig.xml'),
      savesPath: path.join(root, 'Saves'),
      playerLogPath: path.join(root, 'Player.log'),
      rimSortDataPath: path.join(root, 'RimSort'),
      useRimSortDbs: false,
      launchMode: 'steam',
      launchArgs: '',
      tieBreaker: 'preserveOrder',
    });
    return { store, workshopPath };
  }

  it('compares subscriptions with folders and enriches names from the catalog', async () => {
    const { store, workshopPath } = fixtureStore();
    writeMod(path.join(workshopPath, '111'), 'Alpha'); // subscribed + content → inSync
    writeMod(path.join(workshopPath, '444'), 'Beta'); // folder only → leftover
    fs.mkdirSync(path.join(workshopPath, '333'), { recursive: true }); // subscribed, empty → missingFiles
    vi.mocked(runSteamUgcAction).mockResolvedValue({
      ok: true,
      action: 'list-subscribed',
      ids: ['111', '333', '5000'], // 5000 → pendingDownload
    });

    await withServer(store, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/workshop/sync`);
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.ok).toBe(true);
      expect(body.workshopPath).toBe(workshopPath);
      expect(body.summary).toEqual({
        inSync: 1,
        pendingDownload: 1,
        unsubscribedLeftover: 1,
        missingFiles: 1,
      });
      const byId = Object.fromEntries(body.entries.map((e: { workshopId: string }) => [e.workshopId, e]));
      expect(byId['333'].category).toBe('missingFiles');
      expect(byId['333'].name).toBeUndefined(); // empty folder has no catalog entry
      expect(byId['444']).toMatchObject({ category: 'unsubscribedLeftover', name: 'Beta' });
      expect(byId['5000'].category).toBe('pendingDownload');
    });
  });

  it('returns 503 when the helper cannot report subscriptions', async () => {
    const { store } = fixtureStore();
    vi.mocked(runSteamUgcAction).mockResolvedValue({ ok: false, error: 'steam not running' });

    await withServer(store, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/workshop/sync`);
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body.ok).toBe(false);
      expect(body.entries).toEqual([]);
      expect(body.summary).toEqual({
        inSync: 0,
        pendingDownload: 0,
        unsubscribedLeftover: 0,
        missingFiles: 0,
      });
    });
  });

  it('returns 400 when the Workshop folder is not configured', async () => {
    const root = tempRoot('rws-sync-noconfig-');
    const store = new DataStore(path.join(root, 'data'));
    store.saveSettings({
      rimWorldPath: path.join(root, 'RimWorld'),
      workshopPath: '',
      localModsPath: path.join(root, 'Mods'),
      configPath: path.join(root, 'Config', 'ModsConfig.xml'),
      savesPath: path.join(root, 'Saves'),
      playerLogPath: path.join(root, 'Player.log'),
      rimSortDataPath: path.join(root, 'RimSort'),
      useRimSortDbs: false,
      launchMode: 'steam',
      launchArgs: '',
      tieBreaker: 'preserveOrder',
    });
    vi.mocked(runSteamUgcAction).mockResolvedValue({ ok: true, action: 'list-subscribed', ids: ['111'] });

    await withServer(store, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/workshop/sync`);
      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body.ok).toBe(false);
      expect(body.error).toMatch(/Workshop folder/i);
    });
  });
});
