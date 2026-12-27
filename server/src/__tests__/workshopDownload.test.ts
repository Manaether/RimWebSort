import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataStore } from '../config.js';
import { createApiRouter } from '../routes/api.js';
import { runSteamUgcAction } from '../engine/steamworks.js';

vi.mock('../engine/steamworks.js', () => ({ runSteamUgcAction: vi.fn() }));

const tempDirs: string[] = [];

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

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

function makeStore(): DataStore {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-ws-dl-'));
  tempDirs.push(root);
  return new DataStore(path.join(root, 'data'));
}

describe('POST /api/workshop/item-state', () => {
  it('returns item state snapshots from the helper', async () => {
    const store = makeStore();
    vi.mocked(runSteamUgcAction).mockResolvedValue({
      ok: true,
      action: 'item-state',
      items: [{
        workshopId: '2880672752',
        state: 5,
        subscribed: true,
        installed: true,
        needsUpdate: false,
        downloading: false,
        bytesDownloaded: 100,
        bytesTotal: 100,
      }],
    });

    await withServer(store, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/workshop/item-state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workshopIds: ['2880672752'] }),
      });
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.ok).toBe(true);
      expect(body.items[0].installed).toBe(true);
      expect(runSteamUgcAction).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'item-state', workshopIds: ['2880672752'] }),
      );
    });
  });

  it('rejects malformed workshop ids with 400', async () => {
    const store = makeStore();
    await withServer(store, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/workshop/item-state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workshopIds: ['not-an-id'] }),
      });
      expect(response.status).toBe(400);
      expect(runSteamUgcAction).not.toHaveBeenCalled();
    });
  });

  it('reports 503 when the helper fails', async () => {
    const store = makeStore();
    vi.mocked(runSteamUgcAction).mockResolvedValue({
      ok: false,
      error: 'steam_api64.dll not found',
    });
    await withServer(store, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/workshop/item-state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workshopIds: ['2880672752'] }),
      });
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body.items).toEqual([]);
      expect(body.error).toBeTruthy();
    });
  });
});

describe('POST /api/workshop/download', () => {
  it('forwards ids and high priority to the helper', async () => {
    const store = makeStore();
    vi.mocked(runSteamUgcAction).mockResolvedValue({
      ok: true,
      action: 'download',
      downloads: [{
        workshopId: '2880672752',
        status: 'installed',
        bytesDownloaded: 512,
        bytesTotal: 512,
      }],
    });

    await withServer(store, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/workshop/download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workshopIds: ['2880672752'], highPriority: true }),
      });
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.downloads[0].status).toBe('installed');
      expect(runSteamUgcAction).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'download',
          workshopIds: ['2880672752'],
          highPriority: true,
        }),
      );
    });
  });

  it('keeps partial results at 200 even when some items failed', async () => {
    const store = makeStore();
    vi.mocked(runSteamUgcAction).mockResolvedValue({
      ok: false,
      action: 'download',
      error: 'Download failed for: 111',
      downloads: [
        { workshopId: '2880672752', status: 'installed', bytesDownloaded: null, bytesTotal: null },
        { workshopId: '111', status: 'failed', bytesDownloaded: null, bytesTotal: null },
      ],
    });

    await withServer(store, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/workshop/download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workshopIds: ['2880672752', '111'] }),
      });
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.ok).toBe(false);
      expect(body.downloads).toHaveLength(2);
    });
  });

  it('reports 503 when nothing could be reported', async () => {
    const store = makeStore();
    vi.mocked(runSteamUgcAction).mockResolvedValue({
      ok: false,
      error: 'steam_api64.dll not found',
    });
    await withServer(store, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/workshop/download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workshopIds: ['2880672752'] }),
      });
      expect(response.status).toBe(503);
      expect((await response.json()).downloads).toEqual([]);
    });
  });

  it('rejects an empty id list with 400', async () => {
    const store = makeStore();
    await withServer(store, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/workshop/download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workshopIds: [] }),
      });
      expect(response.status).toBe(400);
      expect(runSteamUgcAction).not.toHaveBeenCalled();
    });
  });
});
