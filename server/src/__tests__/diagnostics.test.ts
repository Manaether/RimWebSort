import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runDiagnostics } from '../engine/diagnostics.js';
import { sortLoadOrder } from '../engine/sorter.js';
import { startBisectSession } from '../engine/bisect.js';
import { loadRimSortDbs } from '../parsers/rimsortDbLoader.js';
import type { ModRecord, RimSortDbs, UserRulesFile } from '../types.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function makeMod(partial: Partial<ModRecord> & { packageId: string; name: string }): ModRecord {
  const lower = partial.packageId.toLowerCase();
  return {
    modKey: `workshop:${lower}`,
    packageId: partial.packageId,
    packageIdLower: lower,
    name: partial.name,
    authors: ['Tester'],
    description: '',
    supportedVersions: partial.supportedVersions ?? ['1.7'],
    versionFolders: partial.versionFolders ?? [],
    dependencies: partial.dependencies ?? [],
    loadBefore: partial.loadBefore ?? [],
    loadAfter: partial.loadAfter ?? [],
    forceLoadBefore: partial.forceLoadBefore ?? [],
    forceLoadAfter: partial.forceLoadAfter ?? [],
    incompatibleWith: partial.incompatibleWith ?? [],
    source: partial.source ?? 'workshop',
    path: `C:\\mods\\${lower}`,
    folderName: lower,
    hasPreview: false,
    sizeBytes: 100,
    mtimeMs: Date.now(),
    contentFootprint: {
      hasAssemblies: false,
      assemblyCount: 0,
      assemblyNames: [],
      hasPatches: false,
      hasDefs: false,
      hasLanguages: false,
    },
    workshopId: partial.workshopId,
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

describe('diagnostics', () => {
  it('follows Steam-only transitive dependencies for activation, sorting and bisection', () => {
    const rimSortDbs = emptyDbs();
    rimSortDbs.steamByWorkshopId = {
      '2': { workshopId: '2', dependencies: [{ workshopId: '3', name: 'C', url: '' }] },
      '3': { workshopId: '3', packageIdLower: 'c', dependencies: [] },
    };
    const params = {
      catalogById: {
        a: makeMod({ packageId: 'a', name: 'A', dependencies: [{ packageId: 'b', packageIdLower: 'b' }] }),
        b: makeMod({ packageId: 'b', name: 'B', workshopId: '2' }),
        c: makeMod({ packageId: 'c', name: 'C', workshopId: '3' }),
      },
      rimSortDbs,
      gameMajorMinor: '1.7',
      userRules: { rules: {}, ignoredMods: [] },
    };
    const diagnostics = runDiagnostics({ ...params, activeIds: ['a'] });
    expect(diagnostics.transitiveInactiveDeps).toEqual(['b', 'c']);
    const session = startBisectSession({ ...params, activeIds: ['a', 'b', 'c'], pinnedIds: [] });
    expect(session.currentBatchIds).toEqual(['c', 'b', 'a']);
  });

  it('applies the same pre-Core exception in diagnostics and sorting, preserving local overrides', () => {
    const core = 'ludeon.rimworld';
    const harmony = 'brrainz.harmony';
    const params = {
      catalogById: {
        [core]: makeMod({ packageId: core, name: 'Core', source: 'official' }),
        [harmony]: makeMod({ packageId: harmony, name: 'Harmony', loadAfter: [core] }),
      },
      rimSortDbs: emptyDbs(),
      gameMajorMinor: '1.7',
      userRules: { rules: {}, ignoredMods: [] },
    };
    const { sortedIds } = sortLoadOrder({ ...params, activeIds: [core, harmony], tieBreaker: 'preserveOrder' });
    expect(sortedIds).toEqual([harmony, core]);
    expect(runDiagnostics({ ...params, activeIds: sortedIds }).counts.loadOrder).toBe(0);
    const userRules = { rules: { [harmony]: { loadAfter: [core] } }, ignoredMods: [] };
    expect(runDiagnostics({ ...params, activeIds: sortedIds, userRules }).counts.loadOrder).toBe(1);
    const overridden = sortLoadOrder({ ...params, userRules, activeIds: sortedIds, tieBreaker: 'preserveOrder' });
    expect(overridden.cycles).toEqual([]);
    expect(overridden.sortedIds).toEqual([core, harmony]);
  });

  it('flags missing dependencies with SteamDB URL resolution, inactive transitive deps, outdated versions, and incompatibilities', () => {
    const core = makeMod({ packageId: 'ludeon.rimworld', name: 'Core', source: 'official' });
    const libA = makeMod({
      packageId: 'author.liba',
      name: 'Lib A',
      dependencies: [{ packageId: 'author.libb', packageIdLower: 'author.libb' }],
    });
    const libB = makeMod({ packageId: 'author.libb', name: 'Lib B' });
    const modX = makeMod({
      packageId: 'author.modx',
      name: 'Mod X',
      supportedVersions: ['1.5'],
      incompatibleWith: ['author.mody'],
      dependencies: [
        { packageId: 'author.liba', packageIdLower: 'author.liba' },
        { packageId: 'author.missing', packageIdLower: 'author.missing', displayName: 'Missing Mod' },
      ],
    });
    const modY = makeMod({ packageId: 'author.mody', name: 'Mod Y' });

    const dbs = emptyDbs();
    dbs.steamByPackageId['author.missing'] = {
      workshopId: '123456789',
      packageId: 'author.missing',
      packageIdLower: 'author.missing',
      name: 'Missing Mod',
      dependencies: [],
    };
    dbs.replacementsByPackageId['author.mody'] = {
      oldPackageIdLower: 'author.mody',
      newWorkshopId: '987654321',
      newName: 'Mod Y Continued',
      newAuthor: 'Mlie',
      newPackageId: 'mlie.mody',
      newVersions: ['1.7'],
      steamWebUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=987654321',
      steamClientUrl: 'steam://url/CommunityFilePage/987654321',
    };

    const userRules: UserRulesFile = { rules: {}, ignoredMods: [] };
    const result = runDiagnostics({
      activeIds: ['ludeon.rimworld', 'author.modx', 'author.mody'],
      catalogById: {
        'ludeon.rimworld': core,
        'author.liba': libA,
        'author.libb': libB,
        'author.modx': modX,
        'author.mody': modY,
      },
      gameMajorMinor: '1.7',
      rimSortDbs: dbs,
      userRules,
    });

    expect(result.missingDeps).toHaveLength(1);
    expect(result.missingDeps[0].steamWebUrl).toBe(
      'https://steamcommunity.com/sharedfiles/filedetails/?id=123456789'
    );
    expect(result.inactiveDeps.map((d) => d.packageIdLower)).toEqual(['author.liba']);
    expect(result.transitiveInactiveDeps.sort()).toEqual(['author.liba', 'author.libb']);
    expect(result.versionStatusByMod['author.modx']).toBe('outdated');
    expect(result.counts.incompatibilities).toBe(1);
    expect(result.replacementsByMod['author.mody']?.newName).toBe('Mod Y Continued');
  });

  it('respects NoVersionWarning whitelist for outdated mods', () => {
    const core = makeMod({ packageId: 'ludeon.rimworld', name: 'Core', source: 'official' });
    const oldOk = makeMod({
      packageId: 'author.oldok',
      name: 'Old OK',
      supportedVersions: ['1.6'],
    });
    const dbs = emptyDbs();
    dbs.noVersionWarning.add('author.oldok');

    const result = runDiagnostics({
      activeIds: ['ludeon.rimworld', 'author.oldok'],
      catalogById: { 'ludeon.rimworld': core, 'author.oldok': oldOk },
      gameMajorMinor: '1.7',
      rimSortDbs: dbs,
      userRules: { rules: {}, ignoredMods: [] },
    });

    expect(result.versionStatusByMod['author.oldok']).toBe('nvw_ok');
    expect(result.counts.outdated).toBe(0);
  });

  it('does not flag loadTop warning when mod declares loadAfter Core or DLCs', () => {
    const core = makeMod({ packageId: 'ludeon.rimworld', name: 'Core', source: 'official' });
    const xmlExt = makeMod({
      packageId: 'imranfish.xmlextensions',
      name: 'XML Extensions',
      loadAfter: ['ludeon.rimworld'],
    });
    const dbs = emptyDbs();
    dbs.communityRules['imranfish.xmlextensions'] = { loadTop: true };

    const result = runDiagnostics({
      activeIds: ['ludeon.rimworld', 'imranfish.xmlextensions'],
      catalogById: {
        'ludeon.rimworld': core,
        'imranfish.xmlextensions': xmlExt,
      },
      gameMajorMinor: '1.7',
      rimSortDbs: dbs,
      userRules: { rules: {}, ignoredMods: [] },
    });

    expect(result.counts.loadOrder).toBe(0);
  });

  it('matches UseThisInstead strictly by workshopId for workshop mods, blocks downgrades, and honors ignoredReplacements', () => {
    const core = makeMod({ packageId: 'ludeon.rimworld', name: 'Core', source: 'official' });
    const progAg = makeMod({
      packageId: 'ferny.progressionagriculture',
      name: 'Progression: Agriculture',
      workshopId: '3418017359',
      supportedVersions: ['1.5', '1.6', '1.7'],
    });
    const oldMod = makeMod({
      packageId: 'author.oldmod',
      name: 'Old Mod',
      workshopId: '1111',
      supportedVersions: ['1.4'],
    });
    const upToDateMod = makeMod({
      packageId: 'author.current',
      name: 'Current Mod',
      workshopId: '2222',
      supportedVersions: ['1.7'],
    });

    const dbs = emptyDbs();
    // Unrelated fork rule sharing ferny.progressionagriculture packageId under a different oldWorkshopId
    dbs.replacementsByPackageId['ferny.progressionagriculture'] = {
      oldPackageIdLower: 'ferny.progressionagriculture',
      oldWorkshopId: '3741468237',
      newWorkshopId: '3743772265',
      newName: 'Progression: Agriculture (RESTORED PLANT RESEARCH FORK)',
      newAuthor: 'test',
      newPackageId: 'ferny.progressionagriculture.restoredplantresearch',
      newVersions: ['1.5', '1.6'],
      steamWebUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=3743772265',
      steamClientUrl: 'steam://url/CommunityFilePage/3743772265',
    };
    dbs.replacementsByWorkshopId['3741468237'] = dbs.replacementsByPackageId['ferny.progressionagriculture'];

    // Legitimate upgrade for oldMod
    dbs.replacementsByWorkshopId['1111'] = {
      oldPackageIdLower: 'author.oldmod',
      oldWorkshopId: '1111',
      newWorkshopId: '9999',
      newName: 'Old Mod (Continued)',
      newAuthor: 'Mlie',
      newPackageId: 'author.oldmod',
      newVersions: ['1.7'],
      steamWebUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=9999',
      steamClientUrl: 'steam://url/CommunityFilePage/9999',
    };

    // Downgrade-only entry for an already-1.7 mod
    dbs.replacementsByWorkshopId['2222'] = {
      oldPackageIdLower: 'author.current',
      oldWorkshopId: '2222',
      newWorkshopId: '8888',
      newName: 'Current Mod 1.6 Fork',
      newAuthor: 'someone',
      newPackageId: 'author.current.fork',
      newVersions: ['1.6'],
      steamWebUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=8888',
      steamClientUrl: 'steam://url/CommunityFilePage/8888',
    };

    const res1 = runDiagnostics({
      activeIds: ['ludeon.rimworld', 'ferny.progressionagriculture', 'author.oldmod', 'author.current'],
      catalogById: {
        'ludeon.rimworld': core,
        'ferny.progressionagriculture': progAg,
        'author.oldmod': oldMod,
        'author.current': upToDateMod,
      },
      gameMajorMinor: '1.7',
      rimSortDbs: dbs,
      userRules: { rules: {}, ignoredMods: [] },
    });

    expect(res1.replacementsByMod['ferny.progressionagriculture']).toBeUndefined();
    expect(res1.replacementsByMod['author.current']).toBeUndefined();
    expect(res1.replacementsByMod['author.oldmod']?.newName).toBe('Old Mod (Continued)');

    const resDismissed = runDiagnostics({
      activeIds: ['ludeon.rimworld', 'author.oldmod'],
      catalogById: { 'ludeon.rimworld': core, 'author.oldmod': oldMod },
      gameMajorMinor: '1.7',
      rimSortDbs: dbs,
      userRules: { rules: {}, ignoredMods: [], ignoredReplacements: ['author.oldmod'] },
    });
    expect(resDismissed.replacementsByMod['author.oldmod']).toBeUndefined();
  });

  it('resolves chained UseThisInstead replacement entries to the final target', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-uti-'));
    tempDirs.push(root);
    const utiDir = path.join(root, 'dbs', 'UseThisInstead');
    fs.mkdirSync(utiDir, { recursive: true });
    fs.writeFileSync(
      path.join(utiDir, 'replacements.json'),
      JSON.stringify({
        rules: [
          {
            oldWorkshopId: '100',
            oldPackageId: 'a.mod',
            newWorkshopId: '200',
            newName: 'A Mod 1.5 Fork',
            newAuthor: 'Forker',
            newPackageId: 'b.mod',
            newVersions: ['1.5'],
          },
          {
            oldWorkshopId: '200',
            oldPackageId: 'b.mod',
            newWorkshopId: '300',
            newName: 'A Mod (Continued)',
            newAuthor: 'Mlie',
            newPackageId: 'a.mod',
            newVersions: ['1.6', '1.7'],
          },
        ],
      }),
      'utf8'
    );

    const dbs = loadRimSortDbs({ rimSortDataPath: root, gameMajorMinor: '1.7', enabled: true });
    expect(dbs.replacementsByWorkshopId['100']?.newWorkshopId).toBe('300');
    expect(dbs.replacementsByWorkshopId['100']?.newName).toBe('A Mod (Continued)');
  });

  it('reports duplicate package IDs without claiming which copy RimWorld loads', () => {
    const mod = makeMod({ packageId: 'a', name: 'A' });
    mod.duplicatePaths = ['C:\\Mods\\a', 'C:\\Steam\\steamapps\\common\\RimWorld\\Mods\\a'];
    const diagnostics = runDiagnostics({
      activeIds: ['a'],
      catalogById: { a: mod },
      rimSortDbs: emptyDbs(),
      gameMajorMinor: '1.7',
      userRules: { rules: {}, ignoredMods: [] },
    });
    const dup = diagnostics.issues.find((issue) => issue.category === 'duplicate');
    expect(dup).toBeDefined();
    expect(dup!.severity).toBe('warning');
    expect(dup!.message).toContain('2 locations');
    expect(dup!.message).not.toContain('Using:');
    expect(diagnostics.counts.duplicates).toBe(1);
  });
});
