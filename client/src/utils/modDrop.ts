import { closestCenter, pointerWithin, type CollisionDetection } from '@dnd-kit/core';

// Package IDs are strings, so the viewport cannot collide with a mod ID.
export const ACTIVE_VIEWPORT = -1;
export const INACTIVE_VIEWPORT = -2;

export interface Insertion {
  id: string;
  after: boolean;
}

export const detectModDrop: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const inactive = hits.find(hit => hit.id === INACTIVE_VIEWPORT);
  if (inactive) return args.active.data.current?.inactive ? [] : [inactive];

  // Virtualized rows in the overscan area can extend outside the viewport.
  const viewport = hits.find(hit => hit.id === ACTIVE_VIEWPORT);
  if (!viewport) return [];

  if (!args.active.data.current?.inactive) {
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter(c => typeof c.id === 'string'),
    });
  }

  const row = hits.find(hit => hit.id !== ACTIVE_VIEWPORT);
  if (!row) return [viewport];
  const rect = args.droppableRects.get(row.id)!;
  const after = args.pointerCoordinates!.y >= rect.top + rect.height / 2;
  return [{ ...row, data: { ...row.data, after } }];
};

export function draggedIds(id: string, visible: string[], selected: Set<string>) {
  if (!visible.includes(id)) return [];
  return selected.has(id) ? visible.filter(item => selected.has(item)) : [id];
}

export function insertMods(active: string[], ids: string[], target?: Insertion) {
  const current = new Set(active);
  const added = [...new Set(ids.map(id => id.toLowerCase()))].filter(id => !current.has(id));
  const index = target ? active.indexOf(target.id) : active.length;
  if (!added.length || index < 0) return active;
  const next = [...active];
  next.splice(index + (target?.after ? 1 : 0), 0, ...added);
  return next;
}
