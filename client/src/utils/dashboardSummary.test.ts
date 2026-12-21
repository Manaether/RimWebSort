import { describe, expect, it } from 'vitest';
import type { DiagnosticsResult, ModRecord, ModUpdateReport } from '../types';
import { buildDashboardSummary } from './dashboardSummary';

function mod(partial: Partial<ModRecord> & Pick<ModRecord, 'modKey' | 'name'>): ModRecord {
  return {
    packageId: partial.name,
    packageIdLower: partial.name.toLowerCase(),
    authors: [],
    description: '',
    supportedVersions: [],
    versionFolders: [],
    dependencies: [],
    loadBefore: [],
    loadAfter: [],
    forceLoadBefore: [],
    forceLoadAfter: [],
    incompatibleWith: [],
    source: 'local',
    path: `C:/mods/${partial.name}`,
    folderName: partial.name,
    hasPreview: false,
    sizeBytes: 0,
    mtimeMs: 0,
    contentFootprint: {
      hasAssemblies: false,
      assemblyCount: 0,
      assemblyNames: [],
      hasPatches: false,
      hasDefs: false,
      hasLanguages: false,
    },
    ...partial,
  };
}

function report(partial: Partial<ModUpdateReport>): ModUpdateReport {
  return {
    totalTracked: 0,
    sincePreviousScan: [],
    sinceLastLaunch: [],
    historyByPackageId: {},
    ...partial,
  };
}

const baseParams = {
  catalogById: {} as Record<string, ModRecord>,
  activeIds: [] as string[],
  brokenFolderCount: 0,
  diagnostics: null as DiagnosticsResult | null,
};

describe('buildDashboardSummary', () => {
  it('summarizes health counts and bytes by source', () => {
    const catalogById = {
      a: mod({ modKey: 'a', name: 'A', source: 'workshop', sizeBytes: 100 }),
      b: mod({ modKey: 'b', name: 'B', source: 'local', sizeBytes: 50 }),
      c: mod({ modKey: 'c', name: 'C', source: 'official', sizeBytes: 25 }),
    };
    const summary = buildDashboardSummary({
      ...baseParams,
      catalogById,
      activeIds: ['a', 'b', 'missing-id'],
    });
    expect(summary.health).toEqual({
      totalMods: 3,
      activeMods: 2,
      inactiveMods: 1,
      activeBytes: 150,
      totalBytes: 175,
      brokenFolders: 0,
    });
    expect(summary.storage.workshopBytes).toBe(100);
    expect(summary.storage.localBytes).toBe(50);
    expect(summary.storage.officialBytes).toBe(25);
  });

  it('counts duplicate mods and ranks top active mods by size', () => {
    const catalogById = {
      small: mod({ modKey: 'small', name: 'Small', sizeBytes: 10, duplicatePaths: ['x', 'y'] }),
      big: mod({ modKey: 'big', name: 'Big', sizeBytes: 900 }),
      mid: mod({ modKey: 'mid', name: 'Mid', sizeBytes: 500 }),
      off: mod({ modKey: 'off', name: 'Off', sizeBytes: 800, duplicatePaths: ['other', 'backup'] }),
    };
    const summary = buildDashboardSummary({
      ...baseParams,
      catalogById,
      activeIds: ['small', 'big', 'mid'],
      topLimit: 2,
    });
    expect(summary.storage.duplicateMods).toEqual([
      { id: 'small', name: 'Small', copies: 2 },
      { id: 'off', name: 'Off', copies: 2 },
    ]);
    expect(summary.storage.topActive.map((m) => m.name)).toEqual(['Big', 'Mid']);
  });

  it('maps change kinds into update counts per scope', () => {
    const summary = buildDashboardSummary({
      ...baseParams,
      updateReport: report({
        sinceLastLaunch: [
          { kind: 'installed' } as never,
          { kind: 'upstream_update' } as never,
          { kind: 'upstream_update' } as never,
          { kind: 'local_edit' } as never,
          { kind: 'generated_dds_only' } as never,
          { kind: 'removed' } as never,
        ],
        sincePreviousScan: [{ kind: 'installed' } as never],
      }),
    });
    expect(summary.updates.available).toBe(true);
    expect(summary.updates.sinceLastLaunch).toEqual({
      installed: 1,
      updated: 2,
      localEdits: 1,
      ddsOnly: 1,
      removed: 1,
      total: 6,
    });
    expect(summary.updates.sincePreviousScan.total).toBe(1);
  });

  it('reports unavailable updates with an error and zeroed counts', () => {
    const summary = buildDashboardSummary({
      ...baseParams,
      updateReport: null,
      updateError: 'boom',
    });
    expect(summary.updates.available).toBe(false);
    expect(summary.updates.error).toBe('boom');
    expect(summary.updates.sinceLastLaunch.total).toBe(0);
  });

  it('maps diagnostics counts into the conflicts block', () => {
    const diagnostics = {
      counts: {
        errors: 1,
        warnings: 2,
        info: 0,
        missingDeps: 3,
        inactiveDeps: 2,
        outdated: 4,
        incompatibilities: 5,
        loadOrder: 6,
        duplicates: 7,
        replacements: 8,
      },
      issues: [{ category: 'duplicate' }],
    } as unknown as DiagnosticsResult;
    const summary = buildDashboardSummary({ ...baseParams, diagnostics });
    expect(summary.conflicts).toEqual({
      incompatibilities: 5,
      loadOrder: 6,
      duplicates: 7,
      replacements: 8,
      cycles: null,
      missingDeps: 3,
      inactiveDeps: 2,
      outdated: 4,
    });
  });

  it('takes the cycle count from the dependency graph, not diagnostics issues', () => {
    // Diagnostics never emits 'cycle' issues; cycles live on the graph endpoint.
    const diagnostics = {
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
      issues: [],
    } as unknown as DiagnosticsResult;
    const summary = buildDashboardSummary({ ...baseParams, diagnostics, cycleCount: 3 });
    expect(summary.conflicts.cycles).toBe(3);
    expect(summary.isClean).toBe(false);
    for (const cycleCount of [undefined, null]) {
      const unverified = buildDashboardSummary({ ...baseParams, diagnostics, cycleCount });
      expect(unverified.conflicts.cycles).toBeNull();
      expect(unverified.isClean).toBe(false);
    }
    const checked = { ...baseParams, diagnostics, cycleCount: 0 };
    expect(buildDashboardSummary(checked).isClean).toBe(true);
    expect(buildDashboardSummary({ ...checked, brokenFolderCount: 1 }).isClean).toBe(false);
    expect(buildDashboardSummary({
      ...checked,
      diagnostics: { ...diagnostics, counts: { ...diagnostics.counts, errors: 1 } },
    }).isClean).toBe(false);
  });

  it('does not claim a clean library before diagnostics finish', () => {
    const summary = buildDashboardSummary({ ...baseParams, cycleCount: 0 });
    expect(summary.isClean).toBe(false);
  });
});
