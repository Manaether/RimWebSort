import { describe, expect, it } from 'vitest';
import type { ModPack, ModRecord, ModUserMeta } from '#shared';
import { emptyHistory, reduceLoadOrder } from '../hooks/useLoadOrder';
import {
  buildEnableModPackIds,
  buildRemoveModPackIds,
  createModPack,
  deleteModPack,
  planEnableModPack,
  planRemoveModPack,
  updateModPack,
} from './modPacks';

function makeMod(
  id: string,
  opts: {
    name?: string;
    deps?: string[];
    source?: ModRecord['source'];
    workshopId?: string;
  } = {}
): ModRecord {
  const lower = id.toLowerCase();
  return {
    modKey: `${opts.source || 'workshop'}:${lower}`,
    packageId: id,
    packageIdLower: lower,
    name: opts.name || id,
    authors: ['Author'],
    description: '',
    supportedVersions: ['1.6'],
    versionFolders: [],
    dependencies: (opts.deps || []).map((d) => ({
      packageId: d,
      packageIdLower: d.toLowerCase(),
      displayName: d,
    })),
    loadBefore: [],
    loadAfter: [],
    forceLoadBefore: [],
    forceLoadAfter: [],
    incompatibleWith: [],
    workshopId: opts.workshopId,
    source: opts.source || 'workshop',
    path: `/mods/${lower}`,
    folderName: lower,
    hasPreview: false,
    sizeBytes: 1024,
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

describe('modPacks CRUD', () => {
  it('creates, updates, and deletes packs with deduplicated lowercase IDs and unique IDs', () => {
    const t0 = '2026-12-18T00:00:00.000Z';
    const t1 = '2026-12-18T01:00:00.000Z';

    let packs = createModPack(
      [],
      {
        name: 'Medieval Run',
        description: 'Low-tech playthrough',
        modIds: ['Mod.Alpha', 'mod.alpha', 'Mod.Beta'],
        color: '#f59e0b',
      },
      t0
    );
    expect(packs).toHaveLength(1);
    expect(packs[0]).toEqual({
      id: 'medieval-run',
      name: 'Medieval Run',
      description: 'Low-tech playthrough',
      modIds: ['mod.alpha', 'mod.beta'],
      color: '#f59e0b',
      createdAt: t0,
      updatedAt: t0,
    });

    packs = createModPack(
      packs,
      { name: 'Medieval Run', modIds: ['Mod.Gamma'] },
      t0
    );
    expect(packs[1].id).toBe('medieval-run-2');

    packs = updateModPack(
      packs,
      'medieval-run',
      {
        name: 'Medieval Revised',
        modIds: ['Mod.Alpha', 'Mod.Delta'],
        color: undefined,
      },
      t1
    );
    expect(packs[0]).toEqual({
      id: 'medieval-run',
      name: 'Medieval Revised',
      description: 'Low-tech playthrough',
      modIds: ['mod.alpha', 'mod.delta'],
      createdAt: t0,
      updatedAt: t1,
    });

    packs = deleteModPack(packs, 'medieval-run-2');
    expect(packs.map((p) => p.id)).toEqual(['medieval-run']);
  });
});

describe('planEnableModPack & single-step undo', () => {
  it('previews recursive dependencies, missing members, and applies enable in one undoable step', () => {
    const catalogById: Record<string, ModRecord> = {
      'ludeon.rimworld': makeMod('Ludeon.RimWorld', { name: 'Core', source: 'official' }),
      'dep.base': makeMod('dep.base', { name: 'Base Lib' }),
      'dep.mid': makeMod('dep.mid', { name: 'Mid Framework', deps: ['dep.base', 'dep.missing'] }),
      'pack.one': makeMod('pack.one', { name: 'Pack One', deps: ['dep.mid'] }),
      'pack.two': makeMod('pack.two', { name: 'Pack Two' }),
    };

    const pack: ModPack = {
      id: 've',
      name: 'Vanilla Expanded',
      description: '',
      modIds: ['ludeon.rimworld', 'pack.one', 'pack.two', 'pack.notinstalled'],
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };

    const plan = planEnableModPack({
      pack,
      activeIds: ['ludeon.rimworld'],
      catalogById,
    });

    expect(plan.alreadyActiveIds).toEqual(['ludeon.rimworld']);
    expect(plan.toEnableIds).toEqual(['pack.one', 'pack.two']);
    expect(plan.missingPackIds).toEqual(['pack.notinstalled']);
    expect(plan.inactiveDependencies.map((d) => d.packageIdLower)).toEqual([
      'dep.mid',
      'dep.base',
    ]);
    expect(plan.missingDependencies.map((d) => d.packageIdLower)).toEqual(['dep.missing']);

    const nextIds = buildEnableModPackIds(
      ['ludeon.rimworld'],
      plan.toEnableIds,
      plan.inactiveDependencies.map((d) => d.packageIdLower)
    );
    expect(nextIds).toEqual([
      'ludeon.rimworld',
      'dep.mid',
      'dep.base',
      'pack.one',
      'pack.two',
    ]);

    const s0 = reduceLoadOrder(emptyHistory, { type: 'reset', ids: ['ludeon.rimworld'] });
    const s1 = reduceLoadOrder(s0, { type: 'commit', ids: nextIds });
    expect(s1.activeIds).toEqual(nextIds);
    expect(reduceLoadOrder(s1, { type: 'undo' }).activeIds).toEqual(['ludeon.rimworld']);
  });
});

describe('planRemoveModPack & single-step undo', () => {
  it('protects shared pack members and lockDeactivate mods, detects outside dependents, and removes in one undoable step', () => {
    const catalogById: Record<string, ModRecord> = {
      'ludeon.rimworld': makeMod('Ludeon.RimWorld', { name: 'Core', source: 'official' }),
      'shared.lib': makeMod('shared.lib', { name: 'Shared Library' }),
      'locked.mod': makeMod('locked.mod', { name: 'Locked Mod' }),
      'pack.only': makeMod('pack.only', { name: 'Pack Only Mod' }),
      'outside.consumer': makeMod('outside.consumer', {
        name: 'Outside Consumer',
        deps: ['pack.only'],
      }),
    };

    const packA: ModPack = {
      id: 'pack-a',
      name: 'Medieval',
      description: '',
      modIds: ['shared.lib', 'locked.mod', 'pack.only'],
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const packB: ModPack = {
      id: 'pack-b',
      name: 'Vanilla Expanded',
      description: '',
      modIds: ['shared.lib'],
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const inactivePack: ModPack = {
      id: 'pack-c',
      name: 'Inactive Pack',
      description: '',
      modIds: ['inactive.alpha', 'inactive.beta'],
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };

    const modMeta: Record<string, ModUserMeta> = {
      'locked.mod': { tags: [], protection: { lockDeactivate: true } },
    };

    const initialActive = [
      'ludeon.rimworld',
      'shared.lib',
      'locked.mod',
      'pack.only',
      'outside.consumer',
    ];

    const plan = planRemoveModPack({
      pack: packA,
      allPacks: [packA, packB, inactivePack],
      activeIds: initialActive,
      catalogById,
      modMeta,
    });

    expect(plan.activeMemberIds).toEqual(['shared.lib', 'locked.mod', 'pack.only']);
    expect(plan.sharedWithOtherPacks).toEqual([
      {
        idLower: 'shared.lib',
        name: 'Shared Library',
        sharedByPacks: ['Vanilla Expanded'],
      },
    ]);
    expect(plan.lockedIds).toEqual(['locked.mod']);
    expect(plan.safeToRemoveIds).toEqual(['pack.only']);
    expect(plan.activeDependents).toEqual(['outside.consumer']);

    // Inactive pack does not count as sharing active membership
    const planWithOnlyInactiveOther = planRemoveModPack({
      pack: packA,
      allPacks: [packA, inactivePack],
      activeIds: ['ludeon.rimworld', 'pack.only'],
      catalogById,
      modMeta,
    });
    expect(planWithOnlyInactiveOther.safeToRemoveIds).toEqual(['pack.only']);
    expect(planWithOnlyInactiveOther.sharedWithOtherPacks).toEqual([]);

    const nextIds = buildRemoveModPackIds(initialActive, plan.safeToRemoveIds);
    expect(nextIds).toEqual([
      'ludeon.rimworld',
      'shared.lib',
      'locked.mod',
      'outside.consumer',
    ]);

    const s0 = reduceLoadOrder(emptyHistory, { type: 'reset', ids: initialActive });
    const s1 = reduceLoadOrder(s0, { type: 'commit', ids: nextIds });
    expect(reduceLoadOrder(s1, { type: 'undo' }).activeIds).toEqual(initialActive);
  });
});
