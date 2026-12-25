import { describe, expect, it } from 'vitest';
import { sortLoadOrder } from '../engine/sorter.js';
import { runDiagnostics } from '../engine/diagnostics.js';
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

function baseDbs(): RimSortDbs {
  return {
    communityRules: {
      'krkr.rocketman': { loadBottom: true },
    },
    steamByWorkshopId: {},
    steamByPackageId: {},
    noVersionWarning: new Set(),
    replacementsByPackageId: {},
    replacementsByWorkshopId: {},
    rimSortUserRules: {},
    ignoredMods: new Set(),
    status: {
      enabled: true,
      communityRulesCount: 1,
      steamDbCount: 0,
      noVersionWarningCount: 0,
      useThisInsteadCount: 0,
      rimSortUserRulesCount: 0,
      rimSortModlistsCount: 0,
      warnings: [],
    },
  };
}

describe('sorter', () => {
  it('records all declaration sources without double-counting prerequisite edges', () => {
    const dbs = baseDbs();
    dbs.communityRules.addon = { loadAfter: ['base'] };
    dbs.rimSortUserRules.base = { loadBefore: ['addon'] };
    dbs.steamByWorkshopId = {
      '1': { workshopId: '1', packageIdLower: 'base', dependencies: [] },
      '2': { workshopId: '2', dependencies: [{ workshopId: '1', name: 'Base', url: '' }] },
    };
    const result = sortLoadOrder({
      activeIds: ['addon', 'base'],
      catalogById: {
        addon: mod('addon', 'Addon', {
          workshopId: '2',
          dependencies: [{ packageId: 'base', packageIdLower: 'base' }],
          forceLoadAfter: ['base'],
        }),
        base: mod('base', 'Base', { workshopId: '1' }),
      },
      rimSortDbs: dbs,
      userRules: { rules: { addon: { loadAfter: ['base', 'base', 'inactive'] } }, ignoredMods: [] },
      tieBreaker: 'preserveOrder',
    });
    expect(result.sortedIds).toEqual(['base', 'addon']);
    expect(result.ruleCount).toBe(1);
    expect(result.cycles).toEqual([]);
    expect(result.constraints!.map(rule => rule.source).sort()).toEqual(
      ['aboutXml', 'aboutXml', 'community', 'local', 'rimSortDb', 'rimSortUser']
    );
    expect(result.constraints!.every(rule => rule.before === 'base' && rule.after === 'addon')).toBe(true);
    expect(result.constraints!.filter(rule => rule.editable)).toEqual([
      expect.objectContaining({ source: 'local', editable: { modId: 'addon', field: 'loadAfter', target: 'base' } }),
    ]);
    expect(result.moved.every(m => m.explanation?.includes('Base'))).toBe(true);
  });

  it('reports the actual closed loops without breaking downstream dependencies first', () => {
    const result = sortLoadOrder({
      activeIds: ['downstream', 'a', 'b', 'c'],
      catalogById: {
        downstream: mod('downstream', 'Downstream', { loadAfter: ['a'] }),
        a: mod('a', 'A', { loadAfter: ['b', 'c'] }),
        b: mod('b', 'B', { loadAfter: ['a'] }),
        c: mod('c', 'C'),
      },
      rimSortDbs: baseDbs(),
      userRules: { rules: { a: { loadBefore: ['c'] } }, ignoredMods: [] },
      tieBreaker: 'preserveOrder',
    });
    expect(result.sortedIds.indexOf('downstream')).toBeGreaterThan(result.sortedIds.indexOf('a'));
    expect(result.cycles).toEqual([['a', 'b', 'a'], ['a', 'c', 'a']]);
    for (const loop of result.cycles) {
      for (let i = 1; i < loop.length; i++) {
        expect(result.constraints).toContainEqual(expect.objectContaining({ before: loop[i - 1], after: loop[i] }));
      }
    }
    expect(result.constraints!.find(rule => rule.editable)?.editable).toEqual({
      modId: 'a', field: 'loadBefore', target: 'c',
    });
    expect(result.moved.find(m => m.packageIdLower === 'a')?.explanation).toContain('cycle');
  });

  it('traces sourced tier rules and excludes suppressed pre-Core constraints', () => {
    const core = 'ludeon.rimworld';
    const harmony = 'brrainz.harmony';
    const result = sortLoadOrder({
      activeIds: [core, 'last', 'first', harmony],
      catalogById: {
        [core]: mod(core, 'Core', { source: 'official' }),
        [harmony]: mod(harmony, 'Harmony', { loadAfter: [core] }),
        first: mod('first', 'First'),
        last: mod('last', 'Last'),
      },
      rimSortDbs: baseDbs(),
      userRules: { rules: { first: { loadTop: true }, last: { loadBottom: true } }, ignoredMods: [] },
      tieBreaker: 'preserveOrder',
    });
    expect(result.constraints).toContainEqual(expect.objectContaining({
      source: 'builtin', before: harmony, after: core,
    }));
    expect(result.constraints).not.toContainEqual(expect.objectContaining({ before: core, after: harmony }));
    expect(result.constraints).toContainEqual(expect.objectContaining({
      before: 'first', after: core, editable: { modId: 'first', field: 'loadTop' },
    }));
    expect(result.constraints).toContainEqual(expect.objectContaining({
      before: 'first', after: 'last', editable: { modId: 'last', field: 'loadBottom' },
    }));
  });

  it('explains decisions when multiple mods were ready and distinguishes pinned shifts', () => {
    const result = sortLoadOrder({
      activeIds: ['z', 'p', 'a'],
      catalogById: { z: mod('z', 'Zulu'), p: mod('p', 'Zulu Two'), a: mod('a', 'Alpha') },
      pinnedIds: ['p'],
      rimSortDbs: baseDbs(),
      userRules: { rules: {}, ignoredMods: [] },
      tieBreaker: 'alphabetical',
    });
    expect(result.sortedIds).toEqual(['a', 'p', 'z']);
    expect(result.moved.every(m => m.explanation?.includes('alphabetical'))).toBe(true);
    expect(result.moved.find(m => m.packageIdLower === 'z')?.explanation).toContain('Pinned');
    expect(result.constraints).toEqual([]);
  });

  it('explains draft priority when skipping a blocked mod', () => {
    const result = sortLoadOrder({
      activeIds: ['addon', 'other', 'base'],
      catalogById: {
        addon: mod('addon', 'Addon', { dependencies: [{ packageId: 'base', packageIdLower: 'base' }] }),
        other: mod('other', 'Other'),
        base: mod('base', 'Base'),
      },
      rimSortDbs: baseDbs(),
      userRules: { rules: {}, ignoredMods: [] },
      tieBreaker: 'preserveOrder',
    });
    expect(result.sortedIds).toEqual(['other', 'base', 'addon']);
    expect(result.moved[0].explanation).toMatch(/Dependency requirement.*original draft order/);
  });

  it('places Harmony/Prepatcher before Core, DLCs in canonical order, respects loadAfter/Before, and puts RocketMan last', () => {
    const catalog: Record<string, ModRecord> = {
      'brrainz.harmony': mod('brrainz.harmony', 'Harmony'),
      'ludeon.rimworld': mod('ludeon.rimworld', 'Core', { source: 'official' }),
      'ludeon.rimworld.royalty': mod('ludeon.rimworld.royalty', 'Royalty', { source: 'official' }),
      'ludeon.rimworld.biotech': mod('ludeon.rimworld.biotech', 'Biotech', { source: 'official' }),
      'mod.framework': mod('mod.framework', 'Framework'),
      'mod.addon': mod('mod.addon', 'Addon', { loadAfter: ['mod.framework'] }),
      'krkr.rocketman': mod('krkr.rocketman', 'RocketMan'),
    };

    const res = sortLoadOrder({
      activeIds: [
        'krkr.rocketman',
        'mod.addon',
        'ludeon.rimworld.biotech',
        'ludeon.rimworld',
        'mod.framework',
        'ludeon.rimworld.royalty',
        'brrainz.harmony',
      ],
      catalogById: catalog,
      rimSortDbs: baseDbs(),
      userRules: { rules: {}, ignoredMods: [] },
      tieBreaker: 'preserveOrder',
    });

    expect(res.cycles).toEqual([]);
    expect(res.sortedIds).toEqual([
      'brrainz.harmony',
      'ludeon.rimworld',
      'ludeon.rimworld.royalty',
      'ludeon.rimworld.biotech',
      'mod.framework',
      'mod.addon',
      'krkr.rocketman',
    ]);
  });

  it('detects and reports circular dependency cycles without hanging', () => {
    const catalog: Record<string, ModRecord> = {
      'mod.a': mod('mod.a', 'A', { loadAfter: ['mod.b'] }),
      'mod.b': mod('mod.b', 'B', { loadAfter: ['mod.a'] }),
    };

    const res = sortLoadOrder({
      activeIds: ['mod.a', 'mod.b'],
      catalogById: catalog,
      rimSortDbs: baseDbs(),
      userRules: { rules: {}, ignoredMods: [] },
      tieBreaker: 'alphabetical',
    });

    expect(res.sortedIds).toHaveLength(2);
    expect(res.cycles.length).toBeGreaterThan(0);
  });

  it('places loadTop mods with loadAfter Core/DLCs after DLCs and respects SteamDB-only dependencies without cycles', () => {
    const catalog: Record<string, ModRecord> = {
      'ludeon.rimworld': mod('ludeon.rimworld', 'Core', { source: 'official' }),
      'ludeon.rimworld.royalty': mod('ludeon.rimworld.royalty', 'Royalty', { source: 'official' }),
      'imranfish.xmlextensions': mod('imranfish.xmlextensions', 'XML Extensions', {
        loadAfter: ['ludeon.rimworld'],
      }),
      'vanillastorytellersexpanded.winstonwave': mod(
        'vanillastorytellersexpanded.winstonwave',
        'Winston Waves'
      ),
      'unlimitedhugs.hugslib': mod('unlimitedhugs.hugslib', 'HugsLib', { workshopId: '818773962' }),
      'smuffle.harvestorganspostmortem': mod(
        'smuffle.harvestorganspostmortem',
        'Harvest Organs Post Mortem Continued',
        { workshopId: '1204502413' }
      ),
    };

    const dbs = baseDbs();
    dbs.communityRules['imranfish.xmlextensions'] = {
      loadTop: true,
      loadAfter: ['ludeon.rimworld.royalty'],
      loadBefore: ['unlimitedhugs.hugslib'],
    };
    dbs.communityRules['vanillastorytellersexpanded.winstonwave'] = {
      loadBefore: ['imranfish.xmlextensions'],
    };
    dbs.steamByWorkshopId['818773962'] = {
      workshopId: '818773962',
      packageId: 'unlimitedhugs.hugslib',
      packageIdLower: 'unlimitedhugs.hugslib',
      dependencies: [],
    };
    dbs.steamByWorkshopId['1204502413'] = {
      workshopId: '1204502413',
      packageId: 'smuffle.harvestorganspostmortem',
      packageIdLower: 'smuffle.harvestorganspostmortem',
      dependencies: [
        {
          workshopId: '818773962',
          name: 'HugsLib',
          url: 'https://steamcommunity.com/sharedfiles/filedetails/?id=818773962',
        },
      ],
    };

    const sorted = sortLoadOrder({
      activeIds: [
        'imranfish.xmlextensions',
        'ludeon.rimworld',
        'ludeon.rimworld.royalty',
        'smuffle.harvestorganspostmortem',
        'unlimitedhugs.hugslib',
        'vanillastorytellersexpanded.winstonwave',
      ],
      catalogById: catalog,
      rimSortDbs: dbs,
      userRules: { rules: {}, ignoredMods: [] },
      tieBreaker: 'preserveOrder',
    });

    expect(sorted.cycles).toEqual([]);
    const idxCore = sorted.sortedIds.indexOf('ludeon.rimworld');
    const idxRoyalty = sorted.sortedIds.indexOf('ludeon.rimworld.royalty');
    const idxWinston = sorted.sortedIds.indexOf('vanillastorytellersexpanded.winstonwave');
    const idxXml = sorted.sortedIds.indexOf('imranfish.xmlextensions');
    const idxHugs = sorted.sortedIds.indexOf('unlimitedhugs.hugslib');
    const idxHarvest = sorted.sortedIds.indexOf('smuffle.harvestorganspostmortem');

    expect(idxCore).toBeLessThan(idxRoyalty);
    expect(idxRoyalty).toBeLessThan(idxWinston);
    expect(idxWinston).toBeLessThan(idxXml);
    expect(idxXml).toBeLessThan(idxHugs);
    expect(idxHugs).toBeLessThan(idxHarvest);

    const diagAfter = runDiagnostics({
      activeIds: sorted.sortedIds,
      catalogById: catalog,
      gameMajorMinor: '1.7',
      rimSortDbs: dbs,
      userRules: { rules: {}, ignoredMods: [] },
    });
    expect(diagAfter.counts.loadOrder).toBe(0);
  });
});
