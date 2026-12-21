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

describe('GET /api/workshop/subscribed', () => {
  it('returns subscribed ids from the Steamworks helper', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-ws-sub-'));
    tempDirs.push(root);
    const store = new DataStore(path.join(root, 'data'));
    vi.mocked(runSteamUgcAction).mockResolvedValue({
      ok: true,
      action: 'list-subscribed',
      ids: ['3014896911', '2880672752'],
    });

    await withServer(store, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/workshop/subscribed`);
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.ok).toBe(true);
      expect(body.ids).toEqual(['3014896911', '2880672752']);
      expect(runSteamUgcAction).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'list-subscribed' }),
      );
    });
  });

  it('reports 503 when the helper fails', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-ws-sub-fail-'));
    tempDirs.push(root);
    const store = new DataStore(path.join(root, 'data'));
    vi.mocked(runSteamUgcAction).mockResolvedValue({
      ok: false,
      error: 'steam_api64.dll not found',
    });

    await withServer(store, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/workshop/subscribed`);
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body.ok).toBe(false);
      expect(body.ids).toEqual([]);
      expect(body.error).toBeTruthy();
    });
  });
});
