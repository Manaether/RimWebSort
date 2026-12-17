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
