import {
  makeSteamClientUrl,
  makeSteamSearchUrl,
  makeSteamWebUrl,
  type ModRecord,
  type ModRemovalMode,
  type ModUserMeta,
} from '#shared';

export type ModContextMenuActionId =
  | 'activate'
  | 'deactivate'
  | 'inspect'
  | 'favorite'
  | 'tag'
  | 'open-folder'
  | 'open-about'
  | 'copy-id'
  | 'freeze'
  | 'steam-web'
  | 'steam-client'
  | 'steam-search'
  | 'unsubscribe'
  | 'delete';

export type ModContextMenuTone = 'default' | 'warning' | 'danger';

export interface ModContextMenuItem {
  type: 'item';
  id: ModContextMenuActionId;
  label: string;
  tone?: ModContextMenuTone;
  disabled?: boolean;
  href?: string;
  external?: boolean;
}

export interface ModContextMenuDivider {
  type: 'divider';
  id: string;
}

export type ModContextMenuEntry = ModContextMenuItem | ModContextMenuDivider;

export interface ModContextMenuContext {
  idLower: string;
  mod?: ModRecord;
  isActive: boolean;
  meta?: ModUserMeta;
}

export interface ModContextMenuHandlers {
  onActivate?: (idLower: string) => void;
  onDeactivate?: (idLower: string) => void;
  onInspect?: (idLower: string) => void;
  onToggleFavorite?: (idLower: string) => void;
  onOpenTagEditor?: () => void;
  onOpenFolder?: (mod: ModRecord) => void;
  onOpenAbout?: (mod: ModRecord) => void;
  onCopyPackageId?: (packageId: string) => void;
  onFreeze?: (mod: ModRecord) => void;
  onRequestRemoval?: (mode: ModRemovalMode, mod: ModRecord) => void;
  onOpenUrl?: (url: string, external: boolean) => void;
  onClose?: () => void;
}

export interface ModContextMenuDispatchResult {
  handled: boolean;
  shouldClose: boolean;
  openTagEditor: boolean;
  openUrl?: { url: string; external: boolean };
}

function isSelectableItem(entry: ModContextMenuEntry | undefined): entry is ModContextMenuItem {
  return Boolean(entry && entry.type === 'item' && !entry.disabled);
}

/**
 * Builds the normalized list of context menu items and dividers for a mod row.
 * Leading, trailing, and consecutive dividers are stripped automatically.
 */
export function buildModContextMenuItems(ctx: ModContextMenuContext): ModContextMenuEntry[] {
  const { idLower, mod, isActive, meta } = ctx;
  const raw: ModContextMenuEntry[] = [];
  const lockDeactivate = Boolean(meta?.protection?.lockDeactivate);
  const lockDelete = Boolean(meta?.protection?.lockDelete);

  if (isActive) {
    raw.push({
      type: 'item',
      id: 'deactivate',
      label: lockDeactivate ? 'Deactivate Mod (Locked)' : 'Deactivate Mod',
      disabled: lockDeactivate,
    });
  } else if (mod) {
    raw.push({ type: 'item', id: 'activate', label: 'Activate Mod' });
  }

  raw.push({ type: 'item', id: 'inspect', label: 'Inspect Details' });
  raw.push({ type: 'divider', id: 'div-primary' });

  if (mod) {
    raw.push({
      type: 'item',
      id: 'favorite',
      label: meta?.favorite ? 'Remove from Favorites' : 'Add to Favorites',
    });
    raw.push({ type: 'item', id: 'tag', label: 'Quick Tag...' });
    raw.push({ type: 'divider', id: 'div-tag' });
  }

  if (mod) {
    raw.push({ type: 'item', id: 'open-folder', label: 'Open Mod Folder' });
    raw.push({ type: 'item', id: 'open-about', label: 'Open About.xml' });
  }

  raw.push({ type: 'item', id: 'copy-id', label: 'Copy packageId' });

  if (mod?.source === 'workshop') {
    raw.push({ type: 'item', id: 'freeze', label: 'Freeze to Local Copy' });
  }

  raw.push({ type: 'divider', id: 'div-steam' });

  if (mod?.workshopId) {
    raw.push({
      type: 'item',
      id: 'steam-web',
      label: 'Open Workshop Page',
      href: makeSteamWebUrl(mod.workshopId),
      external: true,
    });
    raw.push({
      type: 'item',
      id: 'steam-client',
      label: 'Open in Steam Client',
      href: makeSteamClientUrl(mod.workshopId),
      external: false,
    });
  }

  if (!mod) {
    raw.push({
      type: 'item',
      id: 'steam-search',
      label: 'Search Steam Workshop',
      href: makeSteamSearchUrl(idLower),
      external: true,
    });
  }

  if (mod?.source === 'workshop') {
    raw.push({
      type: 'item',
      id: 'unsubscribe',
      label: lockDelete ? 'Unsubscribe in Steam... (Locked)' : 'Unsubscribe in Steam...',
      tone: 'warning',
      disabled: lockDelete,
    });
  }

  if (mod && (mod.source === 'local' || mod.source === 'workshop')) {
    raw.push({
      type: 'item',
      id: 'delete',
      label: lockDelete ? 'Delete Mod Folder... (Locked)' : 'Delete Mod Folder...',
      tone: 'danger',
      disabled: lockDelete,
    });
  }

  const normalized: ModContextMenuEntry[] = [];
  for (const entry of raw) {
    if (entry.type === 'divider') {
      if (normalized.length === 0 || normalized[normalized.length - 1].type === 'divider') {
        continue;
      }
    }
    normalized.push(entry);
  }

  while (normalized.length > 0 && normalized[normalized.length - 1].type === 'divider') {
    normalized.pop();
  }

  return normalized;
}

/**
 * Computes the next focusable menu item index for keyboard navigation.
 * Wraps around and skips dividers and disabled items. Returns -1 if none exist.
 */
export function getNextMenuIndex(
  items: ModContextMenuEntry[],
  currentIndex: number,
  key: 'ArrowDown' | 'ArrowUp' | 'Home' | 'End'
): number {
  const len = items.length;
  if (len === 0) return -1;

  if (key === 'Home') {
    return items.findIndex((entry) => isSelectableItem(entry));
  }

  if (key === 'End') {
    for (let i = len - 1; i >= 0; i--) {
      if (isSelectableItem(items[i])) return i;
    }
    return -1;
  }

  const step = key === 'ArrowDown' ? 1 : -1;
  const hasValidCurrent = currentIndex >= 0 && currentIndex < len;

  if (!hasValidCurrent) {
    return getNextMenuIndex(items, 0, key === 'ArrowDown' ? 'Home' : 'End');
  }

  for (let offset = 1; offset <= len; offset++) {
    const candidate = (currentIndex + offset * step + len) % len;
    if (isSelectableItem(items[candidate])) {
      return candidate;
    }
  }

  return -1;
}

/**
 * Clamps a context menu anchor coordinate so the menu remains inside the viewport.
 */
export function clampMenuPosition(
  anchor: { x: number; y: number },
  menuSize: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 8
): { x: number; y: number } {
  const safeMargin = Math.max(0, margin);
  const maxX = Math.max(safeMargin, viewport.width - menuSize.width - safeMargin);
  const maxY = Math.max(safeMargin, viewport.height - menuSize.height - safeMargin);

  return {
    x: Math.min(Math.max(anchor.x, safeMargin), maxX),
    y: Math.min(Math.max(anchor.y, safeMargin), maxY),
  };
}

/**
 * Dispatches a context menu item action to the appropriate handler and reports
 * whether the menu should close or transition to the inline tag editor.
 */
export function dispatchModContextMenuAction(
  item: ModContextMenuItem,
  ctx: { idLower: string; mod?: ModRecord },
  handlers: ModContextMenuHandlers
): ModContextMenuDispatchResult {
  const none: ModContextMenuDispatchResult = {
    handled: false,
    shouldClose: false,
    openTagEditor: false,
  };

  if (item.disabled) return none;

  const { idLower, mod } = ctx;

  switch (item.id) {
    case 'activate':
      if (!mod) return none;
      handlers.onActivate?.(idLower);
      handlers.onClose?.();
      return { handled: true, shouldClose: true, openTagEditor: false };

    case 'deactivate':
      handlers.onDeactivate?.(idLower);
      handlers.onClose?.();
      return { handled: true, shouldClose: true, openTagEditor: false };

    case 'inspect':
      handlers.onInspect?.(idLower);
      handlers.onClose?.();
      return { handled: true, shouldClose: true, openTagEditor: false };

    case 'favorite':
      if (!mod) return none;
      handlers.onToggleFavorite?.(idLower);
      handlers.onClose?.();
      return { handled: true, shouldClose: true, openTagEditor: false };

    case 'tag':
      if (!mod) return none;
      handlers.onOpenTagEditor?.();
      return { handled: true, shouldClose: false, openTagEditor: true };

    case 'open-folder':
      if (!mod) return none;
      handlers.onOpenFolder?.(mod);
      handlers.onClose?.();
      return { handled: true, shouldClose: true, openTagEditor: false };

    case 'open-about':
      if (!mod) return none;
      handlers.onOpenAbout?.(mod);
      handlers.onClose?.();
      return { handled: true, shouldClose: true, openTagEditor: false };

    case 'copy-id':
      handlers.onCopyPackageId?.(mod ? mod.packageId : idLower);
      handlers.onClose?.();
      return { handled: true, shouldClose: true, openTagEditor: false };

    case 'freeze':
      if (mod?.source !== 'workshop') return none;
      handlers.onFreeze?.(mod);
      handlers.onClose?.();
      return { handled: true, shouldClose: true, openTagEditor: false };

    case 'steam-web': {
      if (!mod?.workshopId) return none;
      const url = item.href || makeSteamWebUrl(mod.workshopId);
      handlers.onOpenUrl?.(url, true);
      handlers.onClose?.();
      return {
        handled: true,
        shouldClose: true,
        openTagEditor: false,
        openUrl: { url, external: true },
      };
    }

    case 'steam-client': {
      if (!mod?.workshopId) return none;
      const url = item.href || makeSteamClientUrl(mod.workshopId);
      handlers.onOpenUrl?.(url, false);
      handlers.onClose?.();
      return {
        handled: true,
        shouldClose: true,
        openTagEditor: false,
        openUrl: { url, external: false },
      };
    }

    case 'steam-search': {
      const url = item.href || makeSteamSearchUrl(idLower);
      handlers.onOpenUrl?.(url, true);
      handlers.onClose?.();
      return {
        handled: true,
        shouldClose: true,
        openTagEditor: false,
        openUrl: { url, external: true },
      };
    }

    case 'unsubscribe':
      if (mod?.source !== 'workshop') return none;
      handlers.onRequestRemoval?.('unsubscribe', mod);
      handlers.onClose?.();
      return { handled: true, shouldClose: true, openTagEditor: false };

    case 'delete':
      if (!mod || (mod.source !== 'local' && mod.source !== 'workshop')) return none;
      handlers.onRequestRemoval?.('delete', mod);
      handlers.onClose?.();
      return { handled: true, shouldClose: true, openTagEditor: false };
  }
}

/** Returns updated ModUserMeta with the trimmed tag appended, or null if empty/duplicate. */
export function addTagToMeta(meta: ModUserMeta | undefined, rawTag: string): ModUserMeta | null {
  const clean = rawTag.trim();
  if (!clean) return null;
  const existing = meta?.tags || [];
  if (existing.includes(clean)) return null;
  return {
    ...(meta || { tags: [] }),
    tags: [...existing, clean],
  };
}

/** Returns updated ModUserMeta with the given tag toggled on or off. */
export function toggleTagInMeta(meta: ModUserMeta | undefined, tag: string): ModUserMeta {
  const existing = meta?.tags || [];
  const nextTags = existing.includes(tag)
    ? existing.filter((t) => t !== tag)
    : [...existing, tag];
  return {
    ...(meta || { tags: [] }),
    tags: nextTags,
  };
}
