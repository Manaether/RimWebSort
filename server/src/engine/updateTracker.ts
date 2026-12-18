import { MOD_SOURCE_RANK } from '#shared';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readJsonSafe } from '../config.js';
import type {
  ModChangeEntry,
  ModChangeKind,
  ModHistoryFile,
  ModHistoryRecord,
  ModRecord,
  ModUpdateReport,
} from '../types.js';

type SnapshotRecord = Pick<
  ModHistoryRecord,
  | 'modKey'
  | 'packageId'
  | 'packageIdLower'
  | 'name'
  | 'source'
  | 'sizeBytes'
  | 'mtimeMs'
  | 'supportedVersions'
  | 'managedDdsCount'
  | 'managedDdsHash'
>;

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function readManagedDdsState(
  modPath: string,
  dataDir: string
): { count: number; hash: string } {
  const resolved = path.resolve(modPath);
  let dir = resolved;
  try {
    dir = fs.realpathSync(resolved);
  } catch {
    // Fallback to resolved path when directory is no longer on disk.
  }
  const dirHash = sha256(dir);
  const manifestPath = path.join(dataDir, 'textures', `${dirHash}.json`);
  const manifest = readJsonSafe<Record<string, string>>(manifestPath, {});
  const keys = Object.keys(manifest).sort();
  return {
    count: keys.length,
    hash: keys.length
      ? sha256(JSON.stringify(keys.map((k) => [k, manifest[k]])))
      : '',
  };
}

function classifyModification(
  prev: Pick<
    SnapshotRecord,
    'mtimeMs' | 'sizeBytes' | 'managedDdsHash' | 'supportedVersions'
  >,
  mod: ModRecord,
  ddsHash: string
): { kind: ModChangeKind; reason: string } | null {
  const prevVersions = prev.supportedVersions.join('|');
  const nextVersions = mod.supportedVersions.join('|');
  const changed =
    mod.mtimeMs !== prev.mtimeMs ||
    mod.sizeBytes !== prev.sizeBytes ||
    ddsHash !== prev.managedDdsHash ||
    nextVersions !== prevVersions;

  if (!changed) return null;

  if (ddsHash !== prev.managedDdsHash && nextVersions === prevVersions) {
    return {
      kind: 'generated_dds_only',
      reason: 'Generated DDS files added or restored by RimWebSort',
    };
  }
  if (mod.source === 'local') {
    return {
      kind: 'local_edit',
      reason: 'Local mod files modified on disk',
    };
  }
  return {
    kind: 'upstream_update',
    reason: 'Upstream Workshop or game files updated',
  };
}

function diffAgainstSnapshot(
  snapshot: Record<string, SnapshotRecord>,
  mods: ModRecord[],
  ddsByKey: Map<string, { count: number; hash: string }>,
  nowIso: string
): ModChangeEntry[] {
  const changes: ModChangeEntry[] = [];
  const currentKeys = new Set<string>();

  for (const mod of mods) {
    currentKeys.add(mod.modKey);
    const dds = ddsByKey.get(mod.modKey) ?? { count: 0, hash: '' };
    const prev = snapshot[mod.modKey];
    if (!prev) {
      changes.push({
        modKey: mod.modKey,
        packageId: mod.packageId,
        packageIdLower: mod.packageIdLower,
        name: mod.name,
        source: mod.source,
        kind: 'installed',
        reason: 'New mod detected since last launch',
        installedAt: nowIso,
        currentMtimeMs: mod.mtimeMs,
        currentSizeBytes: mod.sizeBytes,
        managedDdsCount: dds.count,
      });
      continue;
    }

    const modChange = classifyModification(prev, mod, dds.hash);
    if (modChange) {
      changes.push({
        modKey: mod.modKey,
        packageId: mod.packageId,
        packageIdLower: mod.packageIdLower,
        name: mod.name,
        source: mod.source,
        kind: modChange.kind,
        reason: modChange.reason,
        updatedAt: nowIso,
        previousMtimeMs: prev.mtimeMs,
        currentMtimeMs: mod.mtimeMs,
        previousSizeBytes: prev.sizeBytes,
        currentSizeBytes: mod.sizeBytes,
        managedDdsCount: dds.count,
      });
    }
  }

  for (const prev of Object.values(snapshot)) {
    if (currentKeys.has(prev.modKey)) continue;
    changes.push({
      modKey: prev.modKey,
      packageId: prev.packageId,
      packageIdLower: prev.packageIdLower,
      name: prev.name,
      source: prev.source,
      kind: 'removed',
      reason: 'Mod folder no longer present on disk',
      removedAt: nowIso,
      previousMtimeMs: prev.mtimeMs,
      previousSizeBytes: prev.sizeBytes,
      managedDdsCount: prev.managedDdsCount,
    });
  }

  return changes;
}

export function reconcileModHistory(params: {
  previous: ModHistoryFile;
  mods: ModRecord[];
  dataDir: string;
  nowMs?: number;
}): { nextHistory: ModHistoryFile; report: ModUpdateReport } {
  const { previous, mods, dataDir, nowMs } = params;
  const nowIso = new Date(nowMs ?? Date.now()).toISOString();
  const prevEntries = previous.entries || {};
  const isInitialBaseline =
    !previous.lastScanAt && Object.keys(prevEntries).length === 0;

  const ddsByKey = new Map<string, { count: number; hash: string }>();
  const currentByKey = new Map<string, ModRecord>();
  const nextEntries: Record<string, ModHistoryRecord> = {};
  const scanChanges: ModChangeEntry[] = [];

  for (const mod of mods) {
    currentByKey.set(mod.modKey, mod);
    const dds = readManagedDdsState(mod.path, dataDir);
    ddsByKey.set(mod.modKey, dds);

    const prev = prevEntries[mod.modKey];
    if (!prev || prev.removedAt) {
      const firstSeenAt = prev?.firstSeenAt || nowIso;
      const lastUpdatedAt = prev?.removedAt ? nowIso : prev?.lastUpdatedAt;
      nextEntries[mod.modKey] = {
        modKey: mod.modKey,
        packageId: mod.packageId,
        packageIdLower: mod.packageIdLower,
        name: mod.name,
        source: mod.source,
        sizeBytes: mod.sizeBytes,
        mtimeMs: mod.mtimeMs,
        supportedVersions: [...mod.supportedVersions],
        managedDdsCount: dds.count,
        managedDdsHash: dds.hash,
        firstSeenAt,
        lastSeenAt: nowIso,
        ...(lastUpdatedAt ? { lastUpdatedAt } : {}),
      };
      if (!isInitialBaseline) {
        scanChanges.push({
          modKey: mod.modKey,
          packageId: mod.packageId,
          packageIdLower: mod.packageIdLower,
          name: mod.name,
          source: mod.source,
          kind: 'installed',
          reason: prev?.removedAt
            ? 'Mod reinstalled on disk'
            : 'New mod detected on disk',
          installedAt: nowIso,
          currentMtimeMs: mod.mtimeMs,
          currentSizeBytes: mod.sizeBytes,
          managedDdsCount: dds.count,
        });
      }
      continue;
    }

    const modChange = classifyModification(prev, mod, dds.hash);
    if (modChange) {
      nextEntries[mod.modKey] = {
        modKey: mod.modKey,
        packageId: mod.packageId,
        packageIdLower: mod.packageIdLower,
        name: mod.name,
        source: mod.source,
        sizeBytes: mod.sizeBytes,
        mtimeMs: mod.mtimeMs,
        supportedVersions: [...mod.supportedVersions],
        managedDdsCount: dds.count,
        managedDdsHash: dds.hash,
        firstSeenAt: prev.firstSeenAt,
        lastSeenAt: nowIso,
        lastUpdatedAt: nowIso,
      };
      scanChanges.push({
        modKey: mod.modKey,
        packageId: mod.packageId,
        packageIdLower: mod.packageIdLower,
        name: mod.name,
        source: mod.source,
        kind: modChange.kind,
        reason: modChange.reason,
        updatedAt: nowIso,
        previousMtimeMs: prev.mtimeMs,
        currentMtimeMs: mod.mtimeMs,
        previousSizeBytes: prev.sizeBytes,
        currentSizeBytes: mod.sizeBytes,
        managedDdsCount: dds.count,
      });
    } else {
      nextEntries[mod.modKey] = {
        ...prev,
        packageId: mod.packageId,
        packageIdLower: mod.packageIdLower,
        name: mod.name,
        lastSeenAt: nowIso,
        removedAt: undefined,
      };
      delete nextEntries[mod.modKey].removedAt;
    }
  }

  for (const [modKey, prev] of Object.entries(prevEntries)) {
    if (currentByKey.has(modKey)) continue;
    const removedAt = prev.removedAt || nowIso;
    nextEntries[modKey] = {
      ...prev,
      removedAt,
    };
    if (!prev.removedAt && !isInitialBaseline) {
      scanChanges.push({
        modKey: prev.modKey,
        packageId: prev.packageId,
        packageIdLower: prev.packageIdLower,
        name: prev.name,
        source: prev.source,
        kind: 'removed',
        reason: 'Mod folder no longer present on disk',
        removedAt: nowIso,
        previousMtimeMs: prev.mtimeMs,
        previousSizeBytes: prev.sizeBytes,
        managedDdsCount: prev.managedDdsCount,
      });
    }
  }

  const previousScanChanges = isInitialBaseline
    ? []
    : scanChanges.length > 0
      ? scanChanges
      : previous.previousScanChanges || [];
  const previousScanAt = isInitialBaseline
    ? undefined
    : scanChanges.length > 0
      ? previous.lastScanAt
      : previous.previousScanAt;

  const sinceLastLaunch =
    previous.lastLaunchAt && previous.launchSnapshot
      ? diffAgainstSnapshot(previous.launchSnapshot, mods, ddsByKey, nowIso)
      : [];

  const historyByPackageId: Record<string, ModHistoryRecord> = {};
  for (const record of Object.values(nextEntries)) {
    const existing = historyByPackageId[record.packageIdLower];
    if (!existing) {
      historyByPackageId[record.packageIdLower] = record;
      continue;
    }
    if (existing.removedAt && !record.removedAt) {
      historyByPackageId[record.packageIdLower] = record;
      continue;
    }
    if (!existing.removedAt && !record.removedAt) {
      if (MOD_SOURCE_RANK[record.source] < MOD_SOURCE_RANK[existing.source]) {
        historyByPackageId[record.packageIdLower] = record;
      }
    }
  }

  const nextHistory: ModHistoryFile = {
    lastScanAt: nowIso,
    ...(previousScanAt ? { previousScanAt } : {}),
    ...(previous.lastLaunchAt ? { lastLaunchAt: previous.lastLaunchAt } : {}),
    entries: nextEntries,
    previousScanChanges,
    ...(previous.launchSnapshot ? { launchSnapshot: previous.launchSnapshot } : {}),
  };

  const totalTracked = Object.values(nextEntries).filter(
    (entry) => !entry.removedAt
  ).length;

  const report: ModUpdateReport = {
    lastScanAt: nextHistory.lastScanAt,
    ...(previousScanAt ? { previousScanAt } : {}),
    ...(previous.lastLaunchAt ? { lastLaunchAt: previous.lastLaunchAt } : {}),
    totalTracked,
    sincePreviousScan: previousScanChanges,
    sinceLastLaunch,
    historyByPackageId,
  };

  return { nextHistory, report };
}

export function recordLaunchSnapshot(params: {
  history: ModHistoryFile;
  mods: ModRecord[];
  dataDir: string;
  nowMs?: number;
}): ModHistoryFile {
  const { history, mods, dataDir, nowMs } = params;
  const nowIso = new Date(nowMs ?? Date.now()).toISOString();
  const launchSnapshot: Record<string, SnapshotRecord> = {};

  for (const mod of mods) {
    const dds = readManagedDdsState(mod.path, dataDir);
    launchSnapshot[mod.modKey] = {
      modKey: mod.modKey,
      packageId: mod.packageId,
      packageIdLower: mod.packageIdLower,
      name: mod.name,
      source: mod.source,
      sizeBytes: mod.sizeBytes,
      mtimeMs: mod.mtimeMs,
      supportedVersions: [...mod.supportedVersions],
      managedDdsCount: dds.count,
      managedDdsHash: dds.hash,
    };
  }

  return {
    ...history,
    lastLaunchAt: nowIso,
    launchSnapshot,
  };
}
