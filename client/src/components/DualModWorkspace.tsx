import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpToLine,
  CloudOff,
  Eraser,
  RotateCcw,
  Trash2,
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
  onEnableMods: (ids: string[]) => void;
  onDisableMods: (ids: string[]) => void;
  onMoveBlock: (ids: string[], dir: 'up' | 'down' | 'top' | 'bottom') => void;
  onReorderSingle: (fromId: string, toId: string) => void;
  onClearToOfficial: () => void;
  onRevert: () => void;
  onUpdateUserRules: (rules: UserRulesFile) => Promise<void>;
  onUpdateModMeta: (idLower: string, meta: ModUserMeta) => Promise<void>;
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
  const [bulkDeleteState, setBulkDeleteState] = useState<{
    mode: 'unsubscribe' | 'delete';
    mods: ModRecord[];
    skippedOfficialCount: number;
  } | null>(null);

  const activeSet = React.useMemo(() => new Set(activeIds), [activeIds]);

  const openBulkModal = (selectedIds: Set<string>, mode: 'unsubscribe' | 'delete') => {
    const targetMods: ModRecord[] = [];
    let skippedOfficialCount = 0;
    for (const id of selectedIds) {
      const m = catalogById[id];
      if (!m) continue;
      if (m.source === 'official') {
        skippedOfficialCount++;
      } else if (mode === 'unsubscribe') {
        if (m.source === 'workshop') targetMods.push(m);
      } else {
        targetMods.push(m);
      }
    }
    if (targetMods.length === 0) return;
    setBulkDeleteState({ mode, mods: targetMods, skippedOfficialCount });
  };

  const countSelectedSources = (selectedIds: Set<string>) => {
    let workshopCount = 0;
    let deletableCount = 0;
    for (const id of selectedIds) {
      const m = catalogById[id];
      if (!m || m.source === 'official') continue;
      deletableCount++;
      if (m.source === 'workshop') workshopCount++;
    }
    return { workshopCount, deletableCount };
  };

  const inactiveCounts = countSelectedSources(selectedInactive);
  const activeCounts = countSelectedSources(selectedActive);

  const requestDisable = (ids: string[]) => {
    const reqSet = new Set(ids.map((i) => i.toLowerCase()));
    const dependents = new Set<string>();
    for (const id of reqSet) {
      for (const dep of diagnostics?.dependentsByMod[id] || []) {
        if (activeSet.has(dep) && !reqSet.has(dep)) {
          dependents.add(dep);
        }
      }
    }
    if (dependents.size > 0) {
      setDisableGuard({ requested: [...reqSet], dependents: [...dependents] });
      return;
    }
    onDisableMods([...reqSet]);
  };

  const transitiveCount = diagnostics?.transitiveInactiveDeps.length ?? 0;

  return (
    <main className="flex-1 min-h-0 p-2.5 grid grid-cols-1 lg:grid-cols-[1fr_auto_1.15fr_390px] gap-2.5 overflow-hidden">
      <ModListPane
        title="Inactive"
        subtitle="Double-click or select to activate"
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
          inactiveCounts.deletableCount > 0 ? (
            <div className="flex items-center gap-1">
              {inactiveCounts.workshopCount > 0 && (
                <button
                  onClick={() => openBulkModal(selectedInactive, 'unsubscribe')}
                  className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer btn-transition"
                  style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                  title="Unsubscribe selected inactive Workshop mods via Steam"
                >
                  <CloudOff className="w-3 h-3" />
                  Unsubscribe ({inactiveCounts.workshopCount})
                </button>
              )}
              <button
                onClick={() => openBulkModal(selectedInactive, 'delete')}
                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer btn-transition"
                style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                title="Delete selected inactive mod folders from disk"
              >
                <Trash2 className="w-3 h-3" />
                Delete ({inactiveCounts.deletableCount})
              </button>
            </div>
          ) : undefined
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
        subtitle="Drag handle or Alt+Up/Down to reorder"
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
        onReorder={onReorderSingle}
        headerActions={
          <div className="flex items-center gap-1">
            {activeCounts.workshopCount > 0 && (
              <button
                onClick={() => openBulkModal(selectedActive, 'unsubscribe')}
                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer btn-transition"
                style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                title="Unsubscribe selected active Workshop mods via Steam"
              >
                <CloudOff className="w-3 h-3" />
                Unsubscribe ({activeCounts.workshopCount})
              </button>
            )}
            {activeCounts.deletableCount > 0 && (
              <button
                onClick={() => openBulkModal(selectedActive, 'delete')}
                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer btn-transition"
                style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                title="Delete selected active mod folders from disk"
              >
                <Trash2 className="w-3 h-3" />
                Delete ({activeCounts.deletableCount})
              </button>
            )}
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
