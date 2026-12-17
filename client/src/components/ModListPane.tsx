import React, { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import type {
  DiagnosticsResult,
  ModRecord,
  ModUserMeta,
} from '../types';
import { ModRow } from './ModRow';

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
  emptyMessage: string;
  onSelect: (idLower: string, e: React.MouseEvent) => void;
  onDoubleClick: (idLower: string) => void;
  onReorder?: (fromId: string, toId: string) => void;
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
  emptyMessage,
  onSelect,
  onDoubleClick,
  onReorder,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  const rowVirtualizer = useVirtualizer({
    count: ids.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 34,
    overscan: 14,
  });

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id && onReorder) {
      onReorder(String(active.id), String(over.id));
    }
  };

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
        const idLower = ids[virtualRow.index];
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
            />
          </div>
        );
      })}
    </div>
  );

  return (
    <section
      className="flex flex-col min-w-0 min-h-0 rounded-lg border overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div
        className="px-3 py-2 border-b flex items-center justify-between gap-2 shrink-0"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider">{title}</h2>
            <span
              className="text-[11px] font-medium px-1.5 py-0.2 rounded tabular-nums"
              style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
            >
              {ids.length}
            </span>
          </div>
          {subtitle && (
            <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
              {subtitle}
            </p>
          )}
        </div>
        {headerActions && <div className="flex items-center gap-1">{headerActions}</div>}
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto overflow-x-hidden min-h-0">
        {ids.length === 0 ? (
          <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            {emptyMessage}
          </div>
        ) : sortable ? (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              {listContent}
            </SortableContext>
          </DndContext>
        ) : (
          listContent
        )}
      </div>
    </section>
  );
};
