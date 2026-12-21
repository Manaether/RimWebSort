import { describe, expect, it } from 'vitest';
import { buildDependencyGraph } from '../engine/dependencyGraph.js';
import { runDiagnostics } from '../engine/diagnostics.js';
import type { ModRecord, RimSortDbs } from '../types.js';

function makeMod(partial: Partial<ModRecord> & { packageId: string; name: string }): ModRecord {
  const lower = partial.packageId.toLowerCase();
  return {
    modKey: `workshop:${lower}`,
    packageId: partial.packageId,
    packageIdLower: lower,
    name: partial.name,
    authors: ['Tester'],
    description: '',
    supportedVersions: ['1.7'],
    versionFolders: [],
    dependencies: partial.dependencies ?? [],
    loadBefore: [],
    loadAfter: [],
    forceLoadBefore: [],
    forceLoadAfter: [],
    incompatibleWith: partial.incompatibleWith ?? [],
    source: 'workshop',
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

describe('buildDependencyGraph', () => {
  it('emits aboutXml edges from dependent mod toward its dependency', () => {
    const catalogById = {
      a: makeMod({
        packageId: 'A', name: 'A', workshopId: '1',
        dependencies: [{ packageId: 'B', packageIdLower: 'b' }],
      }),
      b: makeMod({ packageId: 'B', name: 'B', workshopId: '2' }),
    };
    const graph = buildDependencyGraph({ catalogById, rimSortDbs: emptyDbs(), activeIds: ['a', 'b'] });

    expect(graph.edges).toEqual([
      { from: 'a', to: 'b', kind: 'dependency', source: 'aboutXml' },
    ]);
    expect(graph.nodes).toHaveLength(2);
    expect(graph.missing).toHaveLength(0);
  });

  it('marks Steam DB-only dependencies with the rimSortDb source', () => {
    const rimSortDbs = emptyDbs();
    rimSortDbs.steamByWorkshopId = {
      '1': { workshopId: '1', dependencies: [{ workshopId: '2', name: 'B' }] },
      '2': { workshopId: '2', packageId: 'B', packageIdLower: 'b', dependencies: [] },
    };
    const catalogById = {
      a: makeMod({ packageId: 'A', name: 'A', workshopId: '1' }),
      b: makeMod({ packageId: 'B', name: 'B', workshopId: '2' }),
    };
    const graph = buildDependencyGraph({ catalogById, rimSortDbs, activeIds: [] });

    expect(graph.edges).toEqual([
      { from: 'a', to: 'b', kind: 'dependency', source: 'rimSortDb' },
    ]);
  });

  it('prefers the About.xml source when both sources declare the same package', () => {
    const rimSortDbs = emptyDbs();
    rimSortDbs.steamByWorkshopId = {
      '1': { workshopId: '1', dependencies: [{ workshopId: '2' }] },
      '2': { workshopId: '2', packageIdLower: 'b', dependencies: [] },
    };
    const catalogById = {
      a: makeMod({
        packageId: 'A', name: 'A', workshopId: '1',
        dependencies: [{ packageId: 'B', packageIdLower: 'b' }],
      }),
      b: makeMod({ packageId: 'B', name: 'B', workshopId: '2' }),
    };
    const graph = buildDependencyGraph({ catalogById, rimSortDbs, activeIds: [] });

    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0].source).toBe('aboutXml');
  });

  it('collects missing dependencies once with all requiring mods', () => {
    const catalogById = {
      a: makeMod({
        packageId: 'A', name: 'A',
        dependencies: [{ packageId: 'Ghost', packageIdLower: 'ghost', displayName: 'Ghost Mod' }],
      }),
      b: makeMod({
        packageId: 'B', name: 'B',
        dependencies: [{ packageId: 'Ghost', packageIdLower: 'ghost', displayName: 'Ghost Mod' }],
      }),
    };
    const graph = buildDependencyGraph({ catalogById, rimSortDbs: emptyDbs(), activeIds: [] });

    expect(graph.missing).toHaveLength(1);
    expect(graph.missing[0]).toMatchObject({ id: 'ghost', requiredBy: ['a', 'b'] });
    expect(graph.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['a->ghost', 'b->ghost']);
  });

  it('reports incompatibilities once with canonical orientation', () => {
    const catalogById = {
      a: makeMod({ packageId: 'A', name: 'A', incompatibleWith: ['b'] }),
      b: makeMod({ packageId: 'B', name: 'B', incompatibleWith: ['A'] }),
    };
    const graph = buildDependencyGraph({ catalogById, rimSortDbs: emptyDbs(), activeIds: [] });

    expect(graph.edges).toEqual([
      { from: 'a', to: 'b', kind: 'incompatibility', source: 'aboutXml' },
    ]);
  });

  it('uses the same community, RimSort-user and local conflicts as diagnostics', () => {
    const catalogById = Object.fromEntries(['a', 'b', 'c', 'd'].map(id =>
      [id, makeMod({ packageId: id, name: id, incompatibleWith: id === 'd' ? ['b'] : [] })]
    ));
    const rimSortDbs = emptyDbs();
    rimSortDbs.communityRules.a = { incompatibleWith: ['b'] };
    rimSortDbs.rimSortUserRules.a = { incompatibleWith: ['c'] };
    const userRules = {
      rules: { a: { incompatibleWith: ['d', 'a', 'b'] }, b: { incompatibleWith: ['d'] } },
      ignoredMods: [],
    };
    const input = { catalogById, rimSortDbs, userRules, activeIds: Object.keys(catalogById) };
    const graph = buildDependencyGraph(input);
    const issues = runDiagnostics({ ...input, gameMajorMinor: '1.7' }).issues;
    expect(graph.edges.map(e => `incompat:${e.from}::${e.to}`).sort()).toEqual(
      issues.filter(i => i.category === 'incompatibility').map(i => i.id).sort()
    );
    expect(graph.edges.filter(e => e.source === 'rules')).toHaveLength(3);
    expect(graph.edges).toContainEqual({ from: 'b', to: 'd', kind: 'incompatibility', source: 'aboutXml' });
  });

  it('returns closed directed paths for overlapping cycles independent of dependency order', () => {
    const ids = ['a', 'b', 'c'];
    const cyclesFor = (order: string[]) => buildDependencyGraph({
      catalogById: Object.fromEntries(ids.map(id => [id, makeMod({
        packageId: id, name: id,
        dependencies: order.filter(other => other !== id).map(other => ({ packageId: other, packageIdLower: other })),
      })])),
      rimSortDbs: emptyDbs(), activeIds: [],
    }).cycles;
    const cycles = cyclesFor(ids);
    expect(cycles.length).toBeGreaterThan(1);
    for (const cycle of cycles) {
      expect(cycle.at(-1)).toBe(cycle[0]);
      expect(cycle[0]).toBe([...cycle].sort()[0]);
      expect(new Set(cycle).size).toBe(cycle.length - 1);
    }
    expect(cyclesFor([...ids].reverse())).toEqual(cycles);
  });

  it('caps cycle reports in dense dependency graphs', () => {
    const ids = Array.from({ length: 20 }, (_, i) => String(i));
    const catalogById = Object.fromEntries(ids.map(id => [id, makeMod({
      packageId: id, name: id,
      dependencies: ids.filter(other => other !== id).map(other => ({ packageId: other, packageIdLower: other })),
    })]));
    expect(buildDependencyGraph({ catalogById, rimSortDbs: emptyDbs(), activeIds: [] }).cycles).toHaveLength(50);
  });

  it('detects a dependency cycle once, rotated to start at the smallest id', () => {
    const dep = (id: string) => ({ packageId: id, packageIdLower: id });
    const catalogById = {
      c: makeMod({ packageId: 'C', name: 'C', dependencies: [dep('a')] }),
      a: makeMod({ packageId: 'A', name: 'A', dependencies: [dep('b')] }),
      b: makeMod({ packageId: 'B', name: 'B', dependencies: [dep('c')] }),
    };
    const graph = buildDependencyGraph({ catalogById, rimSortDbs: emptyDbs(), activeIds: [] });

    expect(graph.cycles).toEqual([['a', 'b', 'c', 'a']]);
  });

  it('reports both cycles when two cycles share a single node', () => {
    // A->B->A and A->C->A share node A; both must be reported.
    const dep = (id: string) => ({ packageId: id, packageIdLower: id });
    const catalogById = {
      a: makeMod({ packageId: 'A', name: 'A', dependencies: [dep('b'), dep('c')] }),
      b: makeMod({ packageId: 'B', name: 'B', dependencies: [dep('a')] }),
      c: makeMod({ packageId: 'C', name: 'C', dependencies: [dep('a')] }),
    };
    const graph = buildDependencyGraph({ catalogById, rimSortDbs: emptyDbs(), activeIds: [] });

    expect(graph.cycles).toEqual([['a', 'b', 'a'], ['a', 'c', 'a']]);
  });

  it('reports overlapping cycles sharing a node on one side only', () => {
    // A->B->C->A plus C->D->C share node C.
    const dep = (id: string) => ({ packageId: id, packageIdLower: id });
    const catalogById = {
      a: makeMod({ packageId: 'A', name: 'A', dependencies: [dep('b')] }),
      b: makeMod({ packageId: 'B', name: 'B', dependencies: [dep('c')] }),
      c: makeMod({ packageId: 'C', name: 'C', dependencies: [dep('a'), dep('d')] }),
      d: makeMod({ packageId: 'D', name: 'D', dependencies: [dep('c')] }),
    };
    const graph = buildDependencyGraph({ catalogById, rimSortDbs: emptyDbs(), activeIds: [] });

    expect(graph.cycles).toEqual([['a', 'b', 'c', 'a'], ['c', 'd', 'c']]);
  });

  it('keeps acyclic graphs cycle-free and ignores self-dependencies', () => {
    const catalogById = {
      a: makeMod({ packageId: 'A', name: 'A', dependencies: [{ packageId: 'A', packageIdLower: 'a' }] }),
      b: makeMod({ packageId: 'B', name: 'B', dependencies: [{ packageId: 'A', packageIdLower: 'a' }] }),
    };
    const graph = buildDependencyGraph({ catalogById, rimSortDbs: emptyDbs(), activeIds: [] });

    expect(graph.cycles).toEqual([]);
    expect(graph.edges).toHaveLength(1);
  });

  it('flags nodes as active based on the activeIds argument', () => {
    const catalogById = {
      a: makeMod({ packageId: 'A', name: 'A' }),
      b: makeMod({ packageId: 'B', name: 'B' }),
    };
    const graph = buildDependencyGraph({ catalogById, rimSortDbs: emptyDbs(), activeIds: ['B'] });

    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    expect(byId.get('a')?.active).toBe(false);
    expect(byId.get('b')?.active).toBe(true);
  });
});
