import { runActivity } from '../services/activity';
import { insertMods, type Insertion } from '../utils/modDrop';
import {
  getModProtection,
  hasAnyProtection,
  isDeactivateLocked,
  moveActiveBlockRespectingLocks,
  partitionByProtection,
  reorderActiveRespectingLocks,
} from '../utils/modProtection';
import {
  getMissingSearchDataSources,
  matchesSearchQuery,
  parseSearchQuery,
} from '../utils/searchQuery';
import {
  buildSmartActivationIds,
  buildSmartDeactivationIds,
  computeActiveOrphanIds,
  loadAutoEnabledDeps,
  saveAutoEnabledDeps,
} from '../utils/smartDependencies';
import { CORE_ID, MOD_SOURCE_RANK, OFFICIAL_IDS, withoutLocalSortRules, type LocalSortRule } from '#shared';
import { useLoadOrder } from './useLoadOrder';
import { useLibraryRefresh } from './useLibraryRefresh';
import { useModMeta } from './useModMeta';
import type { LaunchCheck } from '#shared';
import { useModGroups } from './useModGroups';
import { useModSelection } from './useModSelection';
import { DEFAULT_PROFILE_ID } from '../utils/modGroups';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type {
  AppSettings,
  BisectSession,
  BrokenModFolder,
  DiagnosticsResult,
  ModListEntry,
  ModPack,
  ModProtection,
  ModRecord,
  ModsConfigData,
  ModSource,
  RefreshResponse,
  RimSortDbStatus,
  UserRulesFile,
} from '../types';

export type FilterSource = 'all' | ModSource;
export type FilterHealth =
  | 'all'
  | 'issues'
  | 'outdated'
  | 'recent7d'
  | 'hasAssemblies'
  | 'replacements'
  | 'favorites';
export type InactiveSortMode = 'name' | 'mtime' | 'size' | 'source';

export interface ModManagerFilters {
  search: string;
  source: FilterSource;
  health: FilterHealth;
  tag: string;
  inactiveSort: InactiveSortMode;
}

export function useModManager() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'error' | 'info'; text: string; scan?: boolean } | null>(
    null
  );

  const [gameVersion, setGameVersion] = useState<{ full: string; majorMinor: string }>({
    full: '1.7',
    majorMinor: '1.7',
  });
  const [mods, setMods] = useState<ModRecord[]>([]);
  const [brokenFolders, setBrokenFolders] = useState<BrokenModFolder[]>([]);
  const [savedConfig, setSavedConfig] = useState<ModsConfigData>({
    version: '',
    activeMods: [],
    knownExpansions: [],
  });
  const { reset, ...order } = useLoadOrder();
  const { activeIds, commitActiveIds } = order;

  const [diagnostics, setDiagnostics] = useState<DiagnosticsResult | null>(null);
  const [userRules, setUserRules] = useState<UserRulesFile>({ rules: {}, ignoredMods: [] });
  const [sortUndo, setSortUndo] = useState<{ before: UserRulesFile; saved: UserRulesFile } | null>(null);
  const [modLists, setModLists] = useState<ModListEntry[]>([]);
  const [modPacks, setModPacks] = useState<ModPack[]>([]);
  const [rimSortDbStatus, setRimSortDbStatus] = useState<RimSortDbStatus | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [gitCheckout, setGitCheckout] = useState(false);
  const [bisect, setBisect] = useState<BisectSession | null>(null);


  const [filters, setFilters] = useState<ModManagerFilters>({
    search: '',
    source: 'all',
    health: 'all',
    tag: '',
    inactiveSort: 'name',
  });
  const [autoEnabledDepIds, setAutoEnabledDepIds] = useState<Set<string>>(() =>
    loadAutoEnabledDeps()
  );

  const updateAutoEnabledDeps = useCallback(
    (updater: (prev: Set<string>) => Set<string>) => {
      setAutoEnabledDepIds((prev) => {
        const next = updater(prev);
        if (next.size === prev.size && [...next].every((id) => prev.has(id))) {
          return prev;
        }
        saveAutoEnabledDeps(next);
        return next;
      });
    },
    []
  );

  const showToast = useCallback((kind: 'success' | 'error' | 'info', text: string) => {
    setToast({ kind, text });
  }, []);

  const { modMeta, resetMeta, updateModMeta, batchUpdateModMeta, flushMeta } = useModMeta(showToast);
  const [playthroughId, setPlaythroughId] = useState(DEFAULT_PROFILE_ID);
  const {
    flushGroups,
    activeProfileId,
    setActiveProfileId,
    activeGroups,
    resetGroups,
    createGroup,
    renameGroup,
    deleteGroup,
    setGroupColor,
    toggleGroupCollapsed,
    setAllGroupsCollapsed,
    assignModsToGroup,
    removeModsFromGroups,
  } = useModGroups(showToast);
  const [inspectedId, setInspectedId] = useState<string>(CORE_ID);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Only the latest bootstrap may reset the draft or replace the live subscription.
  const bootstrapId = useRef(0);
  const loadBootstrap = useCallback(async () => {
    const requestId = ++bootstrapId.current;
    setLoading(true);
    setError(null);
    try {
      const data = await api.bootstrap();
      if (requestId !== bootstrapId.current) return;
      setGameVersion(data.gameVersion);
      setMods(data.mods);
      setBrokenFolders(data.brokenFolders);
      setSavedConfig(data.modsConfig);
      reset(data.modsConfig.activeMods);
      setDiagnostics(data.diagnostics);
      setUserRules(data.userRules);
      resetMeta(data.modMeta);
      resetGroups(data.modGroups || {});
      setPlaythroughId(data.activeProfileId ?? DEFAULT_PROFILE_ID);
      setActiveProfileId(data.activeProfileId ?? DEFAULT_PROFILE_ID);
      setModLists(data.modLists);
      setModPacks(data.modPacks || []);
      setRimSortDbStatus(data.rimSortDbStatus);
      setSettings(data.settings);
      setGitCheckout(data.gitCheckout);
      setBisect(data.bisect);
      if (data.modsConfig.activeMods.length > 0) {
        setInspectedId(data.modsConfig.activeMods[0]);
      }
    } catch (err) {
      if (requestId === bootstrapId.current) setError((err as Error).message);
    } finally {
      if (requestId === bootstrapId.current) setLoading(false);
    }
  }, [reset, resetGroups, resetMeta, setActiveProfileId]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const catalogById = useMemo(() => {
    const rank = MOD_SOURCE_RANK;
    const map: Record<string, ModRecord> = {};
    for (const mod of mods) {
      const prev = map[mod.packageIdLower];
      if (!prev || rank[mod.source] < rank[prev.source]) {
        map[mod.packageIdLower] = mod;
      }
    }
    return map;
  }, [mods]);

  useEffect(() => {
    if (loading) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api.diagnostics(activeIds).then((result) => {
        if (!cancelled) setDiagnostics(result);
      }).catch((error: Error) => {
        if (!cancelled) showToast('error', error.message);
      });
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeIds, userRules, loading, mods, showToast]);

  const isDirty = useMemo(() => {
    if (activeIds.length !== savedConfig.activeMods.length) return true;
    return activeIds.some((id, idx) => id !== savedConfig.activeMods[idx]);
  }, [activeIds, savedConfig.activeMods]);

  const activeSet = useMemo(() => new Set(activeIds), [activeIds]);

  const allUserTags = useMemo(() => {
    const s = new Set<string>();
    for (const meta of Object.values(modMeta)) {
      for (const t of meta.tags || []) s.add(t);
    }
    return [...s].sort((a, b) => a.localeCompare(b));
  }, [modMeta]);

  const favoriteIds = useMemo(() => {
    const s = new Set<string>();
    for (const [id, meta] of Object.entries(modMeta)) {
      if (meta.favorite) s.add(id.toLowerCase());
    }
    return s;
  }, [modMeta]);

  const pinnedIds = useMemo(() => {
    const s = new Set<string>();
    for (const [id, meta] of Object.entries(modMeta)) {
      if (meta.protection?.lockMove) s.add(id.toLowerCase());
    }
    return s;
  }, [modMeta]);

  const lockedIds = useMemo(() => {
    const s = new Set<string>();
    for (const [id, meta] of Object.entries(modMeta)) {
      if (hasAnyProtection(meta.protection)) s.add(id.toLowerCase());
    }
    return s;
  }, [modMeta]);

  const manuallyEnabledIds = useMemo(
    () => new Set(activeIds.filter((id) => !autoEnabledDepIds.has(id))),
    [activeIds, autoEnabledDepIds]
  );

  const orphanIds = useMemo(
    () =>
      computeActiveOrphanIds({
        activeIds,
        catalogById,
        manuallyEnabledIds,
        modMeta,
      }),
    [activeIds, catalogById, manuallyEnabledIds, modMeta]
  );

  const parsedSearch = useMemo(() => parseSearchQuery(filters.search), [filters.search]);

  const unknownSearchSources = useMemo(
    () =>
      getMissingSearchDataSources(parsedSearch, {
        favoriteIds,
        pinnedIds,
        lockedIds,
        orphanIds,
      }),
    [parsedSearch, favoriteIds, pinnedIds, lockedIds, orphanIds]
  );

  const matchesFilter = useCallback(
    (idLower: string) => {
      const mod = catalogById[idLower];
      if (!mod) {
        if (filters.source !== 'all') return false;
        if (filters.tag) {
          const tags = modMeta[idLower]?.tags || [];
          if (!tags.includes(filters.tag)) return false;
        }
        if (filters.health === 'issues') {
          const list = diagnostics?.issuesByMod[idLower] || [];
          if (list.length === 0) return false;
        } else if (filters.health === 'replacements') {
          if (!diagnostics?.replacementsByMod[idLower]) return false;
        } else if (filters.health === 'favorites') {
          if (!favoriteIds.has(idLower)) return false;
        } else if (filters.health !== 'all') {
          return false;
        }
        if (parsedSearch.terms.length > 0) {
          return matchesSearchQuery(idLower, parsedSearch, {
            catalogById,
            modMeta,
            diagnostics,
            activeSet,
            favoriteIds,
            pinnedIds,
            lockedIds,
            orphanIds,
          });
        }
        return true;
      }

      if (filters.source !== 'all' && mod.source !== filters.source) return false;

      if (filters.tag) {
        const tags = modMeta[idLower]?.tags || [];
        if (!tags.includes(filters.tag)) return false;
      }

      if (filters.health === 'issues') {
        const list = diagnostics?.issuesByMod[idLower] || [];
        if (list.length === 0) return false;
      } else if (filters.health === 'outdated') {
        if (diagnostics?.versionStatusByMod[idLower] !== 'outdated') return false;
      } else if (filters.health === 'recent7d') {
        const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        if (mod.mtimeMs < sevenDaysAgo) return false;
      } else if (filters.health === 'hasAssemblies') {
        if (!mod.contentFootprint.hasAssemblies) return false;
      } else if (filters.health === 'replacements') {
        if (!diagnostics?.replacementsByMod[idLower]) return false;
      } else if (filters.health === 'favorites') {
        if (!favoriteIds.has(idLower)) return false;
      }

      if (parsedSearch.terms.length > 0) {
        return matchesSearchQuery(idLower, parsedSearch, {
          catalogById,
          modMeta,
          diagnostics,
          activeSet,
          favoriteIds,
          pinnedIds,
          lockedIds,
          orphanIds,
        });
      }

      return true;
    },
    [
      activeSet,
      catalogById,
      diagnostics,
      favoriteIds,
      filters.health,
      filters.source,
      filters.tag,
      lockedIds,
      modMeta,
      orphanIds,
      parsedSearch,
      pinnedIds,
    ]
  );

  const inactiveIds = useMemo(() => {
    const uniqueCatalogIds = Object.keys(catalogById);
    const list = uniqueCatalogIds.filter((id) => !activeSet.has(id) && matchesFilter(id));
    list.sort((a, b) => {
      const ma = catalogById[a];
      const mb = catalogById[b];
      if (filters.inactiveSort === 'mtime') return mb.mtimeMs - ma.mtimeMs;
      if (filters.inactiveSort === 'size') return mb.sizeBytes - ma.sizeBytes;
      if (filters.inactiveSort === 'source') {
        const r = MOD_SOURCE_RANK;
        return r[ma.source] - r[mb.source] || ma.name.localeCompare(mb.name);
      }
      return ma.name.localeCompare(mb.name);
    });
    return list;
  }, [catalogById, activeSet, matchesFilter, filters.inactiveSort]);

  const filteredActiveIds = useMemo(
    () => activeIds.filter((id) => matchesFilter(id)),
    [activeIds, matchesFilter]
  );

  const hasActiveFilter = Boolean(
    filters.search.trim() ||
      filters.source !== 'all' ||
      filters.health !== 'all' ||
      filters.tag
  );

  const selection = useModSelection(filteredActiveIds, inactiveIds, setInspectedId);

  const enableMods = useCallback(
    (idsToEnable: string[], target?: Insertion) => {
      const next = insertMods(activeIds, idsToEnable, target);
      if (next !== activeIds) commitActiveIds(next);
      updateAutoEnabledDeps((prev) => {
        const nextAuto = new Set(prev);
        for (const id of idsToEnable) nextAuto.delete(id.toLowerCase());
        return nextAuto;
      });
    },
    [activeIds, commitActiveIds, updateAutoEnabledDeps]
  );

  const applySmartActivation = useCallback(
    (requestedIds: string[], acceptedReqIds: string[], target?: Insertion) => {
      const nextIds = buildSmartActivationIds(activeIds, requestedIds, acceptedReqIds, target);
      if (nextIds !== activeIds) {
        commitActiveIds(nextIds);
      }
      const reqLower = requestedIds.map((id) => id.toLowerCase());
      const reqSet = new Set(reqLower);
      const activeSetNow = new Set(activeIds.map((id) => id.toLowerCase()));
      updateAutoEnabledDeps((prev) => {
        const next = new Set(prev);
        for (const id of reqLower) next.delete(id);
        for (const rawId of acceptedReqIds) {
          const id = rawId.toLowerCase();
          if (!reqSet.has(id) && !activeSetNow.has(id)) {
            next.add(id);
          }
        }
        return next;
      });
    },
    [activeIds, commitActiveIds, updateAutoEnabledDeps]
  );

  const toggleFavorite = useCallback(
    (idLower: string) => {
      const key = idLower.toLowerCase();
      const current = modMeta[key] ?? { tags: [] };
      updateModMeta(key, {
        ...current,
        tags: current.tags || [],
        favorite: !current.favorite,
      });
    },
    [modMeta, updateModMeta]
  );

  const updateModProtection = useCallback(
    (idLower: string, patch: Partial<ModProtection>) => {
      const key = idLower.toLowerCase();
      const current = modMeta[key] ?? { tags: [] };
      const merged = {
        ...getModProtection(current),
        ...patch,
      };
      updateModMeta(key, {
        ...current,
        tags: current.tags || [],
        protection: merged,
      });
    },
    [modMeta, updateModMeta]
  );

  const disableMods = useCallback(
    (ids: string[]) => {
      const { allowed, blocked } = partitionByProtection(
        ids.map((id) => id.toLowerCase()),
        modMeta,
        'deactivate'
      );
      if (allowed.length > 0) {
        order.disableMods(allowed);
        updateAutoEnabledDeps((prev) => {
          const next = new Set(prev);
          for (const id of allowed) next.delete(id);
          return next;
        });
      }
      if (blocked.length > 0) {
        showToast(
          'info',
          `${blocked.length} deactivation-locked mod(s) stayed active`
        );
      }
    },
    [modMeta, order, showToast, updateAutoEnabledDeps]
  );

  const applySmartDeactivation = useCallback(
    (targetIds: string[], extraRemoveIds: string[]) => {
      const normTargets = targetIds.map((id) => id.toLowerCase());
      const normExtras = extraRemoveIds.map((id) => id.toLowerCase());
      const { allowed: allowedTargets, blocked: blockedTargets } = partitionByProtection(
        normTargets,
        modMeta,
        'deactivate'
      );
      const { allowed: allowedExtras, blocked: blockedExtras } = partitionByProtection(
        normExtras,
        modMeta,
        'deactivate'
      );
      const blockedCount = blockedTargets.length + blockedExtras.length;
      if (blockedCount > 0) {
        showToast('info', `${blockedCount} deactivation-locked mod(s) stayed active`);
      }
      if (allowedTargets.length === 0 && allowedExtras.length === 0) return;

      const nextIds = buildSmartDeactivationIds(activeIds, allowedTargets, allowedExtras);
      commitActiveIds(nextIds);

      const removedSet = new Set([...allowedTargets, ...allowedExtras]);
      updateAutoEnabledDeps((prev) => {
        const next = new Set(prev);
        for (const id of removedSet) next.delete(id);
        return next;
      });
    },
    [activeIds, commitActiveIds, modMeta, showToast, updateAutoEnabledDeps]
  );

  const reorderActive = useCallback(
    (ids: string[], targetId: string, anchorId?: string, after?: boolean) => {
      const { nextIds, blockedIds } = reorderActiveRespectingLocks(
        activeIds,
        ids,
        targetId,
        pinnedIds,
        { anchorId, after }
      );
      if (nextIds !== activeIds) {
        commitActiveIds(nextIds);
      }
      if (blockedIds.length > 0) {
        showToast(
          'info',
          `${blockedIds.length} movement-pinned mod(s) stayed in place`
        );
      }
    },
    [activeIds, commitActiveIds, pinnedIds, showToast]
  );

  const moveActiveBlock = useCallback(
    (ids: string[], direction: 'up' | 'down' | 'top' | 'bottom') => {
      const { nextIds, blockedIds } = moveActiveBlockRespectingLocks(
        activeIds,
        ids,
        direction,
        pinnedIds
      );
      if (nextIds !== activeIds) {
        commitActiveIds(nextIds);
      }
      if (blockedIds.length > 0) {
        showToast(
          'info',
          `${blockedIds.length} movement-pinned mod(s) stayed in place`
        );
      }
    },
    [activeIds, commitActiveIds, pinnedIds, showToast]
  );

  const clearToOfficial = useCallback(() => {
    const officialInstalled = OFFICIAL_IDS.filter((id) => Boolean(catalogById[id]));
    const officialSet = new Set(officialInstalled);
    const missingOfficials = officialInstalled.filter((id) => !activeSet.has(id));
    const keptActive = activeIds.filter(
      (id) => officialSet.has(id) || isDeactivateLocked(id, modMeta)
    );
    const lockedCount = keptActive.filter((id) => !officialSet.has(id)).length;
    commitActiveIds([...missingOfficials, ...keptActive]);
    if (lockedCount > 0) {
      showToast(
        'info',
        `Kept ${lockedCount} deactivation-locked mod(s) alongside official packages`
      );
    }
  }, [activeIds, activeSet, catalogById, commitActiveIds, modMeta, showToast]);

  const revertToSaved = useCallback(() => {
    commitActiveIds(savedConfig.activeMods);
    showToast('info', 'Reverted to last saved ModsConfig.xml');
  }, [commitActiveIds, savedConfig.activeMods, showToast]);

  // Catalog changes leave the draft, its undo history and the saved baseline
  // intact. Selection and diagnostics already follow the visible catalog above.
  const applyCatalog = useCallback((data: RefreshResponse) => {
    setGameVersion(data.gameVersion);
    setMods(data.mods);
    setBrokenFolders(data.brokenFolders);
    setRimSortDbStatus(data.rimSortDbStatus);
  }, []);
  const showScanToast = useCallback((kind: 'success' | 'error' | 'info', text: string) => {
    setToast({ kind, text, scan: true });
  }, []);
  const refresh = useLibraryRefresh(loading || error ? null : settings, applyCatalog, showScanToast);
  const loadSyncedDraft = useCallback(async (ids: string[], modKeys: string[]) => {
    // The sync job verified all required files. Refresh sources and the catalog
    // without resetting the saved baseline, profile or the draft's undo history.
    const data = await api.bootstrap();
    const installed = new Map<string, string | null>();
    for (const mod of data.mods) {
      installed.set(mod.packageIdLower, installed.has(mod.packageIdLower) ? null : mod.modKey);
    }
    if (ids.some((id, i) => installed.get(id) !== modKeys[i])) throw new Error('The library changed. Review the list again.');
    applyCatalog(data);
    setSettings(data.settings);
    commitActiveIds(ids);
  }, [applyCatalog, commitActiveIds]);
  const refreshAll = useCallback(() => runActivity('Rescanning mods and databases…', async () => {
    setToast(current => current?.scan ? null : current);
    const data = await refresh('manual');
    if (!data) return;
    // A save or backup restore may have completed while this scan was running.
    setSavedConfig(current => current === savedConfig ? data.modsConfig : current);
    showScanToast('success', `Rescanned ${data.mods.length} mods from disk`);
  }, { immediate: true }), [refresh, savedConfig, showScanToast]);

  const saveModsConfigNow = useCallback(
    async (idsToSave?: string[], check?: LaunchCheck) => {
      const target = idsToSave ?? activeIds;
      const res = await api.saveModsConfig(target, undefined, check);
      setSavedConfig(res.modsConfig);
      showToast(
        'success',
        res.backupFilename
          ? `Saved ModsConfig.xml (backup: ${res.backupFilename})`
          : 'Saved ModsConfig.xml'
      );
      return res;
    },
    [activeIds, showToast]
  );

  const updateUserRules = useCallback(
    async (nextRules: UserRulesFile) => {
      const saved = await api.saveUserRules(nextRules);
      setUserRules(saved);
      showToast('success', 'Custom sorting rules saved');
    },
    [showToast]
  );

  // Persist only after the user applies the preview. A failed or stale write
  // leaves both draft history and the previous undo point untouched.
  async function applySort(sortedIds: string[], disabled: LocalSortRule[]) {
    if (disabled.length) {
      const saved = await api.saveUserRules(withoutLocalSortRules(userRules, disabled), userRules);
      setSortUndo({ before: userRules, saved });
      setUserRules(saved);
    }
    commitActiveIds(sortedIds);
    showToast('success', disabled.length
      ? 'Updated the draft and local rules. Reopen Sort to restore the previous rules.'
      : 'Applied topological load order');
  }

  const undoSortRules = sortUndo?.saved === userRules ? async () => {
    const restored = await api.saveUserRules(sortUndo.before, sortUndo.saved);
    setUserRules(restored);
    setSortUndo(null);
    showToast('success', 'Restored previous local rules. The draft order is unchanged.');
  } : undefined;

  const saveModPacks = useCallback(async (next: ModPack[]) => {
    const saved = await api.saveModPacks(next);
    setModPacks(saved);
  }, []);

  return {
    loading,
    error,
    toast,
    showToast,
    gameVersion,
    mods,
    catalogById,
    brokenFolders,
    savedConfig,
    setSavedConfig,
    ...order,
    disableMods,
    reorderActive,
    inactiveIds,
    filteredActiveIds,
    activeSet,
    isDirty,
    enableMods,
    applySmartActivation,
    applySmartDeactivation,
    moveActiveBlock,
    clearToOfficial,
    revertToSaved,
    diagnostics,
    userRules,
    updateUserRules,
    applySort,
    undoSortRules,
    modMeta,
    updateModMeta,
    batchUpdateModMeta,
    favoriteIds,
    pinnedIds,
    lockedIds,
    manuallyEnabledIds,
    orphanIds,
    toggleFavorite,
    updateModProtection,
    allUserTags,
    modLists,
    setModLists,
    modPacks,
    saveModPacks,
    rimSortDbStatus,
    settings,
    setSettings,
    loadSyncedDraft,
    gitCheckout,
    bisect,
    setBisect,
    inspectedId,
    setInspectedId,
    ...selection,
    filters,
    setFilters,
    hasActiveFilter,
    parsedSearch,
    unknownSearchSources,
    activeProfileId,
    setActiveProfileId,
    activeProfileGroups: activeGroups,
    playthroughId,
    flushEditor: () => Promise.all([flushMeta(), flushGroups()]),
    createGroup,
    renameGroup,
    deleteGroup,
    setGroupColor,
    toggleGroupCollapsed,
    setAllGroupsCollapsed,
    assignModsToGroup,
    removeModsFromGroups,
    refreshAll,
    saveModsConfigNow,
    reloadBootstrap: loadBootstrap,
  };
}
