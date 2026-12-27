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
  it('deduplicates IDs before splitting into bounded requests and reports progress per batch', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => success());
    vi.stubGlobal('fetch', fetch);
    const progress = vi.fn();
    await expect(subscribeWorkshopIds([...ids, ids[0]], progress)).resolves.toBeUndefined();
    expect(fetch.mock.calls.map(([, options]) => JSON.parse(String(options?.body)).workshopIds))
      .toEqual([ids.slice(0, MAX_WORKSHOP_IDS), ids.slice(MAX_WORKSHOP_IDS)]);
    expect(progress.mock.calls).toEqual([
      [{ confirmed: MAX_WORKSHOP_IDS, total: ids.length, processed: MAX_WORKSHOP_IDS }],
      [{ confirmed: ids.length, total: ids.length, processed: ids.length }],
    ]);
  });

  it('counts only distinct confirmed IDs from the failed batch and continues', async () => {
    const confirmed = { workshopId: '1', ok: true, failed: false, timedOut: false };
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({
      error: 'partial',
      results: [
        confirmed,
        confirmed,
        { ...confirmed, workshopId: ids.at(-1) },
        { ...confirmed, workshopId: '2', failed: true },
        { ...confirmed, workshopId: '3', timedOut: true },
        null,
      ],
    }, { status: 503 })).mockResolvedValueOnce(success());
    vi.stubGlobal('fetch', fetch);
    const progress = vi.fn();
    await expect(subscribeWorkshopIds(ids, progress)).rejects.toThrow(`Steam confirmed 2/${ids.length} subscriptions. partial`);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(progress.mock.calls).toEqual([
      [{ confirmed: 1, total: ids.length, processed: MAX_WORKSHOP_IDS }],
      [{ confirmed: 2, total: ids.length, processed: ids.length }],
    ]);
  });

  it('stops on connection loss without retrying an ambiguous action', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(success()).mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', fetch);
    const progress = vi.fn();
    const requested = Array.from({ length: 2 * MAX_WORKSHOP_IDS + 1 }, (_, i) => String(i + 1));
    await expect(subscribeWorkshopIds(requested, progress))
      .rejects.toThrow(`Steam confirmed ${MAX_WORKSHOP_IDS}/${requested.length} subscriptions. offline`);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(progress.mock.calls).toEqual([
      [{ confirmed: MAX_WORKSHOP_IDS, total: requested.length, processed: MAX_WORKSHOP_IDS }],
    ]);
  });
});
