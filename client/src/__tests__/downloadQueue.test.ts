import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkshopDownloadStatus, WorkshopItemStateResponse } from '#shared';
import { applyDownloadPoll, createDownloadQueue } from '../services/downloadQueue';
import { downloadWorkshopIds, fetchItemStates } from '../services/steam';

vi.mock('../services/steam', async importOriginal => ({
  ...await importOriginal<typeof import('../services/steam')>(),
  downloadWorkshopIds: vi.fn(),
  fetchItemStates: vi.fn(),
}));

const request = vi.mocked(downloadWorkshopIds);
const poll = vi.mocked(fetchItemStates);

function row(workshopId: string, status: WorkshopDownloadStatus) {
  return { workshopId, status, bytesDownloaded: null, bytesTotal: null };
}

function installed(workshopId: string) {
  return {
    workshopId, state: 4, subscribed: true, installed: true, needsUpdate: false,
    downloading: false, bytesDownloaded: null, bytesTotal: null,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  request.mockImplementation(async ids => ({
    ok: true, downloads: ids.map(id => row(id, 'downloading')),
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe('session download queue', () => {
  it('keeps the name from Browse through retries and completion without sending it to Steam', async () => {
    const queue = createDownloadQueue();
    const close = queue.subscribe(vi.fn());
    queue.addIds(['1'], { '1': 'Test mod' });
    request.mockResolvedValueOnce({ ok: false, downloads: [row('1', 'failed')] });
    await queue.startDownloads(['1']);
    expect(queue.getSnapshot().entries['1']).toMatchObject({ status: 'failed', name: 'Test mod' });
    poll.mockResolvedValueOnce({ ok: true, items: [installed('1')] });
    await queue.startDownloads(['1']);
    await vi.advanceTimersByTimeAsync(3000);
    expect(request).toHaveBeenLastCalledWith(['1'], undefined);
    expect(queue.getSnapshot().entries['1']).toMatchObject({ status: 'installed', name: 'Test mod' });
    close();
  });

  it('deduplicates manually queued IDs without starting downloads or polling', async () => {
    const queue = createDownloadQueue();
    const close = queue.subscribe(vi.fn());
    queue.addIds(['1', '1', 'bad', '__proto__', '']);
    queue.addIds(['1', '2']);
    await vi.advanceTimersByTimeAsync(10000);
    expect(queue.getSnapshot().summary).toMatchObject({ pending: 2, total: 2 });
    expect(request).not.toHaveBeenCalled();
    expect(poll).not.toHaveBeenCalled();
    close();
  });

  it('tracks work across panels, ignores duplicate starts and stops polling after completion', async () => {
    const queue = createDownloadQueue();
    const closeApp = queue.subscribe(vi.fn());
    const closePanel = queue.subscribe(vi.fn());
    poll.mockResolvedValueOnce({ ok: true, items: [installed('1'), installed('2')] });
    const first = queue.startDownloads(['1', '1', 'invalid'], true);
    expect(queue.getSnapshot().busy).toBe(true);
    closePanel();
    const blocked = queue.startDownloads(['1']);
    await first;
    expect((await blocked).accepted).toBe(0);
    queue.removeId('1');
    await queue.startDownloads(['1', '2']);
    expect(request.mock.calls).toEqual([[['1'], true], [['2'], undefined]]);
    expect(queue.getSnapshot().summary.downloading).toBe(2);

    await vi.advanceTimersByTimeAsync(9000);
    expect(poll).toHaveBeenCalledTimes(1);
    expect(poll).toHaveBeenCalledWith(['1', '2']);
    expect(queue.getSnapshot().summary).toEqual({
      total: 2, pending: 0, failed: 0, downloading: 0, installed: 2,
    });
    closeApp();
  });

  it('keeps unconfirmed rows available and allows one failed item to be retried', async () => {
    const queue = createDownloadQueue();
    request.mockResolvedValueOnce({
      ok: false, downloads: [row('1', 'failed'), row('2', 'failed'), row('3', 'pending')],
    });
    const result = await queue.startDownloads(['1', '2', '3', '4']);
    expect(result.message).toContain('1 unconfirmed');
    expect(queue.getSnapshot().summary).toMatchObject({ total: 4, pending: 2, failed: 2 });
    await queue.startDownloads(['1']);
    expect(queue.getSnapshot().summary).toMatchObject({ total: 4, pending: 2, failed: 1, downloading: 1 });
    queue.removeId('2');
    expect(queue.getSnapshot().summary).toMatchObject({ total: 3, failed: 0 });
  });

  it('polls serially and preserves a new submission while a previous poll is running', async () => {
    const queue = createDownloadQueue();
    const close = queue.subscribe(vi.fn());
    let finish!: (response: WorkshopItemStateResponse) => void;
    poll.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    poll.mockResolvedValueOnce({ ok: true, items: [installed('2')] });
    await queue.startDownloads(['1']);
    await vi.advanceTimersByTimeAsync(3000);
    await queue.startDownloads(['2']);
    await vi.advanceTimersByTimeAsync(9000);
    expect(poll).toHaveBeenCalledTimes(1);
    finish({ ok: true, items: [installed('1')] });
    await vi.advanceTimersByTimeAsync(3000);
    expect(poll).toHaveBeenLastCalledWith(['2']);
    expect(queue.getSnapshot().summary.installed).toBe(2);
    close();
  });

  it('rejects stale rows even if the same ID is now downloading again', () => {
    const old = { '1': row('1', 'downloading') };
    const next = { '1': row('1', 'downloading') };
    expect(applyDownloadPoll(next, [installed('1')], old)).toBe(next);
  });

  it('retries failed polls, skips identical renders and clears timers on app unmount', async () => {
    const queue = createDownloadQueue();
    const render = vi.fn();
    const close = queue.subscribe(render);
    poll.mockResolvedValueOnce({ ok: false, error: 'Offline', items: [] });
    poll.mockResolvedValue({ ok: true, items: [{ ...installed('1'), installed: false, downloading: true }] });
    await queue.startDownloads(['1']);
    await vi.advanceTimersByTimeAsync(3000);
    expect(queue.getSnapshot().pollError).toBe('Offline');
    await vi.advanceTimersByTimeAsync(3000);
    expect(queue.getSnapshot().pollError).toBeNull();
    render.mockClear();
    await vi.advanceTimersByTimeAsync(3000);
    expect(render).not.toHaveBeenCalled();
    close();
    await vi.advanceTimersByTimeAsync(6000);
    expect(poll).toHaveBeenCalledTimes(3);
  });
});
