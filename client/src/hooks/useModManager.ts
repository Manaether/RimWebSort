import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type {
  AppSettings,
  BisectSession,
  BrokenModFolder,
  DiagnosticsResult,
  ModListEntry,
  ModRecord,
  ModsConfigData,
  ModUserMeta,
  RimSortDbStatus,
  UserRulesFile,
} from '../types';

export type FilterSource = 'all' | 'official' | 'local' | 'workshop';
export type FilterHealth =
  | 'all'
  | 'issues'
  | 'outdated'
  | 'recent7d'
  | 'hasAssemblies'
  | 'replacements';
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
  const [toast, setToast] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(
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
  const [activeIds, setActiveIds] = useState<string[]>([]);
  const [undoStack, setUndoStack] = useState<string[][]>([]);
  const [redoStack, setRedoStack] = useState<string[][]>([]);

  const [diagnostics, setDiagnostics] = useState<DiagnosticsResult | null>(null);
  const [userRules, setUserRules] = useState<UserRulesFile>({ rules: {}, ignoredMods: [] });
  const [modMeta, setModMeta] = useState<Record<string, ModUserMeta>>({});
  const [modLists, setModLists] = useState<ModListEntry[]>([]);
  const [rimSortDbStatus, setRimSortDbStatus] = useState<RimSortDbStatus | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [bisect, setBisect] = useState<BisectSession | null>(null);

  const [inspectedId, setInspectedId] = useState<string>('ludeon.rimworld');
  const [selectedInactive, setSelectedInactive] = useState<Set<string>>(new Set());
  const [selectedActive, setSelectedActive] = useState<Set<string>>(new Set());
  const lastAnchorRef = useRef<{ list: 'active' | 'inactive'; id: string } | null>(null);

  const [filters, setFilters] = useState<ModManagerFilters>({
    search: '',
    source: 'all',
    health: 'all',
    tag: '',
    inactiveSort: 'name',
  });

  const showToast = useCallback((kind: 'success' | 'error' | 'info', text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.bootstrap();
      setGameVersion(data.gameVersion);
      setMods(data.mods);
      setBrokenFolders(data.brokenFolders);
      setSavedConfig(data.modsConfig);
      setActiveIds(data.modsConfig.activeMods);
      setUndoStack([]);
      setRedoStack([]);
      setDiagnostics(data.diagnostics);
      setUserRules(data.userRules);
      setModMeta(data.modMeta);
      setModLists(data.modLists);
      setRimSortDbStatus(data.rimSortDbStatus);
      setSettings(data.settings);
      setBisect(data.bisect);
      if (data.modsConfig.activeMods.length > 0) {
        setInspectedId(data.modsConfig.activeMods[0]);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const catalogById = useMemo(() => {
    const rank = { official: 0, local: 1, workshop: 2 };
    const map: Record<string, ModRecord> = {};
    for (const mod of mods) {
      const prev = map[mod.packageIdLower];
      if (!prev || rank[mod.source] < rank[prev.source]) {
        map[mod.packageIdLower] = mod;
      }
    }
    return map;
  }, [mods]);

  const diagTimerRef = useRef<number | null>(null);
  const refreshDiagnostics = useCallback(async (ids: string[]) => {
    try {
      const res = await api.diagnostics(ids);
      setDiagnostics(res);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    if (loading) return;
    if (diagTimerRef.current) window.clearTimeout(diagTimerRef.current);
    diagTimerRef.current = window.setTimeout(() => {
      void refreshDiagnostics(activeIds);
    }, 80);
    return () => {
      if (diagTimerRef.current) window.clearTimeout(diagTimerRef.current);
    };
  }, [activeIds, userRules, loading, refreshDiagnostics]);

  const commitActiveIds = useCallback((nextIds: string[]) => {
    const normalized = nextIds.map((id) => id.toLowerCase());
    setActiveIds((prev) => {
      if (
        prev.length === normalized.length &&
        prev.every((v, idx) => v === normalized[idx])
      ) {
        return prev;
      }
      setUndoStack((u) => [...u.slice(-39), prev]);
      setRedoStack([]);
      return normalized;
    });
  }, []);

  const undo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const prev = u[u.length - 1];
      setActiveIds((curr) => {
        setRedoStack((r) => [...r, curr]);
        return prev;
      });
      return u.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const next = r[r.length - 1];
      setActiveIds((curr) => {
        setUndoStack((u) => [...u, curr]);
        return next;
      });
      return r.slice(0, -1);
    });
  }, []);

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

  const matchesFilter = useCallback(
    (idLower: string) => {
      const mod = catalogById[idLower];
      if (!mod) {
        if (filters.source !== 'all') return false;
        if (filters.search) {
          return idLower.includes(filters.search.toLowerCase());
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
      }

      if (filters.search.trim()) {
        const q = filters.search.trim().toLowerCase();
        const hay = [
          mod.name,
          mod.packageId,
          mod.authors.join(' '),
          mod.workshopId || '',
          modMeta[idLower]?.notes || '',
          (modMeta[idLower]?.tags || []).join(' '),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    },
    [catalogById, diagnostics, filters, modMeta]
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
        const r = { official: 0, local: 1, workshop: 2 };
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

  const enableMods = useCallback(
    (idsToEnable: string[]) => {
      const add = idsToEnable.map((id) => id.toLowerCase()).filter((id) => !activeSet.has(id));
      if (add.length === 0) return;
      commitActiveIds([...activeIds, ...add]);
      setSelectedInactive((prev) => {
        const next = new Set(prev);
        add.forEach((id) => next.delete(id));
        return next;
      });
    },
    [activeIds, activeSet, commitActiveIds]
  );

  const disableMods = useCallback(
    (idsToDisable: string[]) => {
      const removeSet = new Set(idsToDisable.map((id) => id.toLowerCase()));
      commitActiveIds(activeIds.filter((id) => !removeSet.has(id)));
      setSelectedActive((prev) => {
        const next = new Set(prev);
        removeSet.forEach((id) => next.delete(id));
        return next;
      });
    },
    [activeIds, commitActiveIds]
  );

  const moveActiveBlock = useCallback(
    (ids: string[], direction: 'up' | 'down' | 'top' | 'bottom') => {
      const selSet = new Set(ids.map((i) => i.toLowerCase()));
      if (selSet.size === 0) return;
      const arr = [...activeIds];

      if (direction === 'top') {
        const chosen = arr.filter((id) => selSet.has(id));
        const rest = arr.filter((id) => !selSet.has(id));
        commitActiveIds([...chosen, ...rest]);
        return;
      }
      if (direction === 'bottom') {
        const chosen = arr.filter((id) => selSet.has(id));
        const rest = arr.filter((id) => !selSet.has(id));
        commitActiveIds([...rest, ...chosen]);
        return;
      }
      if (direction === 'up') {
        for (let i = 1; i < arr.length; i++) {
          if (selSet.has(arr[i]) && !selSet.has(arr[i - 1])) {
            [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
          }
        }
        commitActiveIds(arr);
        return;
      }
      for (let i = arr.length - 2; i >= 0; i--) {
        if (selSet.has(arr[i]) && !selSet.has(arr[i + 1])) {
          [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
        }
      }
      commitActiveIds(arr);
    },
    [activeIds, commitActiveIds]
  );

  const reorderActiveSingle = useCallback(
    (fromId: string, toId: string) => {
      const fromIndex = activeIds.indexOf(fromId);
      const toIndex = activeIds.indexOf(toId);
      if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return;
      const next = [...activeIds];
      const [item] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, item);
      commitActiveIds(next);
    },
    [activeIds, commitActiveIds]
  );

  const handleRowSelect = useCallback(
    (
      listType: 'active' | 'inactive',
      idLower: string,
      visibleIds: string[],
      evt: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }
    ) => {
      setInspectedId(idLower);
      const setSelection = listType === 'active' ? setSelectedActive : setSelectedInactive;

      if (evt.shiftKey && lastAnchorRef.current?.list === listType) {
        const aIdx = visibleIds.indexOf(lastAnchorRef.current.id);
        const bIdx = visibleIds.indexOf(idLower);
        if (aIdx !== -1 && bIdx !== -1) {
          const [start, end] = aIdx < bIdx ? [aIdx, bIdx] : [bIdx, aIdx];
          setSelection(new Set(visibleIds.slice(start, end + 1)));
          return;
        }
      }

      if (evt.ctrlKey || evt.metaKey) {
        setSelection((prev) => {
          const next = new Set(prev);
          if (next.has(idLower)) next.delete(idLower);
          else next.add(idLower);
          return next;
        });
        lastAnchorRef.current = { list: listType, id: idLower };
        return;
      }

      setSelection(new Set([idLower]));
      lastAnchorRef.current = { list: listType, id: idLower };
    },
    []
  );

  const clearToOfficial = useCallback(() => {
    const officials = [
      'ludeon.rimworld',
      'ludeon.rimworld.royalty',
      'ludeon.rimworld.ideology',
      'ludeon.rimworld.biotech',
      'ludeon.rimworld.anomaly',
      'ludeon.rimworld.odyssey',
    ].filter((id) => Boolean(catalogById[id]));
    commitActiveIds(officials);
  }, [catalogById, commitActiveIds]);

  const revertToSaved = useCallback(() => {
    commitActiveIds(savedConfig.activeMods);
    showToast('info', 'Reverted to last saved ModsConfig.xml');
  }, [commitActiveIds, savedConfig.activeMods, showToast]);

  const refreshAll = useCallback(async () => {
    try {
      const data = await api.refresh();
      setGameVersion(data.gameVersion);
      setMods(data.mods);
      setBrokenFolders(data.brokenFolders);
      setSavedConfig(data.modsConfig);
      setDiagnostics(data.diagnostics);
      setRimSortDbStatus(data.rimSortDbStatus);
      showToast('success', `Rescanned ${data.mods.length} mods from disk`);
    } catch (err) {
      showToast('error', (err as Error).message);
    }
  }, [showToast]);

  const saveModsConfigNow = useCallback(
    async (idsToSave?: string[]) => {
      const target = idsToSave ?? activeIds;
      const res = await api.saveModsConfig(target);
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

  const updateModMeta = useCallback(
    async (idLower: string, patch: ModUserMeta) => {
      const next = { ...modMeta, [idLower]: patch };
      if (patch.tags.length === 0 && !patch.notes && !patch.color) {
        delete next[idLower];
      }
      const saved = await api.saveModMeta(next);
      setModMeta(saved);
    },
    [modMeta]
  );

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
    activeIds,
    inactiveIds,
    filteredActiveIds,
    activeSet,
    isDirty,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undo,
    redo,
    commitActiveIds,
    enableMods,
    disableMods,
    moveActiveBlock,
    reorderActiveSingle,
    clearToOfficial,
    revertToSaved,
    diagnostics,
    userRules,
    updateUserRules,
    modMeta,
    updateModMeta,
    allUserTags,
    modLists,
    setModLists,
    rimSortDbStatus,
    settings,
    setSettings,
    bisect,
    setBisect,
    inspectedId,
    setInspectedId,
    selectedInactive,
    setSelectedInactive,
    selectedActive,
    setSelectedActive,
    handleRowSelect,
    filters,
    setFilters,
    refreshAll,
    saveModsConfigNow,
    reloadBootstrap: loadBootstrap,
  };
}
