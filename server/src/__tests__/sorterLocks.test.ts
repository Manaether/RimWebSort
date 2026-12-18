import { describe, expect, it } from 'vitest';
import { sortLoadOrder } from '../engine/sorter.js';
import type { ModRecord, RimSortDbs } from '../types.js';

function mod(id: string, name: string, extra: Partial<ModRecord> = {}): ModRecord {
  const lower = id.toLowerCase();
  return {
    modKey: `workshop:${lower}`,
    packageId: id,
    packageIdLower: lower,
    name,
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
    source: extra.source ?? 'workshop',
    path: `C:\\mods\\${lower}`,
    folderName: lower,
    hasPreview: false,
    sizeBytes: 1,
    mtimeMs: 1,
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

function emptyDbs(): RimSortDbs {
  return {
    communityRules: {},
    steamByWorkshopId: {},
    steamByPackageId: {},
    noVersionWarning: new Set(),
    replacementsByPackageId: {},
    replacementsByWorkshopId: {},
    rimSortUserRules: {},
    ignoredMods: new Set(),
    status: {
      enabled: true,
      communityRulesCount: 0,
      steamDbCount: 0,
      noVersionWarningCount: 0,
      useThisInsteadCount: 0,
      rimSortUserRulesCount: 0,
      rimSortModlistsCount: 0,
      warnings: [],
    },
  };
}

describe('sorter pinning and lock conflicts', () => {
  it('keeps pinned mods at their exact original index while sorting unlocked mods around them', () => {
    const catalog: Record<string, ModRecord> = {
      'ludeon.rimworld': mod('ludeon.rimworld', 'Core', { source: 'official' }),
      'mod.framework': mod('mod.framework', 'Framework'),
      'mod.pinned': mod('mod.pinned', 'Pinned Utility'),
      'mod.addon': mod('mod.addon', 'Addon', { loadAfter: ['mod.framework'] }),
    };

    const res = sortLoadOrder({
      activeIds: ['mod.addon', 'mod.pinned', 'mod.framework', 'ludeon.rimworld'],
      catalogById: catalog,
      rimSortDbs: emptyDbs(),
      userRules: { rules: {}, ignoredMods: [] },
      tieBreaker: 'preserveOrder',
      pinnedIds: ['mod.pinned'],
    });

    expect(res.sortedIds).toEqual([
      'ludeon.rimworld',
      'mod.pinned',
      'mod.framework',
      'mod.addon',
    ]);
    expect(res.sortedIds[1]).toBe('mod.pinned');
    expect(res.pinnedIds).toEqual(['mod.pinned']);
    expect(res.moved.some((m) => m.packageIdLower === 'mod.pinned')).toBe(false);
    expect(res.lockConflicts).toEqual([]);
  });

  it('reports lockConflicts for violated dependency, loadAfter, loadBefore, and official DLC rules', () => {
    const catalog: Record<string, ModRecord> = {
      'ludeon.rimworld': mod('ludeon.rimworld', 'Core', { source: 'official' }),
      'ludeon.rimworld.royalty': mod('ludeon.rimworld.royalty', 'Royalty', { source: 'official' }),
      'mod.framework': mod('mod.framework', 'Framework'),
      'mod.addon': mod('mod.addon', 'Addon', {
        dependencies: [{ packageId: 'mod.framework', packageIdLower: 'mod.framework' }],
        loadAfter: ['mod.framework'],
      }),
      'mod.early': mod('mod.early', 'Early Tweaks', {
        loadBefore: ['mod.late'],
      }),
      'mod.late': mod('mod.late', 'Late Patch'),
    };

    // Pin Addon at index 0 (before Core, Royalty, and its dependency Framework)
    // and pin Early Tweaks at the end (after Late Patch).
    const res = sortLoadOrder({
      activeIds: [
        'mod.addon',
        'ludeon.rimworld.royalty',
        'ludeon.rimworld',
        'mod.framework',
        'mod.late',
        'mod.early',
      ],
      catalogById: catalog,
      rimSortDbs: emptyDbs(),
      userRules: { rules: {}, ignoredMods: [] },
      tieBreaker: 'preserveOrder',
      pinnedIds: ['mod.addon', 'ludeon.rimworld.royalty', 'mod.early'],
    });

    expect(res.sortedIds[0]).toBe('mod.addon');
    expect(res.sortedIds[1]).toBe('ludeon.rimworld.royalty');
    expect(res.sortedIds[5]).toBe('mod.early');
    expect(res.pinnedIds).toEqual(['mod.addon', 'ludeon.rimworld.royalty', 'mod.early']);

    expect(res.lockConflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          lockedModId: 'mod.addon',
          lockedModName: 'Addon',
          lockedIndex: 0,
          relatedModId: 'mod.framework',
          relatedModName: 'Framework',
          direction: 'mustLoadAfter',
        }),
        expect.objectContaining({
          lockedModId: 'mod.addon',
          lockedIndex: 0,
          relatedModId: 'ludeon.rimworld',
          direction: 'mustLoadAfter',
        }),
        expect.objectContaining({
          lockedModId: 'ludeon.rimworld.royalty',
          lockedModName: 'Royalty',
          lockedIndex: 1,
          relatedModId: 'ludeon.rimworld',
          relatedModName: 'Core',
          direction: 'mustLoadAfter',
        }),
        expect.objectContaining({
          lockedModId: 'mod.early',
          lockedModName: 'Early Tweaks',
          lockedIndex: 5,
          relatedModId: 'mod.late',
          relatedModName: 'Late Patch',
          direction: 'mustLoadBefore',
        }),
      ])
    );

    // Every conflict has a non-empty readable reason and is deduplicated
    const keys = res.lockConflicts!.map(
      (c) => `${c.lockedModId}:${c.relatedModId}:${c.direction}`
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const conflict of res.lockConflicts!) {
      expect(conflict.reason.length).toBeGreaterThan(0);
    }
  });

  it('leaves sorting behavior unchanged and omits lock fields when no active mods are pinned', () => {
    const catalog: Record<string, ModRecord> = {
      'ludeon.rimworld': mod('ludeon.rimworld', 'Core', { source: 'official' }),
      'mod.a': mod('mod.a', 'Alpha'),
      'mod.b': mod('mod.b', 'Beta', { loadAfter: ['mod.a'] }),
    };

    const baseline = sortLoadOrder({
      activeIds: ['mod.b', 'mod.a', 'ludeon.rimworld'],
      catalogById: catalog,
      rimSortDbs: emptyDbs(),
      userRules: { rules: {}, ignoredMods: [] },
      tieBreaker: 'preserveOrder',
    });

    const withInactivePin = sortLoadOrder({
      activeIds: ['mod.b', 'mod.a', 'ludeon.rimworld'],
      catalogById: catalog,
      rimSortDbs: emptyDbs(),
      userRules: { rules: {}, ignoredMods: [] },
      tieBreaker: 'preserveOrder',
      pinnedIds: ['mod.inactive'],
    });

    expect(baseline.sortedIds).toEqual(['ludeon.rimworld', 'mod.a', 'mod.b']);
    expect(baseline.pinnedIds).toBeUndefined();
    expect(baseline.lockConflicts).toBeUndefined();
    expect(withInactivePin).toEqual(baseline);
  });
});
