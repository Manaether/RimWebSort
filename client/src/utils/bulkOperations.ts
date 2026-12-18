import type { ModRecord, ModUserMeta } from '../types';

export const BULK_COLOR_SWATCHES = [
  { label: 'Amber', hex: '#f59e0b' },
  { label: 'Sky', hex: '#0ea5e9' },
  { label: 'Emerald', hex: '#10b981' },
  { label: 'Rose', hex: '#f43f5e' },
  { label: 'Violet', hex: '#8b5cf6' },
  { label: 'Slate', hex: '#64748b' },
  { label: 'Orange', hex: '#f97316' },
  { label: 'Teal', hex: '#14b8a6' },
] as const;

export type BulkOperationKind =
  | 'add_tag'
  | 'remove_tag'
  | 'set_color'
  | 'clear_color'
  | 'freeze'
  | 'texture_optimize'
  | 'texture_restore';

export interface BulkSkippedTarget {
  idLower: string;
  name: string;
  reason: string;
}

export interface BulkTargetPlan {
  eligible: ModRecord[];
  skipped: BulkSkippedTarget[];
}

export function planBulkTargets(
  kind: BulkOperationKind,
  selectedIds: string[],
  catalogById: Record<string, ModRecord>,
  _modMeta?: Record<string, ModUserMeta>
): BulkTargetPlan {
  const seen = new Set<string>();
  const eligible: ModRecord[] = [];
  const skipped: BulkSkippedTarget[] = [];

  for (const rawId of selectedIds) {
    const idLower = rawId.toLowerCase();
    if (!idLower || seen.has(idLower)) continue;
    seen.add(idLower);

    const mod = catalogById[idLower];
    if (!mod) {
      skipped.push({
        idLower,
        name: idLower,
        reason: 'Mod is not installed on disk',
      });
      continue;
    }

    if (kind === 'freeze') {
      if (mod.source === 'official') {
        skipped.push({
          idLower,
          name: mod.name,
          reason: 'Official DLC/Core cannot be frozen',
        });
        continue;
      }
      if (mod.source === 'local') {
        skipped.push({
          idLower,
          name: mod.name,
          reason: 'Already a local copy',
        });
        continue;
      }
    } else if (kind === 'texture_optimize' || kind === 'texture_restore') {
      if (mod.source === 'official') {
        skipped.push({
          idLower,
          name: mod.name,
          reason: 'Official DLC/Core textures are skipped',
        });
        continue;
      }
    }

    eligible.push(mod);
  }

  return { eligible, skipped };
}

export interface BulkMetaPatchResult {
  patches: Record<string, ModUserMeta>;
  changedIds: string[];
  skippedIds: string[];
}

export function buildBulkTagPatches(
  targets: ModRecord[],
  modMeta: Record<string, ModUserMeta>,
  mode: 'add' | 'remove',
  tag: string
): BulkMetaPatchResult {
  const cleanTag = tag.trim().replace(/^#+/, '');
  const patches: Record<string, ModUserMeta> = {};
  const changedIds: string[] = [];
  const skippedIds: string[] = [];

  if (!cleanTag) {
    return {
      patches,
      changedIds,
      skippedIds: targets.map((m) => m.packageIdLower),
    };
  }

  for (const mod of targets) {
    const idLower = mod.packageIdLower;
    const prev = modMeta[idLower];
    const prevTags = prev?.tags ?? [];
    const hasTag = prevTags.includes(cleanTag);

    if (mode === 'add') {
      if (hasTag) {
        skippedIds.push(idLower);
        continue;
      }
      patches[idLower] = {
        ...(prev ?? { tags: [] }),
        tags: [...prevTags, cleanTag],
      };
      changedIds.push(idLower);
    } else {
      if (!hasTag) {
        skippedIds.push(idLower);
        continue;
      }
      patches[idLower] = {
        ...(prev ?? { tags: [] }),
        tags: prevTags.filter((t) => t !== cleanTag),
      };
      changedIds.push(idLower);
    }
  }

  return { patches, changedIds, skippedIds };
}

export function buildBulkColorPatches(
  targets: ModRecord[],
  modMeta: Record<string, ModUserMeta>,
  color?: string
): BulkMetaPatchResult {
  const normalizedColor = color?.trim() || undefined;
  const patches: Record<string, ModUserMeta> = {};
  const changedIds: string[] = [];
  const skippedIds: string[] = [];

  for (const mod of targets) {
    const idLower = mod.packageIdLower;
    const prev = modMeta[idLower];
    const prevColor = prev?.color || undefined;

    if (normalizedColor) {
      if (prevColor === normalizedColor) {
        skippedIds.push(idLower);
        continue;
      }
      patches[idLower] = {
        ...(prev ?? { tags: [] }),
        tags: [...(prev?.tags ?? [])],
        color: normalizedColor,
      };
      changedIds.push(idLower);
    } else {
      if (!prevColor) {
        skippedIds.push(idLower);
        continue;
      }
      const { color: _removed, ...rest } = prev ?? { tags: [] };
      patches[idLower] = {
        ...rest,
        tags: [...(prev?.tags ?? [])],
      };
      changedIds.push(idLower);
    }
  }

  return { patches, changedIds, skippedIds };
}

export type BulkQueueItemStatus = 'running' | 'done' | 'skipped' | 'error';

export interface BulkQueueResult {
  succeeded: number;
  skipped: number;
  failed: number;
  errors: Array<{ index: number; message: string }>;
}

export async function runBulkQueue<T>(
  items: T[],
  taskFn: (item: T) => Promise<string | void>,
  hooks: {
    onItemUpdate?: (index: number, status: BulkQueueItemStatus, detail?: string) => void;
    isCancelled?: () => boolean;
  } = {}
): Promise<BulkQueueResult> {
  let succeeded = 0;
  let skipped = 0;
  let failed = 0;
  const errors: Array<{ index: number; message: string }> = [];

  for (let i = 0; i < items.length; i++) {
    if (hooks.isCancelled?.()) {
      for (let j = i; j < items.length; j++) {
        hooks.onItemUpdate?.(j, 'skipped', 'Cancelled');
        skipped++;
      }
      break;
    }

    hooks.onItemUpdate?.(i, 'running');
    try {
      const detail = await taskFn(items[i]);
      hooks.onItemUpdate?.(i, 'done', detail || undefined);
      succeeded++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      hooks.onItemUpdate?.(i, 'error', message);
      failed++;
      errors.push({ index: i, message });
    }
  }

  return { succeeded, skipped, failed, errors };
}
