import { CloudOff, Layers, Trash2 } from 'lucide-react';
import type { ModRemovalMode } from '#shared';
import type { ModRecord, ModUserMeta } from '../types';

export interface BulkRequest {
  mode: ModRemovalMode;
  mods: ModRecord[];
  skippedOfficialCount: number;
  skippedLockedCount?: number;
}

interface Props {
  selected: Set<string>;
  catalog: Record<string, ModRecord>;
  modMeta?: Record<string, ModUserMeta>;
  onOpen: (request: BulkRequest) => void;
  onOpenBulkOps?: (selectedIds: string[]) => void;
}

export function classifySelection(
  selected: Set<string>,
  catalog: Record<string, ModRecord>,
  modMeta?: Record<string, ModUserMeta>
): {
  deletable: ModRecord[];
  workshop: ModRecord[];
  skippedOfficialCount: number;
  skippedLockedCount?: number;
} {
  const deletable: ModRecord[] = [];
  const workshop: ModRecord[] = [];
  let skippedOfficialCount = 0;
  let skippedLockedCount = 0;
  for (const id of selected) {
    const mod = catalog[id];
    if (!mod) continue;
    if (mod.source === 'official') {
      skippedOfficialCount++;
      continue;
    }
    if (modMeta?.[id]?.protection?.lockDelete) {
      skippedLockedCount++;
      continue;
    }
    deletable.push(mod);
    if (mod.source === 'workshop') workshop.push(mod);
  }
  if (modMeta !== undefined) {
    return { deletable, workshop, skippedOfficialCount, skippedLockedCount };
  }
  return { deletable, workshop, skippedOfficialCount };
}

export function BulkModActions({ selected, catalog, modMeta, onOpen, onOpenBulkOps }: Props) {
  const { deletable, workshop, skippedOfficialCount, skippedLockedCount } = classifySelection(
    selected,
    catalog,
    modMeta
  );
  const hasBulkOps = Boolean(onOpenBulkOps && selected.size > 0);
  if (!deletable.length && !hasBulkOps) return null;
  return (
    <div className="flex items-center flex-wrap gap-1 w-full">
      <span className="mr-auto px-1 tabular-nums">{selected.size} selected</span>
      {hasBulkOps && (
        <button
          onClick={() => onOpenBulkOps!([...selected])}
          className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer btn-transition"
          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
          title="Bulk tag, color, freeze, or optimize textures for selected mods"
        >
          <Layers className="w-3 h-3" />
          Bulk edit
        </button>
      )}
      {deletable.length > 0 && workshop.length > 0 && (
        <button
          onClick={() =>
            onOpen({ mode: 'unsubscribe', mods: workshop, skippedOfficialCount, skippedLockedCount })
          }
          className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer btn-transition"
          style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
          title="Unsubscribe selected Workshop mods via Steam"
          aria-label={`Unsubscribe (${workshop.length})`}
        >
          <CloudOff className="w-3 h-3" />
          <span className="@max-[420px]:sr-only">Unsubscribe</span> ({workshop.length})
        </button>
      )}
      {deletable.length > 0 && (
        <button
          onClick={() =>
            onOpen({ mode: 'delete', mods: deletable, skippedOfficialCount, skippedLockedCount })
          }
          className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer btn-transition"
          style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
          title="Delete selected mod folders from disk"
          aria-label={`Delete (${deletable.length})`}
        >
          <Trash2 className="w-3 h-3" />
          <span className="@max-[420px]:sr-only">Delete</span> ({deletable.length})
        </button>
      )}
    </div>
  );
}
