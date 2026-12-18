import type {
  FilterHealth,
  FilterSource,
  InactiveSortMode,
} from '../hooks/useModManager';

export const SAVED_SEARCHES_STORAGE_KEY = 'rimwebsort-saved-searches-v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SavedSearchFilters {
  search: string;
  source: FilterSource;
  health: FilterHealth;
  tag: string;
  inactiveSort?: InactiveSortMode;
}

export interface SavedSearch {
  id: string;
  name: string;
  filters: SavedSearchFilters;
  createdAt: string;
  updatedAt: string;
}

const VALID_SOURCES = new Set<FilterSource>([
  'all',
  'official',
  'local',
  'workshop',
]);

const VALID_HEALTH = new Set<FilterHealth>([
  'all',
  'issues',
  'outdated',
  'recent7d',
  'hasAssemblies',
  'replacements',
]);

const VALID_INACTIVE_SORTS = new Set<InactiveSortMode>([
  'name',
  'mtime',
  'size',
  'source',
]);

function getDefaultStorage(): StorageLike | null {
  if (
    typeof globalThis !== 'undefined' &&
    'localStorage' in globalThis &&
    globalThis.localStorage
  ) {
    return globalThis.localStorage;
  }
  return null;
}

function generateSavedSearchId(): string {
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `search-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeFilters(raw: unknown): SavedSearchFilters | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const search = typeof candidate.search === 'string' ? candidate.search : '';
  const source = VALID_SOURCES.has(candidate.source as FilterSource)
    ? (candidate.source as FilterSource)
    : 'all';
  const health = VALID_HEALTH.has(candidate.health as FilterHealth)
    ? (candidate.health as FilterHealth)
    : 'all';
  const tag = typeof candidate.tag === 'string' ? candidate.tag : '';
  const inactiveSort = VALID_INACTIVE_SORTS.has(
    candidate.inactiveSort as InactiveSortMode
  )
    ? (candidate.inactiveSort as InactiveSortMode)
    : undefined;

  return inactiveSort
    ? { search, source, health, tag, inactiveSort }
    : { search, source, health, tag };
}

function normalizeSavedSearch(raw: unknown): SavedSearch | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== 'string' || !item.id.trim()) return null;
  if (typeof item.name !== 'string' || !item.name.trim()) return null;
  const filters = normalizeFilters(item.filters);
  if (!filters) return null;
  const fallbackIso = new Date(0).toISOString();
  const createdAt =
    typeof item.createdAt === 'string' && item.createdAt
      ? item.createdAt
      : fallbackIso;
  const updatedAt =
    typeof item.updatedAt === 'string' && item.updatedAt
      ? item.updatedAt
      : createdAt;

  return {
    id: item.id,
    name: item.name.trim(),
    filters,
    createdAt,
    updatedAt,
  };
}

export function loadSavedSearches(storage?: StorageLike | null): SavedSearch[] {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return [];
  try {
    const raw = target.getItem(SAVED_SEARCHES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: SavedSearch[] = [];
    for (const entry of parsed) {
      const normalized = normalizeSavedSearch(entry);
      if (normalized) result.push(normalized);
    }
    return result;
  } catch {
    return [];
  }
}

export function saveSavedSearches(
  searches: SavedSearch[],
  storage?: StorageLike | null
): SavedSearch[] {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (target) {
    try {
      target.setItem(SAVED_SEARCHES_STORAGE_KEY, JSON.stringify(searches));
    } catch {
      // Ignore storage quota / restricted storage errors.
    }
  }
  return searches;
}

export function createSavedSearch(
  name: string,
  filters: SavedSearchFilters,
  storage?: StorageLike | null,
  nowIso: string = new Date().toISOString()
): SavedSearch[] {
  const trimmedName = name.trim();
  if (!trimmedName) {
    throw new Error('Saved search name cannot be empty.');
  }

  const normalizedFilters = normalizeFilters(filters) ?? {
    search: '',
    source: 'all',
    health: 'all',
    tag: '',
  };

  const existing = loadSavedSearches(storage);
  const next: SavedSearch = {
    id: generateSavedSearchId(),
    name: trimmedName,
    filters: normalizedFilters,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return saveSavedSearches([...existing, next], storage);
}

export function renameSavedSearch(
  id: string,
  nextName: string,
  storage?: StorageLike | null,
  nowIso: string = new Date().toISOString()
): SavedSearch[] {
  const trimmedName = nextName.trim();
  if (!trimmedName) {
    throw new Error('Saved search name cannot be empty.');
  }

  const existing = loadSavedSearches(storage);
  let changed = false;
  const updated = existing.map((item) => {
    if (item.id !== id) return item;
    changed = true;
    return {
      ...item,
      name: trimmedName,
      updatedAt: nowIso,
    };
  });

  if (!changed) return existing;
  return saveSavedSearches(updated, storage);
}

export function deleteSavedSearch(
  id: string,
  storage?: StorageLike | null
): SavedSearch[] {
  const existing = loadSavedSearches(storage);
  const next = existing.filter((item) => item.id !== id);
  if (next.length === existing.length) return existing;
  return saveSavedSearches(next, storage);
}

export function savedSearchMatchesFilters(
  saved: SavedSearch,
  filters: SavedSearchFilters
): boolean {
  const sf = saved.filters;
  if (sf.search !== filters.search) return false;
  if (sf.source !== filters.source) return false;
  if (sf.health !== filters.health) return false;
  if (sf.tag !== filters.tag) return false;
  if (sf.inactiveSort && filters.inactiveSort && sf.inactiveSort !== filters.inactiveSort) {
    return false;
  }
  return true;
}
