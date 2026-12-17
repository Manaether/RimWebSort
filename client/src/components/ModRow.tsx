import React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertTriangle,
  GripVertical,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type {
  DiagnosticIssue,
  ModRecord,
  ModUserMeta,
  ReplacementHint,
  VersionCompatibilityStatus,
} from '../types';

interface ModRowProps {
  idLower: string;
  mod?: ModRecord;
  index?: number;
  sortable?: boolean;
  isSelected: boolean;
  isInspected: boolean;
  issues: DiagnosticIssue[];
  versionStatus?: VersionCompatibilityStatus;
  replacement?: ReplacementHint;
  meta?: ModUserMeta;
  onClick: (e: React.MouseEvent) => void;
  onDoubleClick: () => void;
}

const SOURCE_BADGE: Record<string, { label: string; color: string; bg: string }> = {
  official: { label: 'DLC', color: 'var(--accent)', bg: 'rgba(226, 160, 63, 0.14)' },
  local: { label: 'LOC', color: 'var(--info)', bg: 'var(--info-bg)' },
  workshop: { label: 'WS', color: 'var(--text-muted)', bg: 'var(--bg-elevated)' },
};

export const ModRow: React.FC<ModRowProps> = ({
  idLower,
  mod,
  index,
  sortable,
  isSelected,
  isInspected,
  issues,
  versionStatus,
  replacement,
  meta,
  onClick,
  onDoubleClick,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: idLower,
    data: { inactive: !sortable },
    disabled: { droppable: !sortable },
  });

  const isOutdated = versionStatus === 'outdated';
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
    backgroundColor: isSelected
      ? 'var(--bg-selected)'
      : isInspected
        ? 'var(--bg-hover)'
        : isOutdated
          ? 'var(--outdated-row-bg)'
          : 'transparent',
    borderColor: isInspected ? 'var(--accent)' : 'var(--border-subtle)',
    boxShadow: isOutdated ? 'inset 2px 0 0 var(--outdated-row-accent)' : undefined,
  };

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarning = issues.some((i) => i.severity === 'warning');
  const src = mod ? SOURCE_BADGE[mod.source] : { label: 'MIS', color: 'var(--danger)', bg: 'var(--danger-bg)' };

  return (
    <div
      ref={setNodeRef}
      {...(!sortable ? attributes : {})}
      {...listeners}
      style={style}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      className="h-[34px] px-2 flex items-center gap-1.5 border-b text-xs select-none hover:bg-white/[0.03] cursor-grab active:cursor-grabbing"
    >
      {sortable ? (
        <button
          type="button"
          {...attributes}
          onClick={(e) => e.stopPropagation()}
          className="touch-none cursor-grab active:cursor-grabbing p-0.5 -ml-0.5 rounded hover:bg-white/10 shrink-0"
          style={{ color: 'var(--text-muted)' }}
          title="Drag to reorder or move to Inactive to disable"
        >
          <GripVertical className="w-3.5 h-3.5" />
        </button>
      ) : (
        <span className="touch-none shrink-0" title="Drag to activate" style={{ color: 'var(--text-muted)' }}>
          <GripVertical className="w-3.5 h-3.5" />
        </span>
      )}

      {index !== undefined && (
        <span
          className="w-7 text-right text-[11px] tabular-nums shrink-0"
          style={{ color: 'var(--text-muted)' }}
        >
          {index + 1}
        </span>
      )}

      <span
        className="text-[10px] font-semibold px-1 py-0.5 rounded shrink-0"
        style={{ backgroundColor: src.bg, color: src.color }}
      >
        {src.label}
      </span>

      <span
        className="truncate flex-1 font-medium"
        style={{
          color: !mod
            ? 'var(--danger)'
            : hasError
              ? 'var(--danger)'
              : isOutdated
                ? 'var(--outdated-row-text)'
                : 'var(--text-primary)',
        }}
        title={mod ? `${mod.name} (${mod.packageId})` : idLower}
      >
        {mod ? mod.name : idLower}
      </span>

      {meta?.tags && meta.tags.length > 0 && (
        <span
          className="hidden xl:inline text-[10px] px-1 rounded truncate max-w-[70px]"
          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
        >
          #{meta.tags[0]}
        </span>
      )}

      {replacement && (
        <span title={`Upgrade available: ${replacement.newName}`} style={{ color: 'var(--info)' }}>
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
        </span>
      )}

      {versionStatus === 'outdated' && (
        <span
          className="text-[10px] font-medium px-1 rounded tabular-nums shrink-0"
          style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
          title={`Supported versions: ${mod?.supportedVersions.join(', ')}`}
        >
          {mod?.supportedVersions[mod.supportedVersions.length - 1] || 'Old'}
        </span>
      )}

      {hasError && (
        <span title={issues.find((i) => i.severity === 'error')?.message} style={{ color: 'var(--danger)' }}>
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
        </span>
      )}
      {!hasError && hasWarning && (
        <span title={issues.find((i) => i.severity === 'warning')?.message} style={{ color: 'var(--warning)' }}>
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        </span>
      )}
    </div>
  );
};
