import { describe, expect, it } from 'vitest';
import { emptyHistory, reduceLoadOrder } from './useLoadOrder';
import { draggedIds } from '../utils/modDrop';

describe('reduceLoadOrder reorder', () => {
  it('reorders single and multi-row blocks and restores exact order in one undo/redo step', () => {
    const initial = ['a', 'b', 'c', 'd', 'e'];
    const s0 = reduceLoadOrder(emptyHistory, { type: 'reset', ids: initial });

    // Single row up
    const s1 = reduceLoadOrder(s0, { type: 'reorder', ids: ['d'], targetId: 'b' });
    expect(s1.activeIds).toEqual(['a', 'd', 'b', 'c', 'e']);
    expect(s1.past).toEqual([initial]);

    // Single row down
    const s2 = reduceLoadOrder(s1, { type: 'reorder', ids: ['d'], targetId: 'c' });
    expect(s2.activeIds).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(s2.past).toEqual([initial, ['a', 'd', 'b', 'c', 'e']]);

    // Noncontiguous multi-row down in one undoable step
    const s3 = reduceLoadOrder(s2, {
      type: 'reorder',
      ids: ['a', 'd'],
      targetId: 'c',
      anchorId: 'a',
    });
    expect(s3.activeIds).toEqual(['b', 'c', 'a', 'd', 'e']);
    expect(s3.past).toHaveLength(3);

    // One-step undo restores exact pre-drag order, redo restores post-drag order
    const undone = reduceLoadOrder(s3, { type: 'undo' });
    expect(undone.activeIds).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(undone.future).toEqual([['b', 'c', 'a', 'd', 'e']]);

    const redone = reduceLoadOrder(undone, { type: 'redo' });
    expect(redone.activeIds).toEqual(['b', 'c', 'a', 'd', 'e']);
    expect(redone.future).toEqual([]);
  });

  it('reorders filtered visible rows while keeping hidden rows in place', () => {
    const initial = ['h1', 'a', 'h2', 'b', 'h3', 'c'];
    const s0 = reduceLoadOrder(emptyHistory, { type: 'reset', ids: initial });
    const visible = ['a', 'b', 'c'];
    const selected = new Set(['h1', 'b', 'c']);
    const moved = draggedIds('c', visible, selected);

    const s1 = reduceLoadOrder(s0, {
      type: 'reorder',
      ids: moved,
      targetId: 'a',
      anchorId: 'c',
    });
    expect(s1.activeIds).toEqual(['h1', 'b', 'c', 'a', 'h2', 'h3']);
    expect(reduceLoadOrder(s1, { type: 'undo' }).activeIds).toEqual(initial);
  });

  it('pushes zero undo entries on no-op or cancelled drops and clears stale future on valid reorder', () => {
    const s0 = reduceLoadOrder(emptyHistory, { type: 'reset', ids: ['a', 'b', 'c', 'd'] });
    const s1 = reduceLoadOrder(s0, { type: 'reorder', ids: ['a', 'b'], targetId: 'd' });
    expect(s1.activeIds).toEqual(['c', 'd', 'a', 'b']);

    const undone = reduceLoadOrder(s1, { type: 'undo' });
    expect(undone.future).toEqual([['c', 'd', 'a', 'b']]);

    // Dropping onto a selected row is a no-op and preserves state reference and future
    expect(
      reduceLoadOrder(undone, { type: 'reorder', ids: ['a', 'c'], targetId: 'c' })
    ).toBe(undone);

    // Dropping where result equals active order (cancellation / no movement) is a no-op
    expect(
      reduceLoadOrder(undone, { type: 'reorder', ids: ['a', 'b'], targetId: 'c', after: false })
    ).toBe(undone);

    // Missing target or empty ids is a no-op
    expect(reduceLoadOrder(undone, { type: 'reorder', ids: [], targetId: 'c' })).toBe(undone);
    expect(reduceLoadOrder(undone, { type: 'reorder', ids: ['a'], targetId: 'missing' })).toBe(undone);

    // Valid reorder pushes one past entry and clears future
    const s2 = reduceLoadOrder(undone, { type: 'reorder', ids: ['d'], targetId: 'b' });
    expect(s2.activeIds).toEqual(['a', 'd', 'b', 'c']);
    expect(s2.past).toEqual([['a', 'b', 'c', 'd']]);
    expect(s2.future).toEqual([]);
  });
});
