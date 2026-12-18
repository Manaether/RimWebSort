import { describe, expect, it } from 'vitest';
import type { ModGroupsByProfile } from '#shared';
import {
  assignModsToGroup,
  buildGroupedListRows,
  createGroup,
  DEFAULT_PROFILE_ID,
  deleteGroup,
  findModGroup,
  getProfileGroups,
  removeModsFromGroups,
  renameGroup,
  setAllGroupsCollapsed,
  setGroupColor,
  setProfileGroups,
  toggleGroupCollapsed,
} from './modGroups';

describe('modGroups helpers', () => {
  it('creates groups with unique membership per profile and stable unique IDs', () => {
    let groups = createGroup([], 'Core Frameworks', ['Brrainz.Harmony', 'ludeon.rimworld', 'brrainz.harmony'], '#e2a03f');
    expect(groups).toHaveLength(1);
    expect(groups[0]).toEqual({
      id: 'core-frameworks',
      name: 'Core Frameworks',
      color: '#e2a03f',
      collapsed: false,
      modIds: ['brrainz.harmony', 'ludeon.rimworld'],
    });

    // Moving a mod into a new group removes it from the previous group
    groups = createGroup(groups, 'Core Frameworks', ['Ludeon.RimWorld']);
    expect(groups).toHaveLength(2);
    expect(groups[1].id).toBe('core-frameworks-2');
    expect(groups[0].modIds).toEqual(['brrainz.harmony']);
    expect(groups[1].modIds).toEqual(['ludeon.rimworld']);
  });

  it('supports rename, color update/clear, delete, assign, remove, and findModGroup', () => {
    let groups = createGroup([], 'QOL', ['mod.a', 'mod.b']);
    groups = createGroup(groups, 'Combat', ['mod.c']);

    groups = renameGroup(groups, 'qol', 'Quality of Life');
    expect(groups[0].name).toBe('Quality of Life');
    expect(groups[0].id).toBe('qol');

    groups = setGroupColor(groups, 'qol', '#38bdf8');
    expect(groups[0].color).toBe('#38bdf8');
    groups = setGroupColor(groups, 'qol', undefined);
    expect(groups[0].color).toBeUndefined();

    // Assign mod.a from qol to combat, deduplicated and case-normalized
    groups = assignModsToGroup(groups, 'combat', ['MOD.A', 'mod.c', 'mod.d']);
    expect(findModGroup(groups, 'MOD.A')?.id).toBe('combat');
    expect(groups[0].modIds).toEqual(['mod.b']);
    expect(groups[1].modIds).toEqual(['mod.c', 'mod.a', 'mod.d']);

    groups = removeModsFromGroups(groups, ['mod.a', 'missing.mod']);
    expect(findModGroup(groups, 'mod.a')).toBeUndefined();
    expect(groups[1].modIds).toEqual(['mod.c', 'mod.d']);

    groups = deleteGroup(groups, 'qol');
    expect(groups.map((g) => g.id)).toEqual(['combat']);
  });

  it('toggles individual and all collapsed states without mutating input', () => {
    const initial = createGroup(createGroup([], 'G1', ['a']), 'G2', ['b']);
    const snapshot = structuredClone(initial);

    const toggled = toggleGroupCollapsed(initial, 'g1');
    expect(toggled[0].collapsed).toBe(true);
    expect(toggled[1].collapsed).toBe(false);
    expect(initial).toEqual(snapshot);

    const allCollapsed = setAllGroupsCollapsed(toggled, true);
    expect(allCollapsed.every((g) => g.collapsed)).toBe(true);

    const allExpanded = setAllGroupsCollapsed(allCollapsed, false);
    expect(allExpanded.every((g) => !g.collapsed)).toBe(true);
  });

  it('isolates groups per profile when switching profiles', () => {
    let all: ModGroupsByProfile = {};
    const defaultGroups = createGroup([], 'Default Group', ['a']);
    const medievalGroups = createGroup([], 'Medieval', ['b', 'c']);

    all = setProfileGroups(all, DEFAULT_PROFILE_ID, defaultGroups);
    all = setProfileGroups(all, 'medieval-run', medievalGroups);

    expect(getProfileGroups(all, DEFAULT_PROFILE_ID)).toEqual(defaultGroups);
    expect(getProfileGroups(all, 'medieval-run')).toEqual(medievalGroups);
    expect(getProfileGroups(all, 'unknown-profile')).toEqual([]);
  });
});

describe('buildGroupedListRows', () => {
  it('returns flat mod rows when no groups exist', () => {
    expect(buildGroupedListRows(['a', 'b'], ['a', 'b', 'c'], [])).toEqual([
      { kind: 'mod', idLower: 'a' },
      { kind: 'mod', idLower: 'b' },
    ]);
  });

  it('preserves sorting order inside groups, respects collapsed state, and emits ungrouped section', () => {
    let groups = createGroup([], 'Core', ['a', 'b']);
    groups = createGroup(groups, 'Visuals', ['c', 'd']);
    groups = toggleGroupCollapsed(groups, 'visuals');

    // Sorted order reverses b before a, and includes ungrouped e
    const visible = ['b', 'e', 'd', 'a', 'c'];
    const rows = buildGroupedListRows(visible, visible, groups);

    expect(rows).toEqual([
      { kind: 'group', group: groups[0], visibleCount: 2, totalCount: 2 },
      { kind: 'mod', idLower: 'b', groupId: 'core' },
      { kind: 'mod', idLower: 'a', groupId: 'core' },
      { kind: 'group', group: groups[1], visibleCount: 2, totalCount: 2 },
      { kind: 'ungrouped', visibleCount: 1, totalCount: 1 },
      { kind: 'mod', idLower: 'e' },
    ]);
  });

  it('hides empty groups during active filtering while keeping accurate totalCount and group membership', () => {
    let groups = createGroup([], 'Core', ['a', 'b']);
    groups = createGroup(groups, 'Visuals', ['c', 'd']);

    const totalIds = ['a', 'b', 'c', 'd', 'e'];
    const filteredVisible = ['b'];

    const filteredRows = buildGroupedListRows(filteredVisible, totalIds, groups, {
      hideEmptyGroups: true,
    });
    expect(filteredRows).toEqual([
      { kind: 'group', group: groups[0], visibleCount: 1, totalCount: 2 },
      { kind: 'mod', idLower: 'b', groupId: 'core' },
    ]);

    // When no filter is active, empty groups remain visible with 0/totalCount
    const unfilteredWithEmpty = buildGroupedListRows(['b'], ['a', 'b', 'c', 'd'], groups, {
      hideEmptyGroups: false,
    });
    expect(unfilteredWithEmpty).toEqual([
      { kind: 'group', group: groups[0], visibleCount: 1, totalCount: 2 },
      { kind: 'mod', idLower: 'b', groupId: 'core' },
      { kind: 'group', group: groups[1], visibleCount: 0, totalCount: 2 },
    ]);
  });
});
