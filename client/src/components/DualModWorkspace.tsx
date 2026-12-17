import {
  DndContext, DragOverlay, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import { ACTIVE_VIEWPORT, INACTIVE_VIEWPORT, detectModDrop, draggedIds, type Insertion } from '../utils/modDrop';
import { activeDependents } from '../utils/dependents';
import { BulkModActions, type BulkRequest } from './BulkModActions';
import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpToLine,
  Eraser,
  RotateCcw,
  Wand2,
} from 'lucide-react';
import type {
  DiagnosticsResult,
  ModRecord,
  ModUserMeta,
  UserRulesFile,
} from '../types';
import { ModListPane } from './ModListPane';
import { InspectorPane } from './InspectorPane';
import { BulkDeleteModal } from './modals/BulkDeleteModal';

interface DualModWorkspaceProps {
  activeIds: string[];
  filteredActiveIds: string[];
  inactiveIds: string[];
  catalogById: Record<string, ModRecord>;
  diagnostics: DiagnosticsResult | null;
  userRules: UserRulesFile;
  modMeta: Record<string, ModUserMeta>;
  selectedInactive: Set<string>;
  selectedActive: Set<string>;
  inspectedId: string;
  gameMajorMinor: string;
  onSelectInactive: (id: string, e: React.MouseEvent) => void;
  onSelectActive: (id: string, e: React.MouseEvent) => void;
  onInspect: (id: string) => void;
  onEnableMods: (ids: string[], target?: Insertion) => void;
  onDisableMods: (ids: string[]) => void;
  onMoveBlock: (ids: string[], dir: 'up' | 'down' | 'top' | 'bottom') => void;
  onReorderSingle: (fromId: string, toId: string) => void;
  onClearToOfficial: () => void;
  onRevert: () => void;
  onUpdateUserRules: (rules: UserRulesFile) => Promise<void>;
  onUpdateModMeta: (idLower: string, meta: ModUserMeta) => void;
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export const DualModWorkspace: React.FC<DualModWorkspaceProps> = ({
  activeIds,
  filteredActiveIds,
  inactiveIds,
  catalogById,
  diagnostics,
  userRules,
  modMeta,
  selectedInactive,
  selectedActive,
  inspectedId,
  gameMajorMinor,
  onSelectInactive,
  onSelectActive,
  onInspect,
  onEnableMods,
  onDisableMods,
  onMoveBlock,
  onReorderSingle,
  onClearToOfficial,
  onRevert,
  onUpdateUserRules,
  onUpdateModMeta,
  onRefresh,
  onToast,
}) => {
  const [disableGuard, setDisableGuard] = useState<{
    requested: string[];
    dependents: string[];
  } | null>(null);
  const [bulkDeleteState, setBulkDeleteState] = useState<BulkRequest | null>(null);

  const activeSet = React.useMemo(() => new Set(activeIds), [activeIds]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [dragId, setDragId] = useState<string | null>(null);
  const [disabling, setDisabling] = useState(false);
  const dragSelection = disabling ? selectedActive : selectedInactive;
  const dragCount = dragId && dragSelection.has(dragId) ? dragSelection.size : 1;

  const resetDrag = () => {
    setDragId(null);
    setDisabling(false);
  };

  const handleDrop = ({ active, over, collisions }: DragEndEvent) => {
    resetDrag();
    if (!over) return;
    const id = String(active.id);
    if (!active.data.current?.inactive) {
      if (over.id === INACTIVE_VIEWPORT) {
        const ids = draggedIds(id, filteredActiveIds, selectedActive);
        if (ids.length) requestDisable(ids);
      } else if (typeof over.id === 'string' && id !== over.id) {
        onReorderSingle(id, over.id);
      }
      return;
    }
    const ids = draggedIds(id, inactiveIds, selectedInactive);
    if (!ids.length) return;
    const target = over.id === ACTIVE_VIEWPORT
      ? undefined
      : { id: String(over.id), after: Boolean(collisions?.[0]?.data?.after) };
    onEnableMods(ids, target);
    onInspect(id);
  };

  const requestDisable = (ids: string[]) => {
    const reqSet = new Set(ids.map((i) => i.toLowerCase()));
    const dependents = activeDependents(reqSet, activeSet, diagnostics?.dependentsByMod);
    if (dependents.length) {
      setDisableGuard({ requested: [...reqSet], dependents });
      return;
    }
    onDisableMods([...reqSet]);
  };

  const transitiveCount = diagnostics?.transitiveInactiveDeps.length ?? 0;

  return (
    <main className="flex-1 min-h-0 p-2.5 grid grid-cols-1 lg:grid-cols-[1fr_auto_1.15fr_390px] gap-2.5 overflow-hidden">
      <DndContext
        sensors={sensors}
        collisionDetection={detectModDrop}
        onDragStart={({ active }) => setDragId(String(active.id))}
        onDragOver={({ over }) => setDisabling(over?.id === INACTIVE_VIEWPORT)}
        onDragEnd={handleDrop}
        onDragCancel={resetDrag}
      >
        <ModListPane
          title="Inactive"
          subtitle={disabling ? "Drop here to disable" : "Drag to Active or double-click to activate"}
          ids={inactiveIds}
          catalogById={catalogById}
          diagnostics={diagnostics}
          modMeta={modMeta}
          selectedSet={selectedInactive}
          inspectedId={inspectedId}
          emptyMessage="No inactive mods match the current filters."
          onSelect={onSelectInactive}
          onDoubleClick={(id) => onEnableMods([id])}
          headerActions={
            <BulkModActions selected={selectedInactive} catalog={catalogById} onOpen={setBulkDeleteState} />
          }
        />

        <div className="flex lg:flex-col items-center justify-center gap-1.5 py-1">
          <RailBtn
            icon={<ArrowRight className="w-4 h-4" />}
            label={`Activate (${selectedInactive.size})`}
            disabled={selectedInactive.size === 0}
            onClick={() => onEnableMods([...selectedInactive])}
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
          title="Active Load Order"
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
          headerActions={
            <div className="flex items-center gap-1">
              <BulkModActions selected={selectedActive} catalog={catalogById} onOpen={setBulkDeleteState} />
              {transitiveCount > 0 && (
                <button
                  onClick={() => onEnableMods(diagnostics!.transitiveInactiveDeps)}
                  className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer btn-transition"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                  title="Enable all inactive dependencies recursively"
                >
                  <Wand2 className="w-3 h-3" />
                  +Deps ({transitiveCount})
                </button>
              )}
              <button
                onClick={onClearToOfficial}
                className="p-1 rounded border cursor-pointer btn-transition hover:brightness-110"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
                title="Clear to Core + DLCs only"
              >
                <Eraser className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={onRevert}
                className="p-1 rounded border cursor-pointer btn-transition hover:brightness-110"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
                title="Revert to saved ModsConfig.xml"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          }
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
        inspectedId={inspectedId}
        catalogById={catalogById}
        activeSet={activeSet}
        diagnostics={diagnostics}
        userRules={userRules}
        modMeta={modMeta}
        gameMajorMinor={gameMajorMinor}
        onInspect={onInspect}
        onEnableMods={onEnableMods}
        onDisableMods={requestDisable}
        onForceDisable={onDisableMods}
        onUpdateUserRules={onUpdateUserRules}
        onUpdateModMeta={onUpdateModMeta}
        onRefresh={onRefresh}
        onToast={onToast}
      />

      {disableGuard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div
            className="w-full max-w-md rounded-lg border p-4 space-y-3 shadow-2xl"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
          >
            <h3 className="text-sm font-semibold">Active Mods Depend On Selection</h3>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              The following active mods require one or more mods you are disabling:
            </p>
            <div
              className="max-h-36 overflow-y-auto rounded border p-2 text-xs space-y-1"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              {disableGuard.dependents.map((id) => (
                <div key={id} className="font-medium">
                  {catalogById[id]?.name || id}{' '}
                  <span style={{ color: 'var(--text-muted)' }}>({id})</span>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setDisableGuard(null)}
                className="px-3 py-1.5 rounded text-xs border cursor-pointer"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onDisableMods(disableGuard.requested);
                  setDisableGuard(null);
                }}
                className="px-3 py-1.5 rounded text-xs font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
              >
                Disable Anyway
              </button>
              <button
                onClick={() => {
                  onDisableMods([...disableGuard.requested, ...disableGuard.dependents]);
                  setDisableGuard(null);
                }}
                className="px-3 py-1.5 rounded text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
              >
                Disable Both ({disableGuard.requested.length + disableGuard.dependents.length})
              </button>
            </div>
          </div>
        </div>
      )}
      {bulkDeleteState && (
        <BulkDeleteModal
          mode={bulkDeleteState.mode}
          mods={bulkDeleteState.mods}
          skippedOfficialCount={bulkDeleteState.skippedOfficialCount}
          activeSet={activeSet}
          dependentsByMod={diagnostics?.dependentsByMod || {}}
          catalogById={catalogById}
          onDisableMods={onDisableMods}
          onRefresh={onRefresh}
          onClose={() => setBulkDeleteState(null)}
          onToast={onToast}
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
