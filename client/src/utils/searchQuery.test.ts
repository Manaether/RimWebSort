import { describe, expect, it } from 'vitest';
import type {
  DiagnosticsResult,
  ModRecord,
  ModUserMeta,
  TextureScan,
} from '../types';
import {
  getMissingSearchDataSources,
  matchesSearchQuery,
  parseSearchQuery,
  removeSearchTermFromQuery,
  type SearchMatchContext,
} from './searchQuery';

const NOW_MS = Date.UTC(2026, 11, 17, 12, 0, 0); // 2026-12-17T12:00:00Z
const DAY_MS = 24 * 60 * 60 * 1000;

function makeMod(overrides: Partial<ModRecord> = {}): ModRecord {
  const packageId = overrides.packageId ?? 'author.mod';
  const packageIdLower = packageId.toLowerCase();
  const source = overrides.source ?? 'workshop';
  return {
    modKey: `${source}:${overrides.folderName ?? packageIdLower}`,
    packageId,
    packageIdLower,
    name: 'Sample Mod',
    authors: ['Some Author'],
    description: 'Description',
    supportedVersions: ['1.6'],
    versionFolders: ['1.6'],
    dependencies: [],
    loadBefore: [],
    loadAfter: [],
    forceLoadBefore: [],
    forceLoadAfter: [],
    incompatibleWith: [],
    source,
    path: `C:/Mods/${packageIdLower}`,
    folderName: packageIdLower,
    hasPreview: true,
    sizeBytes: 1024 * 1024,
    mtimeMs: NOW_MS - 30 * DAY_MS,
    contentFootprint: {
      hasAssemblies: false,
      assemblyCount: 0,
      assemblyNames: [],
      hasPatches: false,
      hasDefs: false,
      hasLanguages: false,
    },
    ...overrides,
  };
}

function buildTestContext(): SearchMatchContext {
  const core = makeMod({
    packageId: 'Ludeon.RimWorld',
    name: 'Core',
    authors: ['Ludeon Studios'],
    source: 'official',
    sizeBytes: 500 * 1024 * 1024,
    mtimeMs: NOW_MS - 120 * DAY_MS,
    contentFootprint: {
      hasAssemblies: false,
      assemblyCount: 0,
      assemblyNames: [],
      hasPatches: false,
      hasDefs: true,
      hasLanguages: true,
    },
  });

  const biotech = makeMod({
    packageId: 'Ludeon.RimWorld.Biotech',
    name: 'Biotech',
    authors: ['Ludeon Studios'],
    source: 'official',
    sizeBytes: 300 * 1024 * 1024,
    mtimeMs: NOW_MS - 90 * DAY_MS,
  });

  const harmony = makeMod({
    packageId: 'brrainz.harmony',
    name: 'Harmony',
    authors: ['Andreas Pardeike'],
    source: 'workshop',
    workshopId: '2009463077',
    supportedVersions: ['1.4', '1.5', '1.6'],
    sizeBytes: 5 * 1024 * 1024,
    mtimeMs: NOW_MS - 10 * DAY_MS,
    contentFootprint: {
      hasAssemblies: true,
      assemblyCount: 1,
      assemblyNames: ['0Harmony.dll'],
      hasPatches: false,
      hasDefs: false,
      hasLanguages: false,
    },
  });

  const veCore = makeMod({
    packageId: 'OskarPotocki.VanillaFactionsExpanded.Core',
    name: 'Vanilla Expanded Framework',
    authors: ['Oskar Potocki', 'Taranchuk'],
    source: 'workshop',
    workshopId: '2023507013',
    supportedVersions: ['1.5', '1.6'],
    dependencies: [
      {
        packageId: 'brrainz.harmony',
        packageIdLower: 'brrainz.harmony',
        displayName: 'Harmony',
      },
    ],
    sizeBytes: 150 * 1024 * 1024, // >100MB
    mtimeMs: NOW_MS - 3 * DAY_MS, // <7d
    contentFootprint: {
      hasAssemblies: true,
      assemblyCount: 2,
      assemblyNames: ['VFECore.dll'],
      hasPatches: true,
      hasDefs: true,
      hasLanguages: true,
    },
  });

  const medievalOld = makeMod({
    packageId: 'dev.medievaloverhaul',
    name: 'Medieval Overhaul - Classic',
    authors: ['Oskar Potocki'],
    source: 'local',
    supportedVersions: ['1.4'],
    dependencies: [
      {
        packageId: 'brrainz.harmony',
        packageIdLower: 'brrainz.harmony',
      },
    ],
    hasPreview: false,
    sizeBytes: 80 * 1024 * 1024,
    mtimeMs: Date.UTC(2025, 0, 15, 10, 0, 0), // 2025-01-15
    duplicatePaths: ['C:/Mods/a', 'C:/Mods/b'],
  });

  const outdatedUi = makeMod({
    packageId: 'dev.oldhud',
    name: 'Old HUD Replacement',
    authors: ['Jaxe'],
    source: 'workshop',
    workshopId: '999999',
    supportedVersions: ['1.4'],
    sizeBytes: 2 * 1024 * 1024,
    mtimeMs: NOW_MS - 45 * DAY_MS,
  });

  const mods = [core, biotech, harmony, veCore, medievalOld, outdatedUi];
  const catalogById = Object.fromEntries(mods.map((m) => [m.packageIdLower, m]));

  const modMeta: Record<string, ModUserMeta> = {
    [veCore.packageIdLower]: {
      tags: ['framework', 'vanilla-expanded'],
      notes: 'Essential base library',
    },
    [medievalOld.packageIdLower]: {
      tags: ['medieval', 'overhaul'],
    },
    [outdatedUi.packageIdLower]: {
      tags: ['ui'],
      notes: 'Check for 1.6 fork',
    },
  };

  const harmonyDependents = Array.from(
    { length: 11 },
    (_, i) => `dep.mod${i}`
  );
  harmonyDependents[0] = veCore.packageIdLower;

  const diagnostics: DiagnosticsResult = {
    issues: [
      {
        id: 'iss-1',
        severity: 'warning',
        category: 'outdated_version',
        modId: outdatedUi.packageIdLower,
        modName: outdatedUi.name,
        message: 'Outdated',
      },
      {
        id: 'iss-2',
        severity: 'error',
        category: 'missing_dependency',
        modId: medievalOld.packageIdLower,
        modName: medievalOld.name,
        message: 'Missing dep',
      },
      {
        id: 'iss-3',
        severity: 'error',
        category: 'unknown_active',
        modId: 'missing.ghostmod',
        modName: 'missing.ghostmod',
        message: 'Not installed',
      },
    ],
    counts: {
      errors: 2,
      warnings: 1,
      info: 0,
      missingDeps: 1,
      inactiveDeps: 0,
      outdated: 2,
      incompatibilities: 0,
      loadOrder: 0,
      duplicates: 1,
      replacements: 1,
    },
    issuesByMod: {
      [outdatedUi.packageIdLower]: [
        {
          id: 'iss-1',
          severity: 'warning',
          category: 'outdated_version',
          modId: outdatedUi.packageIdLower,
          modName: outdatedUi.name,
          message: 'Outdated',
        },
      ],
      [medievalOld.packageIdLower]: [
        {
          id: 'iss-2',
          severity: 'error',
          category: 'missing_dependency',
          modId: medievalOld.packageIdLower,
          modName: medievalOld.name,
          message: 'Missing dep',
        },
      ],
      'missing.ghostmod': [
        {
          id: 'iss-3',
          severity: 'error',
          category: 'unknown_active',
          modId: 'missing.ghostmod',
          modName: 'missing.ghostmod',
          message: 'Not installed',
        },
      ],
    },
    versionStatusByMod: {
      [core.packageIdLower]: 'compatible',
      [biotech.packageIdLower]: 'compatible',
      [harmony.packageIdLower]: 'compatible',
      [veCore.packageIdLower]: 'nvw_ok',
      [medievalOld.packageIdLower]: 'outdated',
      [outdatedUi.packageIdLower]: 'outdated',
    },
    missingDeps: [],
    inactiveDeps: [],
    transitiveInactiveDeps: [],
    dependentsByMod: {
      [harmony.packageIdLower]: harmonyDependents,
      [veCore.packageIdLower]: ['some.expansion'],
    },
    replacementsByMod: {
      [outdatedUi.packageIdLower]: {
        oldPackageIdLower: outdatedUi.packageIdLower,
        newWorkshopId: '123456',
        newName: 'New HUD',
        newAuthor: 'Maintainer',
        newPackageId: 'dev.newhud',
        newVersions: ['1.6'],
        steamWebUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=123456',
        steamClientUrl: 'steam://url/CommunityFilePage/123456',
      },
    },
  };

  return {
    catalogById,
    modMeta,
    diagnostics,
    activeSet: new Set([
      core.packageIdLower,
      harmony.packageIdLower,
      veCore.packageIdLower,
      'missing.ghostmod',
    ]),
    nowMs: NOW_MS,
  };
}

function matchingIds(query: string, ctx: SearchMatchContext, ids?: string[]) {
  const parsed = parseSearchQuery(query);
  const targetIds = ids ?? Object.keys(ctx.catalogById);
  return {
    parsed,
    matches: targetIds.filter((id) => matchesSearchQuery(id, parsed, ctx)),
  };
}

describe('parseSearchQuery & matchesSearchQuery', () => {
  it('supports free-text, quoted phrases, negation, and standalone hyphens', () => {
    const ctx = buildTestContext();

    expect(matchingIds('"Vanilla Expanded Framework"', ctx).matches).toEqual([
      'oskarpotocki.vanillafactionsexpanded.core',
    ]);

    expect(matchingIds("'Essential base library'", ctx).matches).toEqual([
      'oskarpotocki.vanillafactionsexpanded.core',
    ]);

    expect(matchingIds('Overhaul - Classic', ctx).matches).toEqual([
      'dev.medievaloverhaul',
    ]);

    expect(matchingIds('oskar -"Medieval Overhaul"', ctx).matches).toEqual([
      'oskarpotocki.vanillafactionsexpanded.core',
    ]);
  });

  it('matches all roadmap query examples accurately', () => {
    const ctx = buildTestContext();

    // author:oskar source:workshop
    expect(matchingIds('author:oskar source:workshop', ctx).matches).toEqual([
      'oskarpotocki.vanillafactionsexpanded.core',
    ]);

    // size:>100MB updated:<7d
    expect(matchingIds('size:>100MB updated:<7d', ctx).matches).toEqual([
      'oskarpotocki.vanillafactionsexpanded.core',
    ]);

    // has:dll has:patches
    expect(matchingIds('has:dll has:patches', ctx).matches).toEqual([
      'oskarpotocki.vanillafactionsexpanded.core',
    ]);

    // depends:harmony
    expect(matchingIds('depends:harmony', ctx).matches).toEqual([
      'oskarpotocki.vanillafactionsexpanded.core',
      'dev.medievaloverhaul',
    ]);

    // requiredby:>10
    expect(matchingIds('requiredby:>10', ctx).matches).toEqual([
      'brrainz.harmony',
    ]);

    // status:outdated -tag:medieval
    expect(matchingIds('status:outdated -tag:medieval', ctx).matches).toEqual([
      'dev.oldhud',
    ]);
  });

  it('handles source:core, source:dlc, id:, ws:, ver:, and quoted negated operators', () => {
    const ctx = buildTestContext();

    expect(matchingIds('source:core', ctx).matches).toEqual(['ludeon.rimworld']);
    expect(matchingIds('source:dlc', ctx).matches).toEqual([
      'ludeon.rimworld.biotech',
    ]);
    expect(matchingIds('packageid:brrainz', ctx).matches).toEqual([
      'brrainz.harmony',
    ]);
    expect(matchingIds('ws:2009463077', ctx).matches).toEqual([
      'brrainz.harmony',
    ]);
    expect(matchingIds('ver:1.6', ctx).matches).toEqual([
      'ludeon.rimworld',
      'ludeon.rimworld.biotech',
      'brrainz.harmony',
      'oskarpotocki.vanillafactionsexpanded.core',
    ]);
    expect(matchingIds('author:"Oskar Potocki" -name:Framework', ctx).matches).toEqual([
      'dev.medievaloverhaul',
    ]);
    expect(matchingIds('-author:"Oskar Potocki" source:workshop', ctx).matches).toEqual([
      'brrainz.harmony',
      'dev.oldhud',
    ]);
  });

  it('handles size comparators, units, and updated ISO dates & relative durations', () => {
    const ctx = buildTestContext();

    expect(matchingIds('size:<=5MB', ctx).matches).toEqual([
      'brrainz.harmony',
      'dev.oldhud',
    ]);
    expect(matchingIds('size:=5MB', ctx).matches).toEqual(['brrainz.harmony']);
    expect(matchingIds('updated:2025-01-15', ctx).matches).toEqual([
      'dev.medievaloverhaul',
    ]);
    expect(matchingIds('updated:>2026-12-01', ctx).matches).toEqual([
      'brrainz.harmony',
      'oskarpotocki.vanillafactionsexpanded.core',
    ]);
    expect(matchingIds('updated:>100d', ctx).matches).toEqual([
      'ludeon.rimworld',
      'dev.medievaloverhaul',
    ]);
  });

  it('supports has:, status:, dependents:, and missing active mod IDs', () => {
    const ctx = buildTestContext();
    const allIds = [...Object.keys(ctx.catalogById), 'missing.ghostmod'];

    expect(matchingIds('has:upgrade', ctx).matches).toEqual(['dev.oldhud']);
    expect(matchingIds('has:notes -has:patches', ctx).matches).toEqual([
      'dev.oldhud',
    ]);
    expect(matchingIds('has:errors', ctx, allIds).matches).toEqual([
      'dev.medievaloverhaul',
      'missing.ghostmod',
    ]);
    expect(matchingIds('status:duplicate', ctx).matches).toEqual([
      'dev.medievaloverhaul',
    ]);
    expect(matchingIds('status:nvw_ok', ctx).matches).toEqual([
      'oskarpotocki.vanillafactionsexpanded.core',
    ]);
    expect(matchingIds('status:missing', ctx, allIds).matches).toEqual([
      'missing.ghostmod',
    ]);
    expect(matchingIds('dependents:"Vanilla Expanded"', ctx).matches).toEqual([
      'brrainz.harmony',
    ]);
  });

  it('treats unavailable texture and extended is: data as unknown (matches neither positive nor negated)', () => {
    const baseCtx = buildTestContext();

    // Unavailable texture data
    const texQuery = parseSearchQuery('texture:unoptimized');
    const negTexQuery = parseSearchQuery('-texture:unoptimized');
    expect(getMissingSearchDataSources(texQuery, baseCtx)).toEqual(['texture']);
    expect(
      Object.keys(baseCtx.catalogById).filter((id) =>
        matchesSearchQuery(id, texQuery, baseCtx)
      )
    ).toEqual([]);
    expect(
      Object.keys(baseCtx.catalogById).filter((id) =>
        matchesSearchQuery(id, negTexQuery, baseCtx)
      )
    ).toEqual([]);

    // Unavailable orphan data
    const orphanQuery = parseSearchQuery('is:orphan');
    const negOrphanQuery = parseSearchQuery('-is:orphan');
    expect(getMissingSearchDataSources(orphanQuery, baseCtx)).toEqual(['orphan']);
    expect(
      Object.keys(baseCtx.catalogById).filter((id) =>
        matchesSearchQuery(id, orphanQuery, baseCtx)
      )
    ).toEqual([]);
    expect(
      Object.keys(baseCtx.catalogById).filter((id) =>
        matchesSearchQuery(id, negOrphanQuery, baseCtx)
      )
    ).toEqual([]);

    // Available texture scans & orphan IDs
    const textureScansByModKey: Record<string, TextureScan> = {
      'workshop:brrainz.harmony': {
        modKey: 'workshop:brrainz.harmony',
        pending: 4,
        existing: 1,
        managed: 0,
        stale: 0,
        missing: 0,
        protected: 0,
        sourceBytes: 0,
        encodedBytes: 0,
        unknown: 0,
      },
      'workshop:oskarpotocki.vanillafactionsexpanded.core': {
        modKey: 'workshop:oskarpotocki.vanillafactionsexpanded.core',
        pending: 0,
        existing: 12,
        managed: 12,
        stale: 0,
        missing: 0,
        protected: 0,
        sourceBytes: 0,
        encodedBytes: 0,
        unknown: 0,
      },
    };
    const enrichedCtx: SearchMatchContext = {
      ...baseCtx,
      textureScansByModKey,
      orphanIds: new Set(['brrainz.harmony']),
      favoriteIds: ['dev.oldhud'],
    };

    expect(getMissingSearchDataSources(texQuery, enrichedCtx)).toEqual([]);
    expect(getMissingSearchDataSources(orphanQuery, enrichedCtx)).toEqual([]);
    expect(matchingIds('texture:unoptimized', enrichedCtx).matches).toEqual([
      'brrainz.harmony',
    ]);
    expect(matchingIds('texture:managed', enrichedCtx).matches).toEqual([
      'oskarpotocki.vanillafactionsexpanded.core',
    ]);
    expect(matchingIds('-texture:unoptimized', enrichedCtx).matches).toEqual([
      'oskarpotocki.vanillafactionsexpanded.core',
    ]);
    expect(matchingIds('is:orphan', enrichedCtx).matches).toEqual([
      'brrainz.harmony',
    ]);
    expect(matchingIds('is:favorite', enrichedCtx).matches).toEqual([
      'dev.oldhud',
    ]);
    expect(matchingIds('-is:orphan source:workshop', enrichedCtx).matches).toEqual([
      'oskarpotocki.vanillafactionsexpanded.core',
      'dev.oldhud',
    ]);
  });

  it('reports actionable parse errors without throwing', () => {
    expect(parseSearchQuery('unknownop:value').errors[0]?.operator).toBe(
      'unknownop'
    );
    expect(parseSearchQuery('author:').errors[0]?.message).toContain(
      'Missing value'
    );
    expect(parseSearchQuery('size:!=100MB').errors[0]?.operator).toBe('size');
    expect(parseSearchQuery('size:>10TB').errors[0]?.operator).toBe('size');
    expect(parseSearchQuery('updated:=7d').errors[0]?.operator).toBe('updated');
    expect(parseSearchQuery('updated:2025-02-30').errors[0]?.operator).toBe(
      'updated'
    );
    expect(parseSearchQuery('requiredby:!=3').errors[0]?.operator).toBe(
      'requiredby'
    );
    expect(parseSearchQuery('has:magic').errors[0]?.operator).toBe('has');
    expect(parseSearchQuery('source:git').errors[0]?.operator).toBe('source');
    expect(parseSearchQuery('status:broken').errors[0]?.operator).toBe('status');
    expect(parseSearchQuery('texture:raw').errors[0]?.operator).toBe('texture');
    expect(parseSearchQuery('is:magic').errors[0]?.operator).toBe('is');
    expect(parseSearchQuery('author:"unclosed').errors[0]?.message).toContain(
      'Unclosed quote'
    );
  });

  it('removes individual terms cleanly from raw queries', () => {
    const query = 'author:"Oskar Potocki" -tag:medieval size:>100MB';
    const parsed = parseSearchQuery(query);
    expect(parsed.terms).toHaveLength(3);
    expect(removeSearchTermFromQuery(query, parsed.terms[1])).toBe(
      'author:"Oskar Potocki" size:>100MB'
    );
    expect(removeSearchTermFromQuery(query, parsed.terms[0])).toBe(
      '-tag:medieval size:>100MB'
    );
  });
});
