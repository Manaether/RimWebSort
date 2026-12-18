import { addRule } from '../utils/modRules';
import { activeDependents } from '../utils/dependents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { classifySelection } from '../components/BulkModActions';
import { emptyHistory, reduceLoadOrder } from '../hooks/useLoadOrder';
import { createMetadataWriter } from '../hooks/useModMeta';
import { visibleSelection } from '../hooks/useModSelection';
import { removeMod } from '../services/modRemoval';
import type { ModRecord } from '../types';

afterEach(() => { vi.restoreAllMocks(); });

describe('load order history', () => {
  it('keeps undo and redo atomic and drops the stale future on a new edit', () => {
    const start = reduceLoadOrder(emptyHistory, { type: 'reset', ids: ['a'] });
    const changed = reduceLoadOrder(start, { type: 'commit', ids: ['A', 'b'] });
    expect(reduceLoadOrder(changed, { type: 'commit', ids: ['a', 'b'] })).toBe(changed);
    const undone = reduceLoadOrder(changed, { type: 'undo' });
    expect(undone.activeIds).toEqual(['a']);
    expect(reduceLoadOrder(undone, { type: 'redo' })).toEqual(changed);
    expect(reduceLoadOrder(undone, { type: 'disable', ids: ['A'] })).toEqual({
      past: [['a']], activeIds: [], future: [],
    });
    expect(start.past).toEqual([]);
  });

  it('caps the number of undo steps at forty', () => {
    let order = emptyHistory;
    for (let i = 0; i < 50; i++) order = reduceLoadOrder(order, { type: 'commit', ids: [String(i)] });
    expect(order.past.length).toBe(40);
    expect(order.past[0]).toEqual(['9']);
  });
});

describe('metadata persistence', () => {
  it('coalesces queued edits without concurrent whole-file writes', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const save = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(undefined);
    const write = createMetadataWriter(save, vi.fn());
    write({ a: { tags: [], notes: 'a' } });
    write({ a: { tags: [], notes: 'ab' } });
    const latest = { a: { tags: [], notes: 'abc' }, b: { tags: ['tag'] } };
    write(latest);
    const finished = write.idle();
    expect(save).toHaveBeenCalledTimes(1);
    finish();
    await pending;
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(latest);
    await finished;
  });

  it('reports a failure and continues with subsequent changes', async () => {
    const saved = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const report = vi.fn();
    const write = createMetadataWriter(saved, report);
    write({});
    await Promise.resolve();
    expect(report).toHaveBeenCalledWith('offline');
    await expect(write.idle()).rejects.toThrow('offline');
    write({ b: { tags: ['tag'] } });
    expect(saved).toHaveBeenCalledTimes(2);
    await write.idle();
  });
});

describe('removal actions', () => {
  const local = { source: 'local', folderName: 'mod' } as ModRecord;
  const workshop = { source: 'workshop', folderName: '123' } as ModRecord;
  const core = { source: 'official' } as ModRecord;

  it('excludes stale or hidden selections and counts only eligible targets', () => {
    const selected = new Set(['core', 'local', 'workshop', 'moved']);
    const visible = visibleSelection(selected, ['core', 'local', 'workshop']);
    expect(classifySelection(visible, { core, local, workshop, moved: local })).toEqual({
      skippedOfficialCount: 1, deletable: [local, workshop], workshop: [workshop],
    });
    expect(selected.size).toBe(4);
  });

  it('warns once for each active dependent outside the removal set', () => {
    expect(activeDependents(new Set(['a', 'b']), new Set(['a', 'b', 'c']), {
      a: ['b', 'c', 'd'], b: ['c'],
    })).toEqual(['c']);
  });

  it('rejects invalid operations without calling either API', async () => {
    const steam = vi.spyOn(api, 'steamUgc');
    const deletion = vi.spyOn(api, 'deleteMod');
    await expect(removeMod(core, 'delete')).rejects.toThrow('official');
    await expect(removeMod(local, 'both')).rejects.toThrow('Workshop');
    expect(steam).not.toHaveBeenCalled();
    expect(deletion).not.toHaveBeenCalled();
  });

  it('disables the last copy only after successful removal', async () => {
    const deletion = vi.spyOn(api, 'deleteMod').mockResolvedValue({ ok: true, deletedPath: 'mod' });
    expect((await removeMod(local, 'delete')).disable).toBe(true);
    expect((await removeMod({ ...local, duplicatePaths: ['a', 'b'] }, 'delete')).disable).toBe(false);
    deletion.mockRejectedValueOnce(new Error('locked'));
    await expect(removeMod(local, 'delete')).rejects.toThrow('locked');
  });

  it('distinguishes unsubscribe alone from immediate deletion', async () => {
    const steam = vi.spyOn(api, 'steamUgc').mockResolvedValue({
      ok: true, action: 'unsubscribe', results: [], deletedFolders: [],
    });
    expect((await removeMod(workshop, 'unsubscribe')).disable).toBe(false);
    expect(steam).toHaveBeenLastCalledWith({
      action: 'unsubscribe', workshopIds: ['123'], deleteLocalFolder: false,
    });
    expect((await removeMod(workshop, 'both')).disable).toBe(true);
    expect(steam).toHaveBeenLastCalledWith({
      action: 'unsubscribe', workshopIds: ['123'], deleteLocalFolder: true,
    });
  });
});

it('normalizes both rule editors and rejects self-references and duplicates', () => {
  const file = { rules: {}, ignoredMods: [] };
  const changed = addRule(file, ' A ', 'loadAfter', ' B ')!;
  expect(changed.rules.a.loadAfter).toEqual(['b']);
  expect(addRule(changed, 'A', 'loadAfter', 'b')).toBeUndefined();
  expect(addRule(changed, 'A', 'loadBefore', 'a')).toBeUndefined();
  expect(addRule(changed, 'A', 'loadTop', '')?.rules.a.loadTop).toBe(true);
  expect(file.rules).toEqual({});
});
