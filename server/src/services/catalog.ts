import { DataStore, readRimWorldVersion } from '../config.js';
import { createModScanner } from '../parsers/aboutParser.js';
import { loadRimSortDbs } from '../parsers/rimsortDbLoader.js';
import type { BrokenModFolder, ModRecord, RimSortDbs } from '../types.js';

interface CachedState {
  mods: ModRecord[];
  catalogById: Record<string, ModRecord>;
  modsByKey: Record<string, ModRecord>;
  brokenFolders: BrokenModFolder[];
  rimSortDbs: RimSortDbs;
  gameVersion: { full: string; majorMinor: string };
}

export function createRouteContext(store: DataStore) {
  let cache: CachedState | null = null;
  const scan = createModScanner();
  let pendingFolders: Set<string> | undefined;

  const refresh = (changedFolders?: Set<string>): CachedState => {
    const settings = store.getSettings();
    const gameVersion = readRimWorldVersion(settings.rimWorldPath);
    const scanned = scan({
      rimWorldPath: settings.rimWorldPath,
      localModsPath: settings.localModsPath,
      workshopPath: settings.workshopPath,
      gameMajorMinor: gameVersion.majorMinor,
    }, gameVersion.full, changedFolders);
    const modsByKey: Record<string, ModRecord> = {};
    for (const mod of scanned.mods) {
      modsByKey[mod.modKey] = mod;
    }
    const rimSortDbs = loadRimSortDbs({
      rimSortDataPath: settings.rimSortDataPath,
      gameMajorMinor: gameVersion.majorMinor,
      enabled: settings.useRimSortDbs,
    });
    cache = {
      mods: scanned.mods,
      catalogById: scanned.catalogById,
      modsByKey,
      brokenFolders: scanned.brokenFolders,
      rimSortDbs,
      gameVersion,
    };
    pendingFolders = new Set();
    return cache;
  };

  const getState = (): CachedState => cache || refresh(pendingFolders);
  // A manual refresh must catch nested edits even if a watcher missed them.
  const rebuildCache = (): CachedState => refresh();

  // Merge watch batches until the next reader. An unknown change or mutation
  // forces full validation even if a more specific notification follows.
  const invalidateCache = (changedFolders?: Set<string>) => {
    cache = null;
    if (!changedFolders) pendingFolders = undefined;
    else for (const folder of changedFolders) pendingFolders?.add(folder);
  };
  return { store, getState, rebuildCache, invalidateCache };
}

export type RouteContext = ReturnType<typeof createRouteContext>;
