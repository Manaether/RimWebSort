import { describe, expect, it } from 'vitest';
import type { ModRecord, ModUserMeta } from '../types';
import { classifySelection } from '../components/BulkModActions';
import {
  BULK_COLOR_SWATCHES,
  buildBulkColorPatches,
  buildBulkTagPatches,
  planBulkTargets,
  runBulkQueue,
} from './bulkOperations';

function mod(id: string, source: ModRecord['source']): ModRecord {
  const lower = id.toLowerCase();
  return {
    modKey: `${source}:${lower}`,
    packageId: id,
    packageIdLower: lower,
    name: id,
    authors: [],
    description: '',
    supportedVersions: ['1.7'],
    versionFolders: [],
    dependencies: [],
    loadBefore: [],
    loadAfter: [],
    forceLoadBefore: [],
    forceLoadAfter: [],
    incompatibleWith: [],
    source,
    path: `C:\\mods\\${lower}`,
    folderName: lower,
    hasPreview: false,
    sizeBytes: 100,
    mtimeMs: 1,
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

describe('planBulkTargets', () => {
  const core = mod('ludeon.rimworld', 'official');
  const localMod = mod('local.mod', 'local');
  const wsMod = mod('ws.mod', 'workshop');
  const catalog: Record<string, ModRecord> = {
    'ludeon.rimworld': core,
    'local.mod': localMod,
    'ws.mod': wsMod,
  };

  it('plans metadata operations for all installed mods and skips missing ones with deduplication', () => {
    for (const kind of ['add_tag', 'remove_tag', 'set_color', 'clear_color'] as const) {
      const plan = planBulkTargets(
        kind,
        ['ludeon.rimworld', 'LOCAL.MOD', 'local.mod', 'missing.mod', 'ws.mod'],
        catalog
      );
      expect(plan.eligible).toEqual([core, localMod, wsMod]);
      expect(plan.skipped).toEqual([
        { idLower: 'missing.mod', name: 'missing.mod', reason: 'Mod is not installed on disk' },
      ]);
    }
  });

  it('plans freeze only for workshop mods and explains skip reasons for official, local, and missing', () => {
    const plan = planBulkTargets(
      'freeze',
      ['ludeon.rimworld', 'local.mod', 'ws.mod', 'missing.mod'],
      catalog
    );
    expect(plan.eligible).toEqual([wsMod]);
    expect(plan.skipped).toEqual([
      {
        idLower: 'ludeon.rimworld',
        name: 'ludeon.rimworld',
        reason: 'Official DLC/Core cannot be frozen',
      },
      { idLower: 'local.mod', name: 'local.mod', reason: 'Already a local copy' },
      { idLower: 'missing.mod', name: 'missing.mod', reason: 'Mod is not installed on disk' },
    ]);
  });

  it('plans texture operations for local and workshop mods while skipping official and missing', () => {
    for (const kind of ['texture_optimize', 'texture_restore'] as const) {
      const plan = planBulkTargets(
        kind,
        ['ludeon.rimworld', 'local.mod', 'ws.mod', 'missing.mod'],
        catalog
      );
      expect(plan.eligible).toEqual([localMod, wsMod]);
      expect(plan.skipped).toEqual([
        {
          idLower: 'ludeon.rimworld',
          name: 'ludeon.rimworld',
          reason: 'Official DLC/Core textures are skipped',
        },
        { idLower: 'missing.mod', name: 'missing.mod', reason: 'Mod is not installed on disk' },
      ]);
    }
  });
});

describe('bulk tag and color patch builders', () => {
  const m1 = mod('mod.one', 'workshop');
  const m2 = mod('mod.two', 'local');

  it('builds immutable tag add/remove patches and skips unchanged mods', () => {
    const modMeta: Record<string, ModUserMeta> = {
      'mod.one': { tags: ['combat', 'ui'], notes: 'Keep', favorite: true },
    };
    const snapshot = structuredClone(modMeta);

    const added = buildBulkTagPatches([m1, m2], modMeta, 'add', ' #combat ');
    expect(added.changedIds).toEqual(['mod.two']);
    expect(added.skippedIds).toEqual(['mod.one']);
    expect(added.patches).toEqual({
      'mod.two': { tags: ['combat'] },
    });

    const removed = buildBulkTagPatches([m1, m2], modMeta, 'remove', 'combat');
    expect(removed.changedIds).toEqual(['mod.one']);
    expect(removed.skippedIds).toEqual(['mod.two']);
    expect(removed.patches['mod.one']).toEqual({
      tags: ['ui'],
      notes: 'Keep',
      favorite: true,
    });
    expect(modMeta).toEqual(snapshot);
  });

  it('builds immutable color set/clear patches using curated swatches and skips unchanged mods', () => {
    const swatch = BULK_COLOR_SWATCHES[0].hex;
    const modMeta: Record<string, ModUserMeta> = {
      'mod.one': { tags: ['ui'], color: swatch, protection: { lockMove: true } },
    };
    const snapshot = structuredClone(modMeta);

    const setRes = buildBulkColorPatches([m1, m2], modMeta, swatch);
    expect(setRes.changedIds).toEqual(['mod.two']);
    expect(setRes.skippedIds).toEqual(['mod.one']);
    expect(setRes.patches['mod.two']).toEqual({ tags: [], color: swatch });

    const clearRes = buildBulkColorPatches([m1, m2], modMeta, undefined);
    expect(clearRes.changedIds).toEqual(['mod.one']);
    expect(clearRes.skippedIds).toEqual(['mod.two']);
    expect(clearRes.patches['mod.one']).toEqual({
      tags: ['ui'],
      protection: { lockMove: true },
    });
    expect('color' in clearRes.patches['mod.one']).toBe(false);
    expect(modMeta).toEqual(snapshot);
  });
});

describe('runBulkQueue', () => {
  it('runs sequentially, isolates per-item failures, and continues remaining items', async () => {
    const events: Array<[number, string, string | undefined]> = [];
    const items = ['a', 'b', 'c'];

    const res = await runBulkQueue(
      items,
      async (item) => {
        if (item === 'b') throw new Error('Network error');
        return `ok:${item}`;
      },
      {
        onItemUpdate: (idx, status, detail) => events.push([idx, status, detail]),
      }
    );

    expect(res).toEqual({
      succeeded: 2,
      skipped: 0,
      failed: 1,
      errors: [{ index: 1, message: 'Network error' }],
    });
    expect(events).toEqual([
      [0, 'running', undefined],
      [0, 'done', 'ok:a'],
      [1, 'running', undefined],
      [1, 'error', 'Network error'],
      [2, 'running', undefined],
      [2, 'done', 'ok:c'],
    ]);
  });

  it('marks remaining items as skipped when cancelled', async () => {
    let cancelled = false;
    const events: Array<[number, string, string | undefined]> = [];
    const items = ['a', 'b', 'c'];

    const res = await runBulkQueue(
      items,
      async (item) => {
        if (item === 'a') cancelled = true;
        return `done:${item}`;
      },
      {
        isCancelled: () => cancelled,
        onItemUpdate: (idx, status, detail) => events.push([idx, status, detail]),
      }
    );

    expect(res).toEqual({
      succeeded: 1,
      skipped: 2,
      failed: 0,
      errors: [],
    });
    expect(events).toEqual([
      [0, 'running', undefined],
      [0, 'done', 'done:a'],
      [1, 'skipped', 'Cancelled'],
      [2, 'skipped', 'Cancelled'],
    ]);
  });
});

describe('classifySelection with delete locks', () => {
  const core = mod('ludeon.rimworld', 'official');
  const unlockedWs = mod('ws.unlocked', 'workshop');
  const lockedWs = mod('ws.locked', 'workshop');
  const lockedLocal = mod('local.locked', 'local');
  const catalog = {
    'ludeon.rimworld': core,
    'ws.unlocked': unlockedWs,
    'ws.locked': lockedWs,
    'local.locked': lockedLocal,
  };

  it('excludes delete-locked mods when modMeta is provided and tracks skippedLockedCount', () => {
    const selected = new Set(['ludeon.rimworld', 'ws.unlocked', 'ws.locked', 'local.locked']);
    const modMeta: Record<string, ModUserMeta> = {
      'ws.locked': { tags: [], protection: { lockDelete: true } },
      'local.locked': { tags: [], protection: { lockDelete: true, lockMove: true } },
      'ws.unlocked': { tags: [], protection: { lockMove: true } },
    };

    expect(classifySelection(selected, catalog, modMeta)).toEqual({
      deletable: [unlockedWs],
      workshop: [unlockedWs],
      skippedOfficialCount: 1,
      skippedLockedCount: 2,
    });
  });

  it('remains backward-compatible when modMeta is omitted', () => {
    const selected = new Set(['ludeon.rimworld', 'ws.unlocked']);
    expect(classifySelection(selected, catalog)).toEqual({
      deletable: [unlockedWs],
      workshop: [unlockedWs],
      skippedOfficialCount: 1,
    });
  });
});
