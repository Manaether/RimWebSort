import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkshopItemState } from '#shared';
import { runSteamUgcAction } from '../engine/steamworks.js';
import { inspectSyncWorkshop, syncWorkshop } from '../services/syncWorkshop.js';

vi.mock('../engine/steamworks.js', () => ({ runSteamUgcAction: vi.fn() }));

const steam = vi.mocked(runSteamUgcAction);
const rimWorldPath = 'fixture';

function item(workshopId: string, changes: Partial<WorkshopItemState> = {}): WorkshopItemState {
  return {
    workshopId,
    state: 5,
    subscribed: true,
    installed: true,
    needsUpdate: false,
    downloading: false,
    bytesDownloaded: null,
    bytesTotal: null,
    ...changes,
  };
}

describe('repository sync Workshop service', () => {
  beforeEach(() => { steam.mockReset(); });
  afterEach(() => { vi.useRealTimers(); });

  it('does not resubscribe to an item removed by the user after review', async () => {
    steam.mockResolvedValue({ ok: true, action: 'item-state', items: [item('1', { subscribed: false })] });
    await expect(syncWorkshop(rimWorldPath, ['1'], vi.fn(), new AbortController().signal, []))
      .rejects.toThrow(/review/i);
    expect(steam.mock.calls.map(([args]) => args.action)).toEqual(['item-state']);
  });

  it('only reads state for large previews and classifies each requested ID once', async () => {
    const ids = Array.from({ length: 205 }, (_, i) => String(i + 1));
    const changes: Record<string, Partial<WorkshopItemState>> = {
      '1': { subscribed: false, installed: false },
      '102': { installed: false },
      '203': { needsUpdate: true },
      '205': { downloading: true, installed: false },
    };
    steam.mockImplementation(async ({ workshopIds, action }) => ({
      ok: true, action, items: workshopIds.map((id) => item(id, changes[id])),
    }));

    await expect(inspectSyncWorkshop(rimWorldPath, [...ids, '1'])).resolves.toEqual({
      subscribe: ['1'], download: ['102', '203', '205'],
    });
    expect(steam.mock.calls.map(([request]) => request.action)).toEqual([
      'item-state', 'item-state', 'item-state',
    ]);
    expect(steam.mock.calls.flatMap(([request]) => request.workshopIds)).toEqual(ids);
  });

  it('rejects state that omits an item or repeats an item', async () => {
    steam.mockResolvedValue({ ok: true, action: 'item-state', items: [item('1'), item('1')] });
    await expect(inspectSyncWorkshop(rimWorldPath, ['1', '2'])).rejects.toThrow(/state/i);
  });

  it('subscribes missing items, requests stale or missing downloads, and waits for freshness', async () => {
    vi.useFakeTimers();
    const states = [
      [item('1', { subscribed: false, installed: false }), item('2', { downloading: true }),
        item('3', { needsUpdate: true }), item('4')],
      [item('1', { installed: false }), item('2', { downloading: true }),
        item('3', { needsUpdate: true }), item('4')],
      [item('1'), item('2', { downloading: true }), item('3')],
      [item('2')],
    ];
    steam.mockImplementation(async ({ action, workshopIds }) => {
      switch (action) {
        case 'subscribe':
          return {
            ok: true, action,
            results: workshopIds.map((workshopId) => ({ workshopId, ok: true, failed: false, timedOut: false })),
          };
        case 'download':
          return {
            ok: true, action,
            downloads: workshopIds.map((workshopId) => ({
              workshopId, status: 'downloading', bytesDownloaded: null, bytesTotal: null,
            })),
          };
        case 'item-state':
          return { ok: true, action, items: states.shift() };
        default:
          throw new Error(`Unexpected Steam action: ${action}`);
      }
    });
    const progress = vi.fn();
    const completion = expect(syncWorkshop(rimWorldPath, ['1', '2', '3', '4'], progress, new AbortController().signal))
      .resolves.toBeUndefined();
    await vi.runAllTimersAsync();
    await completion;
    expect(steam.mock.calls
      .filter(([{ action }]) => action !== 'item-state')
      .map(([{ action, workshopIds }]) => [action, workshopIds])).toEqual([
      ['subscribe', ['1']], ['download', ['1', '3']],
    ]);
    expect(progress).toHaveBeenLastCalledWith('download', 3, 3, expect.any(String));
  });

  it('stops on an explicit download failure', async () => {
    steam.mockResolvedValueOnce({ ok: true, action: 'item-state', items: [item('1', { needsUpdate: true })] });
    steam.mockResolvedValueOnce({
      ok: false, action: 'download', error: 'Download failed for: 1',
      downloads: [{ workshopId: '1', status: 'failed', bytesDownloaded: null, bytesTotal: null }],
    });
    await expect(syncWorkshop(rimWorldPath, ['1'], vi.fn(), new AbortController().signal))
      .rejects.toThrow(/download failed/i);
  });

  it('stops polling when cancelled', async () => {
    vi.useFakeTimers();
    const abort = new AbortController();
    steam.mockResolvedValue({
      ok: true, action: 'item-state', items: [item('1', { installed: false, downloading: true })],
    });
    const completion = syncWorkshop(rimWorldPath, ['1'], vi.fn(), abort.signal);
    const cancelled = expect(completion).rejects.toThrow(/cancel/i);
    await vi.advanceTimersByTimeAsync(1);
    abort.abort(new Error('Cancelled'));
    await cancelled;
    const calls = steam.mock.calls.length;
    await vi.runAllTimersAsync();
    expect(steam.mock.calls).toHaveLength(calls);
  });

  it('times out when Steam never finishes a download', async () => {
    vi.useFakeTimers();
    steam.mockResolvedValue({
      ok: true, action: 'item-state', items: [item('1', { installed: false, downloading: true })],
    });
    const completion = syncWorkshop(rimWorldPath, ['1'], vi.fn(), new AbortController().signal);
    const timedOut = expect(completion).rejects.toThrow(/timed out/i);
    await vi.runAllTimersAsync();
    await timedOut;
  });
});
