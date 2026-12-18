import { describe, expect, it } from 'vitest';
import {
  createSavedSearch,
  deleteSavedSearch,
  loadSavedSearches,
  renameSavedSearch,
  SAVED_SEARCHES_STORAGE_KEY,
  savedSearchMatchesFilters,
  saveSavedSearches,
  type SavedSearchFilters,
  type StorageLike,
} from './savedSearches';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  store: Record<string, string>;
} {
  const store: Record<string, string> = { ...initial };
  return {
    store,
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    setItem(key: string, value: string) {
      store[key] = value;
    },
  };
}

describe('savedSearches CRUD helpers', () => {
  const baseFilters: SavedSearchFilters = {
    search: 'author:oskar source:workshop',
    source: 'workshop',
    health: 'all',
    tag: 'vanilla',
    inactiveSort: 'mtime',
  };

  it('creates, loads, renames, and deletes saved searches under the v1 storage key', () => {
    const storage = createMemoryStorage();
    expect(loadSavedSearches(storage)).toEqual([]);

    const afterCreate = createSavedSearch(
      '  Oskar Workshop  ',
      baseFilters,
      storage,
      '2026-12-17T00:00:00.000Z'
    );
    expect(afterCreate).toHaveLength(1);
    expect(afterCreate[0].name).toBe('Oskar Workshop');
    expect(afterCreate[0].filters).toEqual(baseFilters);
    expect(storage.store[SAVED_SEARCHES_STORAGE_KEY]).toBeDefined();

    const loaded = loadSavedSearches(storage);
    expect(loaded).toEqual(afterCreate);
    expect(savedSearchMatchesFilters(loaded[0], baseFilters)).toBe(true);
    expect(
      savedSearchMatchesFilters(loaded[0], { ...baseFilters, tag: 'other' })
    ).toBe(false);

    const afterRename = renameSavedSearch(
      loaded[0].id,
      'VE Framework & Mods',
      storage,
      '2026-12-17T01:00:00.000Z'
    );
    expect(afterRename[0].name).toBe('VE Framework & Mods');
    expect(afterRename[0].updatedAt).toBe('2026-12-17T01:00:00.000Z');
    expect(loadSavedSearches(storage)[0].name).toBe('VE Framework & Mods');

    const afterDelete = deleteSavedSearch(loaded[0].id, storage);
    expect(afterDelete).toEqual([]);
    expect(loadSavedSearches(storage)).toEqual([]);
  });

  it('rejects empty names and ignores unknown IDs safely', () => {
    const storage = createMemoryStorage();
    expect(() => createSavedSearch('   ', baseFilters, storage)).toThrow(
      'empty'
    );

    const created = createSavedSearch('Outdated', {
      search: 'status:outdated',
      source: 'all',
      health: 'outdated',
      tag: '',
    }, storage);

    expect(() => renameSavedSearch(created[0].id, '  ', storage)).toThrow(
      'empty'
    );
    expect(renameSavedSearch('missing-id', 'New Name', storage)).toEqual(
      created
    );
    expect(deleteSavedSearch('missing-id', storage)).toEqual(created);
  });

  it('handles corrupt JSON, malformed entries, and null storage gracefully', () => {
    const corrupt = createMemoryStorage({
      [SAVED_SEARCHES_STORAGE_KEY]: '{not-json',
    });
    expect(loadSavedSearches(corrupt)).toEqual([]);

    const partial = createMemoryStorage({
      [SAVED_SEARCHES_STORAGE_KEY]: JSON.stringify([
        null,
        { id: '', name: 'bad', filters: {} },
        {
          id: 'valid-1',
          name: 'Valid',
          filters: { search: 'has:dll', source: 'invalid', health: 'all', tag: '' },
        },
      ]),
    });
    const loaded = loadSavedSearches(partial);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe('valid-1');
    expect(loaded[0].filters.source).toBe('all');

    expect(loadSavedSearches(null)).toEqual([]);
    expect(saveSavedSearches([], null)).toEqual([]);
  });
});
