import React, { useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useDndContext, useDroppable } from '@dnd-kit/core';
import { ACTIVE_VIEWPORT, INACTIVE_VIEWPORT } from '../utils/modDrop';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { Check, ChevronDown, ChevronRight, Pencil, Trash2, X } from 'lucide-react';
import type {
  DiagnosticsResult,
  ModGroup,
  ModRecord,
  ModUserMeta,
} from '../types';
import { buildGroupedListRows, type ModListRenderRow } from '../utils/modGroups';
import { ModRow } from './ModRow';

const ROW_HEIGHT = 34;

interface ModListPaneProps {
  title: string;
  subtitle?: string;
  ids: string[];
  totalActiveIds?: string[];
  catalogById: Record<string, ModRecord>;
  diagnostics: DiagnosticsResult | null;
  modMeta: Record<string, ModUserMeta>;
  selectedSet: Set<string>;
  inspectedId: string;
  sortable?: boolean;
  headerActions?: React.ReactNode;
  extraControls?: React.ReactNode;
  selectionActions?: React.ReactNode;
  emptyMessage: string;
  onSelect: (idLower: string, e: React.MouseEvent) => void;
  onDoubleClick: (idLower: string) => void;
  onRowContextMenu?: (
    idLower: string,
    anchor: { x: number; y: number },
    triggerEl?: HTMLElement | null
  ) => void;
  groups?: ModGroup[];
  hasActiveFilter?: boolean;
  onToggleGroupCollapsed?: (groupId: string) => void;
  onRenameGroup?: (groupId: string, name: string) => void;
  onDeleteGroup?: (groupId: string) => void;
  onToggleFavorite?: (idLower: string) => void;
}

export const ModListPane: React.FC<ModListPaneProps> = ({
  title,
  subtitle,
  ids,
  totalActiveIds,
  catalogById,
  diagnostics,
  modMeta,
  selectedSet,
  inspectedId,
  sortable,
  headerActions,
  extraControls,
  selectionActions,
  emptyMessage,
  onSelect,
  onDoubleClick,
  onRowContextMenu,
  groups,
  hasActiveFilter,
  onToggleGroupCollapsed,
  onRenameGroup,
  onDeleteGroup,
  onToggleFavorite,
}) => {
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const { node, setNodeRef, active, over } = useDroppable({
    id: sortable ? ACTIVE_VIEWPORT : INACTIVE_VIEWPORT,
  });
  const receiving = sortable
    ? active?.data.current?.inactive && over !== null
    : over?.id === INACTIVE_VIEWPORT;

  const rows = React.useMemo(
    () =>
      buildGroupedListRows(ids, totalActiveIds ?? ids, groups ?? [], {
        hideEmptyGroups: hasActiveFilter,
      }),
    [ids, totalActiveIds, groups, hasActiveFilter]
  );

  const visibleModIds = React.useMemo(
    () =>
      rows
        .filter((r): r is Extract<ModListRenderRow, { kind: 'mod' }> => r.kind === 'mod')
        .map((r) => r.idLower),
    [rows]
  );

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => node.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 14,
  });

  const activeRankMap = React.useMemo(() => {
    if (!totalActiveIds) return null;
    const m = new Map<string, number>();
    totalActiveIds.forEach((id, idx) => m.set(id, idx));
    return m;
  }, [totalActiveIds]);

  const listContent = (
    <div
      style={{
        height: `${rowVirtualizer.getTotalSize()}px`,
        width: '100%',
        position: 'relative',
      }}
    >
      {rowVirtualizer.getVirtualItems().map((virtualRow) => {
        const row = rows[virtualRow.index];
        if (!row) return null;

        if (row.kind === 'group') {
          const { group, visibleCount, totalCount } = row;
          const isRenaming = renamingGroupId === group.id;
          return (
            <div
              key={`group:${group.id}`}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start}px)`,
              }}
            >
              <div
                className="h-[34px] px-2 flex items-center gap-1.5 border-b text-xs select-none"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <button
                  type="button"
                  onClick={() => onToggleGroupCollapsed?.(group.id)}
                  aria-expanded={!group.collapsed}
                  aria-label={group.collapsed ? `Expand ${group.name}` : `Collapse ${group.name}`}
                  className="p-0.5 rounded hover:bg-white/10 cursor-pointer shrink-0"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {group.collapsed ? (
                    <ChevronRight className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {group.color && (
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: group.color }}
                    aria-hidden="true"
                  />
                )}

                {isRenaming ? (
                  <div className="flex-1 flex items-center gap-1 min-w-0">
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const trimmed = renameDraft.trim();
                          if (trimmed) onRenameGroup?.(group.id, trimmed);
                          setRenamingGroupId(null);
                          setRenameDraft('');
                        } else if (e.key === 'Escape') {
                          setRenamingGroupId(null);
                          setRenameDraft('');
                        }
                      }}
                      autoFocus
                      className="flex-1 min-w-0 px-1.5 py-0.5 rounded text-xs border outline-none"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = renameDraft.trim();
                        if (trimmed) onRenameGroup?.(group.id, trimmed);
                        setRenamingGroupId(null);
                        setRenameDraft('');
                      }}
                      aria-label="Confirm group rename"
                      className="p-0.5 rounded cursor-pointer"
                      style={{ color: 'var(--success)' }}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingGroupId(null);
                        setRenameDraft('');
                      }}
                      aria-label="Cancel group rename"
                      className="p-0.5 rounded cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onToggleGroupCollapsed?.(group.id)}
                      className="flex-1 min-w-0 text-left font-semibold truncate cursor-pointer"
                    >
                      {group.name}
                    </button>
                    <span
                      className="text-[10px] font-medium px-1.5 py-0.2 rounded tabular-nums shrink-0"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {visibleCount !== totalCount ? `${visibleCount}/${totalCount}` : visibleCount}
                    </span>
                    {onRenameGroup && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenamingGroupId(group.id);
                          setRenameDraft(group.name);
                        }}
                        aria-label={`Rename group ${group.name}`}
                        title="Rename group"
                        className="p-0.5 rounded hover:bg-white/10 cursor-pointer shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                    )}
                    {onDeleteGroup && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteGroup(group.id);
                        }}
                        aria-label={`Delete group ${group.name}`}
                        title="Delete group"
                        className="p-0.5 rounded hover:bg-white/10 cursor-pointer shrink-0"
                        style={{ color: 'var(--danger)' }}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        }

        if (row.kind === 'ungrouped') {
          return (
            <div
              key="ungrouped"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start}px)`,
              }}
            >
              <div
                className="h-[34px] px-2 flex items-center justify-between gap-2 border-b text-[11px] font-semibold uppercase tracking-wider select-none"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                <span>Ungrouped</span>
                <span
                  className="text-[10px] font-medium px-1.5 py-0.2 rounded tabular-nums"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {row.visibleCount !== row.totalCount
                    ? `${row.visibleCount}/${row.totalCount}`
                    : row.visibleCount}
                </span>
              </div>
            </div>
          );
        }

        const idLower = row.idLower;
        const mod = catalogById[idLower];
        const issues = diagnostics?.issuesByMod[idLower] || [];
        const versionStatus = diagnostics?.versionStatusByMod[idLower];
        const replacement = diagnostics?.replacementsByMod[idLower];
        const meta = modMeta[idLower];
        const rank = activeRankMap ? activeRankMap.get(idLower) : undefined;

        return (
          <div
            key={idLower}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${virtualRow.start}px)`,
            }}
          >
            <ModRow
              idLower={idLower}
              mod={mod}
              index={rank}
              sortable={sortable}
              isSelected={selectedSet.has(idLower)}
              isInspected={inspectedId === idLower}
              issues={issues}
              versionStatus={versionStatus}
              replacement={replacement}
              meta={meta}
              onClick={(e) => onSelect(idLower, e)}
              onDoubleClick={() => onDoubleClick(idLower)}
              onToggleFavorite={onToggleFavorite ? () => onToggleFavorite(idLower) : undefined}
              onContextMenu={
                onRowContextMenu
                  ? (e) => {
                      if (!selectedSet.has(idLower)) {
                        onSelect(idLower, e);
                      }
                      onRowContextMenu(
                        idLower,
                        { x: e.clientX, y: e.clientY },
                        e.currentTarget
                      );
                    }
                  : undefined
              }
              onKeyboardContextMenu={
                onRowContextMenu
                  ? (anchor, triggerEl) => {
                      onRowContextMenu(idLower, anchor, triggerEl);
                    }
                  : undefined
              }
            />
          </div>
        );
      })}
    </div>
  );

  return (
    <section
      className="@container flex flex-col min-w-0 min-h-0 rounded-lg border overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: receiving ? 'var(--accent)' : 'var(--border-subtle)',
      }}
    >
      <div
        className="pl-3 pr-2 py-2 border-b flex flex-wrap items-center justify-between gap-1 shrink-0"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-[13px] font-semibold">{title}</h2>
            <span
              className="text-[11px] font-medium px-1.5 py-0.2 rounded tabular-nums"
              style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
            >
              {ids.length}
            </span>
          </div>
        </div>
        {headerActions && <div className="ml-auto flex items-center gap-0.5">{headerActions}</div>}
      </div>
      {extraControls && <div className="px-2 py-1 border-b border-[var(--border-subtle)]">{extraControls}</div>}

      <div ref={setNodeRef} className="relative flex-1 overflow-y-auto overflow-x-hidden min-h-0">
        {rows.length === 0 ? (
          <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            {receiving ? (sortable ? 'Drop here to activate' : 'Drop here to disable') : emptyMessage}
          </div>
        ) : sortable ? (
          <SortableContext items={visibleModIds} strategy={verticalListSortingStrategy}>
            {listContent}
            {receiving && <InsertionLine rows={rows} />}
          </SortableContext>
        ) : (
          listContent
        )}
      </div>
      <footer className="flex items-center min-h-10 shrink-0 px-2 py-1 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
        {selectedSet.size > 0 && selectionActions && !receiving ? selectionActions : (
          <span className="px-1">{receiving ? (sortable ? 'Drop here to activate' : 'Drop here to disable') : subtitle}</span>
        )}
      </footer>
    </section>
  );
};

function InsertionLine({ rows }: { rows: ModListRenderRow[] }) {
  const { collisions } = useDndContext();
  const hit = collisions?.[0];
  if (!hit) return null;
  let index: number;
  if (hit.id === ACTIVE_VIEWPORT) {
    index = rows.length;
  } else {
    const rowIdx = rows.findIndex((r) => r.kind === 'mod' && r.idLower === String(hit.id));
    if (rowIdx < 0) return null;
    index = rowIdx + Number(hit.data?.after);
  }
  return (
    <div
      className="absolute inset-x-0 pointer-events-none z-10 h-0.5"
      style={{ top: Math.max(0, index * ROW_HEIGHT - 2), backgroundColor: 'var(--accent)' }}
    />
  );
}
