import { MOD_SOURCES, type ModSource } from '#shared';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Check,
  HelpCircle,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  FilterHealth,
  FilterSource,
  ModManagerFilters,
} from '../hooks/useModManager';
import {
  createSavedSearch,
  deleteSavedSearch,
  loadSavedSearches,
  renameSavedSearch,
  savedSearchMatchesFilters,
  type SavedSearch,
} from '../utils/savedSearches';
import {
  parseSearchQuery,
  removeSearchTermFromQuery,
  SEARCH_SYNTAX_EXAMPLES,
  UNKNOWN_DATA_SOURCE_LABELS,
  type ParsedSearchQuery,
  type UnknownDataSource,
} from '../utils/searchQuery';

export interface FilterBarProps {
  onRefresh: () => Promise<void>;
  filters: ModManagerFilters;
  onChange: (next: ModManagerFilters) => void;
  allTags: string[];
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  parsedSearch?: ParsedSearchQuery;
  unknownSources?: UnknownDataSource[];
}

const SOURCE_LABELS: Record<ModSource, string> = {
  official: 'DLC / Core',
  local: 'Local',
  workshop: 'Workshop',
};

const SOURCE_OPTIONS: Array<{ value: FilterSource; label: string }> = [
  { value: 'all', label: 'All Sources' },
  ...MOD_SOURCES.map((value) => ({ value, label: SOURCE_LABELS[value] })),
];

const HEALTH_OPTIONS: Array<{ value: FilterHealth; label: string }> = [
  { value: 'all', label: 'All Status' },
  { value: 'favorites', label: 'Favorites' },
  { value: 'issues', label: 'Has Issues' },
  { value: 'outdated', label: 'Outdated' },
  { value: 'recent7d', label: 'Updated 7d' },
  { value: 'hasAssemblies', label: 'Has DLLs' },
  { value: 'replacements', label: 'Has Upgrade' },
];

const HEALTH_LABELS: Record<FilterHealth, string> = Object.fromEntries(
  HEALTH_OPTIONS.map((opt) => [opt.value, opt.label])
) as Record<FilterHealth, string>;

function describeSavedFilters(saved: SavedSearch): string {
  const parts: string[] = [];
  if (saved.filters.search.trim()) parts.push(saved.filters.search.trim());
  if (saved.filters.source !== 'all') {
    parts.push(`source:${saved.filters.source}`);
  }
  if (saved.filters.health !== 'all') {
    parts.push(HEALTH_LABELS[saved.filters.health]);
  }
  if (saved.filters.tag) parts.push(`#${saved.filters.tag}`);
  return parts.join(' · ') || 'All mods';
}

export const FilterBar: React.FC<FilterBarProps> = ({
  filters,
  onRefresh,
  onChange,
  allTags,
  searchInputRef,
  parsedSearch,
  unknownSources,
}) => {
  const effectiveParsed = useMemo(
    () => parsedSearch ?? parseSearchQuery(filters.search),
    [parsedSearch, filters.search]
  );

  const effectiveUnknownSources = useMemo(
    () => unknownSources ?? effectiveParsed.referencedDataSources,
    [unknownSources, effectiveParsed.referencedDataSources]
  );

  const [refreshing, setRefreshing] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showSavedMenu, setShowSavedMenu] = useState(false);
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>(() =>
    loadSavedSearches()
  );
  const [newSearchName, setNewSearchName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const savedMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showSavedMenu) return;
    const handleOutside = (event: MouseEvent) => {
      if (
        savedMenuRef.current &&
        !savedMenuRef.current.contains(event.target as Node)
      ) {
        setShowSavedMenu(false);
        setRenamingId(null);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowSavedMenu(false);
        setRenamingId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showSavedMenu]);

  const hasFilters =
    filters.search !== '' ||
    filters.source !== 'all' ||
    filters.health !== 'all' ||
    filters.tag !== '';

  const activeSaved = useMemo(
    () =>
      savedSearches.find((item) => savedSearchMatchesFilters(item, filters)) ??
      null,
    [savedSearches, filters]
  );

  const clearAllFilters = () => {
    onChange({
      ...filters,
      search: '',
      source: 'all',
      health: 'all',
      tag: '',
    });
  };

  const handleSaveCurrent = () => {
    const trimmed = newSearchName.trim();
    if (!trimmed) return;
    const next = createSavedSearch(trimmed, {
      search: filters.search,
      source: filters.source,
      health: filters.health,
      tag: filters.tag,
      inactiveSort: filters.inactiveSort,
    });
    setSavedSearches(next);
    setNewSearchName('');
  };

  const handleApplySaved = (saved: SavedSearch) => {
    onChange({
      ...filters,
      search: saved.filters.search,
      source: saved.filters.source,
      health: saved.filters.health,
      tag: saved.filters.tag,
      inactiveSort: saved.filters.inactiveSort ?? filters.inactiveSort,
    });
    setShowSavedMenu(false);
    setRenamingId(null);
  };

  const handleCommitRename = (id: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    setSavedSearches(renameSavedSearch(id, trimmed));
    setRenamingId(null);
    setRenameDraft('');
  };

  const handleDeleteSaved = (id: string) => {
    setSavedSearches(deleteSavedSearch(id));
    if (renamingId === id) {
      setRenamingId(null);
      setRenameDraft('');
    }
  };

  return (
    <div
      className="flex flex-col gap-1.5 px-3 py-2 border-b"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[min(100%,290px)] max-[800px]:basis-full flex items-center gap-1">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              ref={searchInputRef}
              type="text"
              value={filters.search}
              onChange={(e) => onChange({ ...filters, search: e.target.value })}
              aria-label="Search mods"
              placeholder="Search mods or enter a query (Ctrl+F)"
              className="w-full pl-8 pr-7 py-1.5 rounded-md text-xs border focus-visible:outline-[var(--accent)]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor:
                  effectiveParsed.errors.length > 0
                    ? 'var(--danger)'
                    : 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            {filters.search && (
              <button
                type="button"
                onClick={() => onChange({ ...filters, search: '' })}
                className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowHelp((prev) => !prev)}
            aria-expanded={showHelp}
            aria-label="Search syntax help"
            title="Search syntax help"
            className="p-1.5 rounded-md border cursor-pointer btn-transition shrink-0"
            style={{
              backgroundColor: showHelp
                ? 'var(--bg-selected)'
                : 'var(--bg-elevated)',
              borderColor: showHelp
                ? 'var(--accent)'
                : 'var(--border-subtle)',
              color: showHelp ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>
          <div className="shrink-0" ref={savedMenuRef}>
            <button
              type="button"
              onClick={() => setShowSavedMenu((prev) => !prev)}
              title={activeSaved?.name ?? 'Saved searches'}
              aria-label="Saved searches"
              aria-expanded={showSavedMenu}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs border cursor-pointer btn-transition"
              style={{
                backgroundColor:
                  showSavedMenu || activeSaved
                    ? 'var(--bg-selected)'
                    : 'var(--bg-elevated)',
                borderColor:
                  showSavedMenu || activeSaved
                    ? 'var(--accent)'
                    : 'var(--border-subtle)',
                color:
                  showSavedMenu || activeSaved
                    ? 'var(--accent)'
                    : 'var(--text-secondary)',
              }}
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span className="max-w-32 truncate max-lg:sr-only">{activeSaved ? activeSaved.name : 'Saved Searches'}</span>
              {savedSearches.length > 0 && (
                <span
                  className="px-1.5 py-0.2 rounded-full text-[10px] tabular-nums"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {savedSearches.length}
                </span>
              )}
            </button>

            {showSavedMenu && (
              <div
                className="absolute right-0 mt-1.5 w-80 max-w-full rounded-lg border shadow-xl z-40 p-2.5 flex flex-col gap-2"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                }}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="text-xs font-semibold"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Saved Searches
                  </span>
                  <span
                    className="text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Dynamic filter presets
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newSearchName}
                    onChange={(e) => setNewSearchName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveCurrent();
                    }}
                    placeholder="Save current filters as..."
                    className="flex-1 px-2 py-1 rounded text-xs border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleSaveCurrent}
                    disabled={!newSearchName.trim()}
                    className="flex items-center gap-1 px-2 py-1 rounded text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed btn-transition"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-fg)',
                    }}
                  >
                    <Plus className="w-3 h-3" />
                    Save
                  </button>
                </div>

                <div className="max-h-56 overflow-y-auto flex flex-col gap-1">
                  {savedSearches.length === 0 ? (
                    <p
                      className="text-[11px] py-3 text-center"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      No saved searches yet. Configure filters and save a preset above.
                    </p>
                  ) : (
                    savedSearches.map((item) => {
                      const isCurrent = savedSearchMatchesFilters(item, filters);
                      const isRenaming = renamingId === item.id;

                      return (
                        <div
                          key={item.id}
                          className="flex items-center gap-1.5 px-2 py-1.5 rounded border"
                          style={{
                            backgroundColor: isCurrent
                              ? 'var(--bg-selected)'
                              : 'var(--bg-elevated)',
                            borderColor: isCurrent
                              ? 'var(--accent)'
                              : 'var(--border-subtle)',
                          }}
                        >
                          {isRenaming ? (
                            <div className="flex-1 flex items-center gap-1">
                              <input
                                type="text"
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleCommitRename(item.id);
                                  if (e.key === 'Escape') {
                                    setRenamingId(null);
                                    setRenameDraft('');
                                  }
                                }}
                                autoFocus
                                className="flex-1 px-1.5 py-0.5 rounded text-xs border outline-none"
                                style={{
                                  backgroundColor: 'var(--bg-surface)',
                                  borderColor: 'var(--border-strong)',
                                  color: 'var(--text-primary)',
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => handleCommitRename(item.id)}
                                aria-label="Confirm rename"
                                className="p-1 rounded cursor-pointer"
                                style={{ color: 'var(--success)' }}
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(null);
                                  setRenameDraft('');
                                }}
                                aria-label="Cancel rename"
                                className="p-1 rounded cursor-pointer"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => handleApplySaved(item)}
                                className="flex-1 min-w-0 text-left cursor-pointer"
                              >
                                <div
                                  className="text-xs font-medium truncate"
                                  style={{
                                    color: isCurrent
                                      ? 'var(--accent)'
                                      : 'var(--text-primary)',
                                  }}
                                >
                                  {item.name}
                                </div>
                                <div
                                  className="text-[10px] truncate"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {describeSavedFilters(item)}
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(item.id);
                                  setRenameDraft(item.name);
                                }}
                                aria-label={`Rename ${item.name}`}
                                title="Rename saved search"
                                className="p-1 rounded cursor-pointer"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSaved(item.id)}
                                aria-label={`Delete ${item.name}`}
                                title="Delete saved search"
                                className="p-1 rounded cursor-pointer"
                                style={{ color: 'var(--danger)' }}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <select className="lg:hidden max-sm:w-[25%] px-1 py-1.5 rounded-md text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)]" aria-label="Mod source"
          value={filters.source} onChange={(event) => onChange({ ...filters, source: event.target.value as FilterSource })}>
          {SOURCE_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
        </select>
        <div
          className="hidden lg:flex items-center rounded-md border p-0.5 gap-0.5"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {SOURCE_OPTIONS.map((opt) => {
            const active = filters.source === opt.value;
            return (
              <button
                type="button"
                key={opt.value}
                aria-pressed={active}
                onClick={() => onChange({ ...filters, source: opt.value })}
                className="px-2 py-1 rounded text-[11px] font-medium cursor-pointer btn-transition"
                style={{
                  backgroundColor: active ? 'var(--bg-selected)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 max-sm:flex-1 min-w-0">
          <select
            aria-label="Mod status"
            value={filters.health}
            onChange={(e) =>
              onChange({ ...filters, health: e.target.value as FilterHealth })
            }
            className="min-w-0 max-sm:flex-1 px-2 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            {HEALTH_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-pressed={filters.health === 'favorites'}
            aria-label="Filter favorites"
            title="Show favorite mods only"
            onClick={() =>
              onChange({
                ...filters,
                health: filters.health === 'favorites' ? 'all' : 'favorites',
              })
            }
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs border cursor-pointer btn-transition"
            style={{
              backgroundColor:
                filters.health === 'favorites'
                  ? 'var(--bg-selected)'
                  : 'var(--bg-elevated)',
              borderColor:
                filters.health === 'favorites'
                  ? 'var(--accent)'
                  : 'var(--border-subtle)',
              color:
                filters.health === 'favorites'
                  ? 'var(--accent)'
                  : 'var(--text-secondary)',
            }}
          >
            <Star
              className="w-3.5 h-3.5"
              fill={filters.health === 'favorites' ? 'currentColor' : 'none'}
            />
            <span className="hidden 2xl:inline">Favorites</span>
          </button>
        </div>

        {allTags.length > 0 && (
          <select
            aria-label="Mod tag"
            value={filters.tag}
            onChange={(e) => onChange({ ...filters, tag: e.target.value })}
            className="max-w-32 max-sm:w-[23%] px-2 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <option value="">All Tags</option>
            {allTags.map((tag) => (
              <option key={tag} value={tag}>
                #{tag}
              </option>
            ))}
          </select>
        )}

        <button type="button" className="tool-button outlined" disabled={refreshing} aria-busy={refreshing}
          onClick={async () => {
            setRefreshing(true);
            try { await onRefresh(); } finally { setRefreshing(false); }
          }}
          title="Rescan mods and databases" aria-label="Rescan mods and databases">
          <RefreshCw className={refreshing ? 'motion-safe:animate-spin' : ''} size={14} />
          <span className="hidden xl:inline">{refreshing ? 'Scanning' : 'Rescan'}</span>
        </button>
      </div>

      {hasFilters && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] [overflow-wrap:anywhere]">
          <span style={{ color: 'var(--text-muted)' }}>Filters</span>
          {filters.source !== 'all' && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <span>source:{filters.source}</span>
              <button
                type="button"
                onClick={() => onChange({ ...filters, source: 'all' })}
                aria-label="Remove source filter"
                className="cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
          {filters.health !== 'all' && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <span>status:{HEALTH_LABELS[filters.health]}</span>
              <button
                type="button"
                onClick={() => onChange({ ...filters, health: 'all' })}
                aria-label="Remove status filter"
                className="cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
          {filters.tag !== '' && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <span>#{filters.tag}</span>
              <button
                type="button"
                onClick={() => onChange({ ...filters, tag: '' })}
                aria-label="Remove tag filter"
                className="cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
          {effectiveParsed.terms.map((term, index) => (
            <span
              key={`${term.start}-${term.end}-${index}`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-mono"
              style={{
                backgroundColor: term.negated
                  ? 'var(--danger-bg)'
                  : 'var(--bg-selected)',
                borderColor: term.negated
                  ? 'var(--danger)'
                  : 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <span>{term.raw}</span>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...filters,
                    search: removeSearchTermFromQuery(filters.search, term),
                  })
                }
                aria-label={`Remove term ${term.raw}`}
                className="cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={clearAllFilters}
            className="px-1.5 py-0.5 rounded cursor-pointer hover:underline"
            style={{ color: 'var(--accent)' }}
          >
            Clear all
          </button>
        </div>
      )}

      {effectiveParsed.errors.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-1.5 px-2.5 py-1.5 rounded border text-xs"
          style={{
            backgroundColor: 'var(--danger-bg)',
            borderColor: 'var(--danger)',
            color: 'var(--text-primary)',
          }}
        >
          <AlertCircle
            className="w-3.5 h-3.5 mt-0.5 shrink-0"
            style={{ color: 'var(--danger)' }}
          />
          <div className="flex flex-col gap-0.5">
            {effectiveParsed.errors.map((err, idx) => (
              <span key={`${err.start}-${idx}`}>{err.message}</span>
            ))}
          </div>
        </div>
      )}

      {effectiveUnknownSources.length > 0 && (
        <div
          role="status"
          className="flex items-start gap-1.5 px-2.5 py-1.5 rounded border text-xs"
          style={{
            backgroundColor: 'var(--info-bg)',
            borderColor: 'var(--info)',
            color: 'var(--text-primary)',
          }}
        >
          <Info
            className="w-3.5 h-3.5 mt-0.5 shrink-0"
            style={{ color: 'var(--info)' }}
          />
          <span>
            Extended filter data unavailable for:{' '}
            <strong>
              {effectiveUnknownSources
                .map((src) => UNKNOWN_DATA_SOURCE_LABELS[src])
                .join(', ')}
            </strong>
            . Unknown items do not match positive or negated extended filters.
          </span>
        </div>
      )}

      {showHelp && (
        <div
          className="p-2.5 rounded-md border text-xs flex flex-col gap-2"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-secondary)',
          }}
        >
          <div className="flex items-center justify-between">
            <span
              className="font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              Advanced Search Syntax
            </span>
            <button
              type="button"
              onClick={() => setShowHelp(false)}
              className="cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
              aria-label="Close syntax help"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid [overflow-wrap:anywhere] grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 text-[11px]">
            <div>
              <code style={{ color: 'var(--accent)' }}>author:</code>{' '}
              <code style={{ color: 'var(--accent)' }}>name:</code>{' '}
              <code style={{ color: 'var(--accent)' }}>id:</code>{' '}
              <code style={{ color: 'var(--accent)' }}>ws:</code> — text match
            </div>
            <div>
              <code style={{ color: 'var(--accent)' }}>
                source:official|dlc|core|local|workshop
              </code>
            </div>
            <div>
              <code style={{ color: 'var(--accent)' }}>tag:</code>{' '}
              <code style={{ color: 'var(--accent)' }}>version:</code>{' '}
              <code style={{ color: 'var(--accent)' }}>depends:</code>{' '}
              <code style={{ color: 'var(--accent)' }}>requiredby:</code>
            </div>
            <div>
              <code style={{ color: 'var(--accent)' }}>
                size:&gt;100MB / &lt;=500KB
              </code>{' '}
              (B, KB, MB, GB)
            </div>
            <div>
              <code style={{ color: 'var(--accent)' }}>
                updated:&lt;7d / &gt;2025-01-01
              </code>{' '}
              (h, d, w, m, y)
            </div>
            <div>
              <code style={{ color: 'var(--accent)' }}>
                has:dll|patches|defs|languages|preview|notes|tags|issues|errors|warnings|upgrade
              </code>
            </div>
            <div>
              <code style={{ color: 'var(--accent)' }}>
                status:outdated|compatible|nvw_ok|missing_version|issues|errors|warnings|upgrade|duplicate|active|inactive|missing
              </code>
            </div>
            <div>
              <code style={{ color: 'var(--accent)' }}>
                texture:unoptimized|optimized|managed
              </code>
            </div>
            <div>
              <code style={{ color: 'var(--accent)' }}>
                is:active|inactive|official|local|workshop|outdated|orphan|favorite|locked|pinned
              </code>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Combine with spaces (AND), quote phrases (<code>&quot;...&quot;</code>), negate with <code>-</code>. Examples:
            </span>
            {SEARCH_SYNTAX_EXAMPLES.map((ex) => (
              <button
                type="button"
                key={ex.query}
                onClick={() => onChange({ ...filters, search: ex.query })}
                title={ex.description}
                className="px-1.5 py-0.5 rounded border font-mono text-[10px] cursor-pointer btn-transition"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                {ex.query}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
