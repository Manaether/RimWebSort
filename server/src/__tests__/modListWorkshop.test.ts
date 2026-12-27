import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import express from 'express';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppSettings } from '#shared';
import { DataStore } from '../config.js';
import { registerModListsRoutes } from '../routes/modLists.js';
import { createRouteContext } from '../services/catalog.js';
import { readWorkshopHints } from '../services/listWorkshop.js';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-list-workshop-'));
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

function library(name: string, useRimSortDbs = false) {
  const base = path.join(root, name);
  fs.mkdirSync(base);
  const settings = {
    rimWorldPath: path.join(base, 'game'),
    localModsPath: path.join(base, 'Mods'),
    workshopPath: path.join(base, 'Workshop'),
    configPath: path.join(base, 'Config', 'ModsConfig.xml'),
    rimSortDataPath: path.join(base, 'RimSort'),
    useRimSortDbs,
  } as AppSettings;
  const store = new DataStore(path.join(base, 'data'));
  vi.spyOn(store, 'getSettings').mockReturnValue(settings);
  function install(folder: string, packageId: string, extra = '') {
    const dir = path.join(folder, 'About');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'About.xml'),
      '<ModMetaData><name>Test mod</name><packageId>' + packageId + '</packageId>' + extra + '</ModMetaData>');
  }
  return { settings, store, install };
}

async function serve(store: DataStore) {
  const app = express();
  const router = express.Router();
  app.use(express.json());
  registerModListsRoutes(router, createRouteContext(store));
  app.use('/api', router);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  return {
    async call(route: string, body?: unknown, expected = 200) {
      const response = await fetch('http://127.0.0.1:' + port + '/api/modlists/' + route, body === undefined ? {} : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const result = await response.json();
      expect(response.status, result.error).toBe(expected);
      return result;
    },
    async close() {
      server.closeAllConnections?.();
      await new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
}

it('shares Workshop IDs through XML without changing the recipient active config', async () => {
  const sender = library('sender');
  sender.install(path.join(sender.settings.workshopPath, '12345'), 'example.workshop');
  sender.install(path.join(sender.settings.workshopPath, '23456'), 'example.installed');
  sender.install(path.join(sender.settings.localModsPath, 'Private'), 'example.local');
  const recipient = library('recipient');
  recipient.install(path.join(recipient.settings.workshopPath, '23456'), 'example.installed');
  fs.mkdirSync(path.dirname(recipient.settings.configPath));
  const original = '<ModsConfigData><activeMods><li>ludeon.rimworld</li></activeMods></ModsConfigData>';
  fs.writeFileSync(recipient.settings.configPath, original);
  const from = await serve(sender.store);
  const to = await serve(recipient.store);
  try {
    const exported = await from.call('export', { format: 'xml', activeMods: [
      'ludeon.rimworld', 'example.workshop', 'example.workshop', 'example.installed', 'example.local', 'example.unknown',
    ] });
    const imported = await to.call('import-xml', { name: 'Shared', xml: exported.content });
    const result = await to.call(imported.id + '/workshop');
    expect(result.items.map((item: { packageId: string; workshopId: string }) => [item.packageId, item.workshopId]))
      .toEqual([['example.workshop', '12345']]);
    expect(result.skipped.map((item: { packageId: string }) => item.packageId)).toEqual(
      expect.arrayContaining(['ludeon.rimworld', 'example.local', 'example.unknown']));
    expect(fs.readFileSync(recipient.settings.configPath, 'utf8')).toBe(original);
    await to.call('missing/workshop', undefined, 404);
  } finally {
    await from.close();
    await to.close();
  }
}, 20_000);

it('resolves old XML with database and dependency hints while skipping ambiguous and unknown packages', async () => {
  const recipient = library('legacy', true);
  const db = path.join(recipient.settings.rimSortDataPath, 'dbs', 'Steam-Workshop-Database');
  fs.mkdirSync(db, { recursive: true });
  fs.writeFileSync(path.join(db, 'steamDB.json'), JSON.stringify({ database: {
    '111': { packageId: 'example.unique' },
    '222': { packageId: 'example.ambiguous' },
    '333': { packageId: 'example.ambiguous' },
  } }));
  recipient.install(path.join(recipient.settings.localModsPath, 'Parent'), 'example.parent',
    '<modDependencies><li><packageId>example.dependency</packageId>' +
    '<steamWorkshopUrl>https://steamcommunity.com/sharedfiles/filedetails/?id=444</steamWorkshopUrl></li></modDependencies>');
  const api = await serve(recipient.store);
  try {
    const xml = '<ModsConfigData><activeMods><li>example.unique</li><li>example.ambiguous</li>' +
      '<li>example.dependency</li><li>example.unknown</li></activeMods></ModsConfigData>';
    const list = await api.call('import-xml', { name: 'Legacy', xml });
    const result = await api.call(list.id + '/workshop');
    expect(result.items.map((item: { packageId: string; workshopId: string }) => [item.packageId, item.workshopId]))
      .toEqual([['example.unique', '111'], ['example.dependency', '444']]);
    expect(result.skipped.map((item: { packageId: string }) => item.packageId))
      .toEqual(expect.arrayContaining(['example.ambiguous', 'example.unknown']));
  } finally {
    await api.close();
  }
}, 20_000);

it('ignores malformed, unrelated and out-of-range hints and marks conflicting IDs', () => {
  const xml = [
    '111 fork', '222 fork', '333 unrelated', '0 zero', '18446744073709551616 huge',
    '444 bad%ZZ', '555 a%2D%2Db', 'local private.mod',
  ].map(text => `<!-- RimWebSort:workshop ${text} -->`).join('\n');
  expect(readWorkshopHints(xml, ['fork', 'zero', 'huge', 'bad%ZZ', 'a--b', 'private.mod'])).toEqual({
    fork: 'ambiguous', 'a--b': '555', 'private.mod': 'local',
  });
});
