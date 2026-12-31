import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Copy,
  ChevronRight,
  GitCompare,
  Layers,
  Link2,
  Pencil,
  Trash2,
} from 'lucide-react';
import { api } from '../../api';
import type { XmlListDraft } from '../../services/modListXml';
import type {
  DiagnosticsResult,
  ModListEntry,
  ModRecord,
  ModsConfigData,
} from '../../types';
import {
  applySelectiveMerge,
  compareModLists,
  type ComparableModList,
  type VersionCertainty,
} from '../../utils/listComparison';
import { ModalShell } from './ModalShell';
import { ModListTransfer } from './ModListTransfer';
import { ListWorkshop } from './ListWorkshop';
import { SyncedListsDialog } from './SyncedListsDialog';

const DRAFT_LIST_ID = '__draft__';
const SAVED_CONFIG_ID = '__saved_config__';

export interface ModListsModalProps {
  initialXml?: XmlListDraft;
  modLists: ModListEntry[];
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  savedConfig?: ModsConfigData;
  currentGameVersion?: string;
  diagnostics?: DiagnosticsResult | null;
  onUpdateLists: (lists: ModListEntry[]) => void;
  onRefresh?: () => Promise<void>;
  onLoadList: (activeMods: string[], name: string) => void;
  onSynced: (activeMods: string[], modKeys: string[]) => Promise<void>;
  onClose: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export const ModListsModal: React.FC<ModListsModalProps> = ({
  initialXml,
  modLists,
  activeIds,
  catalogById,
  savedConfig,
  currentGameVersion,
  diagnostics,
  onUpdateLists,
  onRefresh,
  onLoadList,
  onSynced,
  onClose,
  onToast,
}) => {
  const [syncedListsOpen, setSyncedListsOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [subscribing, setSubscribing] = useState(false);
  const pendingWrite = useRef(false);
  const [writing, setWriting] = useState(false);
  const [editName, setEditName] = useState('');
  const [baseCompareId, setBaseCompareId] = useState<string>(DRAFT_LIST_ID);
  const [targetCompareId, setTargetCompareId] = useState<string>('');

  const [selectedAdd, setSelectedAdd] = useState<Set<string>>(() => new Set());
  const [selectedRemove, setSelectedRemove] = useState<Set<string>>(() => new Set());
  const [selectedReplace, setSelectedReplace] = useState<Set<string>>(() => new Set());
  const [adoptTargetOrder, setAdoptTargetOrder] = useState(false);

  const runWrite = async (operation: () => Promise<void>) => {
    if (pendingWrite.current || subscribing) return;
    pendingWrite.current = true;
    setWriting(true);
    try {
      await operation();
    } catch (error) {
      onToast('error', (error as Error).message);
    } finally {
      pendingWrite.current = false;
      setWriting(false);
    }
  };
  const busy = writing || subscribing;
  const requestClose = () => {
    if (!pendingWrite.current && !subscribing) onClose();
  };

  const handleOverwrite = (list: ModListEntry) => runWrite(async () => {
    const updated = await api.updateModList(list.id, { activeMods: activeIds });
    onUpdateLists(modLists.map((l) => (l.id === list.id ? updated : l)));
    onToast('success', `Overwrote "${list.name}" with current ${activeIds.length} active mods`);
  });

  const handleDuplicate = (list: ModListEntry) => runWrite(async () => {
    const created = await api.createModList({
      name: `${list.name} (Copy)`,
      description: list.description,
      tags: list.tags,
      activeMods: list.activeMods,
    });
    onUpdateLists([created, ...modLists]);
  });

  const handleRename = (id: string) => runWrite(async () => {
    if (!editName.trim()) return;
    const updated = await api.updateModList(id, { name: editName.trim() });
    onUpdateLists(modLists.map((l) => (l.id === id ? updated : l)));
    setEditingId(null);
  });

  const handleDelete = (id: string) => runWrite(async () => {
    await api.deleteModList(id);
    onUpdateLists(modLists.filter((l) => l.id !== id));
    if (baseCompareId === id) setBaseCompareId(DRAFT_LIST_ID);
    if (targetCompareId === id) setTargetCompareId('');
  });

  const comparableSources = useMemo<ComparableModList[]>(() => {
    const sources: ComparableModList[] = [
      {
        id: DRAFT_LIST_ID,
        name: 'Current Draft',
        kind: 'draft',
        activeMods: activeIds,
        gameVersion: currentGameVersion,
      },
    ];
    if (savedConfig) {
      sources.push({
        id: SAVED_CONFIG_ID,
        name: 'Saved ModsConfig.xml',
        kind: 'saved_config',
        activeMods: savedConfig.activeMods,
        gameVersion: savedConfig.version || undefined,
      });
    }
    for (const list of modLists) {
      sources.push({
        id: list.id,
        name: list.name,
        kind: 'profile',
        activeMods: list.activeMods,
        gameVersion: list.gameVersion || undefined,
        updatedAt: list.updatedAt,
      });
    }
    return sources;
  }, [activeIds, currentGameVersion, modLists, savedConfig]);

  const baseSource = comparableSources.find((s) => s.id === baseCompareId);
  const targetSource = comparableSources.find((s) => s.id === targetCompareId);

  const comparison = useMemo(() => {
    if (!baseSource || !targetSource) return null;
    return compareModLists({
      base: baseSource,
      target: targetSource,
      catalogById,
      diagnostics,
    });
  }, [baseSource, targetSource, catalogById, diagnostics]);

  useEffect(() => {
    setSelectedAdd(new Set());
    setSelectedRemove(new Set());
    setSelectedReplace(new Set());
    setAdoptTargetOrder(false);
  }, [baseCompareId, targetCompareId]);

  const toggleInSet = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const actionableReplacements = useMemo(() => {
    if (!comparison) return [];
    return comparison.replaced.filter(
      (r) => r.kind === 'pair' && r.direction === 'target_replaces_base'
    );
  }, [comparison]);

  const handleApplySelectiveMerge = () => {
    if (!comparison) return;
    const replacePairs = actionableReplacements
      .filter((r) => selectedReplace.has(r.oldId))
      .map((r) => ({ fromId: r.oldId, toId: r.newId }));
    const adoptOrderIds = adoptTargetOrder
      ? comparison.reordered.map((r) => r.id)
      : [];

    const merged = applySelectiveMerge({
      baseIds: comparison.base.activeMods,
      targetIds: comparison.target.activeMods,
      addIds: [...selectedAdd],
      removeIds: [...selectedRemove],
      replacePairs,
      adoptOrderIds,
    });

    const label = `${comparison.base.name} + ${comparison.target.name} (merged)`;
    onLoadList(merged, label);
    onToast(
      'success',
      `Applied selective merge (${merged.length} mods): +${selectedAdd.size} added, -${selectedRemove.size} removed, ${replacePairs.length} replaced${adoptTargetOrder ? ', order adopted' : ''}`
    );
  };

  const hasMergeSelection =
    selectedAdd.size > 0 ||
    selectedRemove.size > 0 ||
    selectedReplace.size > 0 ||
    adoptTargetOrder;

  if (syncedListsOpen) {
    return (
      <SyncedListsDialog activeIds={activeIds} catalogById={catalogById} onSynced={onSynced}
        onBack={() => setSyncedListsOpen(false)} onClose={onClose} />
    );
  }

  return (
    <ModalShell
      title="Mod Lists & Profiles"
      subtitle="Save, compare or export lists. Drop an XML file anywhere to review it."
      maxWidth="max-w-4xl"
      onClose={requestClose}
      footer={
        <button
          onClick={requestClose}
          disabled={busy}
          className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
          style={{ borderColor: 'var(--border-strong)' }}
        >
          Close
        </button>
      }
    >
      <div className="space-y-4 text-xs">
        <button
          type="button"
          disabled={busy}
          aria-label="Synced lists"
          onClick={() => setSyncedListsOpen(true)}
          className="flex w-full items-center gap-3 rounded-lg border p-3 text-left cursor-pointer hover:brightness-110 disabled:opacity-50"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--accent)' }}
        >
          <div className="rounded-md p-2" style={{ backgroundColor: 'var(--info-bg)', color: 'var(--accent)' }}>
            <Link2 size={17} aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Synced lists</span>
            <span className="block" style={{ color: 'var(--text-muted)' }}>Follow a GitHub mod list or export your draft to share.</span>
          </div>
          <ChevronRight className="shrink-0" size={16} style={{ color: 'var(--accent)' }} aria-hidden />
        </button>
        <ModListTransfer
          initialXml={initialXml}
          busy={busy}
          runWrite={runWrite}
          activeIds={activeIds}
          modLists={modLists}
          onUpdateLists={onUpdateLists}
          onToast={onToast}
        />

        <div
          className="rounded-lg border p-3 space-y-3"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold">
              <GitCompare className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span>Compare Any Two Lists</span>
            </div>
            {comparison && (
              <GameVersionBadge certainty={comparison.gameVersionCertainty} base={comparison.base} target={comparison.target} />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 flex-1 min-w-[180px]">
              <span style={{ color: 'var(--text-muted)' }}>Base:</span>
              <select
                aria-label="Compare base list"
                value={baseCompareId}
                onChange={(e) => setBaseCompareId(e.target.value)}
                className="flex-1 min-w-0 px-2 py-1 rounded border"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                {comparableSources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.name} ({src.activeMods.length})
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              disabled={!targetCompareId}
              onClick={() => {
                if (!targetCompareId) return;
                setBaseCompareId(targetCompareId);
                setTargetCompareId(baseCompareId);
              }}
              className="p-1.5 rounded border cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
              title="Swap Base and Target"
              aria-label="Swap Base and Target"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
            </button>

            <label className="flex items-center gap-1.5 flex-1 min-w-[180px]">
              <span style={{ color: 'var(--text-muted)' }}>Target:</span>
              <select
                aria-label="Compare target list"
                value={targetCompareId}
                onChange={(e) => setTargetCompareId(e.target.value)}
                className="flex-1 min-w-0 px-2 py-1 rounded border"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="">Select a list to compare...</option>
                {comparableSources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.name} ({src.activeMods.length})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {comparison && (
            <div
              className="rounded border p-3 space-y-3"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
                <CountPill label="Added" count={comparison.counts.added} tone="success" />
                <CountPill label="Removed" count={comparison.counts.removed} tone="danger" />
                <CountPill label="Reordered" count={comparison.counts.reordered} tone="info" />
                <CountPill label="Updated" count={comparison.counts.updated} tone="warning" />
                <CountPill label="Replaced" count={comparison.counts.replaced} tone="warning" />
                <CountPill
                  label="Unrecorded versions"
                  count={comparison.counts.unrecordedVersionCount}
                  tone="muted"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-56 overflow-y-auto pr-1">
                {comparison.added.length > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between font-semibold" style={{ color: 'var(--success)' }}>
                      <span>Added in Target ({comparison.added.length})</span>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedAdd(
                            selectedAdd.size === comparison.added.length
                              ? new Set()
                              : new Set(comparison.added.map((i) => i.id))
                          )
                        }
                        className="text-[10px] underline cursor-pointer"
                      >
                        {selectedAdd.size === comparison.added.length ? 'None' : 'All'}
                      </button>
                    </div>
                    {comparison.added.map((item) => (
                      <label key={item.id} className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedAdd.has(item.id)}
                          onChange={() => toggleInSet(setSelectedAdd, item.id)}
                        />
                        <span className="truncate flex-1">+ {item.name}</span>
                        <CertaintyTag certainty={item.versionCertainty} />
                      </label>
                    ))}
                  </div>
                )}

                {comparison.removed.length > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between font-semibold" style={{ color: 'var(--danger)' }}>
                      <span>Removed from Target ({comparison.removed.length})</span>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedRemove(
                            selectedRemove.size === comparison.removed.length
                              ? new Set()
                              : new Set(comparison.removed.map((i) => i.id))
                          )
                        }
                        className="text-[10px] underline cursor-pointer"
                      >
                        {selectedRemove.size === comparison.removed.length ? 'None' : 'All'}
                      </button>
                    </div>
                    {comparison.removed.map((item) => (
                      <label key={item.id} className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedRemove.has(item.id)}
                          onChange={() => toggleInSet(setSelectedRemove, item.id)}
                        />
                        <span className="truncate flex-1">- {item.name}</span>
                        <CertaintyTag certainty={item.versionCertainty} />
                      </label>
                    ))}
                  </div>
                )}

                {comparison.reordered.length > 0 && (
                  <div className="space-y-1">
                    <div className="font-semibold" style={{ color: 'var(--info)' }}>
                      Reordered ({comparison.reordered.length})
                    </div>
                    {comparison.reordered.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate">{item.name}</span>
                        <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          #{item.baseIndex + 1} → #{item.targetIndex + 1}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {comparison.updated.length > 0 && (
                  <div className="space-y-1">
                    <div className="font-semibold" style={{ color: 'var(--warning)' }}>
                      Updated ({comparison.updated.length})
                    </div>
                    {comparison.updated.map((item) => (
                      <div key={item.id} className="text-[11px]">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-medium">{item.name}</span>
                          <CertaintyTag certainty={item.versionCertainty} />
                        </div>
                        <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {item.updateReason}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {comparison.replaced.length > 0 && (
                  <div className="space-y-1 md:col-span-2">
                    <div className="font-semibold" style={{ color: 'var(--warning)' }}>
                      Replacements ({comparison.replaced.length})
                    </div>
                    {comparison.replaced.map((item) => {
                      const canSwap =
                        item.kind === 'pair' && item.direction === 'target_replaces_base';
                      return (
                        <div
                          key={`${item.kind}:${item.oldId}:${item.newId}`}
                          className="flex items-center gap-2 text-[11px]"
                        >
                          {canSwap && (
                            <input
                              type="checkbox"
                              checked={selectedReplace.has(item.oldId)}
                              onChange={() => toggleInSet(setSelectedReplace, item.oldId)}
                            />
                          )}
                          <span className="truncate">
                            {item.oldName} → <strong>{item.newName}</strong>
                            <span style={{ color: 'var(--text-muted)' }}>
                              {' '}
                              ({item.kind === 'pair' ? item.direction.replaceAll('_', ' ') : 'upgrade available'})
                            </span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div
                className="pt-2 border-t flex flex-wrap items-center justify-between gap-2"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={comparison.reordered.length === 0}
                    checked={adoptTargetOrder}
                    onChange={(e) => setAdoptTargetOrder(e.target.checked)}
                  />
                  <span>
                    Adopt target relative order for {comparison.reordered.length} reordered mod(s)
                  </span>
                </label>

                <button
                  type="button"
                  disabled={!hasMergeSelection}
                  onClick={handleApplySelectiveMerge}
                  className="px-3 py-1.5 rounded font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                >
                  Apply Selective Merge
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-2">
          {modLists.length === 0 ? (
            <div className="p-6 text-center" style={{ color: 'var(--text-muted)' }}>
              No saved mod lists yet. Save your current list above or click &ldquo;Import RimSort Lists&rdquo;.
            </div>
          ) : (
            modLists.map((list) => {
              const missingInList = new Set(list.activeMods.filter(id => !Object.hasOwn(catalogById, id.toLowerCase()))).size;
              const isRowDiffActive =
                baseCompareId === DRAFT_LIST_ID && targetCompareId === list.id;
              return (
                <div
                  key={list.id}
                  className="rounded-lg border p-3 space-y-2"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {editingId === list.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            disabled={busy}
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && void handleRename(list.id)}
                            className="px-2 py-1 rounded border text-xs"
                            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
                          />
                          <button
                            disabled={busy}
                            onClick={() => void handleRename(list.id)}
                            className="px-2 py-1 rounded font-semibold cursor-pointer"
                            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm">{list.name}</span>
                          {list.source && list.source !== 'local' && (
                            <span
                              className="text-[10px] px-1.5 py-0.5 rounded uppercase"
                              style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info)' }}
                            >
                              {list.source}
                            </span>
                          )}
                          <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            {list.activeMods.length} mods
                            {missingInList > 0 ? ` · ${missingInList} missing` : ''}
                          </span>
                        </div>
                      )}
                      {list.description && (
                        <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {list.description}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        disabled={busy}
                        onClick={() => {
                          if (pendingWrite.current) return;
                          onLoadList(list.activeMods, list.name);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                      >
                        <Layers className="w-3 h-3" />
                        Load
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => void handleOverwrite(list)}
                        className="px-2 py-1 rounded border cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)' }}
                        title="Overwrite this list with current active mods"
                      >
                        Overwrite
                      </button>
                      <button
                        onClick={() => {
                          if (isRowDiffActive) {
                            setTargetCompareId('');
                          } else {
                            setBaseCompareId(DRAFT_LIST_ID);
                            setTargetCompareId(list.id);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border cursor-pointer"
                        style={{
                          borderColor: isRowDiffActive ? 'var(--accent)' : 'var(--border-subtle)',
                          color: isRowDiffActive ? 'var(--accent)' : 'var(--text-secondary)',
                        }}
                      >
                        <GitCompare className="w-3 h-3" />
                        Diff
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => void handleDuplicate(list)}
                        className="p-1.5 rounded border cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)' }}
                        title="Duplicate"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => {
                          setEditingId(list.id);
                          setEditName(list.name);
                        }}
                        className="p-1.5 rounded border cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)' }}
                        title="Rename"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => void handleDelete(list.id)}
                        className="p-1.5 rounded border cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--danger)' }}
                        title="Delete"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  {missingInList > 0 && (
                    <ListWorkshop key={list.updatedAt} list={list} catalog={catalogById}
                      busy={busy} setBusy={setSubscribing} onRefresh={onRefresh} />
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </ModalShell>
  );
};

const GameVersionBadge: React.FC<{
  certainty: VersionCertainty;
  base: ComparableModList;
  target: ComparableModList;
}> = ({ certainty, base, target }) => {
  const style =
    certainty === 'confirmed_match'
      ? { backgroundColor: 'var(--success-bg)', color: 'var(--success)' }
      : certainty === 'version_changed'
        ? { backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }
        : { backgroundColor: 'var(--bg-surface)', color: 'var(--text-muted)' };
  const text =
    certainty === 'confirmed_match'
      ? `Confirmed match (${base.gameVersion})`
      : certainty === 'version_changed'
        ? `Version mismatch (${base.gameVersion} vs ${target.gameVersion})`
        : 'Unrecorded version';
  return (
    <span className="px-2 py-0.5 rounded text-[11px] font-medium" style={style}>
      {text}
    </span>
  );
};

const CountPill: React.FC<{
  label: string;
  count: number;
  tone: 'success' | 'danger' | 'info' | 'warning' | 'muted';
}> = ({ label, count, tone }) => {
  const style =
    tone === 'muted'
      ? { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }
      : { backgroundColor: `var(--${tone}-bg)`, color: `var(--${tone})` };
  return (
    <span className="px-2 py-0.5 rounded font-medium" style={style}>
      {label}: {count}
    </span>
  );
};

const CertaintyTag: React.FC<{ certainty: VersionCertainty }> = ({ certainty }) => {
  if (certainty === 'confirmed_match') {
    return (
      <span className="text-[10px] shrink-0" style={{ color: 'var(--success)' }}>
        confirmed
      </span>
    );
  }
  if (certainty === 'version_changed') {
    return (
      <span className="text-[10px] shrink-0" style={{ color: 'var(--warning)' }}>
        version changed
      </span>
    );
  }
  return (
    <span className="text-[10px] shrink-0" style={{ color: 'var(--text-muted)' }}>
      unrecorded
    </span>
  );
};
