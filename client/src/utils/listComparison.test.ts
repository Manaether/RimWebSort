import { describe, expect, it } from 'vitest';
import type { DiagnosticsResult, ModRecord, ReplacementHint } from '../types';
import {
  applySelectiveMerge,
  compareModLists,
  type ComparableModList,
} from './listComparison';

function mod(id: string, name: string, mtimeMs = 1_000): ModRecord {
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
    source: 'workshop',
    path: `C:\\mods\\${lower}`,
    folderName: lower,
    hasPreview: false,
    sizeBytes: 1,
    mtimeMs,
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

function makeDiagnostics(replacementsByMod: Record<string, ReplacementHint>): DiagnosticsResult {
  return {
    issues: [],
    counts: {
      errors: 0,
      warnings: 0,
      info: 0,
      missingDeps: 0,
      inactiveDeps: 0,
      outdated: 0,
      incompatibilities: 0,
      loadOrder: 0,
      duplicates: 0,
      replacements: Object.keys(replacementsByMod).length,
    },
    issuesByMod: {},
    versionStatusByMod: {},
    missingDeps: [],
    inactiveDeps: [],
    transitiveInactiveDeps: [],
    dependentsByMod: {},
    replacementsByMod,
  };
}

describe('compareModLists', () => {
  it('detects added, removed, reordered, unchanged, and version certainty accurately', () => {
    const catalog = {
      'ludeon.rimworld': mod('ludeon.rimworld', 'Core'),
      'mod.a': mod('mod.a', 'Alpha'),
      'mod.b': mod('mod.b', 'Beta'),
      'mod.c': mod('mod.c', 'Gamma'),
      'mod.d': mod('mod.d', 'Delta'),
    };

    const base: ComparableModList = {
      id: 'base',
      name: 'Base',
      kind: 'snapshot',
      activeMods: ['ludeon.rimworld', 'mod.a', 'mod.b', 'mod.removed'],
      gameVersion: '1.7.4100',
      modVersions: {
        'ludeon.rimworld': '1.7.4100',
        'mod.a': '1.0.0',
      },
    };

    const target: ComparableModList = {
      id: 'target',
      name: 'Target',
      kind: 'snapshot',
      activeMods: ['ludeon.rimworld', 'mod.b', 'mod.a', 'mod.d'],
      gameVersion: '1.7.4100',
      modVersions: {
        'ludeon.rimworld': '1.7.4100',
        'mod.a': '1.0.0',
      },
    };

    const res = compareModLists({ base, target, catalogById: catalog });

    expect(res.gameVersionCertainty).toBe('confirmed_match');
    expect(res.added.map((i) => i.id)).toEqual(['mod.d']);
    expect(res.removed.map((i) => i.id)).toEqual(['mod.removed']);
    expect(res.reordered).toEqual([
      expect.objectContaining({
        id: 'mod.b',
        baseIndex: 2,
        targetIndex: 1,
        delta: -1,
        versionCertainty: 'unrecorded',
      }),
      expect.objectContaining({
        id: 'mod.a',
        baseIndex: 1,
        targetIndex: 2,
        delta: 1,
        versionCertainty: 'confirmed_match',
      }),
    ]);
    expect(res.unchanged).toEqual([
      expect.objectContaining({
        id: 'ludeon.rimworld',
        index: 0,
        versionCertainty: 'confirmed_match',
      }),
    ]);
    expect(res.counts.confirmedVersionMatchCount).toBe(2);
    expect(res.counts.unrecordedVersionCount).toBe(3); // mod.b + mod.d + mod.removed
  });

  it('flags gameVersion as version_changed or unrecorded when differing or missing', () => {
    const mismatch = compareModLists({
      base: { id: 'b', name: 'B', kind: 'draft', activeMods: [], gameVersion: '1.7' },
      target: { id: 't', name: 'T', kind: 'profile', activeMods: [], gameVersion: '1.6' },
      catalogById: {},
    });
    expect(mismatch.gameVersionCertainty).toBe('version_changed');

    const unrecorded = compareModLists({
      base: { id: 'b', name: 'B', kind: 'draft', activeMods: [], gameVersion: '1.7' },
      target: { id: 't', name: 'T', kind: 'profile', activeMods: [] },
      catalogById: {},
    });
    expect(unrecorded.gameVersionCertainty).toBe('unrecorded');
  });

  it('detects updated mods via recorded modVersions and via mtimeMs > updatedAt without falsely claiming confirmed_match', () => {
    const oldTs = '2026-12-01T00:00:00Z';
    const newerMtime = Date.parse('2026-12-10T00:00:00Z');
    const olderMtime = Date.parse('2026-11-20T00:00:00Z');

    const catalog = {
      'mod.ver': mod('mod.ver', 'Versioned Mod', olderMtime),
      'mod.disk': mod('mod.disk', 'Disk Modified Mod', newerMtime),
      'mod.same': mod('mod.same', 'Unmodified Mod', olderMtime),
    };

    const res = compareModLists({
      base: {
        id: 'draft',
        name: 'Draft',
        kind: 'draft',
        activeMods: ['mod.ver', 'mod.disk', 'mod.same'],
        modVersions: { 'mod.ver': '1.2.0' },
      },
      target: {
        id: 'profile',
        name: 'Saved Profile',
        kind: 'profile',
        activeMods: ['mod.ver', 'mod.disk', 'mod.same'],
        updatedAt: oldTs,
        modVersions: { 'mod.ver': '1.1.0' },
      },
      catalogById: catalog,
    });

    expect(res.updated).toHaveLength(2);
    expect(res.updated[0]).toMatchObject({
      id: 'mod.ver',
      baseVersion: '1.2.0',
      targetVersion: '1.1.0',
      versionCertainty: 'version_changed',
    });
    expect(res.updated[1]).toMatchObject({
      id: 'mod.disk',
      versionCertainty: 'unrecorded',
    });
    expect(res.counts.confirmedVersionMatchCount).toBe(0);
    expect(res.counts.unrecordedVersionCount).toBe(2); // mod.disk + mod.same
  });

  it('detects replaced pairs across lists and available_upgrade hints', () => {
    const hintPair: ReplacementHint = {
      oldPackageIdLower: 'mod.old',
      newWorkshopId: '999',
      newName: 'Mod New',
      newAuthor: 'Author',
      newPackageId: 'mod.new',
      newVersions: ['1.7'],
      steamWebUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=999',
      steamClientUrl: 'steam://url/CommunityFilePage/999',
    };
    const hintAvailable: ReplacementHint = {
      oldPackageIdLower: 'mod.legacy',
      newWorkshopId: '888',
      newName: 'Mod Modern',
      newAuthor: 'Author',
      newPackageId: 'mod.modern',
      newVersions: ['1.7'],
      steamWebUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=888',
      steamClientUrl: 'steam://url/CommunityFilePage/888',
    };

    const res = compareModLists({
      base: {
        id: 'base',
        name: 'Base',
        kind: 'draft',
        activeMods: ['mod.old', 'mod.legacy'],
      },
      target: {
        id: 'target',
        name: 'Target',
        kind: 'profile',
        activeMods: ['mod.new', 'mod.legacy'],
      },
      catalogById: {
        'mod.old': mod('mod.old', 'Mod Old'),
        'mod.new': mod('mod.new', 'Mod New'),
        'mod.legacy': mod('mod.legacy', 'Mod Legacy'),
      },
      diagnostics: makeDiagnostics({
        'mod.old': hintPair,
        'mod.legacy': hintAvailable,
      }),
    });

    expect(res.replaced).toEqual([
      expect.objectContaining({
        kind: 'pair',
        oldId: 'mod.old',
        newId: 'mod.new',
        direction: 'target_replaces_base',
      }),
      expect.objectContaining({
        kind: 'available_upgrade',
        oldId: 'mod.legacy',
        newId: 'mod.modern',
        direction: 'both',
      }),
    ]);
  });
});

describe('applySelectiveMerge', () => {
  it('applies replacement swaps, removals, additions in target order, and selective order adoption immutably', () => {
    const baseIds = ['ludeon.rimworld', 'mod.old', 'mod.c', 'mod.remove', 'mod.a', 'mod.b'];
    const targetIds = ['ludeon.rimworld', 'mod.new', 'mod.a', 'mod.b', 'mod.c', 'mod.add1', 'mod.add2'];
    const baseSnapshot = [...baseIds];

    const merged = applySelectiveMerge({
      baseIds,
      targetIds,
      replacePairs: [{ fromId: 'mod.old', toId: 'mod.new' }],
      removeIds: ['mod.remove'],
      addIds: ['mod.add2', 'mod.add1'],
      adoptOrderIds: ['mod.a', 'mod.b', 'mod.c'],
    });

    expect(baseIds).toEqual(baseSnapshot);
    expect(merged).toEqual([
      'ludeon.rimworld',
      'mod.new',
      'mod.a',
      'mod.b',
      'mod.c',
      'mod.add1',
      'mod.add2',
    ]);
  });

  it('deduplicates when replacement target is already in baseIds and skips duplicate additions', () => {
    const merged = applySelectiveMerge({
      baseIds: ['mod.new', 'mod.old', 'mod.keep'],
      targetIds: ['mod.new', 'mod.keep'],
      replacePairs: [{ fromId: 'mod.old', toId: 'mod.new' }],
      addIds: ['mod.keep'],
    });

    expect(merged).toEqual(['mod.new', 'mod.keep']);
  });
});
