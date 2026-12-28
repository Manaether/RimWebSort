import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { getActivities, runActivity, subscribeActivity } from '../services/activity';
import { localFetch } from '../services/session';

vi.mock('../services/session', () => ({ localFetch: vi.fn() }));

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  expect(getActivities()).toEqual([]);
});

function gate() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

it('shows manual rescans immediately and preserves simultaneous operations independently', async () => {
  const one = gate();
  const two = gate();
  const first = runActivity('Scan', () => one.wait, { immediate: true });
  const second = runActivity('Import', () => two.wait);
  expect(getActivities().map(task => task.label)).toEqual(['Scan']);
  vi.advanceTimersByTime(200);
  expect(getActivities().map(task => task.label)).toEqual(['Scan', 'Import']);
  two.release();
  await second;
  expect(getActivities().map(task => task.label)).toEqual(['Scan']);
  one.release();
  await first;
});

it('never flashes on fast actions and propagates errors after clearing the popup', async () => {
  const notify = vi.fn();
  const unsubscribe = subscribeActivity(notify);
  try {
    expect(await runActivity('Quick', async () => 42)).toBe(42);
    vi.advanceTimersByTime(500);
    expect(notify).not.toHaveBeenCalled();
    await expect(runActivity('Scan', async () => { throw Error('failed'); }, { immediate: true }))
      .rejects.toThrow('failed');
    expect(notify).toHaveBeenCalledTimes(2);
  } finally {
    unsubscribe();
  }
});

it.each([0, 250])('dismisses an aborted request at %i ms even before its promise settles', async delay => {
  const controller = new AbortController();
  const { wait, release } = gate();
  const pending = runActivity('Search', () => wait, { signal: controller.signal });
  vi.advanceTimersByTime(delay);
  controller.abort();
  vi.advanceTimersByTime(500);
  expect(getActivities()).toEqual([]);
  release();
  await pending;
});

it('keeps watcher refreshes, polling and automatic catalog reads silent during a save', async () => {
  const { wait, release } = gate();
  vi.mocked(localFetch).mockImplementation(async () => {
    await wait;
    return Response.json({});
  });
  const requests = [
    api.refresh(true), api.textureProgress(), api.workshopItemState([]),
    api.getMpCompatFixes({ activeIds: [] }), api.saveModsConfig([]),
  ];
  vi.advanceTimersByTime(500);
  expect(getActivities().map(task => task.label)).toEqual(['Saving ModsConfig.xml…']);
  release();
  await Promise.all(requests);
});
