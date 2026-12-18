import { describe, expect, it } from 'vitest';
import { emptyHistory, reduceLoadOrder } from '../hooks/useLoadOrder';
import type { ModRecord, ModUserMeta } from '../types';
import type { StorageLike } from './savedSearches';
import {
  AUTO_ENABLED_DEPS_STORAGE_KEY,
  buildSmartActivationIds,
  buildSmartDeactivationIds,
  computeActiveOrphanIds,
  extractWorkshopId,
  loadAutoEnabledDeps,
  planSmartActivation,
  planSmartDeactivation,
  saveAutoEnabledDeps,
} from './smartDependencies';

function makeMod(
  packageId: string,
  deps: Array<{
    packageId: string;
    displayName?: string;
    workshopId?: string;
    steamWorkshopUrl?: string;
  }> = [],
  source: 'official' | 'local' | 'workshop' = 'workshop'
): ModRecord {
  return {
    modKey: `${source}:${packageId.toLowerCase()}`,
    packageId,
    packageIdLower: packageId.toLowerCase(),
    name: packageId,
    authors: ['Author'],
    description: '',
    supportedVersions: ['1.6'],
    versionFolders: ['1.6'],
    dependencies: deps.map((d) => ({
      packageId: d.packageId,
      packageIdLower: d.packageId.toLowerCase(),
      displayName: d.displayName,
      workshopId: d.workshopId,
      steamWorkshopUrl: d.steamWorkshopUrl,
    })),
    loadBefore: [],
    loadAfter: [],
    forceLoadBefore: [],
    forceLoadAfter: [],
    incompatibleWith: [],
    source,
    path: `C:/Mods/${packageId}`,
    folderName: packageId,
    hasPreview: false,
    sizeBytes: 100,
    mtimeMs: 1000,
    contentFootprint: {
      hasAssemblies: false,
      assemblyCount: 0,
      assemblyNames: [],
      hasPatches: false,
      hasDefs: false,
      hasLanguages: false,
    },
  };
}

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  store: Record<string, string>;
} {
  const store: Record<string, string> = { ...initial };
  return {
    store,
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    setItem(key: string, value: string) {
      store[key] = value;
    },
  };
}

describe('smartDependencies', () => {
  it('extracts workshop IDs directly or from steam URLs', () => {
    expect(
      extractWorkshopId({
        packageId: 'a.b',
        packageIdLower: 'a.b',
        workshopId: '12345',
      })
    ).toBe('12345');

    expect(
      extractWorkshopId({
        packageId: 'a.b',
        packageIdLower: 'a.b',
        steamWorkshopUrl:
          'https://steamcommunity.com/sharedfiles/filedetails/?id=2009463077',
      })
    ).toBe('2009463077');

    expect(
      extractWorkshopId({
        packageId: 'a.b',
        packageIdLower: 'a.b',
        downloadUrl: 'https://example.com/mod?foo=1&id=987654',
      })
    ).toBe('987654');
  });

  it('plans recursive activation requirements with cycle safety and missing Workshop metadata', () => {
    const modA = makeMod('dev.modA', [
      { packageId: 'dev.libB' },
      {
        packageId: 'dev.missingDirect',
        displayName: 'Missing Direct',
        steamWorkshopUrl:
          'https://steamcommunity.com/sharedfiles/filedetails/?id=111222',
      },
    ]);
    // Cycle dev.libB -> dev.libC -> dev.libB plus transitive missing dep
    const libB = makeMod('dev.libB', [
      { packageId: 'dev.libC' },
      { packageId: 'dev.alreadyActive' },
    ]);
    const libC = makeMod('dev.libC', [
      { packageId: 'dev.libB' },
      {
        packageId: 'dev.missingDeep',
        displayName: 'Missing Deep',
        workshopId: '333444',
      },
    ]);
    const alreadyActive = makeMod('dev.alreadyActive');

    const catalogById = Object.fromEntries(
      [modA, libB, libC, alreadyActive].map((m) => [m.packageIdLower, m])
    );

    const plan = planSmartActivation({
      targetIds: ['dev.modA', 'dev.modA', 'dev.alreadyActive'],
      activeIds: ['dev.alreadyactive'],
      catalogById,
    });

    expect(plan.requestedIds).toEqual(['dev.moda']);
    expect(plan.needsPreview).toBe(true);
    expect(plan.inactiveRequirements).toEqual([
      {
        packageId: 'dev.libB',
        packageIdLower: 'dev.libb',
        name: 'dev.libB',
        requiredBy: ['dev.moda', 'dev.libc'],
        depth: 1,
      },
      {
        packageId: 'dev.libC',
        packageIdLower: 'dev.libc',
        name: 'dev.libC',
        requiredBy: ['dev.libb'],
        depth: 2,
      },
    ]);
    expect(plan.missingRequirements).toEqual([
      {
        packageId: 'dev.missingDirect',
        packageIdLower: 'dev.missingdirect',
        displayName: 'Missing Direct',
        requiredBy: ['dev.moda'],
        depth: 1,
        workshopId: '111222',
        steamWebUrl:
          'https://steamcommunity.com/sharedfiles/filedetails/?id=111222',
        steamClientUrl: 'steam://url/CommunityFilePage/111222',
        searchUrl:
          'https://steamcommunity.com/workshop/browse/?appid=294100&searchtext=Missing%20Direct',
      },
      {
        packageId: 'dev.missingDeep',
        packageIdLower: 'dev.missingdeep',
        displayName: 'Missing Deep',
        requiredBy: ['dev.libc'],
        depth: 3,
        workshopId: '333444',
        steamWebUrl:
          'https://steamcommunity.com/sharedfiles/filedetails/?id=333444',
        steamClientUrl: 'steam://url/CommunityFilePage/333444',
        searchUrl:
          'https://steamcommunity.com/workshop/browse/?appid=294100&searchtext=Missing%20Deep',
      },
    ]);

    // Single-array activation produces one undoable history frame
    const nextIds = buildSmartActivationIds(
      ['dev.alreadyactive'],
      plan.requestedIds,
      ['dev.libb', 'dev.libc']
    );
    expect(nextIds).toEqual([
      'dev.alreadyactive',
      'dev.libb',
      'dev.libc',
      'dev.moda',
    ]);
    const h0 = reduceLoadOrder(emptyHistory, {
      type: 'reset',
      ids: ['dev.alreadyactive'],
    });
    const h1 = reduceLoadOrder(h0, { type: 'commit', ids: nextIds });
    expect(h1.past).toHaveLength(1);
    expect(reduceLoadOrder(h1, { type: 'undo' }).activeIds).toEqual([
      'dev.alreadyactive',
    ]);
  });

  it('plans smart deactivation with transitive fixed-point orphans and protects shared, manual, official, and locked deps', () => {
    const core = makeMod('Ludeon.RimWorld', [], 'official');
    const lockedLib = makeMod('dev.lockedLib');
    const sharedLib = makeMod('dev.sharedLib');
    const manualLib = makeMod('dev.manualLib');
    const manualSubLib = makeMod('dev.manualSubLib');
    const orphanChild = makeMod('dev.orphanChild');
    const orphanMid = makeMod('dev.orphanMid', [
      { packageId: 'dev.orphanChild' },
    ]);
    const otherMod = makeMod('dev.otherMod', [{ packageId: 'dev.sharedLib' }]);
    const manualMod = makeMod('dev.manualLib', [
      { packageId: 'dev.manualSubLib' },
    ]);
    const targetMod = makeMod('dev.targetMod', [
      { packageId: 'Ludeon.RimWorld' },
      { packageId: 'dev.lockedLib' },
      { packageId: 'dev.sharedLib' },
      { packageId: 'dev.manualLib' },
      { packageId: 'dev.orphanMid' },
    ]);
    const dependentMod = makeMod('dev.dependentMod', [
      { packageId: 'dev.targetMod' },
    ]);

    const catalogById = Object.fromEntries(
      [
        core,
        lockedLib,
        sharedLib,
        manualMod,
        manualSubLib,
        orphanChild,
        orphanMid,
        otherMod,
        targetMod,
        dependentMod,
      ].map((m) => [m.packageIdLower, m])
    );
    // Replace manualLib entry with manualMod (same packageIdLower)
    catalogById[manualLib.packageIdLower] = manualMod;

    const activeIds = [
      'ludeon.rimworld',
      'dev.lockedlib',
      'dev.sharedlib',
      'dev.manuallib',
      'dev.manualsublib',
      'dev.orphanchild',
      'dev.orphanmid',
      'dev.othermod',
      'dev.targetmod',
      'dev.dependentmod',
    ];
    const modMeta: Record<string, ModUserMeta> = {
      'dev.lockedlib': { tags: [], protection: { lockDeactivate: true } },
    };
    const manuallyEnabledIds = new Set(['dev.manuallib']);

    const plan = planSmartDeactivation({
      targetIds: ['dev.targetMod'],
      activeIds,
      catalogById,
      manuallyEnabledIds,
      modMeta,
    });

    expect(plan.needsPreview).toBe(true);
    expect(plan.activeDependents).toEqual(['dev.dependentmod']);
    expect(plan.orphanedDependencies.map((o) => o.packageIdLower)).toEqual([
      'dev.orphanmid',
      'dev.orphanchild',
    ]);
    expect(plan.protectedShared.map((p) => p.packageIdLower)).toEqual([
      'dev.sharedlib',
      'dev.manualsublib',
    ]);
    expect(plan.protectedManual.map((p) => p.packageIdLower)).toEqual([
      'dev.manuallib',
    ]);

    const nextIds = buildSmartDeactivationIds(
      activeIds,
      plan.targetIds,
      plan.orphanedDependencies.map((o) => o.packageIdLower)
    );
    expect(nextIds).toEqual([
      'ludeon.rimworld',
      'dev.lockedlib',
      'dev.sharedlib',
      'dev.manuallib',
      'dev.manualsublib',
      'dev.othermod',
      'dev.dependentmod',
    ]);
    const h0 = reduceLoadOrder(emptyHistory, { type: 'reset', ids: activeIds });
    const h1 = reduceLoadOrder(h0, { type: 'commit', ids: nextIds });
    expect(reduceLoadOrder(h1, { type: 'undo' }).activeIds).toEqual(activeIds);
  });

  it('computes active orphan IDs for is:orphan and persists auto-enabled deps safely', () => {
    const core = makeMod('Ludeon.RimWorld', [], 'official');
    const libUsed = makeMod('dev.libUsed');
    const libOrphan = makeMod('dev.libOrphan');
    const libLocked = makeMod('dev.libLocked');
    const manualMod = makeMod('dev.manualMod', [{ packageId: 'dev.libUsed' }]);

    const catalogById = Object.fromEntries(
      [core, libUsed, libOrphan, libLocked, manualMod].map((m) => [
        m.packageIdLower,
        m,
      ])
    );

    const orphans = computeActiveOrphanIds({
      activeIds: Object.keys(catalogById),
      catalogById,
      manuallyEnabledIds: new Set(['dev.manualmod']),
      modMeta: {
        'dev.liblocked': { tags: [], protection: { lockDeactivate: true } },
      },
    });
    expect([...orphans]).toEqual(['dev.liborphan']);

    const storage = createMemoryStorage();
    saveAutoEnabledDeps(['Dev.LibOrphan', 'dev.libused', 'dev.liborphan'], storage);
    expect(storage.store[AUTO_ENABLED_DEPS_STORAGE_KEY]).toBeDefined();
    expect([...loadAutoEnabledDeps(storage)]).toEqual([
      'dev.liborphan',
      'dev.libused',
    ]);

    expect([...loadAutoEnabledDeps(createMemoryStorage({ [AUTO_ENABLED_DEPS_STORAGE_KEY]: 'bad' }))]).toEqual([]);
    expect([...loadAutoEnabledDeps(null)]).toEqual([]);
  });
});
