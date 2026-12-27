import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_WORKSHOP_IDS } from '#shared';
import { subscribeWorkshopIds } from '../services/steam';

const ids = Array.from({ length: MAX_WORKSHOP_IDS + 1 }, (_, i) => String(i + 1));
const success = () => Response.json({ ok: true, results: [] });

beforeEach(() => {
  vi.stubGlobal('location', new URL('http://127.0.0.1:4173/'));
  vi.stubGlobal('sessionStorage', { getItem: () => 'fixture' });
});
afterEach(() => vi.unstubAllGlobals());

describe('Workshop subscriptions', () => {
  it('deduplicates IDs before splitting into bounded requests', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => success());
    vi.stubGlobal('fetch', fetch);
    await subscribeWorkshopIds([...ids, ids[0]]);
    expect(fetch.mock.calls.map(([, options]) => JSON.parse(String(options?.body)).workshopIds))
      .toEqual([ids.slice(0, MAX_WORKSHOP_IDS), ids.slice(MAX_WORKSHOP_IDS)]);
  });

  it('counts partial successes and continues with the remaining batch', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({
      error: 'partial',
      results: [{ workshopId: '1', ok: true, failed: false, timedOut: false }],
    }, { status: 503 })).mockResolvedValueOnce(success());
    vi.stubGlobal('fetch', fetch);
    await expect(subscribeWorkshopIds(ids)).rejects.toThrow('2/' + ids.length);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('stops on connection loss without retrying an ambiguous action', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetch);
    await expect(subscribeWorkshopIds(ids)).rejects.toThrow('offline');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
