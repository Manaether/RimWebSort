import type { ModGroup, ModGroupsByProfile } from '#shared';

export const DEFAULT_PROFILE_ID = 'default';

export type ModListRenderRow =
  | { kind: 'group'; group: ModGroup; visibleCount: number; totalCount: number }
  | { kind: 'ungrouped'; visibleCount: number; totalCount: number }
  | { kind: 'mod'; idLower: string; groupId?: string };

function normalizeModIds(modIds?: readonly string[]): string[] {
  if (!modIds || modIds.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of modIds) {
    const id = raw.trim().toLowerCase();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

function generateGroupId(groups: ModGroup[], name: string): string {
  const base =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'group';
  const existing = new Set(groups.map((g) => g.id));
  if (!existing.has(base)) return base;
  let suffix = 2;
  while (existing.has(`${base}-${suffix}`)) {
    suffix++;
  }
  return `${base}-${suffix}`;
}

export function getProfileGroups(
  all: ModGroupsByProfile,
  profileId: string
): ModGroup[] {
  return all[profileId] || [];
}

export function setProfileGroups(
  all: ModGroupsByProfile,
  profileId: string,
  groups: ModGroup[]
): ModGroupsByProfile {
  return { ...all, [profileId]: groups };
}

export function createGroup(
  groups: ModGroup[],
  name: string,
  modIds?: string[],
  color?: string
): ModGroup[] {
  const cleanName = name.trim() || 'New Group';
  const normalizedIds = normalizeModIds(modIds);
  const assignedSet = new Set(normalizedIds);

  const cleanedExisting =
    assignedSet.size === 0
      ? groups
      : groups.map((g) => {
          const filtered = g.modIds.filter((id) => !assignedSet.has(id.toLowerCase()));
          return filtered.length === g.modIds.length ? g : { ...g, modIds: filtered };
        });

  const nextGroup: ModGroup = {
    id: generateGroupId(groups, cleanName),
    name: cleanName,
    ...(color ? { color } : {}),
    collapsed: false,
    modIds: normalizedIds,
  };

  return [...cleanedExisting, nextGroup];
}

export function renameGroup(
  groups: ModGroup[],
  groupId: string,
  name: string
): ModGroup[] {
  const cleanName = name.trim();
  if (!cleanName) return groups;
  let changed = false;
  const next = groups.map((g) => {
    if (g.id !== groupId || g.name === cleanName) return g;
    changed = true;
    return { ...g, name: cleanName };
  });
  return changed ? next : groups;
}

export function setGroupColor(
  groups: ModGroup[],
  groupId: string,
  color?: string
): ModGroup[] {
  let changed = false;
  const next = groups.map((g) => {
    if (g.id !== groupId) return g;
    const cleanColor = color?.trim() || undefined;
    if (g.color === cleanColor) return g;
    changed = true;
    if (!cleanColor) {
      const { color: _removed, ...rest } = g;
      return rest;
    }
    return { ...g, color: cleanColor };
  });
  return changed ? next : groups;
}

export function deleteGroup(groups: ModGroup[], groupId: string): ModGroup[] {
  const next = groups.filter((g) => g.id !== groupId);
  return next.length === groups.length ? groups : next;
}

export function toggleGroupCollapsed(
  groups: ModGroup[],
  groupId: string
): ModGroup[] {
  let changed = false;
  const next = groups.map((g) => {
    if (g.id !== groupId) return g;
    changed = true;
    return { ...g, collapsed: !g.collapsed };
  });
  return changed ? next : groups;
}

export function setAllGroupsCollapsed(
  groups: ModGroup[],
  collapsed: boolean
): ModGroup[] {
  let changed = false;
  const next = groups.map((g) => {
    if (g.collapsed === collapsed) return g;
    changed = true;
    return { ...g, collapsed };
  });
  return changed ? next : groups;
}

export function assignModsToGroup(
  groups: ModGroup[],
  groupId: string,
  modIds: string[]
): ModGroup[] {
  const normalizedIds = normalizeModIds(modIds);
  if (normalizedIds.length === 0) return groups;
  if (!groups.some((g) => g.id === groupId)) return groups;

  const targetSet = new Set(normalizedIds);
  let changed = false;

  const next = groups.map((g) => {
    if (g.id !== groupId) {
      const filtered = g.modIds.filter((id) => !targetSet.has(id.toLowerCase()));
      if (filtered.length !== g.modIds.length) {
        changed = true;
        return { ...g, modIds: filtered };
      }
      return g;
    }

    const existingLower = new Set(g.modIds.map((id) => id.toLowerCase()));
    const additions = normalizedIds.filter((id) => !existingLower.has(id));
    if (additions.length === 0) return g;
    changed = true;
    return { ...g, modIds: [...g.modIds, ...additions] };
  });

  return changed ? next : groups;
}

export function removeModsFromGroups(
  groups: ModGroup[],
  modIds: string[]
): ModGroup[] {
  const removeSet = new Set(normalizeModIds(modIds));
  if (removeSet.size === 0) return groups;

  let changed = false;
  const next = groups.map((g) => {
    const filtered = g.modIds.filter((id) => !removeSet.has(id.toLowerCase()));
    if (filtered.length === g.modIds.length) return g;
    changed = true;
    return { ...g, modIds: filtered };
  });

  return changed ? next : groups;
}

export function findModGroup(
  groups: ModGroup[],
  idLower: string
): ModGroup | undefined {
  const target = idLower.trim().toLowerCase();
  if (!target) return undefined;
  return groups.find((g) => g.modIds.some((id) => id.toLowerCase() === target));
}

export function buildGroupedListRows(
  visibleIds: string[],
  totalIds: string[],
  groups: ModGroup[],
  options?: { hideEmptyGroups?: boolean }
): ModListRenderRow[] {
  if (groups.length === 0) {
    return visibleIds.map((idLower) => ({ kind: 'mod', idLower }));
  }

  const totalSet = new Set(totalIds.map((id) => id.toLowerCase()));
  const assignedSet = new Set<string>();
  const rows: ModListRenderRow[] = [];

  for (const group of groups) {
    const memberSet = new Set(group.modIds.map((id) => id.toLowerCase()));
    for (const id of memberSet) {
      assignedSet.add(id);
    }

    let totalCount = 0;
    for (const id of memberSet) {
      if (totalSet.has(id)) totalCount++;
    }

    const visibleMembers = visibleIds.filter((id) => memberSet.has(id.toLowerCase()));
    if (options?.hideEmptyGroups && visibleMembers.length === 0) {
      continue;
    }

    rows.push({
      kind: 'group',
      group,
      visibleCount: visibleMembers.length,
      totalCount,
    });

    if (!group.collapsed) {
      for (const idLower of visibleMembers) {
        rows.push({ kind: 'mod', idLower, groupId: group.id });
      }
    }
  }

  let ungroupedTotalCount = 0;
  for (const id of totalIds) {
    if (!assignedSet.has(id.toLowerCase())) ungroupedTotalCount++;
  }

  const ungroupedVisible = visibleIds.filter((id) => !assignedSet.has(id.toLowerCase()));
  if (ungroupedVisible.length > 0) {
    rows.push({
      kind: 'ungrouped',
      visibleCount: ungroupedVisible.length,
      totalCount: ungroupedTotalCount,
    });
    for (const idLower of ungroupedVisible) {
      rows.push({ kind: 'mod', idLower });
    }
  }

  return rows;
}
