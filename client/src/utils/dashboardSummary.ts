import type {
  DiagnosticsResult,
  ModRecord,
  ModUpdateReport,
} from '../types';

export interface DashboardTopMod {
  id: string;
  name: string;
  sizeBytes: number;
}

export interface DashboardUpdateCounts {
  installed: number;
  updated: number;
  localEdits: number;
  ddsOnly: number;
  removed: number;
  total: number;
}

export interface DashboardSummary {
  isClean: boolean;
  health: {
    totalMods: number;
    activeMods: number;
    inactiveMods: number;
    activeBytes: number;
    totalBytes: number;
    brokenFolders: number;
  };
  updates: {
    available: boolean;
    error: string | null;
    lastScanAt?: string;
    lastLaunchAt?: string;
    sinceLastLaunch: DashboardUpdateCounts;
    sincePreviousScan: DashboardUpdateCounts;
  };
  conflicts: {
    incompatibilities: number;
    loadOrder: number;
    duplicates: number;
    replacements: number;
    cycles: number | null;
    missingDeps: number;
    inactiveDeps: number;
    outdated: number;
  };
  storage: {
    workshopBytes: number;
    localBytes: number;
    officialBytes: number;
    duplicateMods: { id: string; name: string; copies: number }[];
    topActive: DashboardTopMod[];
  };
}

function countChanges(report: ModUpdateReport | null | undefined, scope: 'sinceLastLaunch' | 'sincePreviousScan'): DashboardUpdateCounts {
  const counts: DashboardUpdateCounts = {
    installed: 0,
    updated: 0,
    localEdits: 0,
    ddsOnly: 0,
    removed: 0,
    total: 0,
  };
  if (!report) return counts;
  for (const entry of report[scope]) {
    counts.total += 1;
    if (entry.kind === 'installed') counts.installed += 1;
    else if (entry.kind === 'upstream_update') counts.updated += 1;
    else if (entry.kind === 'local_edit') counts.localEdits += 1;
    else if (entry.kind === 'generated_dds_only') counts.ddsOnly += 1;
    else if (entry.kind === 'removed') counts.removed += 1;
  }
  return counts;
}

export function buildDashboardSummary(params: {
  catalogById: Record<string, ModRecord>;
  activeIds: string[];
  brokenFolderCount: number;
  diagnostics: DiagnosticsResult | null;
  updateReport?: ModUpdateReport | null;
  updateError?: string | null;
  topLimit?: number;
  /** Cycle count from the dependency graph; diagnostics never emits cycle issues. */
  cycleCount?: number | null;
}): DashboardSummary {
  const { catalogById, activeIds, brokenFolderCount, diagnostics, topLimit = 5 } = params;
  const cycleCount = params.cycleCount ?? null;
  const updateReport = params.updateReport ?? null;
  const updateError = params.updateError ?? null;

  let activeBytes = 0;
  let totalBytes = 0;
  let workshopBytes = 0;
  let localBytes = 0;
  let officialBytes = 0;
  const duplicateMods: DashboardSummary['storage']['duplicateMods'] = [];
  let totalMods = 0;
  const topActive: DashboardTopMod[] = [];

  for (const mod of Object.values(catalogById)) {
    totalMods += 1;
    totalBytes += mod.sizeBytes;
    if (mod.source === 'workshop') workshopBytes += mod.sizeBytes;
    else if (mod.source === 'local') localBytes += mod.sizeBytes;
    else officialBytes += mod.sizeBytes;
    if (mod.duplicatePaths && mod.duplicatePaths.length > 1) {
      duplicateMods.push({ id: mod.packageIdLower, name: mod.name, copies: mod.duplicatePaths.length });
    }
  }

  let foundActive = 0;
  for (const id of activeIds) {
    const mod = catalogById[id];
    if (!mod) continue;
    foundActive += 1;
    activeBytes += mod.sizeBytes;
    topActive.push({ id, name: mod.name, sizeBytes: mod.sizeBytes });
  }
  topActive.sort((a, b) => b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name));

  const counts = diagnostics?.counts;

  return {
    isClean: cycleCount === 0 && brokenFolderCount === 0 && duplicateMods.length === 0 &&
      counts !== undefined && Object.values(counts).every(count => count === 0),
    health: {
      totalMods,
      activeMods: foundActive,
      inactiveMods: Math.max(totalMods - foundActive, 0),
      activeBytes,
      totalBytes,
      brokenFolders: brokenFolderCount,
    },
    updates: {
      available: updateReport !== null,
      error: updateError,
      lastScanAt: updateReport?.lastScanAt,
      lastLaunchAt: updateReport?.lastLaunchAt,
      sinceLastLaunch: countChanges(updateReport, 'sinceLastLaunch'),
      sincePreviousScan: countChanges(updateReport, 'sincePreviousScan'),
    },
    conflicts: {
      incompatibilities: counts?.incompatibilities ?? 0,
      loadOrder: counts?.loadOrder ?? 0,
      duplicates: counts?.duplicates ?? 0,
      replacements: counts?.replacements ?? 0,
      cycles: cycleCount,
      missingDeps: counts?.missingDeps ?? 0,
      inactiveDeps: counts?.inactiveDeps ?? 0,
      outdated: counts?.outdated ?? 0,
    },
    storage: {
      workshopBytes,
      localBytes,
      officialBytes,
      duplicateMods,
      topActive: topActive.slice(0, topLimit),
    },
  };
}
