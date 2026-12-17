import { DataStore, readRimWorldVersion } from '../config.js';
import { scanAllMods } from '../parsers/aboutParser.js';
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

  const rebuildCache = (): CachedState => {
    const settings = store.getSettings();
    const gameVersion = readRimWorldVersion(settings.rimWorldPath);
    const scanned = scanAllMods({
      rimWorldPath: settings.rimWorldPath,
      localModsPath: settings.localModsPath,
      workshopPath: settings.workshopPath,
      gameMajorMinor: gameVersion.majorMinor,
    });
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
    return cache;
  };

  const getState = (): CachedState => cache || rebuildCache();

  // A mutation only invalidates the snapshot. The next reader or explicit refresh scans once.
  const invalidateCache = () => { cache = null; };
  return { store, getState, rebuildCache, invalidateCache };
}

export type RouteContext = ReturnType<typeof createRouteContext>;
