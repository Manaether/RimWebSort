import { describe, expect, it, vi } from 'vitest';
import type { ModRecord, ModSource, ModUserMeta } from '#shared';
import {
  addTagToMeta,
  buildModContextMenuItems,
  clampMenuPosition,
  dispatchModContextMenuAction,
  getNextMenuIndex,
  toggleTagInMeta,
  type ModContextMenuEntry,
  type ModContextMenuItem,
} from './modContextMenu';

function makeMod(overrides: Partial<ModRecord> & { source: ModSource }): ModRecord {
  const packageId = overrides.packageId || 'Example.Author.Mod';
  const packageIdLower = overrides.packageIdLower || packageId.toLowerCase();
  return {
    modKey: overrides.modKey || `${overrides.source}:${packageIdLower}`,
    packageId,
    packageIdLower,
    name: overrides.name || 'Example Mod',
    authors: overrides.authors || ['Author'],
    description: overrides.description || '',
    supportedVersions: overrides.supportedVersions || ['1.6'],
    versionFolders: overrides.versionFolders || [],
    dependencies: overrides.dependencies || [],
    loadBefore: overrides.loadBefore || [],
    loadAfter: overrides.loadAfter || [],
    forceLoadBefore: overrides.forceLoadBefore || [],
    forceLoadAfter: overrides.forceLoadAfter || [],
    incompatibleWith: overrides.incompatibleWith || [],
    path: overrides.path || `/mods/${packageIdLower}`,
    folderName: overrides.folderName || packageIdLower,
    hasPreview: false,
    sizeBytes: 1024,
    mtimeMs: 1000,
    contentFootprint: {
      hasAssemblies: false,
      assemblyCount: 0,
      assemblyNames: [],
      hasPatches: false,
      hasDefs: false,
      hasLanguages: false,
    },
    ...overrides,
  };
}

function itemIds(entries: ModContextMenuEntry[]): string[] {
  return entries.filter((e): e is ModContextMenuItem => e.type === 'item').map((e) => e.id);
}

function assertCleanDividers(entries: ModContextMenuEntry[]): void {
  expect(entries.length).toBeGreaterThan(0);
  expect(entries[0].type).not.toBe('divider');
  expect(entries[entries.length - 1].type).not.toBe('divider');
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].type === 'divider') {
      expect(entries[i - 1].type).not.toBe('divider');
    }
  }
}

describe('buildModContextMenuItems', () => {
  const officialMod = makeMod({
    source: 'official',
    packageId: 'Ludeon.RimWorld.Biotech',
    packageIdLower: 'ludeon.rimworld.biotech',
    name: 'Biotech',
  });
  const localMod = makeMod({
    source: 'local',
    packageId: 'Local.Pack.Mod',
    packageIdLower: 'local.pack.mod',
    name: 'Local Pack',
  });
  const workshopMod = makeMod({
    source: 'workshop',
    packageId: 'OskarPotocki.VanillaFactionsExpanded.Core',
    packageIdLower: 'oskarpotocki.vanillaexpanded.framework',
    name: 'Vanilla Expanded Framework',
    workshopId: '2023507013',
  });

  it('builds matrix for official active and inactive mods without delete, freeze, or steam items', () => {
    const activeEntries = buildModContextMenuItems({
      idLower: officialMod.packageIdLower,
      mod: officialMod,
      isActive: true,
    });
    assertCleanDividers(activeEntries);
    expect(itemIds(activeEntries)).toEqual([
      'deactivate',
      'inspect',
      'favorite',
      'tag',
      'open-folder',
      'open-about',
      'copy-id',
    ]);

    const inactiveEntries = buildModContextMenuItems({
      idLower: officialMod.packageIdLower,
      mod: officialMod,
      isActive: false,
    });
    assertCleanDividers(inactiveEntries);
    expect(itemIds(inactiveEntries)).toEqual([
      'activate',
      'inspect',
      'favorite',
      'tag',
      'open-folder',
      'open-about',
      'copy-id',
    ]);
  });

  it('builds matrix for local active and inactive mods with delete but no freeze or unsubscribe', () => {
    const activeEntries = buildModContextMenuItems({
      idLower: localMod.packageIdLower,
      mod: localMod,
      isActive: true,
    });
    assertCleanDividers(activeEntries);
    expect(itemIds(activeEntries)).toEqual([
      'deactivate',
      'inspect',
      'favorite',
      'tag',
      'open-folder',
      'open-about',
      'copy-id',
      'delete',
    ]);

    const deleteItem = activeEntries.find((e) => e.type === 'item' && e.id === 'delete');
    expect(deleteItem).toMatchObject({ label: 'Delete Mod Folder...', tone: 'danger' });

    const inactiveEntries = buildModContextMenuItems({
      idLower: localMod.packageIdLower,
      mod: localMod,
      isActive: false,
    });
    assertCleanDividers(inactiveEntries);
    expect(itemIds(inactiveEntries)).toEqual([
      'activate',
      'inspect',
      'favorite',
      'tag',
      'open-folder',
      'open-about',
      'copy-id',
      'delete',
    ]);
  });

  it('builds matrix for workshop active and inactive mods with freeze, steam links, unsubscribe, and delete', () => {
    const activeEntries = buildModContextMenuItems({
      idLower: workshopMod.packageIdLower,
      mod: workshopMod,
      isActive: true,
    });
    assertCleanDividers(activeEntries);
    expect(itemIds(activeEntries)).toEqual([
      'deactivate',
      'inspect',
      'favorite',
      'tag',
      'open-folder',
      'open-about',
      'copy-id',
      'freeze',
      'steam-web',
      'steam-client',
      'unsubscribe',
      'delete',
    ]);

    const steamWeb = activeEntries.find((e) => e.type === 'item' && e.id === 'steam-web');
    const steamClient = activeEntries.find((e) => e.type === 'item' && e.id === 'steam-client');
    const unsub = activeEntries.find((e) => e.type === 'item' && e.id === 'unsubscribe');
    const del = activeEntries.find((e) => e.type === 'item' && e.id === 'delete');

    expect(steamWeb).toMatchObject({
      label: 'Open Workshop Page',
      href: 'https://steamcommunity.com/sharedfiles/filedetails/?id=2023507013',
      external: true,
    });
    expect(steamClient).toMatchObject({
      label: 'Open in Steam Client',
      href: 'steam://url/CommunityFilePage/2023507013',
      external: false,
    });
    expect(unsub).toMatchObject({ label: 'Unsubscribe in Steam...', tone: 'warning' });
    expect(del).toMatchObject({ label: 'Delete Mod Folder...', tone: 'danger' });

    const inactiveEntries = buildModContextMenuItems({
      idLower: workshopMod.packageIdLower,
      mod: workshopMod,
      isActive: false,
    });
    assertCleanDividers(inactiveEntries);
    expect(itemIds(inactiveEntries)[0]).toBe('activate');
  });

  it('builds matrix for missing mods (active and inactive) with steam-search and no filesystem actions', () => {
    const activeMissing = buildModContextMenuItems({
      idLower: 'missing.mod.id',
      mod: undefined,
      isActive: true,
    });
    assertCleanDividers(activeMissing);
    expect(itemIds(activeMissing)).toEqual([
      'deactivate',
      'inspect',
      'copy-id',
      'steam-search',
    ]);

    const searchItem = activeMissing.find((e) => e.type === 'item' && e.id === 'steam-search');
    expect(searchItem).toMatchObject({
      label: 'Search Steam Workshop',
      href: 'https://steamcommunity.com/workshop/browse/?appid=294100&searchtext=missing.mod.id',
      external: true,
    });

    const inactiveMissing = buildModContextMenuItems({
      idLower: 'missing.mod.id',
      mod: undefined,
      isActive: false,
    });
    assertCleanDividers(inactiveMissing);
    expect(itemIds(inactiveMissing)).toEqual(['inspect', 'copy-id', 'steam-search']);
  });
});

describe('getNextMenuIndex', () => {
  const entries: ModContextMenuEntry[] = [
    { type: 'item', id: 'activate', label: 'Activate Mod' },
    { type: 'divider', id: 'div-1' },
    { type: 'item', id: 'inspect', label: 'Inspect Details' },
    { type: 'item', id: 'freeze', label: 'Freeze', disabled: true },
    { type: 'divider', id: 'div-2' },
    { type: 'item', id: 'copy-id', label: 'Copy packageId' },
  ];

  it('skips dividers and disabled items and wraps around', () => {
    expect(getNextMenuIndex(entries, -1, 'ArrowDown')).toBe(0);
    expect(getNextMenuIndex(entries, 0, 'ArrowDown')).toBe(2);
    expect(getNextMenuIndex(entries, 2, 'ArrowDown')).toBe(5);
    expect(getNextMenuIndex(entries, 5, 'ArrowDown')).toBe(0);

    expect(getNextMenuIndex(entries, -1, 'ArrowUp')).toBe(5);
    expect(getNextMenuIndex(entries, 0, 'ArrowUp')).toBe(5);
    expect(getNextMenuIndex(entries, 5, 'ArrowUp')).toBe(2);
    expect(getNextMenuIndex(entries, 2, 'ArrowUp')).toBe(0);
  });

  it('supports Home and End keys while skipping non-selectable entries', () => {
    const withLeadingDisabled: ModContextMenuEntry[] = [
      { type: 'item', id: 'activate', label: 'Activate', disabled: true },
      ...entries.slice(1),
      { type: 'item', id: 'delete', label: 'Delete', disabled: true },
    ];
    expect(getNextMenuIndex(withLeadingDisabled, 3, 'Home')).toBe(2);
    expect(getNextMenuIndex(withLeadingDisabled, 2, 'End')).toBe(5);
  });

  it('returns -1 when no selectable items exist', () => {
    expect(getNextMenuIndex([], 0, 'ArrowDown')).toBe(-1);
    expect(
      getNextMenuIndex(
        [
          { type: 'divider', id: 'd' },
          { type: 'item', id: 'inspect', label: 'Inspect', disabled: true },
        ],
        0,
        'Home'
      )
    ).toBe(-1);
  });
});

describe('clampMenuPosition', () => {
  it('keeps positions within viewport bounds and respects margin', () => {
    const viewport = { width: 1280, height: 800 };
    const menuSize = { width: 240, height: 320 };

    expect(clampMenuPosition({ x: 100, y: 120 }, menuSize, viewport)).toEqual({ x: 100, y: 120 });
    expect(clampMenuPosition({ x: 1200, y: 760 }, menuSize, viewport, 8)).toEqual({
      x: 1032,
      y: 472,
    });
    expect(clampMenuPosition({ x: -15, y: 2 }, menuSize, viewport, 10)).toEqual({ x: 10, y: 10 });
  });

  it('falls back safely to margin when viewport is smaller than the menu', () => {
    expect(
      clampMenuPosition({ x: 50, y: 50 }, { width: 300, height: 400 }, { width: 200, height: 250 }, 8)
    ).toEqual({ x: 8, y: 8 });
  });
});

describe('dispatchModContextMenuAction and tag helpers', () => {
  const workshopMod = makeMod({
    source: 'workshop',
    packageId: 'Author.CoolMod',
    packageIdLower: 'author.coolmod',
    workshopId: '123456789',
  });
  const officialMod = makeMod({
    source: 'official',
    packageId: 'Ludeon.RimWorld',
    packageIdLower: 'ludeon.rimworld',
  });

  it('routes actions to typed callbacks and closes when appropriate', () => {
    const handlers = {
      onActivate: vi.fn(),
      onDeactivate: vi.fn(),
      onInspect: vi.fn(),
      onOpenTagEditor: vi.fn(),
      onOpenFolder: vi.fn(),
      onOpenAbout: vi.fn(),
      onCopyPackageId: vi.fn(),
      onFreeze: vi.fn(),
      onRequestRemoval: vi.fn(),
      onOpenUrl: vi.fn(),
      onClose: vi.fn(),
    };

    const items = buildModContextMenuItems({
      idLower: workshopMod.packageIdLower,
      mod: workshopMod,
      isActive: false,
    }).filter((e): e is ModContextMenuItem => e.type === 'item');

    const byId = Object.fromEntries(items.map((item) => [item.id, item])) as Record<
      string,
      ModContextMenuItem
    >;

    expect(
      dispatchModContextMenuAction(byId['activate'], { idLower: workshopMod.packageIdLower, mod: workshopMod }, handlers)
    ).toEqual({ handled: true, shouldClose: true, openTagEditor: false });
    expect(handlers.onActivate).toHaveBeenCalledWith('author.coolmod');

    expect(
      dispatchModContextMenuAction(byId['inspect'], { idLower: workshopMod.packageIdLower, mod: workshopMod }, handlers)
    ).toEqual({ handled: true, shouldClose: true, openTagEditor: false });
    expect(handlers.onInspect).toHaveBeenCalledWith('author.coolmod');

    expect(
      dispatchModContextMenuAction(byId['tag'], { idLower: workshopMod.packageIdLower, mod: workshopMod }, handlers)
    ).toEqual({ handled: true, shouldClose: false, openTagEditor: true });
    expect(handlers.onOpenTagEditor).toHaveBeenCalledTimes(1);
    expect(handlers.onClose).toHaveBeenCalledTimes(2);

    dispatchModContextMenuAction(byId['open-folder'], { idLower: workshopMod.packageIdLower, mod: workshopMod }, handlers);
    expect(handlers.onOpenFolder).toHaveBeenCalledWith(workshopMod);

    dispatchModContextMenuAction(byId['open-about'], { idLower: workshopMod.packageIdLower, mod: workshopMod }, handlers);
    expect(handlers.onOpenAbout).toHaveBeenCalledWith(workshopMod);

    dispatchModContextMenuAction(byId['copy-id'], { idLower: workshopMod.packageIdLower, mod: workshopMod }, handlers);
    expect(handlers.onCopyPackageId).toHaveBeenCalledWith('Author.CoolMod');

    dispatchModContextMenuAction(byId['freeze'], { idLower: workshopMod.packageIdLower, mod: workshopMod }, handlers);
    expect(handlers.onFreeze).toHaveBeenCalledWith(workshopMod);

    expect(
      dispatchModContextMenuAction(byId['steam-web'], { idLower: workshopMod.packageIdLower, mod: workshopMod }, handlers)
    ).toEqual({
      handled: true,
      shouldClose: true,
      openTagEditor: false,
      openUrl: {
        url: 'https://steamcommunity.com/sharedfiles/filedetails/?id=123456789',
        external: true,
      },
    });

    dispatchModContextMenuAction(byId['unsubscribe'], { idLower: workshopMod.packageIdLower, mod: workshopMod }, handlers);
    expect(handlers.onRequestRemoval).toHaveBeenCalledWith('unsubscribe', workshopMod);

    dispatchModContextMenuAction(byId['delete'], { idLower: workshopMod.packageIdLower, mod: workshopMod }, handlers);
    expect(handlers.onRequestRemoval).toHaveBeenCalledWith('delete', workshopMod);
  });

  it('guards against disabled items or ineligible mod sources during dispatch', () => {
    const handlers = {
      onFreeze: vi.fn(),
      onRequestRemoval: vi.fn(),
      onClose: vi.fn(),
    };

    expect(
      dispatchModContextMenuAction(
        { type: 'item', id: 'delete', label: 'Delete Mod Folder...' },
        { idLower: officialMod.packageIdLower, mod: officialMod },
        handlers
      )
    ).toEqual({ handled: false, shouldClose: false, openTagEditor: false });
    expect(
      dispatchModContextMenuAction(
        { type: 'item', id: 'freeze', label: 'Freeze', disabled: true },
        { idLower: workshopMod.packageIdLower, mod: workshopMod },
        handlers
      )
    ).toEqual({ handled: false, shouldClose: false, openTagEditor: false });
    expect(handlers.onFreeze).not.toHaveBeenCalled();
    expect(handlers.onRequestRemoval).not.toHaveBeenCalled();
    expect(handlers.onClose).not.toHaveBeenCalled();
  });

  it('adds and toggles tags in ModUserMeta while preserving notes and color', () => {
    const base: ModUserMeta = { tags: ['core'], color: '#e2a03f', notes: 'keep' };
    expect(addTagToMeta(base, '   ')).toBeNull();
    expect(addTagToMeta(base, 'core')).toBeNull();

    const added = addTagToMeta(base, '  qol  ');
    expect(added).toEqual({ tags: ['core', 'qol'], color: '#e2a03f', notes: 'keep' });

    const toggledOff = toggleTagInMeta(added!, 'core');
    expect(toggledOff).toEqual({ tags: ['qol'], color: '#e2a03f', notes: 'keep' });

    const toggledOn = toggleTagInMeta(undefined, 'combat');
    expect(toggledOn).toEqual({ tags: ['combat'] });
  });

  it('reflects favorite state and locked-item disabled states from meta', () => {
    const workshopModLocked = makeMod({
      source: 'workshop',
      packageId: 'Author.LockedMod',
      packageIdLower: 'author.lockedmod',
      workshopId: '999',
    });

    const lockedMeta: ModUserMeta = {
      tags: [],
      favorite: true,
      protection: { lockDeactivate: true, lockDelete: true },
    };

    const entries = buildModContextMenuItems({
      idLower: workshopModLocked.packageIdLower,
      mod: workshopModLocked,
      isActive: true,
      meta: lockedMeta,
    });

    const deactivate = entries.find((e) => e.type === 'item' && e.id === 'deactivate');
    const favorite = entries.find((e) => e.type === 'item' && e.id === 'favorite');
    const unsubscribe = entries.find((e) => e.type === 'item' && e.id === 'unsubscribe');
    const del = entries.find((e) => e.type === 'item' && e.id === 'delete');

    expect(deactivate).toMatchObject({ label: 'Deactivate Mod (Locked)', disabled: true });
    expect(favorite).toMatchObject({ label: 'Remove from Favorites' });
    expect(unsubscribe).toMatchObject({ label: 'Unsubscribe in Steam... (Locked)', disabled: true });
    expect(del).toMatchObject({ label: 'Delete Mod Folder... (Locked)', disabled: true });

    // ArrowDown from -1 skips the disabled deactivate item and lands on inspect
    expect(getNextMenuIndex(entries, -1, 'ArrowDown')).toBe(1);

    // Dispatching locked items does nothing; dispatching favorite triggers onToggleFavorite
    const handlers = {
      onDeactivate: vi.fn(),
      onRequestRemoval: vi.fn(),
      onToggleFavorite: vi.fn(),
      onClose: vi.fn(),
    };
    expect(
      dispatchModContextMenuAction(deactivate as ModContextMenuItem, {
        idLower: workshopModLocked.packageIdLower,
        mod: workshopModLocked,
      }, handlers)
    ).toEqual({ handled: false, shouldClose: false, openTagEditor: false });
    expect(
      dispatchModContextMenuAction(del as ModContextMenuItem, {
        idLower: workshopModLocked.packageIdLower,
        mod: workshopModLocked,
      }, handlers)
    ).toEqual({ handled: false, shouldClose: false, openTagEditor: false });
    expect(handlers.onDeactivate).not.toHaveBeenCalled();
    expect(handlers.onRequestRemoval).not.toHaveBeenCalled();

    expect(
      dispatchModContextMenuAction(favorite as ModContextMenuItem, {
        idLower: workshopModLocked.packageIdLower,
        mod: workshopModLocked,
      }, handlers)
    ).toEqual({ handled: true, shouldClose: true, openTagEditor: false });
    expect(handlers.onToggleFavorite).toHaveBeenCalledWith('author.lockedmod');
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });
});
