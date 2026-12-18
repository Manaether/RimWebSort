import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  readManagedDdsState,
  reconcileModHistory,
  recordLaunchSnapshot,
} from '../engine/updateTracker.js';
import type { ModHistoryFile, ModRecord } from '../types.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimwebsort-upd-'));
  tempDirs.push(dir);
  return dir;
}

function makeMod(
  rootDir: string,
  id: string,
  source: ModRecord['source'],
  extra: Partial<ModRecord> = {}
): ModRecord {
  const lower = id.toLowerCase();
  const modDir = path.join(rootDir, 'mods', `${source}-${lower}`);
  fs.mkdirSync(modDir, { recursive: true });
  return {
    modKey: `${source}:${lower}`,
    packageId: id,
    packageIdLower: lower,
    name: extra.name ?? id,
    authors: [],
    description: '',
    supportedVersions: extra.supportedVersions ?? ['1.7'],
    versionFolders: [],
    dependencies: [],
    loadBefore: [],
    loadAfter: [],
    forceLoadBefore: [],
    forceLoadAfter: [],
    incompatibleWith: [],
    source,
    path: modDir,
    folderName: `${source}-${lower}`,
    hasPreview: false,
    sizeBytes: extra.sizeBytes ?? 1000,
    mtimeMs: extra.mtimeMs ?? 10_000,
    contentFootprint: {
      hasAssemblies: false,
      assemblyCount: 0,
      assemblyNames: [],
      hasPatches: false,
      hasDefs: false,
      hasLanguages: false,
    },
    ...extra,
  };
}

function writeTextureManifest(
  dataDir: string,
  modPath: string,
  manifest: Record<string, string>
): void {
  const realDir = fs.realpathSync(path.resolve(modPath));
  const dirHash = createHash('sha256').update(realDir).digest('hex');
  const manifestPath = path.join(dataDir, 'textures', `${dirHash}.json`);
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('updateTracker', () => {
  it('establishes an initial baseline without false positives and detects installed, removed, upstream_update, local_edit, and generated_dds_only', () => {
    const root = makeTempDir();
    const dataDir = path.join(root, 'data');

    const wsMod = makeMod(root, 'ws.upstream', 'workshop', { mtimeMs: 1000, sizeBytes: 500 });
    const localMod = makeMod(root, 'local.edited', 'local', { mtimeMs: 2000, sizeBytes: 600 });
    const ddsMod = makeMod(root, 'ws.dds', 'workshop', { mtimeMs: 3000, sizeBytes: 700 });
    const removedMod = makeMod(root, 'ws.removed', 'workshop', { mtimeMs: 4000, sizeBytes: 800 });

    const emptyHistory: ModHistoryFile = { entries: {}, previousScanChanges: [] };
    const t0 = Date.parse('2026-12-01T00:00:00.000Z');

    const baseline = reconcileModHistory({
      previous: emptyHistory,
      mods: [wsMod, localMod, ddsMod, removedMod],
      dataDir,
      nowMs: t0,
    });

    expect(baseline.report.sincePreviousScan).toEqual([]);
    expect(baseline.report.totalTracked).toBe(4);
    expect(baseline.nextHistory.lastScanAt).toBe('2026-12-01T00:00:00.000Z');
    expect(baseline.nextHistory.previousScanAt).toBeUndefined();

    // Mutate state before scan 2
    const wsUpdated = { ...wsMod, mtimeMs: 1500, sizeBytes: 550 };
    const localUpdated = { ...localMod, mtimeMs: 2500 };
    const ddsUpdated = { ...ddsMod, mtimeMs: 3100, sizeBytes: 900 };
    writeTextureManifest(dataDir, ddsMod.path, { 'Textures/Thing.dds': 'abc123' });
    expect(readManagedDdsState(ddsMod.path, dataDir).count).toBe(1);
    const newlyInstalled = makeMod(root, 'ws.new', 'workshop', { mtimeMs: 5000, sizeBytes: 200 });

    const t1 = Date.parse('2026-12-02T00:00:00.000Z');
    const scan2 = reconcileModHistory({
      previous: baseline.nextHistory,
      mods: [wsUpdated, localUpdated, ddsUpdated, newlyInstalled],
      dataDir,
      nowMs: t1,
    });

    expect(scan2.report.previousScanAt).toBe('2026-12-01T00:00:00.000Z');
    expect(scan2.report.sincePreviousScan).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          packageIdLower: 'ws.upstream',
          kind: 'upstream_update',
          previousMtimeMs: 1000,
          currentMtimeMs: 1500,
        }),
        expect.objectContaining({
          packageIdLower: 'local.edited',
          kind: 'local_edit',
          previousMtimeMs: 2000,
          currentMtimeMs: 2500,
        }),
        expect.objectContaining({
          packageIdLower: 'ws.dds',
          kind: 'generated_dds_only',
          managedDdsCount: 1,
        }),
        expect.objectContaining({
          packageIdLower: 'ws.new',
          kind: 'installed',
        }),
        expect.objectContaining({
          packageIdLower: 'ws.removed',
          kind: 'removed',
        }),
      ])
    );
    expect(scan2.report.sincePreviousScan).toHaveLength(5);
    expect(scan2.report.totalTracked).toBe(4);
    expect(scan2.report.historyByPackageId['ws.removed'].removedAt).toBe(
      '2026-12-02T00:00:00.000Z'
    );

    // Clean no-op scan 3 preserves the most recent detected previousScanChanges
    const t2 = Date.parse('2026-12-03T00:00:00.000Z');
    const scan3 = reconcileModHistory({
      previous: scan2.nextHistory,
      mods: [wsUpdated, localUpdated, ddsUpdated, newlyInstalled],
      dataDir,
      nowMs: t2,
    });

    expect(scan3.report.lastScanAt).toBe('2026-12-03T00:00:00.000Z');
    expect(scan3.report.previousScanAt).toBe('2026-12-01T00:00:00.000Z');
    expect(scan3.report.sincePreviousScan).toEqual(scan2.report.sincePreviousScan);
  });

  it('tracks launch snapshots and reports diffs sinceLastLaunch accurately', () => {
    const root = makeTempDir();
    const dataDir = path.join(root, 'data');

    const modA = makeMod(root, 'mod.a', 'workshop', { mtimeMs: 100, sizeBytes: 10 });
    const modB = makeMod(root, 'mod.b', 'local', { mtimeMs: 200, sizeBytes: 20 });

    const baseline = reconcileModHistory({
      previous: { entries: {}, previousScanChanges: [] },
      mods: [modA, modB],
      dataDir,
      nowMs: Date.parse('2026-12-10T00:00:00.000Z'),
    });

    const launched = recordLaunchSnapshot({
      history: baseline.nextHistory,
      mods: [modA, modB],
      dataDir,
      nowMs: Date.parse('2026-12-10T01:00:00.000Z'),
    });

    const modAUpdated = { ...modA, mtimeMs: 150, supportedVersions: ['1.7', '1.8'] };
    const modC = makeMod(root, 'mod.c', 'workshop', { mtimeMs: 300, sizeBytes: 30 });

    const afterLaunch = reconcileModHistory({
      previous: launched,
      mods: [modAUpdated, modC],
      dataDir,
      nowMs: Date.parse('2026-12-11T00:00:00.000Z'),
    });

    expect(afterLaunch.report.lastLaunchAt).toBe('2026-12-10T01:00:00.000Z');
    expect(afterLaunch.report.sinceLastLaunch).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ packageIdLower: 'mod.a', kind: 'upstream_update' }),
        expect.objectContaining({ packageIdLower: 'mod.c', kind: 'installed' }),
        expect.objectContaining({ packageIdLower: 'mod.b', kind: 'removed' }),
      ])
    );
    expect(afterLaunch.report.sinceLastLaunch).toHaveLength(3);
  });
});
