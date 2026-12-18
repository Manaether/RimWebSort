import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings } from '#shared';
import { DataStore } from '../config.js';
import { createModScanner, scanAllMods } from '../parsers/aboutParser.js';
import { createRouteContext } from '../services/catalog.js';
import { createLibraryWatcher } from '../services/libraryWatcher.js';

let root: string;
let paths: { rimWorldPath: string; localModsPath: string; workshopPath: string };

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-scan-'));
  paths = {
    rimWorldPath: root,
    localModsPath: path.join(root, 'Mods'),
    workshopPath: path.join(root, 'Workshop'),
  };
  fs.writeFileSync(path.join(root, 'Version.txt'), '1.7');
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

function catalog() {
  const store = new DataStore(path.join(root, 'store'));
  // Avoid probing real installations through the default settings detector.
  vi.spyOn(store, 'getSettings').mockImplementation(() => ({
    ...paths, useRimSortDbs: false, rimSortDataPath: '',
  } as AppSettings));
  return createRouteContext(store);
}

function install(name: string, directory = paths.localModsPath, id = name) {
  const folder = path.join(directory, name);
  const xml = path.join(folder, 'About', 'About.xml');
  const dll = path.join(folder, '1.7', 'Assemblies', 'Main.dll');
  fs.mkdirSync(path.dirname(xml), { recursive: true });
  fs.mkdirSync(path.dirname(dll), { recursive: true });
  fs.writeFileSync(xml, `<ModMetaData><name>${name}</name><packageId>${id}</packageId>
    <loadAfterByVersion><v1.7><li>example.core</li></v1.7></loadAfterByVersion></ModMetaData>`);
  fs.writeFileSync(dll, 'test');
  return { folder, xml, dll };
}

describe('incremental catalog scans', () => {
  it('coalesces a burst of real file changes and refreshes the affected folders', async () => {
    const first = install('first');
    const second = install('second');
    const ctx = catalog();
    const initial = ctx.getState();
    const changes: (Set<string> | undefined)[] = [];
    const watcher = createLibraryWatcher(ctx.store.dataDir, folders => {
      changes.push(folders);
      ctx.invalidateCache(folders);
    });
    try {
      watcher.sync(ctx.store.getSettings());
      fs.appendFileSync(first.dll, 'more');
      fs.appendFileSync(first.dll, 'files');
      fs.rmSync(second.folder, { recursive: true });
      install('third');
      await vi.waitFor(() => expect(changes).toHaveLength(1), { timeout: 8000, interval: 100 });
      const current = ctx.getState();
      expect(current.catalogById.first.sizeBytes).toBe(initial.catalogById.first.sizeBytes + 9);
      expect(current.catalogById.second).toBeUndefined();
      expect(current.catalogById.third).toBeDefined();
    } finally {
      watcher.close();
    }
  }, 10000);

  it('merges dirty folders and skips the inventories of unchanged mods', () => {
    const first = install('first');
    const second = install('second');
    const untouched = install('untouched');
    const ctx = catalog();
    const before = ctx.getState();
    fs.appendFileSync(first.dll, 'more');
    ctx.invalidateCache(new Set([first.folder]));
    fs.writeFileSync(path.join(second.folder, 'About', 'Preview.png'), 'preview');
    ctx.invalidateCache(new Set([second.folder]));
    const reads = vi.spyOn(fs, 'readdirSync');
    const after = ctx.getState();
    expect(after.catalogById.first.sizeBytes).toBe(before.catalogById.first.sizeBytes + 4);
    expect(after.catalogById.second.hasPreview).toBe(true);
    expect(reads.mock.calls.some(([dir]) => dir === untouched.folder)).toBe(false);
    expect(after.mods).toEqual(scanAllMods({ ...paths, gameMajorMinor: '1.7' }).mods);
  });

  it('recovers missed edits on manual refresh, including equal-size XML and nested files', () => {
    const mod = install('first');
    const published = path.join(mod.folder, 'About', 'PublishedFileId.txt');
    fs.writeFileSync(published, '123');
    const ctx = catalog();
    const before = ctx.getState().catalogById.first;
    expect(before.workshopId).toBe('123');
    const stat = fs.statSync(mod.xml);
    fs.writeFileSync(mod.xml, fs.readFileSync(mod.xml, 'utf8').replace('<name>first', '<name>other'));
    fs.utimesSync(mod.xml, stat.atime, stat.mtime);
    fs.appendFileSync(mod.dll, 'more');
    const after = ctx.rebuildCache().catalogById.first;
    expect(after.name).toBe('other');
    expect(after.sizeBytes).toBe(before.sizeBytes + 4);
    fs.unlinkSync(published);
    ctx.invalidateCache();
    ctx.invalidateCache(new Set([path.join(root, 'unrelated')]));
    expect(ctx.getState().catalogById.first.workshopId).toBeUndefined();
  });

  it('drops removed copies and clears duplicate paths on a cached survivor', () => {
    install('first');
    const copy = install('123', paths.workshopPath, 'first');
    const ctx = catalog();
    const before = ctx.getState();
    expect(before.catalogById.first.duplicatePaths).toHaveLength(2);
    fs.rmSync(copy.folder, { recursive: true });
    ctx.invalidateCache(new Set([copy.folder]));
    const after = ctx.getState();
    expect(after.mods).toHaveLength(1);
    expect(after.catalogById.first.duplicatePaths).toBeUndefined();
    expect(after.modsByKey['workshop:123']).toBeUndefined();
    expect(before.catalogById.first.duplicatePaths).toHaveLength(2);
  });

  it('recomputes dependencies and assemblies after a game version or library change', () => {
    install('first');
    const ctx = catalog();
    const before = ctx.getState().catalogById.first;
    expect(before.loadAfter).toEqual(['example.core']);
    expect(before.contentFootprint.hasAssemblies).toBe(true);
    fs.writeFileSync(path.join(root, 'Version.txt'), '1.6');
    ctx.invalidateCache(new Set());
    const after = ctx.getState().catalogById.first;
    expect(after.loadAfter).toEqual([]);
    expect(after.contentFootprint.hasAssemblies).toBe(false);
    paths.localModsPath = path.join(root, 'other');
    install('first', paths.localModsPath, 'replacement');
    ctx.invalidateCache(new Set());
    expect(Object.keys(ctx.getState().catalogById)).toEqual(['replacement']);
  });

  // Opt in with RWS_SCAN_BENCHMARK=1. Compare results, never assert machine-dependent timing.
  it.runIf(process.env.RWS_SCAN_BENCHMARK === '1')('benchmarks 512 mods on the same fixture', () => {
    const mods = Array.from({ length: 512 }, (_, index) => install(`mod${index}`));
    const params = { ...paths, gameMajorMinor: '1.7' };
    const times = { cold: [] as number[], manual: [] as number[], warm: [] as number[], full: [] as number[] };
    function measure(label: keyof typeof times, run: () => ReturnType<typeof scanAllMods>) {
      const start = performance.now();
      const result = run();
      times[label].push(performance.now() - start);
      return result;
    }
    for (let i = 0; i < 3; i++) {
      const scan = createModScanner();
      const cold = measure('cold', () => scan(params, '1.7'));
      expect(cold.mods).toHaveLength(mods.length);
      expect(measure('manual', () => scan(params, '1.7'))).toEqual(cold);
      fs.appendFileSync(mods[i].dll, 'edit');
      const warm = measure('warm', () => scan(params, '1.7', new Set([mods[i].folder])));
      const full = measure('full', () => scanAllMods(params));
      expect(warm).toEqual(full);
    }
    console.info('512 mods, median ms over 3 runs', Object.fromEntries(
      Object.entries(times).map(([label, values]) => [label, values.sort((a, b) => a - b)[1].toFixed(2)])
    ));
  }, 120_000);
});
