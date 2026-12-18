import type { ModPack, ModRecord, ModUserMeta } from '../types';
import { activeDependents as findActiveDependents } from './dependents';
import { insertMods } from './modDrop';
import { isDeactivateLocked } from './modProtection';
import {
  planSmartActivation,
  type SmartInactiveRequirement,
  type SmartMissingRequirement,
} from './smartDependencies';

export function normalizePackModIds(modIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of modIds) {
    const id = raw.trim().toLowerCase();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function generatePackId(packs: ModPack[], name: string): string {
  const base =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'pack';
  const existing = new Set(packs.map((p) => p.id));
  if (!existing.has(base)) return base;
  let i = 2;
  while (existing.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

export function createModPack(
  packs: ModPack[],
  input: { name: string; description?: string; modIds: string[]; color?: string },
  nowIso: string = new Date().toISOString()
): ModPack[] {
  const cleanName = input.name.trim() || 'New Mod Pack';
  const cleanColor = input.color?.trim() || undefined;
  const pack: ModPack = {
    id: generatePackId(packs, cleanName),
    name: cleanName,
    description: (input.description || '').trim(),
    modIds: normalizePackModIds(input.modIds),
    ...(cleanColor ? { color: cleanColor } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return [...packs, pack];
}

export function updateModPack(
  packs: ModPack[],
  id: string,
  patch: Partial<Pick<ModPack, 'name' | 'description' | 'modIds' | 'color'>>,
  nowIso: string = new Date().toISOString()
): ModPack[] {
  let changed = false;
  const next = packs.map((pack) => {
    if (pack.id !== id) return pack;
    changed = true;
    const nextName =
      patch.name !== undefined ? patch.name.trim() || pack.name : pack.name;
    const nextDesc =
      patch.description !== undefined
        ? patch.description.trim()
        : pack.description;
    const nextModIds =
      patch.modIds !== undefined ? normalizePackModIds(patch.modIds) : pack.modIds;

    const updated: ModPack = {
      ...pack,
      name: nextName,
      description: nextDesc,
      modIds: nextModIds,
      updatedAt: nowIso,
    };

    if ('color' in patch) {
      const cleanColor = patch.color?.trim();
      if (cleanColor) {
        updated.color = cleanColor;
      } else {
        delete updated.color;
      }
    }

    return updated;
  });

  return changed ? next : packs;
}

export function deleteModPack(packs: ModPack[], id: string): ModPack[] {
  const next = packs.filter((p) => p.id !== id);
  return next.length === packs.length ? packs : next;
}

export interface EnableModPackPlan {
  pack: ModPack;
  alreadyActiveIds: string[];
  toEnableIds: string[];
  inactiveDependencies: SmartInactiveRequirement[];
  missingPackIds: string[];
  missingDependencies: SmartMissingRequirement[];
}

export function planEnableModPack(params: {
  pack: ModPack;
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
}): EnableModPackPlan {
  const { pack, activeIds, catalogById } = params;
  const activeSet = new Set(activeIds.map((id) => id.toLowerCase()));
  const packIds = normalizePackModIds(pack.modIds);
  const packIdSet = new Set(packIds);

  const alreadyActiveIds: string[] = [];
  const toEnableIds: string[] = [];
  const missingPackIds: string[] = [];

  for (const id of packIds) {
    if (activeSet.has(id)) {
      alreadyActiveIds.push(id);
    } else if (catalogById[id]) {
      toEnableIds.push(id);
    } else {
      missingPackIds.push(id);
    }
  }

  const activationPlan = planSmartActivation({
    targetIds: toEnableIds,
    activeIds,
    catalogById,
  });

  return {
    pack,
    alreadyActiveIds,
    toEnableIds,
    inactiveDependencies: activationPlan.inactiveRequirements.filter(
      (req) => !packIdSet.has(req.packageIdLower)
    ),
    missingPackIds,
    missingDependencies: activationPlan.missingRequirements.filter(
      (req) => !packIdSet.has(req.packageIdLower)
    ),
  };
}

export function buildEnableModPackIds(
  activeIds: string[],
  toEnableIds: string[],
  acceptedDepIds: string[]
): string[] {
  const normalizedToEnable = normalizePackModIds(toEnableIds);
  const enableSet = new Set(normalizedToEnable);
  const normalizedDeps = normalizePackModIds(acceptedDepIds).filter(
    (id) => !enableSet.has(id)
  );
  return insertMods(activeIds, [...normalizedDeps, ...normalizedToEnable]);
}

export interface SharedPackMember {
  idLower: string;
  name: string;
  sharedByPacks: string[];
}

export interface RemoveModPackPlan {
  pack: ModPack;
  activeMemberIds: string[];
  sharedWithOtherPacks: SharedPackMember[];
  lockedIds: string[];
  safeToRemoveIds: string[];
  activeDependents: string[];
}

export function planRemoveModPack(params: {
  pack: ModPack;
  allPacks: ModPack[];
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  modMeta?: Record<string, ModUserMeta>;
}): RemoveModPackPlan {
  const { pack, allPacks, activeIds, catalogById, modMeta = {} } = params;
  const activeLower = activeIds.map((id) => id.toLowerCase());
  const activeSet = new Set(activeLower);
  const packIds = normalizePackModIds(pack.modIds);
  const packSet = new Set(packIds);

  const activeMemberIds = packIds.filter((id) => activeSet.has(id));

  const sharedByMap = new Map<string, string[]>();
  for (const other of allPacks) {
    if (other.id === pack.id) continue;
    const otherMembers = normalizePackModIds(other.modIds);
    const otherIsActive = otherMembers.some((id) => activeSet.has(id));
    if (!otherIsActive) continue;

    for (const id of otherMembers) {
      if (!activeSet.has(id)) continue;
      const list = sharedByMap.get(id) || [];
      list.push(other.name);
      sharedByMap.set(id, list);
    }
  }

  const sharedWithOtherPacks: SharedPackMember[] = [];
  const lockedIds: string[] = [];
  const safeToRemoveIds: string[] = [];

  for (const id of activeMemberIds) {
    const sharedBy = sharedByMap.get(id);
    if (sharedBy && sharedBy.length > 0) {
      sharedWithOtherPacks.push({
        idLower: id,
        name: catalogById[id]?.name || id,
        sharedByPacks: sharedBy,
      });
    } else if (isDeactivateLocked(id, modMeta)) {
      lockedIds.push(id);
    } else {
      safeToRemoveIds.push(id);
    }
  }

  const dependentsByMod: Record<string, string[]> = {};
  for (const modId of activeLower) {
    const mod = catalogById[modId];
    if (!mod) continue;
    for (const dep of mod.dependencies) {
      const depId = (dep.packageIdLower || dep.packageId).toLowerCase();
      if (!depId || depId === modId) continue;
      if (!dependentsByMod[depId]) dependentsByMod[depId] = [];
      dependentsByMod[depId].push(modId);
    }
  }

  const safeSet = new Set(safeToRemoveIds);
  const activeDependents = findActiveDependents(
    safeSet,
    activeSet,
    dependentsByMod
  ).filter((depId) => !packSet.has(depId));

  return {
    pack,
    activeMemberIds,
    sharedWithOtherPacks,
    lockedIds,
    safeToRemoveIds,
    activeDependents,
  };
}

export function buildRemoveModPackIds(
  activeIds: string[],
  selectedRemoveIds: string[]
): string[] {
  const removeSet = new Set(normalizePackModIds(selectedRemoveIds));
  if (removeSet.size === 0) return activeIds;
  const next = activeIds.filter((id) => !removeSet.has(id.toLowerCase()));
  return next.length === activeIds.length ? activeIds : next;
}
