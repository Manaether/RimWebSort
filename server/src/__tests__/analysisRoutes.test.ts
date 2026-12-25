import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { withoutLocalSortRules, type LocalSortRule, type UserRulesFile } from '#shared';
import { DataStore } from '../config.js';
import { createApiRouter } from '../routes/api.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-analysis-'));
const store = new DataStore(path.join(root, 'app'));
const activeIds = ['test.b', 'test.a'];
const original: UserRulesFile = {
  rules: {
    'test.a': { loadAfter: ['test.b', 'test.c'], comment: 'keep', incompatibleWith: ['test.x'] },
    'test.b': { loadAfter: ['test.a'] },
  },
  ignoredMods: ['test.d'], ignoredReplacements: ['test.e'],
};
const selector: LocalSortRule = { modId: 'test.a', field: 'loadAfter', target: 'test.b' };
let server: ReturnType<express.Express['listen']>;
let origin: string;

beforeAll(async () => {
  const localModsPath = path.join(root, 'local');
  for (const id of [...activeIds, 'test.c']) {
    const folder = path.join(localModsPath, id);
    fs.mkdirSync(path.join(folder, 'About'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'About/About.xml'),
      '<ModMetaData><name>' + id + '</name><packageId>' + id + '</packageId></ModMetaData>');
    fs.mkdirSync(path.join(folder, 'Textures'));
    fs.writeFileSync(path.join(folder, 'Textures/Test.png'), '');
  }
  store.saveSettings({
    rimWorldPath: path.join(root, 'game'), workshopPath: path.join(root, 'workshop'), localModsPath,
    configPath: path.join(root, 'config', 'ModsConfig.xml'), savesPath: path.join(root, 'saves'),
    playerLogPath: path.join(root, 'Player.log'), rimSortDataPath: path.join(root, 'db'),
    useRimSortDbs: false, launchMode: 'steam', launchArgs: '', tieBreaker: 'preserveOrder',
  });
  store.saveUserRules(original);
  const app = express();
  app.use(express.json(), createApiRouter(store));
  await new Promise<void>(resolve => { server = app.listen(0, '127.0.0.1', () => resolve()); });
  origin = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
});

afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  fs.rmSync(root, { force: true, recursive: true });
});

function post(route: string, body: unknown) {
  return fetch(origin + route, {
    method: route === '/user-rules' ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

it('only scans catalog entries in the active draft and exposes relative paths', async () => {
  const result = await post('/content-conflicts', { activeIds, path: root });
  expect(result.status).toBe(200);
  const report = await result.json();
  expect(report.scannedMods).toBe(2);
  expect(report.conflicts).toEqual([expect.objectContaining({
    kind: 'texture', likelyWinner: 'test.a',
    participants: activeIds.map(id => ({ id, files: ['Textures/Test.png'] })),
  })]);
  expect(JSON.stringify(report)).not.toContain('rws-analysis-');
});

it('previews breaking a cycle without mutating persisted rules and compares to original diagnostics', async () => {
  const first = await (await post('/sort/preview', { activeIds })).json();
  expect(first.cycles).toHaveLength(1);
  expect(first.constraints).toContainEqual(expect.objectContaining({ source: 'local', editable: selector }));
  const preview = await (await post('/sort/preview', { activeIds, disabledRules: [selector] })).json();
  expect(preview.cycles).toEqual([]);
  expect(preview.beforeLoadOrderIssues).toBeGreaterThan(0);
  expect(preview.afterLoadOrderIssues).toBe(0);
  expect(preview.sortedIds).toEqual(['test.a', 'test.b']);
  expect(store.getUserRules()).toEqual(original);
});

it('rejects invalid selectors and stale requests without changing local rules', async () => {
  for (const rule of [{...selector, field: 'incompatibleWith'}, { modId: 'test.a', field: 'loadBefore' }]) {
    expect((await post('/sort/preview', { activeIds, disabledRules: [rule] })).status).toBe(400);
  }
  expect((await post('/sort/preview', { activeIds, disabledRules: [{ ...selector, modId: '__proto__' }] })).status).toBe(409);
  expect(store.getUserRules()).toEqual(original);
});

it('applies and restores selected local rules with an optimistic concurrency check', async () => {
  const changed = withoutLocalSortRules(original, [selector, selector]);
  expect(changed.rules['test.a']).toEqual({ ...original.rules['test.a'], loadAfter: ['test.c'] });
  expect(original.rules['test.a'].loadAfter).toEqual(['test.b', 'test.c']);
  expect((await post('/user-rules', { ...changed, expected: original })).status).toBe(200);
  expect(store.getUserRules()).toEqual(changed);
  expect((await post('/user-rules', { ...original, expected: original })).status).toBe(409);
  expect(store.getUserRules()).toEqual(changed);
  expect((await post('/user-rules', { ...original, expected: changed })).status).toBe(200);
  expect(store.getUserRules()).toEqual(original);
});

it('removes only the selected placement flag, preserving other constraints and comments', () => {
  const rules = { rules: { a: { loadTop: true, comment: 'keep' }, b: { loadBottom: true } }, ignoredMods: [] };
  expect(withoutLocalSortRules(rules, [{modId: 'a', field: 'loadTop'}, {modId: 'b', field: 'loadBottom'}]))
    .toEqual({ rules: { a: { comment: 'keep' } }, ignoredMods: [] });
});
