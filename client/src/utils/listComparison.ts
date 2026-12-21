import type { DiagnosticsResult, ModRecord, ReplacementHint } from '../types';

export interface ComparableModList {
  id: string;
  name: string;
  kind: 'draft' | 'saved_config' | 'profile' | 'snapshot' | 'manifest';
  activeMods: string[];
  gameVersion?: string;
  updatedAt?: string;
  modVersions?: Record<string, string>;
}

export type VersionCertainty = 'confirmed_match' | 'version_changed' | 'unrecorded';

export interface ListComparisonAddedItem {
  id: string;
  name: string;
  targetIndex: number;
  mod?: ModRecord;
  targetVersion?: string;
  versionCertainty: VersionCertainty;
}

export interface ListComparisonRemovedItem {
  id: string;
  name: string;
  baseIndex: number;
  mod?: ModRecord;
  baseVersion?: string;
  versionCertainty: VersionCertainty;
}

export interface ListComparisonReorderedItem {
  id: string;
  name: string;
  baseIndex: number;
  targetIndex: number;
  delta: number;
  mod?: ModRecord;
  baseVersion?: string;
  targetVersion?: string;
  versionCertainty: VersionCertainty;
}

export interface ListComparisonUpdatedItem {
  id: string;
  name: string;
  mod?: ModRecord;
  baseVersion?: string;
  targetVersion?: string;
  versionCertainty: VersionCertainty;
  updateReason: string;
}

export interface ListComparisonReplacedItem {
  kind: 'pair' | 'available_upgrade';
  oldId: string;
  oldName: string;
  newId: string;
  newName: string;
  direction: 'target_replaces_base' | 'base_replaces_target' | 'both' | 'in_base' | 'in_target';
  hint: ReplacementHint;
}

export interface ListComparisonUnchangedItem {
  id: string;
  name: string;
  index: number;
  mod?: ModRecord;
  baseVersion?: string;
  targetVersion?: string;
  versionCertainty: VersionCertainty;
}

export interface ListComparisonResult {
  base: ComparableModList;
  target: ComparableModList;
  gameVersionCertainty: VersionCertainty;
  added: ListComparisonAddedItem[];
  removed: ListComparisonRemovedItem[];
  reordered: ListComparisonReorderedItem[];
  updated: ListComparisonUpdatedItem[];
  replaced: ListComparisonReplacedItem[];
  unchanged: ListComparisonUnchangedItem[];
  counts: {
    added: number;
    removed: number;
    reordered: number;
    updated: number;
    replaced: number;
    unchanged: number;
    unrecordedVersionCount: number;
    confirmedVersionMatchCount: number;
  };
}

function normalizeIds(ids: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids) {
    const id = raw.toLowerCase();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function lookupRecordedVersion(
  modVersions: Record<string, string> | undefined,
  idLower: string
): string | undefined {
  if (!modVersions) return undefined;
  const direct = modVersions[idLower];
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  for (const [k, v] of Object.entries(modVersions)) {
    if (k.toLowerCase() === idLower && typeof v === 'string' && v.trim()) {
      return v.trim();
    }
  }
  return undefined;
}

function parseTimestamp(iso?: string): number {
  if (!iso) return NaN;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : NaN;
}

export function compareModLists({
  base,
  target,
  catalogById,
  diagnostics,
}: {
  base: ComparableModList;
  target: ComparableModList;
  catalogById: Record<string, ModRecord>;
  diagnostics?: DiagnosticsResult | null;
}): ListComparisonResult {
  const baseIds = normalizeIds(base.activeMods);
  const targetIds = normalizeIds(target.activeMods);

  const baseIndexMap = new Map<string, number>();
  baseIds.forEach((id, idx) => baseIndexMap.set(id, idx));

  const targetIndexMap = new Map<string, number>();
  targetIds.forEach((id, idx) => targetIndexMap.set(id, idx));

  const baseGv = base.gameVersion?.trim() || '';
  const targetGv = target.gameVersion?.trim() || '';
  const gameVersionCertainty: VersionCertainty =
    !baseGv || !targetGv
      ? 'unrecorded'
      : baseGv === targetGv
        ? 'confirmed_match'
        : 'version_changed';

  const baseTs = parseTimestamp(base.updatedAt);
  const targetTs = parseTimestamp(target.updatedAt);

  const modName = (id: string) => catalogById[id]?.name || id;

  const added: ListComparisonAddedItem[] = [];
  const removed: ListComparisonRemovedItem[] = [];
  const reordered: ListComparisonReorderedItem[] = [];
  const updated: ListComparisonUpdatedItem[] = [];
  const unchanged: ListComparisonUnchangedItem[] = [];

  for (let targetIndex = 0; targetIndex < targetIds.length; targetIndex++) {
    const id = targetIds[targetIndex];
    const mod = catalogById[id];
    const targetVersion = lookupRecordedVersion(target.modVersions, id);
    const baseIndex = baseIndexMap.get(id);

    if (baseIndex === undefined) {
      added.push({
        id,
        name: modName(id),
        targetIndex,
        mod,
        targetVersion,
        versionCertainty: 'unrecorded',
      });
      continue;
    }

    const baseVersion = lookupRecordedVersion(base.modVersions, id);
    let versionCertainty: VersionCertainty = 'unrecorded';
    let updatedByVersion = false;

    if (baseVersion && targetVersion) {
      if (baseVersion === targetVersion) {
        versionCertainty = 'confirmed_match';
      } else {
        versionCertainty = 'version_changed';
        updatedByVersion = true;
        updated.push({
          id,
          name: modName(id),
          mod,
          baseVersion,
          targetVersion,
          versionCertainty: 'version_changed',
          updateReason: `Recorded version changed (${baseVersion} -> ${targetVersion})`,
        });
      }
    }

    if (!updatedByVersion && mod) {
      const newerThanTarget = Number.isFinite(targetTs) && mod.mtimeMs > targetTs;
      const newerThanBase = Number.isFinite(baseTs) && mod.mtimeMs > baseTs;
      if (newerThanTarget || newerThanBase) {
        const refLabel = newerThanTarget ? target.name : base.name;
        updated.push({
          id,
          name: modName(id),
          mod,
          baseVersion,
          targetVersion,
          versionCertainty,
          updateReason: `Installed files modified after "${refLabel}" timestamp`,
        });
      }
    }

    if (baseIndex !== targetIndex) {
      reordered.push({
        id,
        name: modName(id),
        baseIndex,
        targetIndex,
        delta: targetIndex - baseIndex,
        mod,
        baseVersion,
        targetVersion,
        versionCertainty,
      });
    } else {
      unchanged.push({
        id,
        name: modName(id),
        index: baseIndex,
        mod,
        baseVersion,
        targetVersion,
        versionCertainty,
      });
    }
  }

  for (let baseIndex = 0; baseIndex < baseIds.length; baseIndex++) {
    const id = baseIds[baseIndex];
    if (targetIndexMap.has(id)) continue;
    removed.push({
      id,
      name: modName(id),
      baseIndex,
      mod: catalogById[id],
      baseVersion: lookupRecordedVersion(base.modVersions, id),
      versionCertainty: 'unrecorded',
    });
  }

  const replaced: ListComparisonReplacedItem[] = [];
  const replacementsByMod = diagnostics?.replacementsByMod || {};
  const pairedOldIds = new Set<string>();

  for (const oldId of baseIds) {
    const hint = replacementsByMod[oldId];
    if (!hint) continue;
    const newId = hint.newPackageId.toLowerCase();
    if (!targetIndexMap.has(oldId) && targetIndexMap.has(newId)) {
      pairedOldIds.add(oldId);
      replaced.push({
        kind: 'pair',
        oldId,
        oldName: modName(oldId),
        newId,
        newName: hint.newName || modName(newId),
        direction: 'target_replaces_base',
        hint,
      });
    }
  }

  for (const oldId of targetIds) {
    const hint = replacementsByMod[oldId];
    if (!hint) continue;
    const newId = hint.newPackageId.toLowerCase();
    if (!baseIndexMap.has(oldId) && baseIndexMap.has(newId)) {
      pairedOldIds.add(oldId);
      replaced.push({
        kind: 'pair',
        oldId,
        oldName: modName(oldId),
        newId,
        newName: hint.newName || modName(newId),
        direction: 'base_replaces_target',
        hint,
      });
    }
  }

  const seenUpgradeIds = new Set<string>();
  for (const id of [...baseIds, ...targetIds]) {
    if (pairedOldIds.has(id) || seenUpgradeIds.has(id)) continue;
    const hint = replacementsByMod[id];
    if (!hint) continue;
    seenUpgradeIds.add(id);
    const inBase = baseIndexMap.has(id);
    const inTarget = targetIndexMap.has(id);
    replaced.push({
      kind: 'available_upgrade',
      oldId: id,
      oldName: modName(id),
      newId: hint.newPackageId.toLowerCase(),
      newName: hint.newName,
      direction: inBase && inTarget ? 'both' : inTarget ? 'in_target' : 'in_base',
      hint,
    });
  }

  let unrecordedVersionCount = 0;
  let confirmedVersionMatchCount = 0;
  const certainties = [
    ...added.map((i) => i.versionCertainty),
    ...removed.map((i) => i.versionCertainty),
    ...reordered.map((i) => i.versionCertainty),
    ...unchanged.map((i) => i.versionCertainty),
  ];
  for (const c of certainties) {
    if (c === 'confirmed_match') confirmedVersionMatchCount++;
    else if (c === 'unrecorded') unrecordedVersionCount++;
  }

  return {
    base,
    target,
    gameVersionCertainty,
    added,
    removed,
    reordered,
    updated,
    replaced,
    unchanged,
    counts: {
      added: added.length,
      removed: removed.length,
      reordered: reordered.length,
      updated: updated.length,
      replaced: replaced.length,
      unchanged: unchanged.length,
      unrecordedVersionCount,
      confirmedVersionMatchCount,
    },
  };
}

export function applySelectiveMerge({
  baseIds,
  targetIds,
  addIds = [],
  removeIds = [],
  replacePairs = [],
  adoptOrderIds = [],
}: {
  baseIds: string[];
  targetIds: string[];
  addIds?: string[];
  removeIds?: string[];
  replacePairs?: Array<{ fromId: string; toId: string }>;
  adoptOrderIds?: string[];
}): string[] {
  const normBase = normalizeIds(baseIds);
  const normTarget = normalizeIds(targetIds);

  const replaceMap = new Map<string, string>();
  for (const pair of replacePairs) {
    const from = pair.fromId.toLowerCase();
    const to = pair.toId.toLowerCase();
    if (from && to) replaceMap.set(from, to);
  }

  const removeSet = new Set(removeIds.map((id) => id.toLowerCase()));
  const addSet = new Set(addIds.map((id) => id.toLowerCase()));
  const adoptSet = new Set(adoptOrderIds.map((id) => id.toLowerCase()));

  // 1. Swap replacement pairs in-place (deduplicating if toId is already present)
  const afterReplace: string[] = [];
  const seenAfterReplace = new Set<string>();
  for (const id of normBase) {
    const nextId = replaceMap.get(id) ?? id;
    if (seenAfterReplace.has(nextId)) continue;
    seenAfterReplace.add(nextId);
    afterReplace.push(nextId);
  }

  // 2. Remove selected removeIds
  const afterRemove = afterReplace.filter((id) => !removeSet.has(id));

  // 3. Add selected addIds in targetIds order (without duplicating existing entries)
  const existingSet = new Set(afterRemove);
  const afterAdd = [...afterRemove];
  for (const id of normTarget) {
    if (addSet.has(id) && !existingSet.has(id)) {
      existingSet.add(id);
      afterAdd.push(id);
    }
  }

  // 4. Reorder shared items in adoptOrderIds to match targetIds' relative order
  if (adoptSet.size === 0) return afterAdd;

  const resultSet = new Set(afterAdd);
  const orderedAdopt = normTarget.filter((id) => adoptSet.has(id) && resultSet.has(id));
  if (orderedAdopt.length <= 1) return afterAdd;

  const reorderSlotSet = new Set(orderedAdopt);
  let cursor = 0;
  return afterAdd.map((id) => (reorderSlotSet.has(id) ? orderedAdopt[cursor++] : id));
}
