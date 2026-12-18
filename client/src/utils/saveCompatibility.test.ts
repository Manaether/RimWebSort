import { describe, expect, it } from 'vitest';
import type { DiagnosticsResult, ModRecord, SaveFileSummary } from '#shared';
import {
  buildRestoreSaveOrderIds,
  compareSaveWithDraft,
  extractMajorMinor,
  groupSavesByFolder,
  parseSaveFolderName,
} from './saveCompatibility';

function makeMod(overrides: Partial<ModRecord> & { packageIdLower: string }): ModRecord {
  const { packageIdLower, ...rest } = overrides;
  return {
    modKey: `workshop:${packageIdLower}`,
    packageId: rest.packageId || packageIdLower,
    packageIdLower,
    name: rest.name || packageIdLower,
    authors: rest.authors || ['Author'],
    description: '',
    supportedVersions: rest.supportedVersions ?? ['1.6'],
    versionFolders: [],
    dependencies: [],
    loadBefore: [],
    loadAfter: [],
    forceLoadBefore: [],
    forceLoadAfter: [],
    incompatibleWith: [],
    source: rest.source || 'workshop',
    path: `/mods/${packageIdLower}`,
    folderName: packageIdLower,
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
    ...rest,
  };
}

function makeDiagnostics(partial?: Partial<DiagnosticsResult>): DiagnosticsResult {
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
      replacements: 0,
    },
    issuesByMod: {},
    versionStatusByMod: {},
    missingDeps: [],
    inactiveDeps: [],
    transitiveInactiveDeps: [],
    dependentsByMod: {},
    replacementsByMod: {},
    ...partial,
  };
}

describe('extractMajorMinor', () => {
  it('extracts major.minor from full RimWorld version strings and returns null for unknown', () => {
    expect(extractMajorMinor('1.6.4400 rev123')).toBe('1.6');
    expect(extractMajorMinor('1.5')).toBe('1.5');
    expect(extractMajorMinor('')).toBeNull();
    expect(extractMajorMinor('unknown')).toBeNull();
  });
});

describe('compareSaveWithDraft', () => {
  const catalogById: Record<string, ModRecord> = {
    'ludeon.rimworld': makeMod({
      packageIdLower: 'ludeon.rimworld',
      name: 'Core',
      source: 'official',
      supportedVersions: ['1.6'],
    }),
    'mod.reordered': makeMod({
      packageIdLower: 'mod.reordered',
      name: 'Reordered Mod',
      supportedVersions: ['1.5'],
    }),
    'mod.removed': makeMod({
      packageIdLower: 'mod.removed',
      name: 'Removed Mod',
      supportedVersions: [],
    }),
    'mod.added': makeMod({
      packageIdLower: 'mod.added',
      name: 'Added Mod',
      supportedVersions: ['1.6'],
    }),
  };

  it('classifies matching, reordered, added, removed, and missing mods and flags unknown versions', () => {
    const save: Pick<SaveFileSummary, 'gameVersion' | 'modIds' | 'modNames'> = {
      gameVersion: '1.6.4400 rev1',
      modIds: ['ludeon.rimworld', 'mod.reordered', 'mod.removed', 'mod.missing'],
      modNames: ['Core', 'Reordered Mod', 'Removed Mod', 'Missing Workshop Mod'],
    };

    const activeIds = ['ludeon.rimworld', 'mod.added', 'mod.reordered'];
    const diagnostics = makeDiagnostics({
      versionStatusByMod: {
        'ludeon.rimworld': 'compatible',
        'mod.reordered': 'outdated',
        'mod.added': 'compatible',
      },
      missingDeps: [
        {
          packageId: 'Mod.Missing',
          packageIdLower: 'mod.missing',
          displayName: 'Missing Workshop Mod',
          requiredBy: ['mod.added'],
          workshopId: '987654321',
          steamWebUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=987654321',
          steamClientUrl: 'steam://url/CommunityFilePage/987654321',
          searchUrl: 'https://steamcommunity.com/workshop/browse/?appid=294100&searchtext=Missing',
        },
      ],
    });

    const report = compareSaveWithDraft({
      save,
      activeIds,
      catalogById,
      currentGameVersion: '1.6.4410 rev2',
      diagnostics,
    });

    expect(report.gameVersionStatus).toBe('major_minor_match');
    expect(report.counts).toEqual({
      saveTotal: 4,
      draftTotal: 3,
      matching: 1,
      reordered: 1,
      added: 1,
      removed: 1,
      missing: 1,
      unknownVersions: 2,
    });

    expect(report.matching[0]).toMatchObject({
      packageIdLower: 'ludeon.rimworld',
      saveIndex: 0,
      draftIndex: 0,
      delta: 0,
      modVersionStatus: 'compatible',
    });

    expect(report.reordered[0]).toMatchObject({
      packageIdLower: 'mod.reordered',
      saveIndex: 1,
      draftIndex: 2,
      delta: 1,
      modVersionStatus: 'outdated',
    });

    expect(report.removedFromDraft[0]).toMatchObject({
      packageIdLower: 'mod.removed',
      saveIndex: 2,
      modVersionStatus: 'unknown',
    });

    expect(report.missingFromLibrary[0]).toMatchObject({
      packageIdLower: 'mod.missing',
      name: 'Missing Workshop Mod',
      saveIndex: 3,
      modVersionStatus: 'unknown',
      workshopId: '987654321',
      steamWebUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=987654321',
      steamClientUrl: 'steam://url/CommunityFilePage/987654321',
    });

    expect(report.addedInDraft[0]).toMatchObject({
      packageIdLower: 'mod.added',
      draftIndex: 1,
      modVersionStatus: 'compatible',
    });
  });

  it('produces all 6 SaveGameVersionStatus values accurately', () => {
    const baseSave = (gameVersion: string) => ({
      gameVersion,
      modIds: ['ludeon.rimworld'],
      modNames: ['Core'],
    });

    expect(
      compareSaveWithDraft({
        save: baseSave('1.6.4400 rev1'),
        activeIds: ['ludeon.rimworld'],
        catalogById,
        currentGameVersion: '1.6.4400 rev1',
      }).gameVersionStatus
    ).toBe('exact_match');

    expect(
      compareSaveWithDraft({
        save: baseSave('1.6.4400 rev1'),
        activeIds: ['ludeon.rimworld'],
        catalogById,
        currentGameVersion: '1.6.4450 rev2',
      }).gameVersionStatus
    ).toBe('major_minor_match');

    expect(
      compareSaveWithDraft({
        save: baseSave('1.5.4104'),
        activeIds: ['ludeon.rimworld'],
        catalogById,
        currentGameVersion: '1.6.4450',
      }).gameVersionStatus
    ).toBe('mismatch');

    const unknownSave = compareSaveWithDraft({
      save: baseSave(''),
      activeIds: ['ludeon.rimworld'],
      catalogById,
      currentGameVersion: '1.6.4450',
    });
    expect(unknownSave.gameVersionStatus).toBe('unknown_save');
    expect(unknownSave.gameVersionMessage).toContain('unknown');

    const unknownCurrent = compareSaveWithDraft({
      save: baseSave('1.6.4400'),
      activeIds: ['ludeon.rimworld'],
      catalogById,
      currentGameVersion: '',
    });
    expect(unknownCurrent.gameVersionStatus).toBe('unknown_current');
    expect(unknownCurrent.matching[0].modVersionStatus).toBe('unknown');

    expect(
      compareSaveWithDraft({
        save: baseSave('unknown'),
        activeIds: ['ludeon.rimworld'],
        catalogById,
        currentGameVersion: '',
      }).gameVersionStatus
    ).toBe('unknown_both');
  });
});

describe('buildRestoreSaveOrderIds', () => {
  const catalogById: Record<string, ModRecord> = {
    'ludeon.rimworld': makeMod({ packageIdLower: 'ludeon.rimworld', source: 'official' }),
    'mod.a': makeMod({ packageIdLower: 'mod.a' }),
    'mod.b': makeMod({ packageIdLower: 'mod.b' }),
    'mod.c': makeMod({ packageIdLower: 'mod.c' }),
    'mod.draft': makeMod({ packageIdLower: 'mod.draft' }),
  };

  const saveModIds = ['Ludeon.RimWorld', 'mod.a', 'mod.missing', 'mod.b', 'mod.c'];
  const activeIds = ['ludeon.rimworld', 'mod.draft', 'mod.b', 'mod.a'];

  it('supports exact_save, installed_only, and reorder_common_only modes', () => {
    expect(
      buildRestoreSaveOrderIds(saveModIds, activeIds, catalogById, 'exact_save')
    ).toEqual(['ludeon.rimworld', 'mod.a', 'mod.missing', 'mod.b', 'mod.c']);

    expect(
      buildRestoreSaveOrderIds(saveModIds, activeIds, catalogById, 'installed_only')
    ).toEqual(['ludeon.rimworld', 'mod.a', 'mod.b', 'mod.c']);

    expect(
      buildRestoreSaveOrderIds(saveModIds, activeIds, catalogById, 'reorder_common_only')
    ).toEqual(['ludeon.rimworld', 'mod.draft', 'mod.a', 'mod.b']);
  });
});

describe('save folder grouping', () => {
  it('parses folder#savename and nested folder prefixes cleanly', () => {
    expect(parseSaveFolderName('Colony1')).toEqual({ folder: null, displayName: 'Colony1' });
    expect(parseSaveFolderName('myfolder#mysavename')).toEqual({
      folder: 'myfolder',
      displayName: 'mysavename',
    });
    expect(parseSaveFolderName('playthrough#year3#autosave-1')).toEqual({
      folder: 'playthrough / year3',
      displayName: 'autosave-1',
    });
    expect(parseSaveFolderName('#onlyname#')).toEqual({ folder: null, displayName: '#onlyname#' });
  });

  it('groups saves by folder and unfiled bucket ordered by latest mtime', () => {
    const makeSave = (name: string, mtimeMs: number): SaveFileSummary => ({
      filename: `${name}.rws`,
      name,
      mtimeMs,
      sizeBytes: 1024,
      gameVersion: '1.7',
      modIds: ['ludeon.rimworld'],
      modNames: ['Core'],
    });

    const groups = groupSavesByFolder([
      makeSave('plain1', 100),
      makeSave('alpha#old', 50),
      makeSave('beta#recent', 300),
      makeSave('alpha#newest', 400),
    ]);

    expect(groups.map((g) => ({ label: g.label, isUnfiled: g.isUnfiled, count: g.saves.length }))).toEqual([
      { label: 'alpha', isUnfiled: false, count: 2 },
      { label: 'beta', isUnfiled: false, count: 1 },
      { label: 'Unfiled Saves', isUnfiled: true, count: 1 },
    ]);
    expect(groups[0].saves.map((s) => s.parsed.displayName)).toEqual(['newest', 'old']);
  });
});
