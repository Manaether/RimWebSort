import { MOD_SOURCES, type ModSource } from '#shared';
import React from 'react';
import { Filter, Search, X } from 'lucide-react';
import type {
  FilterHealth,
  FilterSource,
  InactiveSortMode,
  ModManagerFilters,
} from '../hooks/useModManager';

interface FilterBarProps {
  filters: ModManagerFilters;
  onChange: (next: ModManagerFilters) => void;
  allTags: string[];
  searchInputRef: React.RefObject<HTMLInputElement | null>;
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
  { value: 'issues', label: 'Has Issues' },
  { value: 'outdated', label: 'Outdated' },
  { value: 'recent7d', label: 'Updated 7d' },
  { value: 'hasAssemblies', label: 'Has DLLs' },
  { value: 'replacements', label: 'Has Upgrade' },
];

export const FilterBar: React.FC<FilterBarProps> = ({
  filters,
  onChange,
  allTags,
  searchInputRef,
}) => {
  const hasFilters =
    filters.search !== '' ||
    filters.source !== 'all' ||
    filters.health !== 'all' ||
    filters.tag !== '';

  return (
    <div
      className="flex flex-wrap items-center gap-2 px-3 py-2 border-b"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="relative flex-1 min-w-[210px] max-w-[360px]">
        <Search
          className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
          style={{ color: 'var(--text-muted)' }}
        />
        <input
          ref={searchInputRef}
          type="text"
          value={filters.search}
          onChange={(e) => onChange({ ...filters, search: e.target.value })}
          placeholder="Search name, packageId, author, Workshop ID... (Ctrl+F)"
          className="w-full pl-8 pr-7 py-1.5 rounded-md text-xs border outline-none"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        />
        {filters.search && (
          <button
            onClick={() => onChange({ ...filters, search: '' })}
            className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
            aria-label="Clear search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div
        className="flex items-center rounded-md border p-0.5 gap-0.5"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        {SOURCE_OPTIONS.map((opt) => {
          const active = filters.source === opt.value;
          return (
            <button
              key={opt.value}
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

      <div className="flex items-center gap-1.5">
        <Filter className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
        <select
          value={filters.health}
          onChange={(e) => onChange({ ...filters, health: e.target.value as FilterHealth })}
          className="px-2 py-1.5 rounded-md text-xs border outline-none cursor-pointer"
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
      </div>

      {allTags.length > 0 && (
        <select
          value={filters.tag}
          onChange={(e) => onChange({ ...filters, tag: e.target.value })}
          className="px-2 py-1.5 rounded-md text-xs border outline-none cursor-pointer"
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

      <div className="flex items-center gap-1.5 ml-auto text-xs">
        <span style={{ color: 'var(--text-muted)' }}>Inactive Sort:</span>
        <select
          value={filters.inactiveSort}
          onChange={(e) =>
            onChange({ ...filters, inactiveSort: e.target.value as InactiveSortMode })
          }
          className="px-2 py-1.5 rounded-md text-xs border outline-none cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <option value="name">Name (A–Z)</option>
          <option value="mtime">Recently Updated</option>
          <option value="size">Size on Disk</option>
          <option value="source">Source</option>
        </select>
      </div>

      {hasFilters && (
        <button
          onClick={() =>
            onChange({
              ...filters,
              search: '',
              source: 'all',
              health: 'all',
              tag: '',
            })
          }
          className="px-2 py-1 rounded text-[11px] font-medium cursor-pointer btn-transition"
          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--accent)' }}
        >
          Reset Filters
        </button>
      )}
    </div>
  );
};
