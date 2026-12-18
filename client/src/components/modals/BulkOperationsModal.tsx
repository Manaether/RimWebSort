import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Loader2,
  Lock,
  Palette,
  Tag,
  X,
  XCircle,
} from 'lucide-react';
import type { TextureAction, TextureOverview, TextureProgress } from '#shared';
import { api } from '../../api';
import { formatBytes } from '../../utils/format';
import type { ModRecord, ModUserMeta } from '../../types';
import {
  BULK_COLOR_SWATCHES,
  buildBulkColorPatches,
  buildBulkTagPatches,
  planBulkTargets,
  runBulkQueue,
  type BulkSkippedTarget,
} from '../../utils/bulkOperations';
import { ModalShell } from './ModalShell';

type BulkTab = 'tags' | 'colors' | 'freeze' | 'textures';
type QueueStatus = 'pending' | 'running' | 'done' | 'skipped' | 'error';

interface QueueItemState {
  status: QueueStatus;
  detail?: string;
}

interface BulkOperationsModalProps {
  selectedIds: string[];
  catalogById: Record<string, ModRecord>;
  modMeta: Record<string, ModUserMeta>;
  allTags: string[];
  onBatchUpdateModMeta: (patches: Record<string, ModUserMeta>) => void;
  onRefresh: () => Promise<void>;
  onClose: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export const BulkOperationsModal: React.FC<BulkOperationsModalProps> = ({
  selectedIds,
  catalogById,
  modMeta,
  allTags,
  onBatchUpdateModMeta,
  onRefresh,
  onClose,
  onToast,
}) => {
  const [tab, setTab] = useState<BulkTab>('tags');

  // Tags state
  const [tagMode, setTagMode] = useState<'add' | 'remove'>('add');
  const [tagInput, setTagInput] = useState('');

  // Colors state
  const [selectedColor, setSelectedColor] = useState<string>(BULK_COLOR_SWATCHES[0].hex);

  // Freeze queue state
  const [freezePhase, setFreezePhase] = useState<'idle' | 'running' | 'finished'>('idle');
  const [freezeStates, setFreezeStates] = useState<Record<string, QueueItemState>>({});
  const freezeCancelRef = useRef(false);

  // Textures state
  const [textureOverview, setTextureOverview] = useState<TextureOverview | null>(null);
  const [textureJob, setTextureJob] = useState<TextureProgress | null>(null);
  const [textureError, setTextureError] = useState('');
  const [textureStarting, setTextureStarting] = useState(false);
  const [textureRevision, setTextureRevision] = useState(0);

  const tagPlan = useMemo(
    () =>
      planBulkTargets(
        tagMode === 'add' ? 'add_tag' : 'remove_tag',
        selectedIds,
        catalogById,
        modMeta
      ),
    [tagMode, selectedIds, catalogById, modMeta]
  );

  const tagPatchPreview = useMemo(
    () => buildBulkTagPatches(tagPlan.eligible, modMeta, tagMode, tagInput),
    [tagPlan.eligible, modMeta, tagMode, tagInput]
  );

  const colorPlan = useMemo(
    () => planBulkTargets('set_color', selectedIds, catalogById, modMeta),
    [selectedIds, catalogById, modMeta]
  );

  const setColorPreview = useMemo(
    () => buildBulkColorPatches(colorPlan.eligible, modMeta, selectedColor),
    [colorPlan.eligible, modMeta, selectedColor]
  );

  const clearColorPreview = useMemo(
    () => buildBulkColorPatches(colorPlan.eligible, modMeta, undefined),
    [colorPlan.eligible, modMeta]
  );

  const freezePlan = useMemo(
    () => planBulkTargets('freeze', selectedIds, catalogById, modMeta),
    [selectedIds, catalogById, modMeta]
  );

  const texturePlan = useMemo(
    () => planBulkTargets('texture_optimize', selectedIds, catalogById, modMeta),
    [selectedIds, catalogById, modMeta]
  );

  const removableTagSuggestions = useMemo(() => {
    const present = new Set<string>();
    for (const mod of tagPlan.eligible) {
      for (const t of modMeta[mod.packageIdLower]?.tags || []) present.add(t);
    }
    return [...present].sort((a, b) => a.localeCompare(b));
  }, [tagPlan.eligible, modMeta]);

  useEffect(() => {
    if (tab !== 'textures') return;
    const controller = new AbortController();
    const { signal } = controller;
    const keys = texturePlan.eligible.map((m) => m.modKey);

    async function scan() {
      const current = await api.textureProgress();
      if (signal.aborted) return;
      setTextureJob(current);
      if (current?.running || keys.length === 0) return;
      const result = await api.scanTextures(keys, signal);
      if (!signal.aborted) setTextureOverview(result);
    }

    setTextureOverview(null);
    setTextureError('');
    void scan().catch((err) => {
      if (!signal.aborted) setTextureError((err as Error).message);
    });

    return () => controller.abort();
  }, [tab, texturePlan.eligible, textureRevision]);

  useEffect(() => {
    if (!textureJob?.running) return;
    let stopped = false;
    let timer: number;

    async function poll() {
      try {
        const current = await api.textureProgress();
        if (stopped) return;
        setTextureJob(current);
        setTextureError('');
        if (!current?.running) {
          setTextureOverview(null);
          if (current?.changed) await onRefresh();
          setTextureRevision((v) => v + 1);
          return;
        }
      } catch (err) {
        if (!stopped) setTextureError((err as Error).message);
      }
      if (!stopped) timer = window.setTimeout(poll, 600);
    }

    timer = window.setTimeout(poll, 400);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [textureJob?.running, onRefresh]);

  const textureScanByKey = useMemo(() => {
    const map = new Map<string, TextureOverview['mods'][number]>();
    for (const row of textureOverview?.mods ?? []) {
      map.set(row.modKey, row);
    }
    return map;
  }, [textureOverview]);

  const textureTotals = useMemo(() => {
    let pending = 0;
    let managed = 0;
    const optimizeKeys: string[] = [];
    const restoreKeys: string[] = [];
    for (const mod of texturePlan.eligible) {
      const row = textureScanByKey.get(mod.modKey);
      if (!row || row.error) continue;
      pending += row.pending;
      managed += row.managed;
      if (row.pending > 0) optimizeKeys.push(mod.modKey);
      if (row.managed > 0) restoreKeys.push(mod.modKey);
    }
    return { pending, managed, optimizeKeys, restoreKeys };
  }, [texturePlan.eligible, textureScanByKey]);

  const freezeRunning = freezePhase === 'running';
  const texturesBusy = textureStarting || Boolean(textureJob?.running);
  const modalBusy = freezeRunning || textureStarting;

  const freezeCounts = useMemo(() => {
    let done = 0;
    let skipped = 0;
    let error = 0;
    for (const mod of freezePlan.eligible) {
      const st = freezeStates[mod.modKey]?.status ?? 'pending';
      if (st === 'done') done++;
      else if (st === 'skipped') skipped++;
      else if (st === 'error') error++;
    }
    const processed = done + skipped + error;
    return { done, skipped, error, processed };
  }, [freezePlan.eligible, freezeStates]);

  const handleApplyTags = () => {
    const count = tagPatchPreview.changedIds.length;
    if (count === 0) return;
    onBatchUpdateModMeta(tagPatchPreview.patches);
    const clean = tagInput.trim().replace(/^#+/, '');
    onToast(
      'success',
      tagMode === 'add'
        ? `Added #${clean} to ${count} mod(s)`
        : `Removed #${clean} from ${count} mod(s)`
    );
  };

  const handleApplyColor = (color?: string) => {
    const preview = color ? setColorPreview : clearColorPreview;
    if (preview.changedIds.length === 0) return;
    onBatchUpdateModMeta(preview.patches);
    onToast(
      'success',
      color
        ? `Set color on ${preview.changedIds.length} mod(s)`
        : `Cleared color on ${preview.changedIds.length} mod(s)`
    );
  };

  const handleStartFreeze = async () => {
    const targets = freezePlan.eligible;
    if (!targets.length) return;

    freezeCancelRef.current = false;
    setFreezePhase('running');
    const initial: Record<string, QueueItemState> = {};
    for (const mod of targets) initial[mod.modKey] = { status: 'pending' };
    setFreezeStates(initial);

    const batchId = targets.length > 1 ? crypto.randomUUID() : undefined;
    const res = await runBulkQueue(
      targets,
      async (mod) => {
        const result = await api.freezeMod(mod.modKey, batchId);
        return `Cloned to ${result.destPath}`;
      },
      {
        isCancelled: () => freezeCancelRef.current,
        onItemUpdate: (idx, status, detail) => {
          const mod = targets[idx];
          setFreezeStates((prev) => ({
            ...prev,
            [mod.modKey]: { status, detail },
          }));
        },
      }
    );

    if (res.succeeded > 0) {
      await onRefresh();
    }
    setFreezePhase('finished');
    onToast(
      res.failed > 0 ? 'info' : 'success',
      res.failed > 0
        ? `Froze ${res.succeeded} mod(s), ${res.failed} failed`
        : `Froze ${res.succeeded} Workshop mod(s) to local copies`
    );
  };

  const handleStartTextures = async (action: TextureAction) => {
    const keys =
      action === 'optimize' ? textureTotals.optimizeKeys : textureTotals.restoreKeys;
    if (!keys.length) return;
    if (
      action === 'restore' &&
      !window.confirm(
        'Remove unchanged DDS files created by RimWebSort for the selected mods?'
      )
    ) {
      return;
    }
    setTextureStarting(true);
    setTextureError('');
    try {
      setTextureJob(await api.processTextures(action, keys));
    } catch (err) {
      setTextureError((err as Error).message);
    } finally {
      setTextureStarting(false);
    }
  };

  const freezeProgressPct =
    freezePlan.eligible.length > 0
      ? Math.round((freezeCounts.processed / freezePlan.eligible.length) * 100)
      : 0;

  return (
    <ModalShell
      title={`Bulk Operations (${selectedIds.length} selected)`}
      subtitle="Apply tags, colors, local freeze copies, or texture optimization across your selection."
      maxWidth="max-w-2xl"
      onClose={() => {
        if (!modalBusy) onClose();
      }}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 w-full">
          {tab === 'tags' && (
            <button
              type="button"
              disabled={tagPatchPreview.changedIds.length === 0}
              onClick={handleApplyTags}
              className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              {tagMode === 'add'
                ? `Add Tag (${tagPatchPreview.changedIds.length})`
                : `Remove Tag (${tagPatchPreview.changedIds.length})`}
            </button>
          )}

          {tab === 'colors' && (
            <>
              <button
                type="button"
                disabled={clearColorPreview.changedIds.length === 0}
                onClick={() => handleApplyColor(undefined)}
                className="px-3 py-1.5 rounded-md text-xs font-medium border cursor-pointer disabled:opacity-40 disabled:cursor-default"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                Clear Color ({clearColorPreview.changedIds.length})
              </button>
              <button
                type="button"
                disabled={setColorPreview.changedIds.length === 0}
                onClick={() => handleApplyColor(selectedColor)}
                className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              >
                Apply Color ({setColorPreview.changedIds.length})
              </button>
            </>
          )}

          {tab === 'freeze' && (
            <>
              {freezeRunning ? (
                <button
                  type="button"
                  onClick={() => {
                    freezeCancelRef.current = true;
                  }}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                >
                  Stop Remaining
                </button>
              ) : (
                <button
                  type="button"
                  disabled={freezePlan.eligible.length === 0}
                  onClick={() => void handleStartFreeze()}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                >
                  Freeze {freezePlan.eligible.length} Workshop Mod(s)
                </button>
              )}
            </>
          )}

          {tab === 'textures' && (
            <>
              {textureJob?.running ? (
                <button
                  type="button"
                  disabled={textureJob.cancelled}
                  onClick={() =>
                    void api
                      .cancelTextures()
                      .then((current) => {
                        if (current?.running) setTextureJob(current);
                      })
                      .catch((err) => setTextureError((err as Error).message))
                  }
                  className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40"
                  style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                >
                  {textureJob.cancelled ? 'Stopping after this batch...' : 'Stop Remaining'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={texturesBusy || textureTotals.managed === 0}
                    onClick={() => void handleStartTextures('restore')}
                    className="px-3 py-1.5 rounded-md text-xs font-medium border cursor-pointer disabled:opacity-40 disabled:cursor-default"
                    style={{ borderColor: 'var(--border-strong)' }}
                  >
                    Remove generated DDS ({textureTotals.managed})
                  </button>
                  <button
                    type="button"
                    disabled={
                      texturesBusy || !textureOverview?.installed || textureTotals.pending === 0
                    }
                    onClick={() => void handleStartTextures('optimize')}
                    className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                  >
                    Optimize PNG → DDS ({textureTotals.pending.toLocaleString()})
                  </button>
                </>
              )}
            </>
          )}

          <button
            type="button"
            disabled={modalBusy}
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer disabled:opacity-40"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Close
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        <div
          className="inline-flex rounded-md border p-0.5 gap-0.5 flex-wrap"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          {(
            [
              ['tags', 'Tags', <Tag key="t" className="w-3.5 h-3.5" />],
              ['colors', 'Colors', <Palette key="c" className="w-3.5 h-3.5" />],
              ['freeze', 'Freeze', <Lock key="f" className="w-3.5 h-3.5" />],
              ['textures', 'Textures', <ImageIcon key="x" className="w-3.5 h-3.5" />],
            ] as Array<[BulkTab, string, React.ReactNode]>
          ).map(([key, label, icon]) => (
            <button
              key={key}
              type="button"
              disabled={freezeRunning}
              onClick={() => setTab(key)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-medium cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: tab === key ? 'var(--bg-selected)' : 'transparent',
                color: tab === key ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>

        {tab === 'tags' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded border p-0.5 gap-0.5"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <button
                  type="button"
                  onClick={() => setTagMode('add')}
                  className="px-2 py-1 rounded text-[11px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: tagMode === 'add' ? 'var(--bg-selected)' : 'transparent',
                    color: tagMode === 'add' ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  Add Tag
                </button>
                <button
                  type="button"
                  onClick={() => setTagMode('remove')}
                  className="px-2 py-1 rounded text-[11px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: tagMode === 'remove' ? 'var(--bg-selected)' : 'transparent',
                    color: tagMode === 'remove' ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  Remove Tag
                </button>
              </div>
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                placeholder={tagMode === 'add' ? 'Enter tag to add...' : 'Enter tag to remove...'}
                className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded border outline-none"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {(tagMode === 'add' ? allTags : removableTagSuggestions).length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Quick pick
                </div>
                <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                  {(tagMode === 'add' ? allTags : removableTagSuggestions).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setTagInput(tag)}
                      className="px-2 py-0.5 rounded border text-[11px] cursor-pointer hover:brightness-110"
                      style={{
                        backgroundColor:
                          tagInput.trim().replace(/^#+/, '') === tag
                            ? 'var(--bg-selected)'
                            : 'var(--bg-elevated)',
                        borderColor:
                          tagInput.trim().replace(/^#+/, '') === tag
                            ? 'var(--accent)'
                            : 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <TargetSummary
              eligible={tagPlan.eligible}
              skipped={tagPlan.skipped}
              note={
                tagInput.trim().replace(/^#+/, '')
                  ? `${tagPatchPreview.changedIds.length} mod(s) will update · ${tagPatchPreview.skippedIds.length} unchanged`
                  : 'Enter or select a tag to preview changes.'
              }
            />
          </div>
        )}

        {tab === 'colors' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Select badge color
              </div>
              <div className="flex flex-wrap gap-2">
                {BULK_COLOR_SWATCHES.map((swatch) => {
                  const active = selectedColor === swatch.hex;
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => setSelectedColor(swatch.hex)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--bg-selected)' : 'var(--bg-elevated)',
                        borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: swatch.hex }}
                      />
                      <span>{swatch.label}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={clearColorPreview.changedIds.length === 0}
                  onClick={() => handleApplyColor(undefined)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border cursor-pointer disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <X className="w-3 h-3" />
                  Clear ({clearColorPreview.changedIds.length})
                </button>
              </div>
            </div>

            <TargetSummary
              eligible={colorPlan.eligible}
              skipped={colorPlan.skipped}
              note={`${setColorPreview.changedIds.length} mod(s) will receive ${selectedColor} · ${clearColorPreview.changedIds.length} currently have a color`}
            />
          </div>
        )}

        {tab === 'freeze' && (
          <div className="space-y-3">
            <p style={{ color: 'var(--text-secondary)' }}>
              Freezing creates local copies and archives previous managed versions. Close RimWorld first.
              Estimated additional space{' '}
              <strong>{formatBytes(freezePlan.eligible.reduce((sum, mod) => sum + mod.sizeBytes, 0))}</strong>.
              Large mods may require more space.
            </p>

            {freezePhase !== 'idle' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {freezePhase === 'running' ? 'Freezing Workshop mods...' : 'Finished'} (
                    {freezeCounts.processed} / {freezePlan.eligible.length})
                  </span>
                  <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                    {freezeProgressPct}%
                  </span>
                </div>
                <div
                  className="h-2 rounded-full overflow-hidden"
                  style={{ backgroundColor: 'var(--bg-elevated)' }}
                >
                  <div
                    className="h-full transition-[width] duration-150 ease-out"
                    style={{
                      width: `${freezeProgressPct}%`,
                      backgroundColor:
                        freezeCounts.error > 0 ? 'var(--warning)' : 'var(--accent)',
                    }}
                  />
                </div>
              </div>
            )}

            <TargetSummary
              eligible={freezePlan.eligible}
              skipped={freezePlan.skipped}
              renderStatus={(mod) => {
                const st = freezeStates[mod.modKey];
                if (!st) return null;
                return <QueueStatusBadge state={st} />;
              }}
            />
          </div>
        )}

        {tab === 'textures' && (
          <div className="space-y-3">
            <p style={{ color: 'var(--text-secondary)' }}>
              Close RimWorld before converting textures. PNG originals and pre-existing DDS files
              remain untouched.
            </p>

            {textureError && (
              <div
                role="alert"
                className="rounded border p-2.5"
                style={{ backgroundColor: 'var(--danger-bg)', borderColor: 'transparent', color: 'var(--danger)' }}
              >
                {textureError}
              </div>
            )}

            {textureOverview && !textureOverview.installed && (
              <div
                className="rounded border p-2.5"
                style={{ backgroundColor: 'var(--warning-bg)', borderColor: 'transparent', color: 'var(--warning)' }}
              >
                Install the encoder with <code>npm.cmd run install:todds</code> in the project
                folder, then reopen or rescan.
              </div>
            )}

            {textureJob && (
              <div
                role="status"
                className="rounded border p-3 space-y-2"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex justify-between gap-2">
                  <strong className="truncate">
                    {textureJob.running
                      ? textureJob.current || 'Processing...'
                      : textureJob.cancelled
                        ? 'Stopped'
                        : 'Finished'}
                  </strong>
                  <span className="shrink-0 tabular-nums">
                    {textureJob.completed}/{textureJob.total} mods
                  </span>
                </div>
                <progress
                  className="w-full accent-[var(--accent)]"
                  value={textureJob.completed}
                  max={Math.max(1, textureJob.total)}
                />
                <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {textureJob.changed} DDS files{' '}
                  {textureJob.action === 'restore' ? 'removed' : 'created'} · {textureJob.skipped}{' '}
                  skipped · {textureJob.errors.length} error(s)
                </div>
                {textureJob.errors.map((message, i) => (
                  <div key={i} className="text-[11px] break-all" style={{ color: 'var(--danger)' }}>
                    {message}
                  </div>
                ))}
              </div>
            )}

            {texturePlan.eligible.length > 0 && !textureOverview && !textureError && !textureJob?.running && (
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Scanning selected mod textures...
              </div>
            )}

            <TargetSummary
              eligible={texturePlan.eligible}
              skipped={texturePlan.skipped}
              note={
                textureOverview
                  ? `${textureTotals.pending.toLocaleString()} PNG texture(s) ready to optimize · ${textureTotals.managed.toLocaleString()} generated DDS file(s)`
                  : undefined
              }
              renderStatus={(mod) => {
                const row = textureScanByKey.get(mod.modKey);
                if (!row) return null;
                if (row.error) {
                  return (
                    <span className="text-[11px]" style={{ color: 'var(--danger)' }} title={row.error}>
                      Scan error
                    </span>
                  );
                }
                return (
                  <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {row.pending} PNG · {row.managed} DDS
                  </span>
                );
              }}
            />
          </div>
        )}
      </div>
    </ModalShell>
  );
};

const QueueStatusBadge: React.FC<{ state: QueueItemState }> = ({ state }) => {
  if (state.status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        <Clock className="w-3 h-3" />
        Queued
      </span>
    );
  }
  if (state.status === 'running') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--accent)' }}>
        <Loader2 className="w-3 h-3 animate-spin" />
        Working...
      </span>
    );
  }
  if (state.status === 'done') {
    return (
      <span
        className="inline-flex items-center gap-1 text-[11px]"
        style={{ color: 'var(--success)' }}
        title={state.detail}
      >
        <CheckCircle2 className="w-3 h-3" />
        Done
      </span>
    );
  }
  if (state.status === 'skipped') {
    return (
      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
        Skipped
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 text-[11px]"
      style={{ color: 'var(--danger)' }}
      title={state.detail}
    >
      <XCircle className="w-3 h-3" />
      {state.detail || 'Failed'}
    </span>
  );
};

const TargetSummary: React.FC<{
  eligible: ModRecord[];
  skipped: BulkSkippedTarget[];
  note?: string;
  renderStatus?: (mod: ModRecord) => React.ReactNode;
}> = ({ eligible, skipped, note, renderStatus }) => (
  <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
      <span className="font-semibold">
        Eligible: {eligible.length} · Skipped: {skipped.length}
      </span>
      {note && <span style={{ color: 'var(--text-muted)' }}>{note}</span>}
    </div>

    {eligible.length > 0 && (
      <div
        className="max-h-40 overflow-y-auto rounded border divide-y"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        {eligible.map((mod) => (
          <div
            key={mod.modKey}
            className="px-2.5 py-1.5 flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="min-w-0 flex items-center gap-1.5">
              <span className="truncate font-medium">{mod.name}</span>
              <span className="text-[10px] uppercase shrink-0" style={{ color: 'var(--text-muted)' }}>
                {mod.source}
              </span>
            </div>
            {renderStatus?.(mod)}
          </div>
        ))}
      </div>
    )}

    {skipped.length > 0 && (
      <div
        className="max-h-28 overflow-y-auto rounded border p-2 space-y-1 text-[11px]"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="font-semibold" style={{ color: 'var(--text-muted)' }}>
          Skipped ({skipped.length})
        </div>
        {skipped.map((item) => (
          <div key={item.idLower} className="flex items-center justify-between gap-2">
            <span className="truncate">{item.name}</span>
            <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>
              {item.reason}
            </span>
          </div>
        ))}
      </div>
    )}
  </div>
);
