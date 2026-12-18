import React, { useMemo, useState } from 'react';
import { CheckSquare, Lock, Plus, Search, Sparkles, Square } from 'lucide-react';
import type { ModRecord, ModUserMeta } from '../../types';
import {
  buildAutoCategorizePatches,
  planAutoCategorization,
} from '../../utils/autoCategorize';
import { ModalShell } from './ModalShell';

type ScopeFilter = 'untagged' | 'active' | 'selected' | 'all';

interface AutoCategorizeModalProps {
  mods: ModRecord[];
  activeSet: Set<string>;
  selectedIds: string[];
  modMeta: Record<string, ModUserMeta>;
  onBatchUpdateModMeta: (patches: Record<string, ModUserMeta>) => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
  onClose: () => void;
}

export const AutoCategorizeModal: React.FC<AutoCategorizeModalProps> = ({
  mods,
  activeSet,
  selectedIds,
  modMeta,
  onBatchUpdateModMeta,
  onToast,
  onClose,
}) => {
  const planItems = useMemo(() => {
    const byId = new Map<string, ModRecord>();
    for (const mod of mods) {
      if (!byId.has(mod.packageIdLower)) byId.set(mod.packageIdLower, mod);
    }
    return planAutoCategorization([...byId.values()], modMeta);
  }, [mods, modMeta]);

  const [scope, setScope] = useState<ScopeFilter>(() => {
    const hasUntagged = planItems.some((item) => item.existingTags.length === 0);
    return hasUntagged ? 'untagged' : 'all';
  });
  const [search, setSearch] = useState('');

  const [acceptedByMod, setAcceptedByMod] = useState<Record<string, string[]>>(() => {
    const init: Record<string, string[]> = {};
    for (const item of planItems) {
      init[item.packageIdLower] = [...item.suggestedTags];
    }
    return init;
  });

  const [customTagByMod, setCustomTagByMod] = useState<Record<string, string>>({});
  const [customInputs, setCustomInputs] = useState<Record<string, string>>({});

  const selectedSet = useMemo(
    () => new Set(selectedIds.map((id) => id.toLowerCase())),
    [selectedIds]
  );

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return planItems.filter((item) => {
      if (scope === 'untagged' && item.existingTags.length > 0) return false;
      if (scope === 'active' && !activeSet.has(item.packageIdLower)) return false;
      if (scope === 'selected' && !selectedSet.has(item.packageIdLower)) return false;
      if (q) {
        const hay = `${item.mod.name} ${item.packageIdLower} ${item.suggestedTags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [planItems, scope, activeSet, selectedSet, search]);

  const toggleTag = (idLower: string, tag: string) => {
    setAcceptedByMod((prev) => {
      const current = prev[idLower] || [];
      const next = current.includes(tag)
        ? current.filter((t) => t !== tag)
        : [...current, tag];
      return { ...prev, [idLower]: next };
    });
  };

  const handleAddCustomTag = (idLower: string, existingTags: string[]) => {
    const raw = (customInputs[idLower] || '').trim().replace(/^#+/, '');
    if (!raw) return;
    const lower = raw.toLowerCase();
    if (existingTags.some((t) => t.toLowerCase() === lower)) {
      onToast('info', `#${raw} is already a manual tag on this mod`);
      return;
    }

    setAcceptedByMod((prev) => {
      const current = prev[idLower] || [];
      if (current.some((t) => t.toLowerCase() === lower)) return prev;
      return { ...prev, [idLower]: [...current, raw] };
    });
    setCustomTagByMod((prev) => ({
      ...prev,
      [idLower]: prev[idLower] ? `${prev[idLower]}|${raw}` : raw,
    }));
    setCustomInputs((prev) => ({ ...prev, [idLower]: '' }));
  };

  const selectAllVisible = () => {
    setAcceptedByMod((prev) => {
      const next = { ...prev };
      for (const item of visibleItems) {
        const custom = (customTagByMod[item.packageIdLower] || '')
          .split('|')
          .filter(Boolean);
        next[item.packageIdLower] = [
          ...new Set([...item.suggestedTags, ...custom]),
        ];
      }
      return next;
    });
  };

  const deselectAllVisible = () => {
    setAcceptedByMod((prev) => {
      const next = { ...prev };
      for (const item of visibleItems) {
        next[item.packageIdLower] = [];
      }
      return next;
    });
  };

  const patches = useMemo(() => {
    const selections = visibleItems.map((item) => ({
      packageIdLower: item.packageIdLower,
      acceptedTags: acceptedByMod[item.packageIdLower] || [],
    }));
    return buildAutoCategorizePatches(selections, modMeta);
  }, [visibleItems, acceptedByMod, modMeta]);

  const summary = useMemo(() => {
    let tagCount = 0;
    let modCount = 0;
    for (const [idLower, patch] of Object.entries(patches)) {
      const prevLen = modMeta[idLower]?.tags?.length ?? 0;
      const added = patch.tags.length - prevLen;
      if (added > 0) {
        tagCount += added;
        modCount++;
      }
    }
    return { tagCount, modCount };
  }, [patches, modMeta]);

  const handleApply = () => {
    if (summary.modCount === 0) return;
    onBatchUpdateModMeta(patches);
    onToast(
      'success',
      `Applied ${summary.tagCount} tag(s) across ${summary.modCount} mod(s) (existing manual tags preserved)`
    );
    onClose();
  };

  return (
    <ModalShell
      title="Auto-Categorize Mods"
      subtitle="Heuristic tag suggestions from mod metadata, authors, and file footprint. Existing manual tags are never overwritten."
      maxWidth="max-w-4xl"
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Add <strong>{summary.tagCount}</strong> tag(s) to{' '}
            <strong>{summary.modCount}</strong> mod(s) (existing manual tags preserved)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={summary.modCount === 0}
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Apply Selected Tags
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-md border p-0.5 gap-0.5"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            {(
              [
                ['untagged', 'Untagged Only'],
                ['active', 'Active Only'],
                ['selected', `Selected (${selectedSet.size})`],
                ['all', 'All Installed'],
              ] as Array<[ScopeFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setScope(key)}
                className="px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer"
                style={{
                  backgroundColor: scope === key ? 'var(--bg-selected)' : 'transparent',
                  color: scope === key ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            className="flex-1 min-w-[200px] flex items-center gap-1.5 px-2.5 py-1 rounded border"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter mods or suggested tags..."
              className="flex-1 min-w-0 bg-transparent outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={selectAllVisible}
              className="px-2 py-1 rounded border cursor-pointer"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--accent)' }}
            >
              Select All
            </button>
            <button
              type="button"
              onClick={deselectAllVisible}
              className="px-2 py-1 rounded border cursor-pointer"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
            >
              Deselect All
            </button>
          </div>
        </div>

        {visibleItems.length === 0 ? (
          <div
            className="p-8 text-center rounded-lg border"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
          >
            No mods match the current scope and filter with pending tag suggestions.
          </div>
        ) : (
          <div className="space-y-2 max-h-[54vh] overflow-y-auto pr-1">
            {visibleItems.map((item) => {
              const idLower = item.packageIdLower;
              const accepted = acceptedByMod[idLower] || [];
              const customTags = (customTagByMod[idLower] || '')
                .split('|')
                .filter(Boolean);
              const candidateTags = [...new Set([...item.suggestedTags, ...customTags])];

              return (
                <div
                  key={idLower}
                  className="rounded-lg border p-3 space-y-2"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold">{item.mod.name}</span>
                        <span
                          className="text-[10px] px-1.5 py-0.2 rounded uppercase"
                          style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-muted)' }}
                        >
                          {item.mod.source}
                        </span>
                        {activeSet.has(idLower) && (
                          <span
                            className="text-[10px] px-1.5 py-0.2 rounded"
                            style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                          >
                            Active
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
                        {item.mod.packageId}
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={customInputs[idLower] || ''}
                        onChange={(e) =>
                          setCustomInputs((prev) => ({ ...prev, [idLower]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomTag(idLower, item.existingTags);
                          }
                        }}
                        placeholder="+ tag"
                        className="w-24 px-2 py-0.5 rounded text-[11px] border outline-none"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => handleAddCustomTag(idLower, item.existingTags)}
                        className="p-1 rounded border cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                        aria-label={`Add custom tag for ${item.mod.name}`}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {item.existingTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="inline-flex items-center gap-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        <Lock className="w-2.5 h-2.5" />
                        Preserved:
                      </span>
                      {item.existingTags.map((tag) => (
                        <span
                          key={`existing:${tag}`}
                          className="px-1.5 py-0.5 rounded text-[11px] border"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    {candidateTags.map((tag) => {
                      const checked = accepted.includes(tag);
                      const reason = item.reasons[tag] || 'Custom tag';
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleTag(idLower, tag)}
                          title={reason}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] cursor-pointer transition-colors"
                          style={{
                            backgroundColor: checked ? 'var(--bg-selected)' : 'var(--bg-surface)',
                            borderColor: checked ? 'var(--accent)' : 'var(--border-subtle)',
                            color: checked ? 'var(--text-primary)' : 'var(--text-muted)',
                          }}
                        >
                          {checked ? (
                            <CheckSquare className="w-3 h-3" style={{ color: 'var(--accent)' }} />
                          ) : (
                            <Square className="w-3 h-3" />
                          )}
                          #{tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ModalShell>
  );
};
