import type { ModProtection, ModUserMeta } from '../types';

export type ProtectionKind = 'move' | 'deactivate' | 'delete';

function getMetaEntry(
  idLower: string,
  modMeta: Record<string, ModUserMeta>
): ModUserMeta | undefined {
  return modMeta[idLower] ?? modMeta[idLower.toLowerCase()];
}

export function getModProtection(
  meta?: ModUserMeta
): Required<ModProtection> {
  return {
    lockMove: Boolean(meta?.protection?.lockMove),
    lockDeactivate: Boolean(meta?.protection?.lockDeactivate),
    lockDelete: Boolean(meta?.protection?.lockDelete),
  };
}

export function hasAnyProtection(protection?: ModProtection): boolean {
  return Boolean(
    protection?.lockMove ||
      protection?.lockDeactivate ||
      protection?.lockDelete
  );
}

export function isMoveLocked(
  idLower: string,
  modMeta: Record<string, ModUserMeta>
): boolean {
  return Boolean(getMetaEntry(idLower, modMeta)?.protection?.lockMove);
}

export function isDeactivateLocked(
  idLower: string,
  modMeta: Record<string, ModUserMeta>
): boolean {
  return Boolean(getMetaEntry(idLower, modMeta)?.protection?.lockDeactivate);
}

export function isDeleteLocked(
  idLower: string,
  modMeta: Record<string, ModUserMeta>
): boolean {
  return Boolean(getMetaEntry(idLower, modMeta)?.protection?.lockDelete);
}

export function partitionByProtection(
  ids: string[],
  modMeta: Record<string, ModUserMeta>,
  kind: ProtectionKind
): { allowed: string[]; blocked: string[] } {
  const allowed: string[] = [];
  const blocked: string[] = [];
  const check =
    kind === 'move'
      ? isMoveLocked
      : kind === 'deactivate'
        ? isDeactivateLocked
        : isDeleteLocked;

  for (const id of ids) {
    if (check(id, modMeta)) {
      blocked.push(id);
    } else {
      allowed.push(id);
    }
  }
  return { allowed, blocked };
}

function interleaveUnlockedWithPinned(
  activeIds: string[],
  movedUnlocked: string[],
  pinnedSet: ReadonlySet<string>
): string[] {
  let cursor = 0;
  const nextIds = activeIds.map((id) =>
    pinnedSet.has(id) ? id : movedUnlocked[cursor++]
  );
  if (
    nextIds.length === activeIds.length &&
    nextIds.every((id, idx) => id === activeIds[idx])
  ) {
    return activeIds;
  }
  return nextIds;
}

export function moveActiveBlockRespectingLocks(
  activeIds: string[],
  selectedIds: string[],
  direction: 'up' | 'down' | 'top' | 'bottom',
  pinnedSet: ReadonlySet<string>
): { nextIds: string[]; blockedIds: string[] } {
  const selectedSet = new Set(selectedIds.map((id) => id.toLowerCase()));
  if (selectedSet.size === 0) {
    return { nextIds: activeIds, blockedIds: [] };
  }

  const blockedIds = activeIds.filter(
    (id) => selectedSet.has(id.toLowerCase()) && pinnedSet.has(id)
  );
  const unlockedSelected = new Set(
    activeIds.filter(
      (id) => selectedSet.has(id.toLowerCase()) && !pinnedSet.has(id)
    )
  );
  if (unlockedSelected.size === 0) {
    return { nextIds: activeIds, blockedIds };
  }

  const unlockedSlots = activeIds.filter((id) => !pinnedSet.has(id));
  let movedUnlocked: string[];

  if (direction === 'top') {
    const chosen = unlockedSlots.filter((id) => unlockedSelected.has(id));
    const rest = unlockedSlots.filter((id) => !unlockedSelected.has(id));
    movedUnlocked = [...chosen, ...rest];
  } else if (direction === 'bottom') {
    const chosen = unlockedSlots.filter((id) => unlockedSelected.has(id));
    const rest = unlockedSlots.filter((id) => !unlockedSelected.has(id));
    movedUnlocked = [...rest, ...chosen];
  } else if (direction === 'up') {
    movedUnlocked = [...unlockedSlots];
    for (let i = 1; i < movedUnlocked.length; i++) {
      if (
        unlockedSelected.has(movedUnlocked[i]) &&
        !unlockedSelected.has(movedUnlocked[i - 1])
      ) {
        [movedUnlocked[i - 1], movedUnlocked[i]] = [
          movedUnlocked[i],
          movedUnlocked[i - 1],
        ];
      }
    }
  } else {
    movedUnlocked = [...unlockedSlots];
    for (let i = movedUnlocked.length - 2; i >= 0; i--) {
      if (
        unlockedSelected.has(movedUnlocked[i]) &&
        !unlockedSelected.has(movedUnlocked[i + 1])
      ) {
        [movedUnlocked[i + 1], movedUnlocked[i]] = [
          movedUnlocked[i],
          movedUnlocked[i + 1],
        ];
      }
    }
  }

  return {
    nextIds: interleaveUnlockedWithPinned(activeIds, movedUnlocked, pinnedSet),
    blockedIds,
  };
}

export function reorderActiveRespectingLocks(
  activeIds: string[],
  movedIds: string[],
  targetId: string,
  pinnedSet: ReadonlySet<string>,
  options?: { anchorId?: string; after?: boolean }
): { nextIds: string[]; blockedIds: string[] } {
  if (!movedIds.length) {
    return { nextIds: activeIds, blockedIds: [] };
  }
  const targetOrigIdx = activeIds.indexOf(targetId);
  if (targetOrigIdx < 0) {
    return { nextIds: activeIds, blockedIds: [] };
  }

  const movedSet = new Set(movedIds);
  const blockedIds = activeIds.filter(
    (id) => movedSet.has(id) && pinnedSet.has(id)
  );
  if (movedSet.has(targetId)) {
    return { nextIds: activeIds, blockedIds };
  }

  const unlockedMoved = activeIds.filter(
    (id) => movedSet.has(id) && !pinnedSet.has(id)
  );
  if (!unlockedMoved.length) {
    return { nextIds: activeIds, blockedIds };
  }

  const anchor =
    options?.anchorId !== undefined && movedSet.has(options.anchorId)
      ? options.anchorId
      : unlockedMoved[0];
  const insertAfter =
    options?.after !== undefined
      ? options.after
      : activeIds.indexOf(anchor) < targetOrigIdx;

  const unlockedMovedSet = new Set(unlockedMoved);
  const remainingUnlocked = activeIds.filter(
    (id) => !pinnedSet.has(id) && !unlockedMovedSet.has(id)
  );

  let insertIdx: number;
  if (!pinnedSet.has(targetId)) {
    const targetUnlockedIdx = remainingUnlocked.indexOf(targetId);
    if (targetUnlockedIdx < 0) {
      return { nextIds: activeIds, blockedIds };
    }
    insertIdx = insertAfter ? targetUnlockedIdx + 1 : targetUnlockedIdx;
  } else {
    let unlockedSlotsBeforeTarget = 0;
    for (let i = 0; i < targetOrigIdx; i++) {
      if (!pinnedSet.has(activeIds[i])) unlockedSlotsBeforeTarget++;
    }
    insertIdx = insertAfter
      ? Math.min(unlockedSlotsBeforeTarget, remainingUnlocked.length)
      : Math.max(0, unlockedSlotsBeforeTarget - unlockedMoved.length);
  }

  const movedUnlocked = [...remainingUnlocked];
  movedUnlocked.splice(insertIdx, 0, ...unlockedMoved);

  return {
    nextIds: interleaveUnlockedWithPinned(activeIds, movedUnlocked, pinnedSet),
    blockedIds,
  };
}
