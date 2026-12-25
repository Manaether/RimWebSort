import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLocalMetrics } from './localMetrics';

function memoryStorage(initial: string | null = null) {
  let value = initial;
  return {
    getItem: () => value,
    setItem: vi.fn((_key: string, data: string) => { value = data; }),
    removeItem: vi.fn(() => { value = null; }),
  };
}

afterEach(() => vi.restoreAllMocks());

describe('local usage and reliability', () => {
  it('starts disabled and never writes when off', async () => {
    const store = memoryStorage();
    const metrics = createLocalMetrics(() => store);
    metrics.record('run');
    expect(await metrics.measure('/api/bootstrap', async () => 42)).toBe(42);
    expect(metrics.getSnapshot()).toEqual({ data: null, unavailable: false });
    expect(store.setItem).not.toHaveBeenCalled();
    expect(store.removeItem).not.toHaveBeenCalled();
  });

  it('persists only allowlisted counters and timings, including partial failures', async () => {
    const store = memoryStorage();
    const metrics = createLocalMetrics(() => store);
    metrics.reset(true);
    metrics.record('graph');
    metrics.record('activateDrop');
    metrics.record('graph');
    metrics.record('secret' as 'run');
    vi.spyOn(performance, 'now')
      .mockReturnValueOnce(10).mockReturnValueOnce(14)
      .mockReturnValueOnce(20).mockReturnValueOnce(30)
      .mockReturnValueOnce(40).mockReturnValueOnce(45);
    const url = '/api/workshop/browse?search=secret';
    const result = { ok: false, error: 'secret' };
    expect(await metrics.measure(url, async () => result)).toBe(result);
    await metrics.measure(url, async () => ({ ok: true }));
    const error = new Error('secret');
    await expect(metrics.measure('/api/saves/secret', async () => { throw error; }))
      .rejects.toBe(error);
    await metrics.measure('/api/secret', async () => 1);
    await metrics.measure('/api/constructor', async () => 2);
    expect(store.getItem()).not.toContain('secret');
    const data = createLocalMetrics(() => store).getSnapshot().data;
    expect(data?.uses).toEqual({ graph: 2, activateDrop: 1 });
    expect(data?.requests).toEqual({
      'workshop/browse': { calls: 2, failed: 1, totalMs: 14, maxMs: 10 },
      saves: { calls: 1, failed: 1, totalMs: 5, maxMs: 5 },
    });
  });

  it('separates texture polling from job submissions and skips aborted requests', async () => {
    const store = memoryStorage();
    const metrics = createLocalMetrics(() => store);
    metrics.reset(true);
    const url = '/api/textures/job';
    await metrics.measure(url, async () => null);
    await metrics.measure(url, async () => ({}), 'POST');
    const error = new DOMException('Canceled', 'AbortError');
    await expect(metrics.measure(url, async () => { throw error; })).rejects.toBe(error);
    const requests = metrics.getSnapshot().data?.requests;
    expect(requests?.textures?.calls).toBe(1);
    expect(requests?.['textures/progress']).toMatchObject({ calls: 1, failed: 0 });
  });

  it('discards late completions after reset or opt-out', async () => {
    const store = memoryStorage();
    const metrics = createLocalMetrics(() => store);
    metrics.reset(true);
    metrics.record('run');
    const first = metrics.measure('/api/bootstrap', async () => 1);
    metrics.reset(true);
    await first;
    expect(metrics.getSnapshot().data).toMatchObject({ uses: {}, requests: {} });
    const second = metrics.measure('/api/bootstrap', async () => 2);
    metrics.reset(false);
    await second;
    expect(store.getItem()).toBeNull();
    expect(metrics.getSnapshot().data).toBeNull();
  });

  it('respects changes from other tabs before storage events arrive', async () => {
    const store = memoryStorage();
    const first = createLocalMetrics(() => store);
    first.reset(true);
    const second = createLocalMetrics(() => store);
    first.record('run');
    second.record('run');
    expect(second.getSnapshot().data?.uses.run).toBe(2);
    const pending = first.measure('/api/bootstrap', async () => true);
    second.reset(false);
    await pending;
    first.record('run');
    expect(store.getItem()).toBeNull();
    expect(first.getSnapshot().data).toBeNull();
  });

  it('rejects invalid snapshots and drops unknown keys and invalid counters', () => {
    const store = memoryStorage('invalid');
    const metrics = createLocalMetrics(() => store);
    expect(metrics.getSnapshot().data).toBeNull();
    store.setItem('', JSON.stringify({
      since: 1, uses: { run: -1, graph: 2, secret: 10 },
      requests: { updates: { calls: 1, failed: 3, totalMs: 2, maxMs: 2 } },
    }));
    metrics.reload();
    expect(metrics.getSnapshot().data).toEqual({ since: 1, uses: { graph: 2 }, requests: {} });
  });

  it('keeps API calls working with unavailable or full storage', async () => {
    const blocked = createLocalMetrics(() => { throw new Error('blocked'); });
    expect(blocked.getSnapshot().unavailable).toBe(true);
    expect(await blocked.measure('/api/bootstrap', async () => 3)).toBe(3);
    const store = memoryStorage();
    const metrics = createLocalMetrics(() => store);
    metrics.reset(true);
    store.setItem.mockImplementation(() => { throw new Error('full'); });
    expect(await metrics.measure('/api/bootstrap', async () => 4)).toBe(4);
    expect(metrics.getSnapshot()).toEqual({ data: null, unavailable: true });
  });
});
