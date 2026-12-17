import { describe, expect, it } from 'vitest';
import { ACTIVE_VIEWPORT, INACTIVE_VIEWPORT, detectModDrop, draggedIds, insertMods } from '../utils/modDrop';
import { emptyHistory, reduceLoadOrder } from '../hooks/useLoadOrder';

describe('mod list drag and drop', () => {
  it('drops the visible selection in list order or just the unselected row', () => {
    const visible = ['a', 'b', 'c'];
    const selected = new Set(['c', 'hidden', 'a']);
    expect(draggedIds('c', visible, selected)).toEqual(['a', 'c']);
    expect(draggedIds('b', visible, selected)).toEqual(['b']);
    expect(draggedIds('hidden', visible, selected)).toEqual([]);
  });

  it('anchors in the full load order, skips duplicates and undoes the entire drop', () => {
    const activeIds = ['hidden', 'target', 'tail'];
    const next = insertMods(activeIds, ['a', 'B', 'a', 'tail'], { id: 'target', after: false });
    expect(next).toEqual(['hidden', 'a', 'b', 'target', 'tail']);
    const changed = reduceLoadOrder({ ...emptyHistory, activeIds }, { type: 'commit', ids: next });
    expect(reduceLoadOrder(changed, { type: 'undo' }).activeIds).toEqual(activeIds);
    expect(insertMods(activeIds, ['a'], { id: 'target', after: true }))
      .toEqual(['hidden', 'target', 'a', 'tail']);
  });

  it('appends on blank space, including an empty list, and ignores stale targets', () => {
    expect(insertMods([], ['a'])).toEqual(['a']);
    expect(insertMods(['first'], ['a'])).toEqual(['first', 'a']);
    expect(insertMods(['first'], ['a'], { id: 'gone', after: true })).toEqual(['first']);
  });

  function detect(x: number, y: number, inactive = true) {
    const rect = (top: number, height: number) => ({
      top, height, bottom: top + height, left: 100, right: 300, width: 200,
    });
    return detectModDrop({
      active: {
        id: 'source', data: { current: { inactive } },
        rect: { current: { initial: null, translated: null } },
      },
      collisionRect: rect(y, 34),
      pointerCoordinates: { x, y },
      droppableContainers: [INACTIVE_VIEWPORT, ACTIVE_VIEWPORT, 'row', 'overscan'].map(id => ({
        id, key: id, disabled: false, node: { current: null }, rect: { current: null }, data: { current: {} },
      })),
      droppableRects: new Map<string | number, ReturnType<typeof rect>>([
        [INACTIVE_VIEWPORT, { ...rect(100, 200), left: -150, right: 50 }],
        [ACTIVE_VIEWPORT, rect(100, 200)], ['row', rect(100, 34)], ['overscan', rect(66, 34)],
      ]),
    });
  }

  it('disables only when an active mod is dropped inside the inactive viewport', () => {
    expect(detect(10, 110, false)[0].id).toBe(INACTIVE_VIEWPORT);
    expect(detect(10, 260, false)[0].id).toBe(INACTIVE_VIEWPORT);
    expect(detect(10, 110, true)).toEqual([]);
    expect(detect(70, 110, false)).toEqual([]);
    expect(detect(180, 110, false)[0].id).toBe('row');
  });

  it('disables the visible active selection in one undoable step', () => {
    const activeIds = ['first', 'hidden', 'second', 'last'];
    const ids = draggedIds('second', ['first', 'second', 'last'], new Set(['first', 'hidden', 'second']));
    const changed = reduceLoadOrder({ ...emptyHistory, activeIds }, { type: 'disable', ids });
    expect(changed.activeIds).toEqual(['hidden', 'last']);
    expect(reduceLoadOrder(changed, { type: 'undo' }).activeIds).toEqual(activeIds);
  });

  it('uses the pointer half and ignores virtual rows beyond the active viewport', () => {
    expect(detect(180, 110)[0]).toMatchObject({ id: 'row', data: { after: false } });
    expect(detect(180, 125)[0]).toMatchObject({ id: 'row', data: { after: true } });
    expect(detect(180, 250)[0].id).toBe(ACTIVE_VIEWPORT);
    expect(detect(180, 90)).toEqual([]);
    expect(detect(50, 110)).toEqual([]);
  });
});
