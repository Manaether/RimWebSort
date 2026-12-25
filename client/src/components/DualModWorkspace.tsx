import {
  DndContext, DragOverlay, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import { ACTIVE_VIEWPORT, INACTIVE_VIEWPORT, detectModDrop, draggedIds, type Insertion } from '../utils/modDrop';
import { activeDependents } from '../utils/dependents';
import { localMetrics } from '../services/localMetrics';
import { partitionByProtection } from '../utils/modProtection';
import {
  planSmartActivation,
  planSmartDeactivation,
  type SmartActivationPlan,
  type SmartDeactivationPlan,
} from '../utils/smartDependencies';
import { BulkModActions, type BulkRequest } from './BulkModActions';
import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpToLine,
  ArrowUpDown,
  Ellipsis,
  FolderGit2,
  Redo2,
  Undo2,
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  Eraser,
  FolderPlus,
  RotateCcw,
  Wand2,
  X,
} from 'lucide-react';
import type {
  DiagnosticsResult,
  ModGroup,
  ModProtection,
  ModRecord,
  ModUserMeta,
  UserRulesFile,
} from '../types';
import { makeSteamWebUrl, type ModRemovalMode } from '#shared';
import { api } from '../api';
import type { InactiveSortMode } from '../hooks/useModManager';
import { Action, ActionMenu } from './ActionMenu';
import { ModListPane } from './ModListPane';
import { ModContextMenu } from './ModContextMenu';
import { InspectorPane } from './InspectorPane';
import { BulkDeleteModal, BulkOperationsModal, ModalBoundary } from './modals/lazyModals';
import { DependencyPreviewModal } from './modals/DependencyPreviewModal';
import { ModRemovalConfirmModal } from './modals/ModRemovalConfirmModal';

interface DualModWorkspaceProps {
  onFreeze: (mod: ModRecord) => void;
  inactiveSort: InactiveSortMode;
  onInactiveSortChange: (mode: InactiveSortMode) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenSort: () => void;
  onOpenRules: () => void;
  activeIds: string[];
  filteredActiveIds: string[];
  inactiveIds: string[];
  catalogById: Record<string, ModRecord>;
  diagnostics: DiagnosticsResult | null;
  userRules: UserRulesFile;
  modMeta: Record<string, ModUserMeta>;
  allTags?: string[];
  hasActiveFilter?: boolean;
  selectedInactive: Set<string>;
  selectedActive: Set<string>;
  manuallyEnabledIds: Set<string>;
  inspectedId: string;
  gameMajorMinor: string;
  onSelectInactive: (id: string, e: React.MouseEvent) => void;
  onSelectActive: (id: string, e: React.MouseEvent) => void;
  onInspect: (id: string) => void;
  onEnableMods: (ids: string[], target?: Insertion) => void;
  onDisableMods: (ids: string[]) => void;
  onApplySmartActivation: (
    requestedIds: string[],
    acceptedReqIds: string[],
    target?: Insertion
  ) => void;
  onApplySmartDeactivation: (targetIds: string[], extraRemoveIds: string[]) => void;
  onMoveBlock: (ids: string[], dir: 'up' | 'down' | 'top' | 'bottom') => void;
  onReorderActive: (ids: string[], targetId: string, anchorId?: string, after?: boolean) => void;
  onClearToOfficial: () => void;
  onRevert: () => void;
  onUpdateUserRules: (rules: UserRulesFile) => Promise<void>;
  onUpdateModMeta: (idLower: string, meta: ModUserMeta) => void;
  onBatchUpdateModMeta: (patches: Record<string, ModUserMeta>) => void;
  onToggleFavorite: (idLower: string) => void;
  onUpdateProtection: (idLower: string, patch: Partial<ModProtection>) => void;
  activeGroups: ModGroup[];
  onCreateGroup: (name: string, modIds?: string[], color?: string) => void;
  onRenameGroup: (groupId: string, name: string) => void;
  onDeleteGroup: (groupId: string) => void;
  onToggleGroupCollapsed: (groupId: string) => void;
  onSetAllGroupsCollapsed: (collapsed: boolean) => void;
  onAssignModsToGroup: (groupId: string, modIds: string[]) => void;
  onRemoveModsFromGroups: (modIds: string[]) => void;
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export const DualModWorkspace: React.FC<DualModWorkspaceProps> = ({
  onFreeze,
  inactiveSort,
  onInactiveSortChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onOpenSort,
  onOpenRules,
  activeIds,
  filteredActiveIds,
  inactiveIds,
  catalogById,
  diagnostics,
  userRules,
  modMeta,
  allTags,
  hasActiveFilter,
  selectedInactive,
  selectedActive,
  manuallyEnabledIds,
  inspectedId,
  gameMajorMinor,
  onSelectInactive,
  onSelectActive,
  onInspect,
  onEnableMods,
  onDisableMods,
  onApplySmartActivation,
  onApplySmartDeactivation,
  onMoveBlock,
  onReorderActive,
  onClearToOfficial,
  onRevert,
  onUpdateUserRules,
  onUpdateModMeta,
  onBatchUpdateModMeta,
  onToggleFavorite,
  onUpdateProtection,
  activeGroups,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onToggleGroupCollapsed,
  onSetAllGroupsCollapsed,
  onAssignModsToGroup,
  onRemoveModsFromGroups,
  onRefresh,
  onToast,
}) => {
  const [depPreview, setDepPreview] = useState<
    | { mode: 'activate'; plan: SmartActivationPlan; target?: Insertion; inspectId?: string }
    | { mode: 'deactivate'; plan: SmartDeactivationPlan }
    | null
  >(null);
  const [bulkDeleteState, setBulkDeleteState] = useState<BulkRequest | null>(null);
  const [bulkOpsIds, setBulkOpsIds] = useState<string[] | null>(null);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [contextMenu, setContextMenu] = useState<{
    idLower: string;
    isActive: boolean;
    anchor: { x: number; y: number };
    triggerEl?: HTMLElement | null;
  } | null>(null);
  const [singleRemoval, setSingleRemoval] = useState<{
    mode: ModRemovalMode;
    mod: ModRecord;
  } | null>(null);

  const activeSet = React.useMemo(() => new Set(activeIds), [activeIds]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOrigin, setDragOrigin] = useState<'active' | 'inactive' | null>(null);
  const [disabling, setDisabling] = useState(false);
  const dragCount = dragId && dragOrigin
    ? draggedIds(
        dragId,
        dragOrigin === 'active' ? filteredActiveIds : inactiveIds,
        dragOrigin === 'active' ? selectedActive : selectedInactive
      ).length
    : 0;

  const resetDrag = () => {
    setDragId(null);
    setDragOrigin(null);
    setDisabling(false);
  };

  const handleDrop = ({ active, over, collisions }: DragEndEvent) => {
    resetDrag();
    if (!over) return;
    const id = String(active.id);
    const ids = active.data.current?.inactive
      ? draggedIds(id, inactiveIds, selectedInactive)
      : draggedIds(id, filteredActiveIds, selectedActive);
    if (!ids.length) return;
    if (!active.data.current?.inactive) {
      if (over.id === INACTIVE_VIEWPORT) {
        localMetrics.record('deactivateDrop');
        requestDisable(ids);
      } else {
        if (typeof over.id === 'string' && !ids.includes(over.id)) {
          localMetrics.record('reorderDrop');
          const { allowed } = partitionByProtection(ids, modMeta, 'move');
          if (allowed.length === 0) {
            onToast('info', `${ids.length} movement-pinned mod(s) stayed in place`);
            return;
          }
          onReorderActive(ids, over.id, id);
        }
      }
      return;
    }
    localMetrics.record('activateDrop');
    const target = over.id === ACTIVE_VIEWPORT
      ? undefined
      : { id: String(over.id), after: Boolean(collisions?.[0]?.data?.after) };
    requestEnable(ids, target, id);
  };

  const requestEnable = (ids: string[], target?: Insertion, inspectId?: string) => {
    const plan = planSmartActivation({ targetIds: ids, activeIds, catalogById });
    if (plan.needsPreview) {
      setDepPreview({ mode: 'activate', plan, target, inspectId });
      return;
    }
    onEnableMods(ids, target);
    if (inspectId) onInspect(inspectId);
  };

  const requestDisable = (ids: string[]) => {
    const normalized = ids.map((i) => i.toLowerCase());
    const { allowed, blocked } = partitionByProtection(normalized, modMeta, 'deactivate');
    if (blocked.length > 0) {
      onToast('info', `${blocked.length} mod(s) are locked against deactivation`);
    }
    if (allowed.length === 0) return;

    const plan = planSmartDeactivation({
      targetIds: allowed,
      activeIds,
      catalogById,
      manuallyEnabledIds,
      dependentsByMod: diagnostics?.dependentsByMod,
      modMeta,
    });
    if (plan.needsPreview) {
      setDepPreview({ mode: 'deactivate', plan });
      return;
    }
    onDisableMods(allowed);
  };

  const openContextMenu = (
    idLower: string,
    isActive: boolean,
    anchor: { x: number; y: number },
    triggerEl?: HTMLElement | null
  ) => {
    onInspect(idLower);
    setContextMenu({ idLower, isActive, anchor, triggerEl });
  };

  const selectionActions = (selected: Set<string>) => (
    <BulkModActions selected={selected} catalog={catalogById} modMeta={modMeta}
      onOpen={setBulkDeleteState} onOpenBulkOps={setBulkOpsIds} />
  );
  const cancelGroup = () => {
    setCreatingGroup(false);
    setNewGroupName('');
  };
  const allCollapsed = activeGroups.every(group => group.collapsed);
  const transitiveCount = diagnostics?.transitiveInactiveDeps.length ?? 0;

  return (
    <main className="mod-workspace">
      <DndContext
        sensors={sensors}
        collisionDetection={detectModDrop}
        onDragStart={({ active }) => {
          setDragId(String(active.id));
          setDragOrigin(active.data.current?.inactive ? 'inactive' : 'active');
        }}
        onDragOver={({ over }) => setDisabling(over?.id === INACTIVE_VIEWPORT)}
        onDragEnd={handleDrop}
        onDragCancel={resetDrag}
      >
        <ModListPane
          title="Inactive"
          subtitle="Drag to Active or double-click to activate"
          ids={inactiveIds}
          catalogById={catalogById}
          diagnostics={diagnostics}
          modMeta={modMeta}
          selectedSet={selectedInactive}
          inspectedId={inspectedId}
          emptyMessage="No inactive mods match the current filters."
          onSelect={onSelectInactive}
          onDoubleClick={(id) => requestEnable([id])}
          onToggleFavorite={onToggleFavorite}
          onRowContextMenu={(idLower, anchor, triggerEl) =>
            openContextMenu(idLower, false, anchor, triggerEl)
          }
          headerActions={
            <select className="tool-button outlined max-w-36" aria-label="Sort inactive mods"
              title="Sort inactive mods" value={inactiveSort}
              onChange={event => onInactiveSortChange(event.target.value as InactiveSortMode)}>
              <option value="name">Name (A–Z)</option>
              <option value="mtime">Recently updated</option>
              <option value="size">Size on disk</option>
              <option value="source">Source</option>
            </select>
          }
          selectionActions={selectionActions(selectedInactive)}
        />

        <div className="mod-rail flex items-center justify-center gap-1.5 py-1">
          <RailBtn
            icon={<ArrowRight className="w-4 h-4" />}
            label={`Activate (${selectedInactive.size})`}
            disabled={selectedInactive.size === 0}
            onClick={() => requestEnable([...selectedInactive])}
          />
          <RailBtn
            icon={<ArrowLeft className="w-4 h-4" />}
            label={`Deactivate (${selectedActive.size})`}
            disabled={selectedActive.size === 0}
            onClick={() => requestDisable([...selectedActive])}
          />

          <div className="hidden lg:block w-6 h-px my-1" style={{ backgroundColor: 'var(--border-subtle)' }} />

          <RailBtn
            icon={<ArrowUpToLine className="w-3.5 h-3.5" />}
            label="Move to top"
            disabled={selectedActive.size === 0}
            onClick={() => onMoveBlock([...selectedActive], 'top')}
          />
          <RailBtn
            icon={<ArrowUp className="w-3.5 h-3.5" />}
            label="Move up (Alt+Up)"
            disabled={selectedActive.size === 0}
            onClick={() => onMoveBlock([...selectedActive], 'up')}
          />
          <RailBtn
            icon={<ArrowDown className="w-3.5 h-3.5" />}
            label="Move down (Alt+Down)"
            disabled={selectedActive.size === 0}
            onClick={() => onMoveBlock([...selectedActive], 'down')}
          />
          <RailBtn
            icon={<ArrowDownToLine className="w-3.5 h-3.5" />}
            label="Move to bottom"
            disabled={selectedActive.size === 0}
            onClick={() => onMoveBlock([...selectedActive], 'bottom')}
          />
        </div>

        <ModListPane
          title="Active load order"
          subtitle="Drag to reorder or move to Inactive to disable"
          ids={filteredActiveIds}
          totalActiveIds={activeIds}
          catalogById={catalogById}
          diagnostics={diagnostics}
          modMeta={modMeta}
          selectedSet={selectedActive}
          inspectedId={inspectedId}
          sortable
          emptyMessage="No active mods match the current filters."
          onSelect={onSelectActive}
          onDoubleClick={(id) => requestDisable([id])}
          onToggleFavorite={onToggleFavorite}
          groups={activeGroups}
          hasActiveFilter={hasActiveFilter}
          onToggleGroupCollapsed={onToggleGroupCollapsed}
          onRenameGroup={onRenameGroup}
          onDeleteGroup={onDeleteGroup}
          onRowContextMenu={(idLower, anchor, triggerEl) =>
            openContextMenu(idLower, true, anchor, triggerEl)
          }
          selectionActions={selectionActions(selectedActive)}
          headerActions={
            <>
              <button className="tool-button" title="Undo (Ctrl+Z)" aria-label="Undo"
                onClick={onUndo} disabled={!canUndo}><Undo2 size={15} /></button>
              <button className="tool-button" title="Redo (Ctrl+Y)" aria-label="Redo"
                onClick={onRedo} disabled={!canRedo}><Redo2 size={15} /></button>
              <button className="tool-button outlined" onClick={onOpenSort} title="Preview automatic load order">
                <ArrowUpDown size={14} /> Sort
              </button>
              <ActionMenu icon={Ellipsis} label="Load order actions" compact>
                <Action icon={FolderGit2} onClick={onOpenRules}>Sorting rules</Action>
                <Action icon={FolderPlus} onClick={() => setCreatingGroup(true)}>
                  {selectedActive.size ? `Group selected (${selectedActive.size})` : 'New group'}
                </Action>
                {activeGroups.length > 0 && (
                  <Action icon={allCollapsed ? ChevronsUpDown : ChevronsDownUp}
                    onClick={() => onSetAllGroupsCollapsed(!allCollapsed)}>
                    {allCollapsed ? 'Expand all groups' : 'Collapse all groups'}
                  </Action>
                )}
                <hr />
                <Action icon={RotateCcw} onClick={onRevert}>Revert to saved order</Action>
                <Action icon={Eraser} danger onClick={onClearToOfficial}>Keep only Core & DLCs</Action>
              </ActionMenu>
            </>
          }
          extraControls={creatingGroup ? (
            <form className="flex items-center gap-1" onSubmit={event => {
              event.preventDefault();
              const name = newGroupName.trim();
              if (!name) return;
              onCreateGroup(name, selectedActive.size ? [...selectedActive] : undefined);
              cancelGroup();
            }}>
              <input autoFocus aria-label="Group name" placeholder="Group name"
                className="min-w-0 flex-1 p-1.5 rounded text-xs border border-[var(--border-strong)] bg-[var(--bg-canvas)]"
                value={newGroupName} onChange={event => setNewGroupName(event.target.value)}
                onKeyDown={event => { if (event.key === 'Escape') cancelGroup(); }} />
              <button className="tool-button" disabled={!newGroupName.trim()} aria-label="Create group"><Check size={15} /></button>
              <button type="button" className="tool-button" onClick={cancelGroup} aria-label="Cancel new group"><X size={15} /></button>
            </form>
          ) : transitiveCount > 0 && (
            <button className="tool-button" style={{ color: 'var(--accent)' }}
              onClick={() => onEnableMods(diagnostics!.transitiveInactiveDeps)}
              title="Enable all inactive dependencies recursively">
              <Wand2 size={14} /> Enable inactive dependencies ({transitiveCount})
            </button>
          )}
        />

        <DragOverlay dropAnimation={null}>
          {dragId && (
            <div
              className="flex items-center px-2 gap-2 text-xs h-full rounded border shadow-lg"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--accent)' }}
            >
              {disabling && <strong>Disable</strong>}
              <span className="truncate">{catalogById[dragId]?.name || dragId}</span>
              {dragCount > 1 && <span className="shrink-0">+{dragCount - 1}</span>}
            </div>
          )}
        </DragOverlay>
      </DndContext>

      <InspectorPane
        onFreeze={onFreeze}
        inspectedId={inspectedId}
        catalogById={catalogById}
        activeSet={activeSet}
        diagnostics={diagnostics}
        userRules={userRules}
        modMeta={modMeta}
        gameMajorMinor={gameMajorMinor}
        onInspect={onInspect}
        onEnableMods={(ids) => requestEnable(ids)}
        onDisableMods={requestDisable}
        onForceDisable={onDisableMods}
        onUpdateUserRules={onUpdateUserRules}
        onUpdateModMeta={onUpdateModMeta}
        onRefresh={onRefresh}
        onToast={onToast}
      />

      {depPreview?.mode === 'activate' && (
        <DependencyPreviewModal
          mode="activate"
          catalogById={catalogById}
          activationPlan={depPreview.plan}
          onConfirmActivate={(acceptedReqIds) => {
            onApplySmartActivation(
              depPreview.plan.requestedIds,
              acceptedReqIds,
              depPreview.target
            );
            if (depPreview.inspectId) onInspect(depPreview.inspectId);
          }}
          onRefresh={onRefresh}
          onToast={onToast}
          onClose={() => setDepPreview(null)}
        />
      )}
      {depPreview?.mode === 'deactivate' && (
        <DependencyPreviewModal
          mode="deactivate"
          catalogById={catalogById}
          deactivationPlan={depPreview.plan}
          onConfirmDeactivate={(extraRemoveIds) => {
            onApplySmartDeactivation(depPreview.plan.targetIds, extraRemoveIds);
          }}
          onClose={() => setDepPreview(null)}
        />
      )}
      {bulkDeleteState && (
        <ModalBoundary onClose={() => setBulkDeleteState(null)}>
          <BulkDeleteModal
            mode={bulkDeleteState.mode}
            mods={bulkDeleteState.mods}
            skippedOfficialCount={bulkDeleteState.skippedOfficialCount}
            skippedLockedCount={bulkDeleteState.skippedLockedCount}
            activeSet={activeSet}
            dependentsByMod={diagnostics?.dependentsByMod || {}}
            catalogById={catalogById}
            onDisableMods={onDisableMods}
            onRefresh={onRefresh}
            onClose={() => setBulkDeleteState(null)}
            onToast={onToast}
          />
        </ModalBoundary>
      )}
      {bulkOpsIds && (
        <ModalBoundary onClose={() => setBulkOpsIds(null)}>
          <BulkOperationsModal
            selectedIds={bulkOpsIds}
            catalogById={catalogById}
            modMeta={modMeta}
            allTags={allTags ?? []}
            onBatchUpdateModMeta={onBatchUpdateModMeta}
            onRefresh={onRefresh}
            onClose={() => setBulkOpsIds(null)}
            onToast={onToast}
          />
        </ModalBoundary>
      )}
      {contextMenu && (
        <ModContextMenu
          idLower={contextMenu.idLower}
          mod={catalogById[contextMenu.idLower]}
          isActive={contextMenu.isActive}
          anchor={contextMenu.anchor}
          triggerEl={contextMenu.triggerEl}
          meta={modMeta[contextMenu.idLower]}
          allTags={allTags}
          onActivate={(id) => requestEnable([id])}
          onDeactivate={(id) => requestDisable([id])}
          onInspect={onInspect}
          onUpdateModMeta={onUpdateModMeta}
          onToggleFavorite={onToggleFavorite}
          onToggleProtection={(id, key) => {
            const cur = modMeta[id]?.protection?.[key];
            onUpdateProtection(id, { [key]: !cur });
          }}
          groups={activeGroups}
          onAssignToGroup={(groupId, modId) => onAssignModsToGroup(groupId, [modId])}
          onRemoveFromGroup={(modId) => onRemoveModsFromGroups([modId])}
          onOpenFolder={(mod) => {
            void api
              .openFolder('mod', mod.modKey)
              .catch((err) => onToast('error', (err as Error).message));
          }}
          onOpenAbout={(mod) => {
            void api
              .openAbout(mod.modKey)
              .catch((err) => onToast('error', (err as Error).message));
          }}
          onCopyPackageId={(packageId) => {
            void navigator.clipboard
              .writeText(packageId)
              .then(() => onToast('success', 'Copied packageId'))
              .catch((err) => onToast('error', (err as Error).message));
          }}
          onFreeze={onFreeze}
          onRequestRemoval={(mode, mod) => setSingleRemoval({ mode, mod })}
          onClose={() => setContextMenu(null)}
        />
      )}
      {singleRemoval && singleRemoval.mod.source !== 'official' && (
        <ModRemovalConfirmModal
          mod={singleRemoval.mod}
          mode={singleRemoval.mode}
          workshopWebUrl={
            singleRemoval.mod.workshopId
              ? makeSteamWebUrl(singleRemoval.mod.workshopId)
              : singleRemoval.mod.url
          }
          dependents={activeDependents(
            new Set([singleRemoval.mod.packageIdLower]),
            activeSet,
            diagnostics?.dependentsByMod
          )}
          catalogById={catalogById}
          isActive={activeSet.has(singleRemoval.mod.packageIdLower)}
          onDisableMods={onDisableMods}
          onRefresh={onRefresh}
          onToast={onToast}
          onClose={() => setSingleRemoval(null)}
        />
      )}
    </main>
  );
};

const RailBtn: React.FC<{
  icon: React.ReactNode;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}> = ({ icon, label, disabled, onClick }) => (
  <button
    onClick={onClick}
    disabled={disabled}
    title={label}
    aria-label={label}
    className="w-8 h-8 flex items-center justify-center rounded-md border cursor-pointer disabled:opacity-30 disabled:cursor-default btn-transition hover:brightness-110"
    style={{
      backgroundColor: 'var(--bg-surface)',
      borderColor: 'var(--border-subtle)',
      color: 'var(--text-primary)',
    }}
  >
    {icon}
  </button>
);
