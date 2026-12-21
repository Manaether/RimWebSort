import { describe, expect, it, vi } from 'vitest';
import { createPreviewQueue } from '../services/graphPreviews';

describe('graph thumbnail queue', () => {
  it('limits concurrent decodes, shares pending requests and skips departed nodes', async () => {
    const resolve = new Map<string, (url: string) => void>();
    const load = vi.fn((key: string) => new Promise<string>(done => resolve.set(key, done)));
    const { request } = createPreviewQueue(load);
    const receive = vi.fn();
    const leave = request('a', receive);
    const other = vi.fn();
    request('a', other);
    leave?.();
    request('b', receive);
    request('c', receive);
    const cancelQueued = request('d', receive);
    request('e', receive);
    cancelQueued?.();
    expect(load).toHaveBeenCalledTimes(3);
    resolve.get('a')!('thumbnail');
    await vi.waitFor(() => expect(other).toHaveBeenCalledWith('thumbnail'));
    expect(receive).not.toHaveBeenCalled();
    expect(resolve.has('d')).toBe(false);
    expect(resolve.has('e')).toBe(true);
    request('a', receive);
    expect(receive).toHaveBeenCalledWith('thumbnail');
    expect(load).toHaveBeenCalledTimes(4);
  });

  it('keeps the fallback on a failed preview and continues decoding', async () => {
    const load = vi.fn(async (key: string) => {
      if (key === 'bad') throw new Error('Unreadable preview');
      return key;
    });
    const { request } = createPreviewQueue(load);
    const receive = vi.fn();
    for (const key of ['bad', 'b', 'c', 'd']) request(key, receive);
    await vi.waitFor(() => expect(receive).toHaveBeenCalledWith('d'));
    expect(receive).toHaveBeenCalledTimes(3);
  });

  it('only starts new work for remaining nodes after movement settles', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.fn(async (key: string) => key);
      const queue = createPreviewQueue(load);
      queue.defer();
      const leave = queue.request('passing', vi.fn());
      await vi.advanceTimersByTimeAsync(120);
      queue.defer();
      queue.request('visible', vi.fn());
      leave?.();
      await vi.advanceTimersByTimeAsync(120);
      expect(load).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(50);
      expect(load.mock.calls).toEqual([['visible']]);
    } finally {
      vi.useRealTimers();
    }
  });
});
