import {
  makeSteamClientUrl,
  makeSteamSearchUrl,
  makeSteamWebUrl,
  OFFICIAL_SET,
} from '#shared';
import type { ModDependency, ModRecord, ModUserMeta } from '../types';
import { isDeactivateLocked } from './modProtection';
import type { Insertion } from './modDrop';
import { insertMods } from './modDrop';
import type { StorageLike } from './savedSearches';

export const AUTO_ENABLED_DEPS_STORAGE_KEY = 'rimwebsort-auto-deps-v1';

export interface SmartInactiveRequirement {
  packageId: string;
  packageIdLower: string;
  name: string;
  requiredBy: string[];
  depth: number;
}

export interface SmartMissingRequirement {
  packageId: string;
  packageIdLower: string;
  displayName: string;
  requiredBy: string[];
  depth: number;
  workshopId?: string;
  steamWebUrl?: string;
  steamClientUrl?: string;
  searchUrl: string;
}

export interface SmartActivationPlan {
  requestedIds: string[];
  inactiveRequirements: SmartInactiveRequirement[];
  missingRequirements: SmartMissingRequirement[];
  needsPreview: boolean;
}

export interface SmartOrphanCandidate {
  packageId: string;
  packageIdLower: string;
  name: string;
  requiredBy: string[];
}

export interface SmartProtectedDependency {
  packageId: string;
  packageIdLower: string;
  name: string;
  requiredBy: string[];
  reason: 'shared' | 'manual';
}

export interface SmartDeactivationPlan {
  targetIds: string[];
  activeDependents: string[];
  orphanedDependencies: SmartOrphanCandidate[];
  protectedShared: SmartProtectedDependency[];
  protectedManual: SmartProtectedDependency[];
  needsPreview: boolean;
}

function getDefaultStorage(): StorageLike | null {
  if (
    typeof globalThis !== 'undefined' &&
    'localStorage' in globalThis &&
    globalThis.localStorage
  ) {
    return globalThis.localStorage;
  }
  return null;
}

export function extractWorkshopId(dep: ModDependency): string | undefined {
  const direct = dep.workshopId?.trim();
  if (direct) return direct;

  for (const url of [dep.steamWorkshopUrl, dep.downloadUrl]) {
    if (!url) continue;
    const queryMatch = /[?&]id=(\d+)/.exec(url);
    if (queryMatch) return queryMatch[1];
    const clientMatch = /CommunityFilePage\/(\d+)/i.exec(url);
    if (clientMatch) return clientMatch[1];
  }
  return undefined;
}

export function planSmartActivation(params: {
  targetIds: string[];
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
}): SmartActivationPlan {
  const { targetIds, activeIds, catalogById } = params;
  const activeSet = new Set(activeIds.map((id) => id.toLowerCase()));

  const requestedIds: string[] = [];
  const requestedSet = new Set<string>();
  for (const rawId of targetIds) {
    const idLower = rawId.toLowerCase();
    if (!idLower || activeSet.has(idLower) || requestedSet.has(idLower)) continue;
    requestedSet.add(idLower);
    requestedIds.push(idLower);
  }

  const depthById = new Map<string, number>();
  const requiredByMap = new Map<string, Set<string>>();
  const depRecordMap = new Map<string, ModDependency>();
  const queue: Array<{ idLower: string; depth: number }> = [];

  for (const idLower of requestedIds) {
    depthById.set(idLower, 0);
    queue.push({ idLower, depth: 0 });
  }

  let head = 0;
  while (head < queue.length) {
    const { idLower, depth } = queue[head++];
    const mod = catalogById[idLower];
    if (!mod) continue;

    for (const dep of mod.dependencies) {
      const depId = (dep.packageIdLower || dep.packageId).toLowerCase();
      if (!depId || activeSet.has(depId) || requestedSet.has(depId)) continue;

      let reqSet = requiredByMap.get(depId);
      if (!reqSet) {
        reqSet = new Set<string>();
        requiredByMap.set(depId, reqSet);
      }
      reqSet.add(idLower);

      const prevDep = depRecordMap.get(depId);
      if (
        !prevDep ||
        (!extractWorkshopId(prevDep) && extractWorkshopId(dep)) ||
        (!prevDep.displayName && dep.displayName)
      ) {
        depRecordMap.set(depId, dep);
      }

      if (!depthById.has(depId)) {
        const nextDepth = depth + 1;
        depthById.set(depId, nextDepth);
        if (catalogById[depId]) {
          queue.push({ idLower: depId, depth: nextDepth });
        }
      }
    }
  }

  const inactiveRequirements: SmartInactiveRequirement[] = [];
  const missingRequirements: SmartMissingRequirement[] = [];

  for (const [depId, depth] of depthById.entries()) {
    if (depth === 0) continue;
    const requiredBy = [...(requiredByMap.get(depId) ?? [])];
    const installed = catalogById[depId];
    if (installed) {
      inactiveRequirements.push({
        packageId: installed.packageId,
        packageIdLower: depId,
        name: installed.name,
        requiredBy,
        depth,
      });
    } else {
      const dep = depRecordMap.get(depId);
      const packageId = dep?.packageId || depId;
      const displayName = dep?.displayName || packageId;
      const workshopId = dep ? extractWorkshopId(dep) : undefined;
      missingRequirements.push({
        packageId,
        packageIdLower: depId,
        displayName,
        requiredBy,
        depth,
        workshopId,
        steamWebUrl: workshopId
          ? makeSteamWebUrl(workshopId)
          : dep?.steamWorkshopUrl,
        steamClientUrl: workshopId ? makeSteamClientUrl(workshopId) : undefined,
        searchUrl: makeSteamSearchUrl(displayName),
      });
    }
  }

  inactiveRequirements.sort(
    (a, b) => a.depth - b.depth || a.name.localeCompare(b.name)
  );
  missingRequirements.sort(
    (a, b) => a.depth - b.depth || a.displayName.localeCompare(b.displayName)
  );

  return {
    requestedIds,
    inactiveRequirements,
    missingRequirements,
    needsPreview:
      inactiveRequirements.length > 0 || missingRequirements.length > 0,
  };
}

export function buildSmartActivationIds(
  activeIds: string[],
  requestedIds: string[],
  acceptedRequirementIds: string[],
  target?: Insertion
): string[] {
  const normalizedRequested = requestedIds.map((id) => id.toLowerCase());
  const requestedSet = new Set(normalizedRequested);
  const normalizedReqs = acceptedRequirementIds
    .map((id) => id.toLowerCase())
    .filter((id) => !requestedSet.has(id));

  return insertMods(activeIds, [...normalizedReqs, ...normalizedRequested], target);
}

function buildActiveDependentsGraph(
  activeIds: string[],
  catalogById: Record<string, ModRecord>,
  dependentsByMod?: Record<string, string[]>
): Map<string, Set<string>> {
  const activeSet = new Set(activeIds.map((id) => id.toLowerCase()));
  const graph = new Map<string, Set<string>>();

  const addEdge = (depId: string, consumerId: string) => {
    if (!depId || !consumerId || depId === consumerId) return;
    if (!activeSet.has(depId) || !activeSet.has(consumerId)) return;
    let set = graph.get(depId);
    if (!set) {
      set = new Set<string>();
      graph.set(depId, set);
    }
    set.add(consumerId);
  };

  for (const modId of activeSet) {
    const mod = catalogById[modId];
    if (!mod) continue;
    for (const dep of mod.dependencies) {
      const depId = (dep.packageIdLower || dep.packageId).toLowerCase();
      addEdge(depId, modId);
    }
  }

  if (dependentsByMod) {
    for (const [depIdRaw, consumers] of Object.entries(dependentsByMod)) {
      const depId = depIdRaw.toLowerCase();
      for (const consumer of consumers) {
        addEdge(depId, consumer.toLowerCase());
      }
    }
  }

  return graph;
}

export function planSmartDeactivation(params: {
  targetIds: string[];
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  manuallyEnabledIds: ReadonlySet<string>;
  dependentsByMod?: Record<string, string[]>;
  modMeta?: Record<string, ModUserMeta>;
}): SmartDeactivationPlan {
  const {
    targetIds,
    activeIds,
    catalogById,
    manuallyEnabledIds,
    dependentsByMod,
    modMeta = {},
  } = params;

  const activeLower = activeIds.map((id) => id.toLowerCase());
  const activeSet = new Set(activeLower);
  const requestedSet = new Set(
    targetIds.map((id) => id.toLowerCase()).filter((id) => activeSet.has(id))
  );
  const normalizedTargets = activeLower.filter((id) => requestedSet.has(id));

  const dependentsGraph = buildActiveDependentsGraph(
    activeLower,
    catalogById,
    dependentsByMod
  );

  const activeDepSet = new Set<string>();
  for (const target of normalizedTargets) {
    for (const consumer of dependentsGraph.get(target) ?? []) {
      if (!requestedSet.has(consumer)) activeDepSet.add(consumer);
    }
  }
  const activeDependents = activeLower.filter((id) => activeDepSet.has(id));

  // Walk transitive active dependencies of targetIds (outside targetIds).
  const candidateOrder: string[] = [];
  const candidateSet = new Set<string>();
  const requiredByTargets = new Map<string, Set<string>>();
  const queue: string[] = [...normalizedTargets];
  const visited = new Set<string>(normalizedTargets);

  let head = 0;
  while (head < queue.length) {
    const idLower = queue[head++];
    const mod = catalogById[idLower];
    if (!mod) continue;

    for (const dep of mod.dependencies) {
      const depId = (dep.packageIdLower || dep.packageId).toLowerCase();
      if (!depId || !activeSet.has(depId) || requestedSet.has(depId)) continue;

      let reqSet = requiredByTargets.get(depId);
      if (!reqSet) {
        reqSet = new Set<string>();
        requiredByTargets.set(depId, reqSet);
      }
      reqSet.add(idLower);

      if (!candidateSet.has(depId)) {
        candidateSet.add(depId);
        candidateOrder.push(depId);
      }
      if (!visited.has(depId)) {
        visited.add(depId);
        queue.push(depId);
      }
    }
  }

  // Fixed-point orphan detection: a candidate becomes an orphan only when all
  // remaining active mods that depend on it are already in removedSet, and it
  // is neither official, deactivate-locked, nor manually enabled.
  const removedSet = new Set<string>(requestedSet);
  const orphanOrder: string[] = [];

  let changed = true;
  while (changed) {
    changed = false;
    for (const depId of candidateOrder) {
      if (removedSet.has(depId)) continue;
      if (OFFICIAL_SET.has(depId)) continue;
      if (isDeactivateLocked(depId, modMeta)) continue;
      if (manuallyEnabledIds.has(depId)) continue;

      const consumers = dependentsGraph.get(depId);
      let hasRemainingConsumer = false;
      if (consumers) {
        for (const consumer of consumers) {
          if (!removedSet.has(consumer)) {
            hasRemainingConsumer = true;
            break;
          }
        }
      }

      if (!hasRemainingConsumer) {
        removedSet.add(depId);
        orphanOrder.push(depId);
        changed = true;
      }
    }
  }

  const orphanedDependencies: SmartOrphanCandidate[] = orphanOrder.map(
    (depId) => {
      const mod = catalogById[depId];
      return {
        packageId: mod?.packageId ?? depId,
        packageIdLower: depId,
        name: mod?.name ?? depId,
        requiredBy: [...(requiredByTargets.get(depId) ?? [])],
      };
    }
  );

  const protectedShared: SmartProtectedDependency[] = [];
  const protectedManual: SmartProtectedDependency[] = [];

  for (const depId of candidateOrder) {
    if (removedSet.has(depId)) continue;
    if (OFFICIAL_SET.has(depId) || isDeactivateLocked(depId, modMeta)) {
      continue;
    }

    const consumers = dependentsGraph.get(depId);
    const remainingConsumers: string[] = [];
    if (consumers) {
      for (const consumer of consumers) {
        if (!removedSet.has(consumer)) remainingConsumers.push(consumer);
      }
    }

    const mod = catalogById[depId];
    if (remainingConsumers.length > 0) {
      protectedShared.push({
        packageId: mod?.packageId ?? depId,
        packageIdLower: depId,
        name: mod?.name ?? depId,
        requiredBy: remainingConsumers,
        reason: 'shared',
      });
    } else if (manuallyEnabledIds.has(depId)) {
      protectedManual.push({
        packageId: mod?.packageId ?? depId,
        packageIdLower: depId,
        name: mod?.name ?? depId,
        requiredBy: [...(requiredByTargets.get(depId) ?? [])],
        reason: 'manual',
      });
    }
  }

  return {
    targetIds: normalizedTargets,
    activeDependents,
    orphanedDependencies,
    protectedShared,
    protectedManual,
    needsPreview:
      activeDependents.length > 0 || orphanedDependencies.length > 0,
  };
}

export function buildSmartDeactivationIds(
  activeIds: string[],
  targetIds: string[],
  extraRemoveIds: string[]
): string[] {
  const removeSet = new Set([
    ...targetIds.map((id) => id.toLowerCase()),
    ...extraRemoveIds.map((id) => id.toLowerCase()),
  ]);
  return activeIds.filter((id) => !removeSet.has(id.toLowerCase()));
}

export function computeActiveOrphanIds(params: {
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  manuallyEnabledIds: ReadonlySet<string>;
  modMeta?: Record<string, ModUserMeta>;
}): Set<string> {
  const { activeIds, catalogById, manuallyEnabledIds, modMeta = {} } = params;
  const activeLower = activeIds.map((id) => id.toLowerCase());
  const dependentsGraph = buildActiveDependentsGraph(activeLower, catalogById);

  const orphans = new Set<string>();
  for (const idLower of activeLower) {
    if (OFFICIAL_SET.has(idLower)) continue;
    if (isDeactivateLocked(idLower, modMeta)) continue;
    if (manuallyEnabledIds.has(idLower)) continue;
    const consumers = dependentsGraph.get(idLower);
    if (!consumers || consumers.size === 0) {
      orphans.add(idLower);
    }
  }
  return orphans;
}

export function loadAutoEnabledDeps(storage?: StorageLike | null): Set<string> {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return new Set<string>();
  try {
    const raw = target.getItem(AUTO_ENABLED_DEPS_STORAGE_KEY);
    if (!raw) return new Set<string>();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set<string>();
    const result = new Set<string>();
    for (const item of parsed) {
      if (typeof item === 'string' && item.trim()) {
        result.add(item.trim().toLowerCase());
      }
    }
    return result;
  } catch {
    return new Set<string>();
  }
}

export function saveAutoEnabledDeps(
  ids: ReadonlySet<string> | readonly string[],
  storage?: StorageLike | null
): void {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return;
  const normalized = new Set<string>();
  for (const id of ids) {
    const clean = id.trim().toLowerCase();
    if (clean) normalized.add(clean);
  }
  try {
    target.setItem(
      AUTO_ENABLED_DEPS_STORAGE_KEY,
      JSON.stringify([...normalized])
    );
  } catch {
    // Ignore storage quota / restricted environment errors.
  }
}
