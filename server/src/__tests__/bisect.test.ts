import { describe, expect, it } from 'vitest';
import { startBisectSession, stepBisectSession } from '../engine/bisect.js';
import type { ModRecord, RimSortDbs } from '../types.js';

function mod(id: string, source: 'official' | 'workshop' = 'workshop', deps: string[] = []): ModRecord {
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
    dependencies: deps.map((d) => ({ packageId: d, packageIdLower: d.toLowerCase() })),
    loadBefore: [],
    loadAfter: [],
    forceLoadBefore: [],
    forceLoadAfter: [],
    incompatibleWith: [],
    source,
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
  };
}

const dbs: RimSortDbs = {
  communityRules: {},
  steamByWorkshopId: {},
  steamByPackageId: {},
  noVersionWarning: new Set(),
  replacementsByPackageId: {},
  replacementsByWorkshopId: {},
  rimSortUserRules: {},
  ignoredMods: new Set(),
  status: {
    enabled: false,
    communityRulesCount: 0,
    steamDbCount: 0,
    noVersionWarningCount: 0,
    useThisInsteadCount: 0,
    rimSortUserRulesCount: 0,
    rimSortModlistsCount: 0,
    warnings: [],
  },
};

describe('bisect', () => {
  it('narrows down to a single culprit mod while keeping Core and dependencies', () => {
    const catalog = {
      'ludeon.rimworld': mod('ludeon.rimworld', 'official'),
      'mod.1': mod('mod.1'),
      'mod.2': mod('mod.2'),
      'mod.3': mod('mod.3'),
      'mod.4': mod('mod.4'),
    };

    const session1 = startBisectSession({
      activeIds: ['ludeon.rimworld', 'mod.1', 'mod.2', 'mod.3', 'mod.4'],
      pinnedIds: [],
      catalogById: catalog,
      rimSortDbs: dbs,
      userRules: { rules: {}, ignoredMods: [] },
    });

    expect(session1.suspects).toEqual(['mod.1', 'mod.2', 'mod.3', 'mod.4']);
    const session2 = stepBisectSession({
      session: session1,
      outcome: 'works',
      catalogById: catalog,
      rimSortDbs: dbs,
      userRules: { rules: {}, ignoredMods: [] },
    });
    expect(session2.suspects).toEqual(['mod.3', 'mod.4']);

    const session3 = stepBisectSession({
      session: session2,
      outcome: 'broken',
      catalogById: catalog,
      rimSortDbs: dbs,
      userRules: { rules: {}, ignoredMods: [] },
    });
    expect(session3.active).toBe(false);
    expect(session3.culpritId).toBe('mod.3');
  });
});
