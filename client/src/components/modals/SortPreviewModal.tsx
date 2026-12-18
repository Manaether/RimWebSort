import { SORT_OPTIONS, type SortOption } from '#shared';
import React, { useEffect, useState } from 'react';
import { ArrowRight, AlertTriangle, Pin } from 'lucide-react';
import { api } from '../../api';
import type { SortPreviewResult } from '../../types';
import { ModalShell } from './ModalShell';

const sortLabels: Record<SortOption, string> = {
  preserveOrder: 'Preserve Current Order',
  alphabetical: 'Alphabetical (A\u2013Z)',
};

interface SortPreviewModalProps {
  activeIds: string[];
  initialTieBreaker: SortOption;
  pinnedIds?: string[];
  onApply: (sortedIds: string[]) => void;
  onClose: () => void;
}

export const SortPreviewModal: React.FC<SortPreviewModalProps> = ({
  activeIds,
  initialTieBreaker,
  pinnedIds,
  onApply,
  onClose,
}) => {
  const [tieBreaker, setTieBreaker] = useState(initialTieBreaker);
  const [preview, setPreview] = useState<SortPreviewResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .sortPreview(activeIds, tieBreaker, pinnedIds)
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeIds, tieBreaker, pinnedIds]);

  const pinnedCount = preview?.pinnedIds?.length ?? pinnedIds?.length ?? 0;

  return (
    <ModalShell
      title="Auto-Sort Load Order Preview"
      subtitle={
        preview
          ? `Evaluated ${preview.ruleCount} constraints · ${preview.moved.length} mod(s) will move${
              pinnedCount > 0 ? ` · ${pinnedCount} pinned` : ''
            }${
              preview.beforeLoadOrderIssues !== undefined &&
              preview.afterLoadOrderIssues !== undefined
                ? ` · Load-order warnings: ${preview.beforeLoadOrderIssues} → ${preview.afterLoadOrderIssues}`
                : ''
            }`
          : 'Computing topological order...'
      }
      onClose={onClose}
      footer={
        <>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Cancel
          </button>
          <button
            disabled={!preview || preview.moved.length === 0}
            onClick={() => {
              if (preview) {
                onApply(preview.sortedIds);
                onClose();
              }
            }}
            className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            Apply Sorted Order
          </button>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span style={{ color: 'var(--text-secondary)' }}>
            Tie-breaker for unconstrained mods:
          </span>
          <select
            value={tieBreaker}
            onChange={(e) => setTieBreaker(e.target.value as SortOption)}
            className="px-2.5 py-1 rounded border"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            {SORT_OPTIONS.map(option => <option key={option} value={option}>{sortLabels[option]}</option>)}
          </select>
        </div>

        {loading && <div className="p-6 text-center">Calculating optimal load order...</div>}
        {error && <div style={{ color: 'var(--danger)' }}>{error}</div>}

        {preview && preview.cycles.length > 0 && (
          <div
            className="rounded-md border p-2.5 space-y-1"
            style={{ backgroundColor: 'var(--warning-bg)', borderColor: 'transparent' }}
          >
            <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--warning)' }}>
              <AlertTriangle className="w-3.5 h-3.5" />
              Circular Dependency Cycles Detected ({preview.cycles.length})
            </div>
            {preview.cycles.map((cycle, idx) => (
              <div key={idx} className="font-mono text-[11px]">
                {cycle.join(' -> ')}
              </div>
            ))}
          </div>
        )}

        {preview &&
          preview.lockConflicts &&
          preview.lockConflicts.length > 0 && (
            <div
              className="rounded-md border p-2.5 space-y-1.5"
              style={{
                backgroundColor: 'var(--warning-bg)',
                borderColor: 'var(--warning)',
              }}
            >
              <div
                className="font-semibold flex items-center gap-1.5"
                style={{ color: 'var(--warning)' }}
              >
                <Pin className="w-3.5 h-3.5" />
                Pinned Position Conflicts ({preview.lockConflicts.length})
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1">
                {preview.lockConflicts.map((conflict, idx) => (
                  <div
                    key={`${conflict.lockedModId}-${conflict.relatedModId}-${conflict.direction}-${idx}`}
                    className="text-[11px]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <span className="font-semibold">
                      {conflict.lockedModName} (#{conflict.lockedIndex + 1})
                    </span>{' '}
                    vs{' '}
                    <span className="font-semibold">
                      {conflict.relatedModName}
                    </span>
                    : {conflict.reason}
                  </div>
                ))}
              </div>
            </div>
          )}

        {preview &&
          preview.remainingLoadOrderIssues &&
          preview.remainingLoadOrderIssues.length > 0 && (
            <div
              className="rounded-md border p-2.5 space-y-1"
              style={{ backgroundColor: 'var(--warning-bg)', borderColor: 'transparent' }}
            >
              <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--warning)' }}>
                <AlertTriangle className="w-3.5 h-3.5" />
                Remaining Load-Order Warnings After Sort ({preview.remainingLoadOrderIssues.length})
              </div>
              <div className="max-h-32 overflow-y-auto space-y-1">
                {preview.remainingLoadOrderIssues.map((issue) => (
                  <div key={issue.id} className="text-[11px]" style={{ color: 'var(--text-primary)' }}>
                    <span className="font-semibold">{issue.modName}:</span> {issue.message}
                  </div>
                ))}
              </div>
            </div>
          )}

        {preview &&
          preview.moved.length === 0 &&
          preview.cycles.length === 0 &&
          (preview.lockConflicts?.length ?? 0) === 0 &&
          (preview.remainingLoadOrderIssues?.length ?? 0) === 0 && (
            <div className="p-6 text-center" style={{ color: 'var(--success)' }}>
              Your active load order already satisfies all sorting rules with 0 load-order warnings!
            </div>
          )}

        {preview && preview.moved.length > 0 && (
          <div className="space-y-1 max-h-[50vh] overflow-y-auto">
            {preview.moved.map((m) => (
              <div
                key={m.packageIdLower}
                className="rounded border px-2.5 py-1.5 flex items-center justify-between gap-2"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="min-w-0">
                  <div className="font-medium truncate">{m.name}</div>
                  <div className="text-[11px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
                    {m.packageIdLower}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 tabular-nums shrink-0">
                  <span style={{ color: 'var(--text-muted)' }}>#{m.fromIndex + 1}</span>
                  <ArrowRight className="w-3 h-3" style={{ color: 'var(--accent)' }} />
                  <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                    #{m.toIndex + 1}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
};
