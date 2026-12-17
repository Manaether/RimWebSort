import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Clock, Loader2, Trash2, XCircle } from 'lucide-react';
import { api } from '../../api';
import type { ModRecord } from '../../types';
import { ModalShell } from './ModalShell';

export type BulkItemStatus = 'pending' | 'running' | 'done' | 'skipped' | 'error';

interface BulkItemState {
  status: BulkItemStatus;
  detail?: string;
}

interface BulkDeleteModalProps {
  mode: 'unsubscribe' | 'delete';
  mods: ModRecord[];
  skippedOfficialCount: number;
  activeSet: Set<string>;
  dependentsByMod: Record<string, string[]>;
  catalogById: Record<string, ModRecord>;
  onDisableMods: (ids: string[]) => void;
  onRefresh: () => Promise<void>;
  onClose: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const BulkDeleteModal: React.FC<BulkDeleteModalProps> = ({
  mode,
  mods,
  skippedOfficialCount,
  activeSet,
  dependentsByMod,
  catalogById,
  onDisableMods,
  onRefresh,
  onClose,
  onToast,
}) => {
  const [unsubscribeViaSteam, setUnsubscribeViaSteam] = useState(mode === 'unsubscribe');
  const [deleteLocalFolder, setDeleteLocalFolder] = useState(mode === 'delete');
  const [phase, setPhase] = useState<'idle' | 'running' | 'finished'>('idle');
  const [itemStates, setItemStates] = useState<Record<string, BulkItemState>>(() => {
    const init: Record<string, BulkItemState> = {};
    for (const m of mods) init[m.modKey] = { status: 'pending' };
    return init;
  });
  const cancelRef = useRef(false);

  const workshopCount = useMemo(
    () => mods.filter((m) => m.source === 'workshop').length,
    [mods]
  );
  const localCount = mods.length - workshopCount;
  const totalBytes = useMemo(() => mods.reduce((acc, m) => acc + m.sizeBytes, 0), [mods]);

  const affectedDependents = useMemo(() => {
    const deletingIds = new Set(mods.map((m) => m.packageIdLower));
    const depSet = new Set<string>();
    for (const m of mods) {
      for (const dep of dependentsByMod[m.packageIdLower] || []) {
        if (activeSet.has(dep) && !deletingIds.has(dep)) {
          depSet.add(dep);
        }
      }
    }
    return [...depSet];
  }, [mods, dependentsByMod, activeSet]);

  const counts = useMemo(() => {
    let done = 0;
    let error = 0;
    let skipped = 0;
    let running = 0;
    for (const s of Object.values(itemStates)) {
      if (s.status === 'done') done++;
      else if (s.status === 'error') error++;
      else if (s.status === 'skipped') skipped++;
      else if (s.status === 'running') running++;
    }
    const processed = done + error + skipped;
    return { done, error, skipped, running, processed };
  }, [itemStates]);

  const handleStart = async () => {
    cancelRef.current = false;
    setPhase('running');

    const succeededActiveIds: string[] = [];
    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < mods.length; i++) {
      const mod = mods[i];
      if (cancelRef.current) {
        setItemStates((prev) => {
          const next = { ...prev };
          for (let j = i; j < mods.length; j++) {
            next[mods[j].modKey] = { status: 'skipped', detail: 'Cancelled' };
          }
          return next;
        });
        break;
      }

      setItemStates((prev) => ({
        ...prev,
        [mod.modKey]: {
          status: 'running',
          detail:
            mod.source === 'workshop' && unsubscribeViaSteam
              ? 'Unsubscribing in Steam...'
              : 'Deleting folder...',
        },
      }));

      try {
        if (mod.source === 'workshop' && unsubscribeViaSteam) {
          await api.steamUgc({
            action: 'unsubscribe',
            workshopIds: [mod.folderName],
            deleteLocalFolder,
            skipRescan: true,
          });
          setItemStates((prev) => ({
            ...prev,
            [mod.modKey]: {
              status: 'done',
              detail: deleteLocalFolder ? 'Unsubscribed & deleted' : 'Unsubscribed in Steam',
            },
          }));
        } else {
          await api.deleteMod({
            source: mod.source as 'local' | 'workshop',
            folderName: mod.folderName,
            openSteamPage: false,
            skipRescan: true,
          });
          setItemStates((prev) => ({
            ...prev,
            [mod.modKey]: { status: 'done', detail: 'Folder deleted' },
          }));
        }

        successCount++;
        if (
          activeSet.has(mod.packageIdLower) &&
          (!mod.duplicatePaths || mod.duplicatePaths.length <= 1) &&
          (mod.source === 'local' || deleteLocalFolder)
        ) {
          succeededActiveIds.push(mod.packageIdLower);
        }
      } catch (err) {
        failCount++;
        setItemStates((prev) => ({
          ...prev,
          [mod.modKey]: { status: 'error', detail: (err as Error).message },
        }));
      }
    }

    if (succeededActiveIds.length > 0) {
      onDisableMods(succeededActiveIds);
    }
    if (successCount > 0) {
      await onRefresh();
    }

    setPhase('finished');
    onToast(
      failCount > 0 ? 'info' : 'success',
      failCount > 0
        ? `Completed: ${successCount} succeeded, ${failCount} failed`
        : `Unsubscribed / deleted ${successCount} mod(s)`
    );
  };

  const progressPct = mods.length > 0 ? Math.round((counts.processed / mods.length) * 100) : 0;

  return (
    <ModalShell
      title={
        mode === 'unsubscribe'
          ? `Bulk Unsubscribe (${mods.length} mod${mods.length === 1 ? '' : 's'})`
          : `Bulk Delete Folders (${mods.length} mod${mods.length === 1 ? '' : 's'})`
      }
      subtitle={`${workshopCount} Workshop · ${localCount} Local · ${formatBytes(totalBytes)} total`}
      maxWidth="max-w-2xl"
      onClose={() => {
        if (phase !== 'running') onClose();
      }}
      footer={
        <>
          {phase === 'idle' && (
            <>
              <button
                onClick={onClose}
                className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                Cancel
              </button>
              <button
                onClick={() => void handleStart()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                style={
                  mode === 'unsubscribe'
                    ? { backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }
                    : { backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }
                }
              >
                {mode === 'delete' && <Trash2 className="w-3.5 h-3.5" />}
                {mode === 'unsubscribe'
                  ? deleteLocalFolder
                    ? `Unsubscribe & Delete (${mods.length})`
                    : `Unsubscribe (${mods.length})`
                  : unsubscribeViaSteam && workshopCount > 0
                    ? `Delete & Unsubscribe (${mods.length})`
                    : `Delete (${mods.length})`}
              </button>
            </>
          )}
          {phase === 'running' && (
            <button
              onClick={() => {
                cancelRef.current = true;
              }}
              className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
            >
              Stop Remaining
            </button>
          )}
          {phase === 'finished' && (
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              Close
            </button>
          )}
        </>
      }
    >
      <div className="space-y-3 text-xs">
        {skippedOfficialCount > 0 && (
          <div
            className="rounded border px-2.5 py-2 text-[11px]"
            style={{ backgroundColor: 'var(--info-bg)', borderColor: 'transparent', color: 'var(--info)' }}
          >
            {skippedOfficialCount} selected official DLC/Core package(s) were automatically excluded.
          </div>
        )}

        {affectedDependents.length > 0 && phase === 'idle' && (
          <div
            className="rounded border px-2.5 py-2 text-[11px]"
            style={{ backgroundColor: 'var(--warning-bg)', borderColor: 'transparent', color: 'var(--warning)' }}
          >
            Warning: {affectedDependents.length} active mod(s) depend on mods in this selection:{' '}
            {affectedDependents
              .slice(0, 4)
              .map((id) => catalogById[id]?.name || id)
              .join(', ')}
            {affectedDependents.length > 4 ? ` (+${affectedDependents.length - 4} more)` : ''}
          </div>
        )}

        {workshopCount > 0 && (
          <div
            className="rounded-md border p-2.5 flex flex-wrap items-center gap-4"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            {mode === 'unsubscribe' ? (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={phase !== 'idle'}
                  checked={deleteLocalFolder}
                  onChange={(e) => setDeleteLocalFolder(e.target.checked)}
                />
                <span>Also delete local Workshop folders immediately</span>
              </label>
            ) : (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={phase !== 'idle'}
                  checked={unsubscribeViaSteam}
                  onChange={(e) => setUnsubscribeViaSteam(e.target.checked)}
                />
                <span>Also unsubscribe Workshop mods in Steam</span>
              </label>
            )}
          </div>
        )}

        {phase !== 'idle' && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] tabular-nums">
              <span style={{ color: 'var(--text-secondary)' }}>
                {phase === 'running' ? 'Processing mods...' : 'Finished'} ({counts.processed} / {mods.length})
              </span>
              <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                {progressPct}%
              </span>
            </div>
            <div
              className="h-2 rounded-full overflow-hidden"
              style={{ backgroundColor: 'var(--bg-elevated)' }}
            >
              <div
                className="h-full transition-[width] duration-150 ease-out"
                style={{
                  width: `${progressPct}%`,
                  backgroundColor: counts.error > 0 ? 'var(--warning)' : 'var(--accent)',
                }}
              />
            </div>
          </div>
        )}

        <div
          className="max-h-[46vh] overflow-y-auto rounded-md border divide-y"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          {mods.map((mod) => {
            const st = itemStates[mod.modKey] || { status: 'pending' };
            return (
              <div
                key={mod.modKey}
                className="px-2.5 py-2 flex items-center justify-between gap-2"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="text-[10px] font-semibold px-1 py-0.5 rounded shrink-0"
                      style={{
                        backgroundColor: mod.source === 'local' ? 'var(--info-bg)' : 'var(--bg-surface)',
                        color: mod.source === 'local' ? 'var(--info)' : 'var(--text-muted)',
                      }}
                    >
                      {mod.source === 'local' ? 'LOC' : 'WS'}
                    </span>
                    <span className="font-medium truncate">{mod.name}</span>
                    <span className="text-[11px] tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                      ({formatBytes(mod.sizeBytes)})
                    </span>
                  </div>
                  {st.status === 'error' && st.detail && (
                    <div className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--danger)' }} title={st.detail}>
                      {st.detail}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0 text-[11px] font-medium">
                  {st.status === 'pending' && (
                    <span className="inline-flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                      <Clock className="w-3.5 h-3.5" />
                      Queued
                    </span>
                  )}
                  {st.status === 'running' && (
                    <span className="inline-flex items-center gap-1" style={{ color: 'var(--accent)' }}>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {st.detail || 'Working...'}
                    </span>
                  )}
                  {st.status === 'done' && (
                    <span className="inline-flex items-center gap-1" style={{ color: 'var(--success)' }}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {st.detail || 'Done'}
                    </span>
                  )}
                  {st.status === 'skipped' && (
                    <span style={{ color: 'var(--text-muted)' }}>Cancelled</span>
                  )}
                  {st.status === 'error' && (
                    <span className="inline-flex items-center gap-1" style={{ color: 'var(--danger)' }}>
                      <XCircle className="w-3.5 h-3.5" />
                      Failed
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </ModalShell>
  );
};
