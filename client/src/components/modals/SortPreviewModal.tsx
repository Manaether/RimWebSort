import { SORT_OPTIONS, localSortRuleKey, type LocalSortRule, type ModRecord, type SortOption } from '#shared';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Pin, Undo2 } from 'lucide-react';
import { api } from '../../api';
import { useReport } from '../../hooks/useReport';
import { ModalShell } from './ModalShell';
import { ruleDescription, SortCycles, SortExplanations } from './SortExplanations';

const sortLabels: Record<SortOption, string> = {
  preserveOrder: 'Preserve Current Order',
  alphabetical: 'Alphabetical (A–Z)',
};

interface SortPreviewModalProps {
  activeIds: string[];
  initialTieBreaker: SortOption;
  pinnedIds?: string[];
  catalogById?: Record<string, ModRecord>;
  initialFocusId?: string;
  onOpenGraph?: (ids: string[]) => void;
  onApply: (sortedIds: string[], disabledRules: LocalSortRule[]) => void | Promise<void>;
  onUndoRuleChange?: () => Promise<void>;
  onClose: () => void;
}

export const SortPreviewModal: React.FC<SortPreviewModalProps> = ({
  activeIds, initialTieBreaker, pinnedIds, catalogById, initialFocusId,
  onApply, onUndoRuleChange, onOpenGraph, onClose,
}) => {
  const [tieBreaker, setTieBreaker] = useState(initialTieBreaker);
  const [disabled, setDisabled] = useState<LocalSortRule[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const submitting = useRef(false);

  // The app recreates the pin list each render. Only changes in values should
  // trigger a new sort. Match the response to this exact set of inputs so even
  // the render before the request effect starts cannot apply a stale preview.
  const activeKey = JSON.stringify(activeIds);
  const pinnedKey = JSON.stringify(pinnedIds);
  const input = useMemo(() => ({ activeIds, pinnedIds, tieBreaker, disabled }),
    [activeKey, pinnedKey, tieBreaker, disabled, catalogById]);
  const load = useCallback(async (signal: AbortSignal) => ({
    input,
    preview: await api.sortPreview(input.activeIds, input.tieBreaker, input.pinnedIds, input.disabled, signal),
  }), [input]);
  const { report, loading, error, reload } = useReport(load, 'Calculating load order…');
  const preview = !loading && !error && report?.input === input ? report.preview : null;
  const pinnedCount = preview?.pinnedIds?.length ?? pinnedIds?.length ?? 0;
  const canApply = preview && (preview.moved.length > 0 || disabled.length > 0);

  function disable(rule: LocalSortRule) {
    setSaveError(null);
    setDisabled(prev => prev.some(item => localSortRuleKey(item) === localSortRuleKey(rule))
      ? prev : [...prev, rule]);
  }

  function undo(rule?: LocalSortRule) {
    setSaveError(null);
    setDisabled(prev => rule ? prev.filter(item => localSortRuleKey(item) !== localSortRuleKey(rule)) : []);
  }

  async function commit(action: () => void | Promise<void>) {
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      await action();
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error && err.message ? err.message : 'Could not save your changes.');
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  const clean = preview && !preview.cycles.length && !preview.lockConflicts?.length &&
    !preview.remainingLoadOrderIssues?.length && !preview.afterLoadOrderIssues;

  return (
    <ModalShell
      title="Auto-Sort Load Order Preview"
      maxWidth="max-w-4xl"
      subtitle={
        preview
          ? `${preview.ruleCount} constraints · ${preview.moved.length} moves${
              pinnedCount > 0 ? ` · ${pinnedCount} pinned` : ''
            }${
              preview.beforeLoadOrderIssues !== undefined && preview.afterLoadOrderIssues !== undefined
                ? ` · Load-order warnings ${preview.beforeLoadOrderIssues} → ${preview.afterLoadOrderIssues}`
                : ''
            }`
          : error ? 'Preview unavailable' : 'Computing load order…'
      }
      onClose={() => { if (!submitting.current) onClose(); }}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 w-full">
          {onUndoRuleChange && !disabled.length && (
            <button type="button" className="tool-button mr-auto" disabled={saving}
              onClick={() => void commit(onUndoRuleChange)}>
              <Undo2 size={14} /> Restore previous local rules
            </button>
          )}
          <button type="button" className="tool-button outlined" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="button" className="tool-button primary" disabled={!canApply || saving}
            onClick={() => {
              if (preview && canApply) void commit(() => onApply(preview.sortedIds, disabled));
            }}>
            {saving ? 'Saving…' : disabled.length ? 'Remove rules and apply order' : 'Apply Sorted Order'}
          </button>
        </div>
      }
    >
      <fieldset className="space-y-3 text-xs min-w-0" disabled={saving}>
        <label className="flex flex-wrap items-center justify-between gap-2 text-[var(--text-secondary)]">
          Tie-breaker for unconstrained mods
          <select
            value={tieBreaker}
            onChange={e => { setSaveError(null); setTieBreaker(e.target.value as SortOption); }}
            className="px-2.5 py-1 rounded border bg-[var(--bg-elevated)] border-[var(--border-subtle)]"
          >
            {SORT_OPTIONS.map(option => <option key={option} value={option}>{sortLabels[option]}</option>)}
          </select>
        </label>

        {disabled.length > 0 && (
          <section className="rounded-md p-3 space-y-1 bg-[var(--bg-selected)]">
            <div className="flex items-center justify-between">
              <strong>Local rules excluded from preview ({disabled.length})</strong>
              <button type="button" className="tool-button" onClick={() => undo()}>Restore all</button>
            </div>
            <p>Applying saves these removals and updates the draft order. To undo the rule changes, reopen Sort before reloading or editing other rules.</p>
            <ul className="max-h-32 overflow-y-auto">
              {disabled.map(rule => (
                <li key={localSortRuleKey(rule)} className="flex items-center gap-2 justify-between">
                  <span className="font-mono break-all">{ruleDescription(rule)}</span>
                  <button type="button" className="tool-button" onClick={() => undo(rule)}
                    aria-label={`Undo removal of ${ruleDescription(rule)}`}>
                    <Undo2 size={13} /> Undo
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {saveError && <p role="alert" className="text-[var(--danger)]">{saveError}</p>}
        {loading && <p role="status" className="p-6 text-center">Calculating load order…</p>}
        {error && (
          <div role="alert" className="flex items-center gap-2 text-[var(--danger)]">
            {error}
            <button type="button" className="tool-button outlined" onClick={reload}>Retry</button>
          </div>
        )}

        <SortCycles preview={preview} onDisable={disable} onOpenGraph={disabled.length ? undefined : onOpenGraph} />

        {!!preview?.lockConflicts?.length && (
          <section className="rounded-md border p-2.5 space-y-1.5 bg-[var(--warning-bg)] border-[var(--warning)]">
            <h3 className="font-semibold flex items-center gap-1.5 text-[var(--warning)]">
              <Pin size={14} /> Pinned position conflicts ({preview.lockConflicts.length})
            </h3>
            <div className="max-h-36 overflow-y-auto space-y-1">
              {preview.lockConflicts.map((conflict, idx) => (
                <p key={idx} className="text-[11px]">
                  <strong>{conflict.lockedModName} (#{conflict.lockedIndex + 1}) · {conflict.relatedModName}</strong>
                  {' — '}{conflict.reason}
                </p>
              ))}
            </div>
          </section>
        )}

        {!!preview?.remainingLoadOrderIssues?.length && (
          <section className="rounded-md p-2.5 space-y-1 bg-[var(--warning-bg)]">
            <h3 className="font-semibold flex items-center gap-1.5 text-[var(--warning)]">
              <AlertTriangle size={14} /> Remaining load-order warnings ({preview.remainingLoadOrderIssues.length})
            </h3>
            <div className="max-h-32 overflow-y-auto space-y-1">
              {preview.remainingLoadOrderIssues.map(issue => (
                <p key={issue.id} className="text-[11px]"><strong>{issue.modName}</strong> — {issue.message}</p>
              ))}
            </div>
          </section>
        )}

        {clean && !preview.moved.length && (
          <p className="text-[var(--success)]">The current order satisfies the previewed rules. No moves required.</p>
        )}
        <SortExplanations preview={preview} catalogById={catalogById} initialFocusId={initialFocusId} onDisable={disable} />
      </fieldset>
    </ModalShell>
  );
};
