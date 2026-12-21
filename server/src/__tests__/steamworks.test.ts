import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { DataStore } from '../config.js';
import { parseSteamworksHelperOutput, resolveSteamApiDll } from '../engine/steamworks.js';
import { createApiRouter } from '../routes/api.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('steamworks helper & API validation', () => {
  it('parses RIMWEBSORT_JSON line cleanly even with noisy Steam breakpad stdout', () => {
    const stdout = [
      'Setting breakpad minidump AppID = 294100',
      'SteamInternal_SetMinidumpSteamID: Caching Steam ID: 76561198004301647 [API loaded no]',
      'RIMWEBSORT_JSON:{"ok":true,"action":"unsubscribe","results":[{"workshopId":"123","ok":true,"failed":false,"timedOut":false}]}',
    ].join('\n');

    const parsed = parseSteamworksHelperOutput(stdout);
    expect(parsed.ok).toBe(true);
    expect(parsed.action).toBe('unsubscribe');
    expect(parsed.results?.[0].workshopId).toBe('123');
  });

  it('parses list-subscribed ids output', () => {
    const stdout = [
      'Setting breakpad minidump AppID = 294100',
      'RIMWEBSORT_JSON:{"ok":true,"action":"list-subscribed","ids":["111","222"]}',
    ].join('\n');

    const parsed = parseSteamworksHelperOutput(stdout);
    expect(parsed.ok).toBe(true);
    expect(parsed.ids).toEqual(['111', '222']);
  });

  it('handles missing or malformed Steamworks helper output', () => {
    expect(parseSteamworksHelperOutput('no json here').ok).toBe(false);
    expect(parseSteamworksHelperOutput('RIMWEBSORT_JSON:{bad').ok).toBe(false);
  });

  it('resolves steam_api64.dll from root or Plugins/x86_64', () => {
    const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-dll-a-'));
    const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-dll-b-'));
    const dirEmpty = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-dll-c-'));
    tempDirs.push(dirA, dirB, dirEmpty);

    fs.writeFileSync(path.join(dirA, 'steam_api64.dll'), 'dll');
    const pluginPath = path.join(dirB, 'RimWorldWin64_Data', 'Plugins', 'x86_64');
    fs.mkdirSync(pluginPath, { recursive: true });
    fs.writeFileSync(path.join(pluginPath, 'steam_api64.dll'), 'dll');

    expect(resolveSteamApiDll(dirA)).toBe(path.join(dirA, 'steam_api64.dll'));
    expect(resolveSteamApiDll(dirB)).toBe(path.join(pluginPath, 'steam_api64.dll'));
    expect(resolveSteamApiDll(dirEmpty)).toBeNull();
  });

  it('validates POST /api/actions/steam-ugc payloads strictly', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-ugc-api-'));
    tempDirs.push(root);
    const store = new DataStore(path.join(root, 'data'));
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter(store));

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const badId = await fetch(`${baseUrl}/api/actions/steam-ugc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unsubscribe', workshopIds: ['not-a-number'] }),
      });
      expect(badId.status).toBe(400);

      const emptyIds = await fetch(`${baseUrl}/api/actions/steam-ugc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'subscribe', workshopIds: [] }),
      });
      expect(emptyIds.status).toBe(400);

      const badAction = await fetch(`${baseUrl}/api/actions/steam-ugc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'status', workshopIds: ['123'] }),
      });
      expect(badAction.status).toBe(400);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
