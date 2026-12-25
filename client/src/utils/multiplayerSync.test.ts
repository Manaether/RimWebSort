import { describe, expect, it } from 'vitest';
import type { ModRecord, MultiplayerManifest } from '../types';
import {
  buildMultiplayerSyncPlan,
  parseMultiplayerManifest,
} from './multiplayerSync';

function mod(id: string, name: string): ModRecord {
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

function manifest(overrides: Partial<MultiplayerManifest> = {}): MultiplayerManifest {
  return {
    format: 'rimwebsort.manifest',
    version: 1,
    playerLabel: 'Partner',
    generatedAt: '2026-12-21T00:00:00.000Z',
    settingsFileCount: 2,
    mods: [
      { id: 'a.mod', name: 'Mod A', sizeBytes: 10 },
      { id: 'b.mod', name: 'Mod B', sizeBytes: 20 },
    ],
    ...overrides,
  };
}

const catalog = { 'a.mod': mod('A.Mod', 'Mod A'), 'b.mod': mod('B.Mod', 'Mod B') };

describe('parseMultiplayerManifest', () => {
  it('round-trips a valid manifest and normalizes ids', () => {
    const json = JSON.stringify(manifest({ mods: [{ id: 'A.Mod', name: 'Mod A', sizeBytes: 10 }] }));
    const { manifest: parsed, error } = parseMultiplayerManifest(json);
    expect(error).toBeUndefined();
    expect(parsed?.mods[0].id).toBe('a.mod');
    expect(parsed?.playerLabel).toBe('Partner');
  });

  it('rejects bad JSON, wrong format, wrong version, duplicate and empty ids', () => {
    expect(parseMultiplayerManifest('nope').error).toMatch(/not valid JSON/i);
    expect(parseMultiplayerManifest(JSON.stringify({ ...manifest(), format: 'other' })).error)
      .toMatch(/format/i);
    expect(parseMultiplayerManifest(JSON.stringify({ ...manifest(), version: 2 })).error)
      .toMatch(/version/i);
    const dup = manifest({ mods: [{ id: 'a', name: 'A', sizeBytes: 1 }, { id: 'a', name: 'A', sizeBytes: 1 }] });
    expect(parseMultiplayerManifest(JSON.stringify(dup)).error).toMatch(/duplicate/i);
    const empty = manifest({ mods: [{ id: '  ', name: 'A', sizeBytes: 1 }] });
    expect(parseMultiplayerManifest(JSON.stringify(empty)).error).toMatch(/missing or duplicate/i);
  });
});

describe('buildMultiplayerSyncPlan', () => {
  it('only counts compatibility differences recorded on both sides', () => {
    const withVersion = (version: string) => manifest({
      mods: [{ ...manifest().mods[0], version }, manifest().mods[1]],
    });
    const input = {
      manifest: withVersion('1.6'),
      ownActiveIds: ['a.mod', 'b.mod'],
      catalogById: {
        ...catalog,
        'b.mod': { ...catalog['b.mod'], mtimeMs: Date.parse('2027-01-01') },
      },
    };
    const plan = buildMultiplayerSyncPlan({ ...input, ownManifest: withVersion('1.5') });
    expect(plan.comparison.counts.updated).toBe(2);
    expect(plan.compatibilityDifferences).toBe(1);
    expect(buildMultiplayerSyncPlan(input).compatibilityDifferences).toBe(0);
    expect(buildMultiplayerSyncPlan({ ...input, ownManifest: withVersion('1.6') })
      .compatibilityDifferences).toBe(0);
  });

  it('splits enable candidates from missing content and merges orders', () => {
    const partner = manifest({
      mods: [
        { id: 'b.mod', name: 'Mod B', sizeBytes: 20 },
        { id: 'c.mod', name: 'Mod C', sizeBytes: 5 },
        { id: 'gone.mod', name: 'Ghost', sizeBytes: 1 },
      ],
    });
    const plan = buildMultiplayerSyncPlan({
      manifest: partner,
      ownActiveIds: ['a.mod', 'd.mod'],
      catalogById: { ...catalog, 'c.mod': mod('C.Mod', 'Mod C'), 'd.mod': mod('D.Mod', 'Mod D') },
    });
    expect(plan.missingContent.map((m) => m.id)).toEqual(['gone.mod']);
    // b and c are known locally but not active here
    expect(plan.enableCandidates.map((m) => m.id)).toEqual(['b.mod', 'c.mod']);
    // partner order first (b, c), then own extras (a was not in partner; d extra)
    expect(plan.orderToApply).toEqual(['b.mod', 'c.mod', 'a.mod', 'd.mod']);
  });

  it('reports settings match, mismatch and unknown', () => {
    const partner = manifest({ settingsHash: 'abc123' });
    const own = manifest({ settingsHash: 'abc123' });
    const other = manifest({ settingsHash: 'zzz' });
    const base = { manifest: partner, ownActiveIds: ['a.mod'], catalogById: catalog };
    expect(buildMultiplayerSyncPlan({ ...base, ownManifest: own }).settingsComparison).toBe('match');
    expect(buildMultiplayerSyncPlan({ ...base, ownManifest: other }).settingsComparison).toBe('mismatch');
    expect(buildMultiplayerSyncPlan(base).settingsComparison).toBe('unknown');
  });

  it('flags game version mismatch and surfaces comparison counts', () => {
    const partner = manifest({ gameVersion: '1.6' });
    const own = manifest({ gameVersion: '1.5', mods: [{ id: 'b.mod', name: 'Mod B', sizeBytes: 20 }] });
    const plan = buildMultiplayerSyncPlan({
      manifest: partner,
      ownManifest: own,
      ownActiveIds: ['b.mod'],
      catalogById: catalog,
    });
    expect(plan.gameVersionMismatch).toBe(true);
    expect(plan.comparison.counts.added).toBe(1); // partner has a.mod, own does not
    expect(plan.comparison.counts.removed).toBe(0); // own has nothing the partner lacks
  });
});
