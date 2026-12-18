import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  Check,
  CheckSquare,
  Download,
  Upload,
  ExternalLink,
  Lock,
  Pencil,
  Play,
  Plus,
  Search,
  Shield,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { OFFICIAL_SET } from '#shared';
import type { ModGroup, ModPack, ModRecord, ModUserMeta } from '../../types';
import { savePackProfile } from '../../services/portablePacks';
import { PortablePackModal } from './PortablePackModal';
import { BULK_COLOR_SWATCHES } from '../../utils/bulkOperations';
import {
  buildEnableModPackIds,
  buildRemoveModPackIds,
  createModPack,
  deleteModPack,
  normalizePackModIds,
  planEnableModPack,
  planRemoveModPack,
  updateModPack,
} from '../../utils/modPacks';
import { ModalShell } from './ModalShell';

interface ModPacksModalProps {
  packs: ModPack[];
  groups: ModGroup[];
  gameVersion: string;
  activeIds: string[];
  selectedIds: string[];
  catalogById: Record<string, ModRecord>;
  modMeta: Record<string, ModUserMeta>;
  onSavePacks: (packs: ModPack[]) => Promise<void>;
  onApplyActiveIds: (ids: string[], toastText: string) => void;
  onClose: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

type ModalView =
  | { kind: 'list' }
  | { kind: 'import' }
  | { kind: 'export'; pack?: ModPack }
  | { kind: 'edit'; editingPackId: string | null }
  | { kind: 'enable'; packId: string }
  | { kind: 'remove'; packId: string };

export const ModPacksModal: React.FC<ModPacksModalProps> = ({
  packs,
  groups,
  gameVersion,
  activeIds,
  selectedIds,
  catalogById,
  modMeta,
  onSavePacks,
  onApplyActiveIds,
  onClose,
  onToast,
}) => {
  const [view, setView] = useState<ModalView>({ kind: 'list' });
  const [saving, setSaving] = useState(false);

  // Create / Edit state
  const [draftName, setDraftName] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftColor, setDraftColor] = useState<string>('');
  const [draftModIds, setDraftModIds] = useState<Set<string>>(() => new Set());
  const [editorSearch, setEditorSearch] = useState('');

  // Enable preview state
  const [acceptedDeps, setAcceptedDeps] = useState<Set<string>>(() => new Set());

  // Remove preview state
  const [selectedRemoveIds, setSelectedRemoveIds] = useState<Set<string>>(() => new Set());
  const [allowSharedOverride, setAllowSharedOverride] = useState(false);

  const activeSet = useMemo(
    () => new Set(activeIds.map((id) => id.toLowerCase())),
    [activeIds]
  );

  const allCatalogMods = useMemo(
    () =>
      Object.values(catalogById).sort((a, b) => a.name.localeCompare(b.name)),
    [catalogById]
  );

  const filteredEditorMods = useMemo(() => {
    const q = editorSearch.trim().toLowerCase();
    if (!q) return allCatalogMods;
    return allCatalogMods.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.packageIdLower.includes(q) ||
        m.authors.some((a) => a.toLowerCase().includes(q))
    );
  }, [allCatalogMods, editorSearch]);

  const missingDraftIds = useMemo(
    () => [...draftModIds].filter((id) => !catalogById[id]),
    [draftModIds, catalogById]
  );

  const openCreateEditor = () => {
    setDraftName('');
    setDraftDescription('');
    setDraftColor('');
    setDraftModIds(new Set(normalizePackModIds(selectedIds)));
    setEditorSearch('');
    setView({ kind: 'edit', editingPackId: null });
  };

  const openEditEditor = (pack: ModPack) => {
    setDraftName(pack.name);
    setDraftDescription(pack.description);
    setDraftColor(pack.color || '');
    setDraftModIds(new Set(normalizePackModIds(pack.modIds)));
    setEditorSearch('');
    setView({ kind: 'edit', editingPackId: pack.id });
  };

  const handleSaveEditor = async () => {
    const cleanName = draftName.trim();
    if (!cleanName) {
      onToast('error', 'Pack name cannot be empty');
      return;
    }
    setSaving(true);
    try {
      const nextPacks =
        view.kind === 'edit' && view.editingPackId
          ? updateModPack(packs, view.editingPackId, {
              name: cleanName,
              description: draftDescription,
              modIds: [...draftModIds],
              color: draftColor || undefined,
            })
          : createModPack(packs, {
              name: cleanName,
              description: draftDescription,
              modIds: [...draftModIds],
              color: draftColor || undefined,
            });
      await onSavePacks(nextPacks);
      onToast(
        'success',
        view.kind === 'edit' && view.editingPackId
          ? `Updated mod pack "${cleanName}"`
          : `Created mod pack "${cleanName}"`
      );
      setView({ kind: 'list' });
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePack = async (pack: ModPack) => {
    setSaving(true);
    try {
      await onSavePacks(deleteModPack(packs, pack.id));
      onToast('success', `Deleted mod pack "${pack.name}"`);
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const enablePlan = useMemo(() => {
    if (view.kind !== 'enable') return null;
    const pack = packs.find((p) => p.id === view.packId);
    if (!pack) return null;
    return planEnableModPack({ pack, activeIds, catalogById });
  }, [view, packs, activeIds, catalogById]);

  const removePlan = useMemo(() => {
    if (view.kind !== 'remove') return null;
    const pack = packs.find((p) => p.id === view.packId);
    if (!pack) return null;
    return planRemoveModPack({
      pack,
      allPacks: packs,
      activeIds,
      catalogById,
      modMeta,
    });
  }, [view, packs, activeIds, catalogById, modMeta]);

  const openEnablePreview = (pack: ModPack) => {
    const plan = planEnableModPack({ pack, activeIds, catalogById });
    setAcceptedDeps(
      new Set(plan.inactiveDependencies.map((d) => d.packageIdLower))
    );
    setView({ kind: 'enable', packId: pack.id });
  };

  const openRemovePreview = (pack: ModPack) => {
    const plan = planRemoveModPack({
      pack,
      allPacks: packs,
      activeIds,
      catalogById,
      modMeta,
    });
    setSelectedRemoveIds(new Set(plan.safeToRemoveIds));
    setAllowSharedOverride(false);
    setView({ kind: 'remove', packId: pack.id });
  };

  const toggleSetMember = (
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

  const handleConfirmEnable = () => {
    if (!enablePlan) return;
    const nextIds = buildEnableModPackIds(
      activeIds,
      enablePlan.toEnableIds,
      [...acceptedDeps]
    );
    const addedCount = nextIds.length - activeIds.length;
    onApplyActiveIds(
      nextIds,
      `Enabled "${enablePlan.pack.name}" (+${addedCount} mod(s))`
    );
    setView({ kind: 'list' });
  };

  const handleConfirmRemove = () => {
    if (!removePlan) return;
    const nextIds = buildRemoveModPackIds(activeIds, [...selectedRemoveIds]);
    const removedCount = activeIds.length - nextIds.length;
    onApplyActiveIds(
      nextIds,
      `Removed "${removePlan.pack.name}" (-${removedCount} mod(s))`
    );
    setView({ kind: 'list' });
  };

  if (view.kind === 'import' || view.kind === 'export') {
    return (
      <PortablePackModal
        mode={view.kind}
        pack={view.kind === 'export' ? view.pack : undefined}
        activeIds={activeIds}
        catalogById={catalogById}
        gameVersion={gameVersion}
        onSavePack={pack => onSavePacks(createModPack(packs, {
          name: pack.name, description: pack.description, modIds: pack.mods.map(mod => mod.packageId),
        }))}
        onSaveProfile={(pack, files) => savePackProfile(pack, files, groups)}
        onToast={onToast}
        onClose={() => setView({ kind: 'list' })}
      />
    );
  }

  return (
    <ModalShell
      title="Reusable Mod Packs"
      subtitle="Save named mod subsets (e.g. Medieval or Vanilla Expanded) and preview enabling or removing them safely."
      maxWidth="max-w-4xl"
      onClose={() => {
        if (!saving) onClose();
      }}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 w-full">
          {view.kind !== 'list' && (
            <button
              type="button"
              disabled={saving}
              onClick={() => setView({ kind: 'list' })}
              className="mr-auto px-3 py-1.5 rounded-md text-xs border cursor-pointer disabled:opacity-40"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              Back to Packs
            </button>
          )}

          {view.kind === 'edit' && (
            <button
              type="button"
              disabled={saving || !draftName.trim()}
              onClick={() => void handleSaveEditor()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Pack'}
            </button>
          )}

          {view.kind === 'enable' && enablePlan && (
            <button
              type="button"
              disabled={
                enablePlan.toEnableIds.length === 0 && acceptedDeps.size === 0
              }
              onClick={handleConfirmEnable}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Play className="w-3.5 h-3.5" />
              Enable Pack (
              {enablePlan.toEnableIds.length + acceptedDeps.size})
            </button>
          )}

          {view.kind === 'remove' && removePlan && (
            <button
              type="button"
              disabled={selectedRemoveIds.size === 0}
              onClick={handleConfirmRemove}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove Pack Mods ({selectedRemoveIds.size})
            </button>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Close
          </button>
        </div>
      }
    >
      {view.kind === 'list' && (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="mr-auto text-[var(--text-secondary)]">
              {packs.length} saved · Enable or remove in one undoable edit.
            </span>
            <button type="button" className="tool-button outlined" disabled={saving}
              onClick={() => setView({ kind: 'import' })}>
              <Upload size={14} /> Import pack
            </button>
            <button type="button" className="tool-button outlined" disabled={saving || !activeIds.length}
              onClick={() => setView({ kind: 'export' })}>
              <Download size={14} /> Export draft
            </button>
            <button
              type="button"
              onClick={openCreateEditor}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer btn-transition"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              New Mod Pack
            </button>
          </div>

          {packs.length === 0 ? (
            <div
              className="rounded-lg border p-8 text-center space-y-2"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              <Boxes className="w-6 h-6 mx-auto opacity-60" />
              <div className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                No reusable mod packs yet
              </div>
              <p>
                Create a pack from your current selection or active mods to toggle themed subsets on and off cleanly.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {packs.map((pack) => {
                const members = normalizePackModIds(pack.modIds);
                const activeCount = members.filter((id) => activeSet.has(id)).length;
                const missingCount = members.filter((id) => !catalogById[id]).length;
                return (
                  <div
                    key={pack.id}
                    className="rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        {pack.color && (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: pack.color }}
                          />
                        )}
                        <span className="font-semibold text-sm">{pack.name}</span>
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] tabular-nums"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {activeCount} / {members.length} active
                        </span>
                        {missingCount > 0 && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] tabular-nums"
                            style={{
                              backgroundColor: 'var(--warning-bg)',
                              color: 'var(--warning)',
                            }}
                          >
                            {missingCount} missing
                          </span>
                        )}
                      </div>
                      {pack.description && (
                        <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {pack.description}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button type="button" className="tool-button" title="Export pack"
                        aria-label={'Export ' + pack.name} disabled={saving || !members.length}
                        onClick={() => setView({ kind: 'export', pack })}>
                        <Download size={14} /> Export
                      </button>
                      <button
                        type="button"
                        onClick={() => openEnablePreview(pack)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded font-semibold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: 'var(--accent-fg)',
                        }}
                      >
                        <Play className="w-3 h-3" />
                        Preview Enable
                      </button>
                      <button
                        type="button"
                        disabled={activeCount === 0}
                        onClick={() => openRemovePreview(pack)}
                        className="px-2.5 py-1 rounded border font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        Preview Remove
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditEditor(pack)}
                        className="p-1.5 rounded border cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)' }}
                        title="Edit pack"
                        aria-label={`Edit ${pack.name}`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleDeletePack(pack)}
                        className="p-1.5 rounded border cursor-pointer"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--danger)',
                        }}
                        title="Delete pack"
                        aria-label={`Delete ${pack.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {view.kind === 'edit' && (
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="font-semibold block">Pack Name</span>
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="e.g. Vanilla Expanded, Medieval..."
                className="w-full px-2.5 py-1.5 rounded border outline-none"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold block">Description</span>
              <input
                type="text"
                value={draftDescription}
                onChange={(e) => setDraftDescription(e.target.value)}
                placeholder="Optional notes about this mod pack..."
                className="w-full px-2.5 py-1.5 rounded border outline-none"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span style={{ color: 'var(--text-muted)' }}>Color:</span>
              {BULK_COLOR_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  onClick={() =>
                    setDraftColor((prev) => (prev === sw.hex ? '' : sw.hex))
                  }
                  aria-label={`Select color ${sw.label}`}
                  className="w-4 h-4 rounded-full cursor-pointer border-2"
                  style={{
                    backgroundColor: sw.hex,
                    borderColor:
                      draftColor === sw.hex ? '#ffffff' : 'transparent',
                  }}
                />
              ))}
              {draftColor && (
                <button
                  type="button"
                  onClick={() => setDraftColor('')}
                  className="text-[11px] underline cursor-pointer ml-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={() =>
                  setDraftModIds(new Set(normalizePackModIds(selectedIds)))
                }
                className="px-2 py-1 rounded border text-[11px] cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                Seed from Selection ({selectedIds.length})
              </button>
              <button
                type="button"
                onClick={() =>
                  setDraftModIds(
                    new Set(
                      normalizePackModIds(activeIds).filter(
                        (id) => !OFFICIAL_SET.has(id)
                      )
                    )
                  )
                }
                className="px-2 py-1 rounded border text-[11px] cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                Seed from Active Non-Official
              </button>
              <button
                type="button"
                onClick={() => setDraftModIds(new Set())}
                className="px-2 py-1 rounded border text-[11px] cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                Clear ({draftModIds.size})
              </button>
            </div>
          </div>

          <div className="relative">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={editorSearch}
              onChange={(e) => setEditorSearch(e.target.value)}
              placeholder={`Search installed mods to include (${draftModIds.size} selected)...`}
              className="w-full pl-8 pr-2.5 py-1.5 rounded border outline-none"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </div>

          {missingDraftIds.length > 0 && (
            <div
              className="rounded border p-2 space-y-1"
              style={{
                backgroundColor: 'var(--warning-bg)',
                borderColor: 'transparent',
              }}
            >
              <div className="font-semibold text-[11px]" style={{ color: 'var(--warning)' }}>
                Missing / Uninstalled Pack Members ({missingDraftIds.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {missingDraftIds.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => toggleSetMember(setDraftModIds, id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono cursor-pointer"
                    style={{ backgroundColor: 'var(--bg-surface)' }}
                    title="Remove missing mod ID from pack"
                  >
                    {id}
                    <X className="w-3 h-3" />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div
            className="max-h-64 overflow-y-auto rounded border divide-y"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {filteredEditorMods.map((mod) => {
              const checked = draftModIds.has(mod.packageIdLower);
              return (
                <label
                  key={mod.packageIdLower}
                  className="flex items-center gap-2 px-2.5 py-1.5 cursor-pointer hover:bg-white/[0.03]"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      toggleSetMember(setDraftModIds, mod.packageIdLower)
                    }
                    className="sr-only"
                  />
                  <span style={{ color: checked ? 'var(--accent)' : 'var(--text-muted)' }}>
                    {checked ? (
                      <CheckSquare className="w-3.5 h-3.5" />
                    ) : (
                      <Square className="w-3.5 h-3.5" />
                    )}
                  </span>
                  <span className="font-medium truncate flex-1">{mod.name}</span>
                  <span
                    className="font-mono text-[10px] truncate max-w-[220px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {mod.packageId}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {view.kind === 'enable' && enablePlan && (
        <div className="space-y-3 text-xs">
          <div
            className="rounded-md border p-3 flex flex-wrap items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div>
              <div className="font-semibold text-sm">
                Enable Pack: {enablePlan.pack.name}
              </div>
              <div style={{ color: 'var(--text-secondary)' }}>
                {enablePlan.toEnableIds.length} pack mod(s) to enable ·{' '}
                {enablePlan.alreadyActiveIds.length} already active ·{' '}
                {enablePlan.inactiveDependencies.length} inactive dependency(s)
              </div>
            </div>
          </div>

          {enablePlan.toEnableIds.length > 0 && (
            <div className="space-y-1">
              <div className="font-semibold">
                Pack Mods to Enable ({enablePlan.toEnableIds.length})
              </div>
              <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                {enablePlan.toEnableIds.map((id) => (
                  <span
                    key={id}
                    className="px-2 py-0.5 rounded border text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {catalogById[id]?.name || id}
                  </span>
                ))}
              </div>
            </div>
          )}

          {enablePlan.inactiveDependencies.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  Required Installed Dependencies ({enablePlan.inactiveDependencies.length})
                </span>
                <div className="flex gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      setAcceptedDeps(
                        new Set(
                          enablePlan.inactiveDependencies.map(
                            (d) => d.packageIdLower
                          )
                        )
                      )
                    }
                    className="underline cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    onClick={() => setAcceptedDeps(new Set())}
                    className="underline cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    None
                  </button>
                </div>
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {enablePlan.inactiveDependencies.map((dep) => {
                  const checked = acceptedDeps.has(dep.packageIdLower);
                  return (
                    <label
                      key={dep.packageIdLower}
                      className="flex items-center gap-2 p-2 rounded border cursor-pointer"
                      style={{
                        backgroundColor: checked
                          ? 'var(--bg-selected)'
                          : 'var(--bg-elevated)',
                        borderColor: checked
                          ? 'var(--accent)'
                          : 'var(--border-subtle)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          toggleSetMember(setAcceptedDeps, dep.packageIdLower)
                        }
                        className="sr-only"
                      />
                      <span style={{ color: checked ? 'var(--accent)' : 'var(--text-muted)' }}>
                        {checked ? (
                          <CheckSquare className="w-3.5 h-3.5" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                      </span>
                      <span className="font-medium flex-1 truncate">{dep.name}</span>
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        Depth {dep.depth}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {(enablePlan.missingPackIds.length > 0 ||
            enablePlan.missingDependencies.length > 0) && (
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
                <AlertTriangle className="w-3.5 h-3.5" />
                Missing Mods / Dependencies
              </div>
              {enablePlan.missingPackIds.length > 0 && (
                <div className="text-[11px]">
                  Missing pack members ({enablePlan.missingPackIds.length}):{' '}
                  <span className="font-mono">
                    {enablePlan.missingPackIds.join(', ')}
                  </span>
                </div>
              )}
              {enablePlan.missingDependencies.map((dep) => (
                <div
                  key={dep.packageIdLower}
                  className="flex items-center justify-between gap-2 text-[11px]"
                >
                  <span className="truncate">
                    Missing dep: <strong>{dep.displayName}</strong> ({dep.packageId})
                  </span>
                  <a
                    href={dep.steamWebUrl || dep.searchUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline shrink-0"
                    style={{ color: 'var(--info)' }}
                  >
                    <ExternalLink className="w-3 h-3" />
                    Steam
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {view.kind === 'remove' && removePlan && (
        <div className="space-y-3 text-xs">
          <div
            className="rounded-md border p-3"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="font-semibold text-sm">
              Remove Pack: {removePlan.pack.name}
            </div>
            <div style={{ color: 'var(--text-secondary)' }}>
              {removePlan.safeToRemoveIds.length} safe to remove ·{' '}
              {removePlan.sharedWithOtherPacks.length} shared with other active packs ·{' '}
              {removePlan.lockedIds.length} deactivation-locked
            </div>
          </div>

          {removePlan.activeDependents.length > 0 && (
            <div
              className="rounded-md border p-2.5 space-y-1"
              style={{
                backgroundColor: 'var(--warning-bg)',
                borderColor: 'var(--warning)',
              }}
            >
              <div
                className="font-semibold flex items-center gap-1.5"
                style={{ color: 'var(--warning)' }}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Active Mods Outside This Pack Depend On It ({removePlan.activeDependents.length})
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-primary)' }}>
                {removePlan.activeDependents
                  .map((id) => catalogById[id]?.name || id)
                  .join(', ')}
              </div>
            </div>
          )}

          {removePlan.safeToRemoveIds.length > 0 && (
            <div className="space-y-1">
              <div className="font-semibold">
                Safe to Remove ({removePlan.safeToRemoveIds.length})
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {removePlan.safeToRemoveIds.map((id) => {
                  const checked = selectedRemoveIds.has(id);
                  return (
                    <label
                      key={id}
                      className="flex items-center gap-2 p-2 rounded border cursor-pointer"
                      style={{
                        backgroundColor: checked
                          ? 'var(--bg-selected)'
                          : 'var(--bg-elevated)',
                        borderColor: checked
                          ? 'var(--accent)'
                          : 'var(--border-subtle)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSetMember(setSelectedRemoveIds, id)}
                        className="sr-only"
                      />
                      <span style={{ color: checked ? 'var(--accent)' : 'var(--text-muted)' }}>
                        {checked ? (
                          <CheckSquare className="w-3.5 h-3.5" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                      </span>
                      <span className="font-medium flex-1 truncate">
                        {catalogById[id]?.name || id}
                      </span>
                      <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {id}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {removePlan.sharedWithOtherPacks.length > 0 && (
            <div
              className="rounded-md border p-2.5 space-y-2"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--info)' }}>
                  <Shield className="w-3.5 h-3.5" />
                  Protected — Shared With Other Active Packs ({removePlan.sharedWithOtherPacks.length})
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowSharedOverride}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAllowSharedOverride(next);
                      if (!next) {
                        setSelectedRemoveIds((prev) => {
                          const copy = new Set(prev);
                          for (const item of removePlan.sharedWithOtherPacks) {
                            copy.delete(item.idLower);
                          }
                          return copy;
                        });
                      }
                    }}
                  />
                  <span>Allow removing shared</span>
                </label>
              </div>
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {removePlan.sharedWithOtherPacks.map((item) => {
                  const checked = selectedRemoveIds.has(item.idLower);
                  return (
                    <label
                      key={item.idLower}
                      className={`flex items-center justify-between gap-2 p-1.5 rounded border text-[11px] ${
                        allowSharedOverride ? 'cursor-pointer' : 'opacity-75'
                      }`}
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: checked ? 'var(--warning)' : 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          disabled={!allowSharedOverride}
                          checked={checked}
                          onChange={() =>
                            toggleSetMember(setSelectedRemoveIds, item.idLower)
                          }
                        />
                        <span className="font-medium truncate">{item.name}</span>
                      </div>
                      <span className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        Shared by: {item.sharedByPacks.join(', ')}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {removePlan.lockedIds.length > 0 && (
            <div
              className="rounded-md border p-2.5 space-y-1"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--warning)' }}>
                <Lock className="w-3.5 h-3.5" />
                Protected — Deactivation Locked ({removePlan.lockedIds.length})
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {removePlan.lockedIds
                  .map((id) => catalogById[id]?.name || id)
                  .join(', ')}
              </div>
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
};
