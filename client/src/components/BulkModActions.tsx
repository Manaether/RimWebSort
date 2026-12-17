import { CloudOff, Trash2 } from 'lucide-react';
import type { ModRemovalMode } from '#shared';
import type { ModRecord } from '../types';

export interface BulkRequest {
  mode: ModRemovalMode;
  mods: ModRecord[];
  skippedOfficialCount: number;
}

interface Props {
  selected: Set<string>;
  catalog: Record<string, ModRecord>;
  onOpen: (request: BulkRequest) => void;
}

export function classifySelection(selected: Set<string>, catalog: Record<string, ModRecord>) {
  const deletable: ModRecord[] = [];
  const workshop: ModRecord[] = [];
  let skippedOfficialCount = 0;
  for (const id of selected) {
    const mod = catalog[id];
    if (!mod) continue;
    if (mod.source === 'official') {
      skippedOfficialCount++;
      continue;
    }
    deletable.push(mod);
    if (mod.source === 'workshop') workshop.push(mod);
  }
  return { deletable, workshop, skippedOfficialCount };
}

export function BulkModActions({ selected, catalog, onOpen }: Props) {
  const { deletable, workshop, skippedOfficialCount } = classifySelection(selected, catalog);
  if (!deletable.length) return null;
  return (
    <div className="flex items-center gap-1">
      {workshop.length > 0 && (
        <button
          onClick={() => onOpen({ mode: 'unsubscribe', mods: workshop, skippedOfficialCount })}
          className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer btn-transition"
          style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
          title="Unsubscribe selected Workshop mods via Steam"
        >
          <CloudOff className="w-3 h-3" />
          Unsubscribe ({workshop.length})
        </button>
      )}
      <button
        onClick={() => onOpen({ mode: 'delete', mods: deletable, skippedOfficialCount })}
        className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer btn-transition"
        style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
        title="Delete selected mod folders from disk"
      >
        <Trash2 className="w-3 h-3" />
        Delete ({deletable.length})
      </button>
    </div>
  );
}
