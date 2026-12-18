import { describe, expect, it } from 'vitest';
import { draggedIds, reorderMods } from './modDrop';

describe('reorderMods', () => {
  it('moves a single row up and down', () => {
    const active = ['a', 'b', 'c', 'd'];

    expect(reorderMods(active, ['c'], 'b')).toEqual(['a', 'c', 'b', 'd']);
    expect(reorderMods(active, ['b'], 'c')).toEqual(['a', 'c', 'b', 'd']);
    expect(reorderMods(active, ['d'], 'a')).toEqual(['d', 'a', 'b', 'c']);
    expect(reorderMods(active, ['a'], 'd')).toEqual(['b', 'c', 'd', 'a']);
  });

  it('moves a contiguous multi-row block up and down while preserving list order', () => {
    const active = ['a', 'b', 'c', 'd', 'e'];

    expect(reorderMods(active, ['b', 'c'], 'd')).toEqual(['a', 'd', 'b', 'c', 'e']);
    expect(reorderMods(active, ['c', 'b'], 'd')).toEqual(['a', 'd', 'b', 'c', 'e']);
    expect(reorderMods(active, ['c', 'd'], 'b')).toEqual(['a', 'c', 'd', 'b', 'e']);
    expect(reorderMods(active, ['d', 'c'], 'b')).toEqual(['a', 'c', 'd', 'b', 'e']);
  });

  it('moves a noncontiguous multi-row selection up and down as a contiguous block', () => {
    const active = ['a', 'b', 'c', 'd', 'e'];

    expect(reorderMods(active, ['a', 'c'], 'e')).toEqual(['b', 'd', 'e', 'a', 'c']);
    expect(reorderMods(active, ['c', 'e'], 'a')).toEqual(['c', 'e', 'a', 'b', 'd']);
  });

  it('uses anchorId to choose before vs after when dropping between selected rows', () => {
    const active = ['a', 'b', 'c', 'd', 'e'];

    // Dragging 'a' (above 'c') onto 'c' inserts the block after 'c'
    expect(reorderMods(active, ['a', 'd'], 'c', { anchorId: 'a' })).toEqual([
      'b',
      'c',
      'a',
      'd',
      'e',
    ]);

    // Dragging 'd' (below 'c') onto 'c' inserts the block before 'c'
    expect(reorderMods(active, ['a', 'd'], 'c', { anchorId: 'd' })).toEqual([
      'b',
      'a',
      'd',
      'c',
      'e',
    ]);

    // Falls back to first moved item in active when anchorId is omitted or not in moved block
    expect(reorderMods(active, ['a', 'd'], 'c', { anchorId: 'missing' })).toEqual([
      'b',
      'c',
      'a',
      'd',
      'e',
    ]);
  });

  it('respects explicit options.after override', () => {
    const active = ['a', 'b', 'c', 'd'];

    expect(reorderMods(active, ['a'], 'c', { after: false })).toEqual(['b', 'a', 'c', 'd']);
    expect(reorderMods(active, ['d'], 'b', { after: true })).toEqual(['a', 'b', 'd', 'c']);
  });

  it('keeps hidden/filtered-out mods untouched and moves only visible selected rows', () => {
    const active = ['h1', 'a', 'h2', 'b', 'h3', 'c', 'h4'];
    const visible = ['a', 'b', 'c'];
    const selected = new Set(['h1', 'a', 'c']);
    const moved = draggedIds('a', visible, selected);

    expect(moved).toEqual(['a', 'c']);
    const next = reorderMods(active, moved, 'b', { anchorId: 'a' });
    expect(next).toEqual(['h1', 'h2', 'b', 'a', 'c', 'h3', 'h4']);
  });

  it('returns the exact active reference on no-op drops and does not mutate input', () => {
    const active = ['a', 'b', 'c', 'd'];
    const snapshot = [...active];

    expect(reorderMods(active, [], 'b')).toBe(active);
    expect(reorderMods(active, ['missing'], 'b')).toBe(active);
    expect(reorderMods(active, ['a', 'c'], 'missing')).toBe(active);
    expect(reorderMods(active, ['a', 'c'], 'c')).toBe(active);
    expect(reorderMods(active, ['a', 'b'], 'c', { after: false })).toBe(active);
    expect(reorderMods(active, ['c', 'd'], 'b', { after: true })).toBe(active);
    expect(active).toEqual(snapshot);
  });
});
