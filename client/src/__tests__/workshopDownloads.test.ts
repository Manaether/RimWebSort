import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_WORKSHOP_IDS, type WorkshopDownloadStatus } from '#shared';
import { downloadWorkshopIds, fetchItemStates, summarizeDownloads } from '../services/steam';

describe('download reports', () => {
  function downloads(...statuses: WorkshopDownloadStatus[]) {
    return statuses.map((status, i) => ({
      workshopId: String(i + 1), status, bytesDownloaded: null, bytesTotal: null,
    }));
  }

  it('reports all failures even when Steam returned a row for each ID', () => {
    expect(summarizeDownloads(2, { ok: false, downloads: downloads('failed', 'failed'), error: 'Rejected' }))
      .toEqual({ kind: 'error', accepted: 0, message: '2 failed. Rejected' });
  });

  it('separates active, installed, unstarted, failed and unanswered rows', () => {
    expect(summarizeDownloads(6, {
      ok: false, downloads: downloads('installed', 'downloading', 'pending', 'failed'),
    })).toEqual({
      kind: 'error', accepted: 2,
      message: '1 installed · 1 downloading · 1 not started · 1 failed · 2 unconfirmed',
    });
  });

  it('never counts timeout overflow as a successful start', () => {
    expect(summarizeDownloads(1, { ok: true, downloads: downloads('pending') }))
      .toEqual({ kind: 'info', accepted: 0, message: '1 not started' });
    expect(summarizeDownloads(1, { ok: true, downloads: downloads('downloading') }))
      .toEqual({ kind: 'success', accepted: 1, message: '1 downloading' });
  });
});

const ids = Array.from({ length: MAX_WORKSHOP_IDS + 1 }, (_, i) => String(i + 1));

beforeEach(() => {
  vi.stubGlobal('location', new URL('http://127.0.0.1:4173/'));
  vi.stubGlobal('sessionStorage', { getItem: () => 'fixture' });
});
afterEach(() => vi.unstubAllGlobals());

function downloadOk(workshopIds: string[]) {
  return Response.json({
    ok: true,
    downloads: workshopIds.map((workshopId) => ({
      workshopId, status: 'downloading', bytesDownloaded: null, bytesTotal: null,
    })),
  });
}

describe('downloadWorkshopIds', () => {
  it('deduplicates IDs and splits them into bounded requests', async () => {
    const fetch = vi.fn(async (_url: string, options?: RequestInit) =>
      downloadOk(JSON.parse(String(options?.body)).workshopIds));
    vi.stubGlobal('fetch', fetch);
    const response = await downloadWorkshopIds([...ids, ids[0]]);
    expect(fetch.mock.calls.map(([, options]) => JSON.parse(String(options?.body)).workshopIds))
      .toEqual([ids.slice(0, MAX_WORKSHOP_IDS), ids.slice(MAX_WORKSHOP_IDS)]);
    expect(response.ok).toBe(true);
    expect(response.downloads).toHaveLength(MAX_WORKSHOP_IDS + 1);
  });

  it('continues with later batches after a partially failed chunk', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({
        ok: false,
        error: 'helper failed',
        downloads: [{ workshopId: ids[0], status: 'failed', bytesDownloaded: null, bytesTotal: null }],
      }, { status: 200 }))
      .mockResolvedValueOnce(downloadOk(ids.slice(MAX_WORKSHOP_IDS)));
    vi.stubGlobal('fetch', fetch);
    const response = await downloadWorkshopIds(ids);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(response.ok).toBe(false);
    expect(response.error).toBe('helper failed');
    // One entry from the failed chunk plus one from the successful chunk.
    expect(response.downloads).toHaveLength(2);
  });

  it('stops on connection loss and reports what was confirmed', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetch);
    const response = await downloadWorkshopIds(ids);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(response.ok).toBe(false);
    expect(response.error).toBe('offline');
    expect(response.downloads).toEqual([]);
  });
});

describe('fetchItemStates', () => {
  it('splits IDs into bounded requests and aggregates items', async () => {
    const fetch = vi.fn(async (_url: string, options?: RequestInit) => {
      const workshopIds: string[] = JSON.parse(String(options?.body)).workshopIds;
      return Response.json({
        ok: true,
        items: workshopIds.map((workshopId) => ({
          workshopId, state: 0, subscribed: true, installed: false,
          needsUpdate: false, downloading: true, bytesDownloaded: null, bytesTotal: null,
        })),
      });
    });
    vi.stubGlobal('fetch', fetch);
    const response = await fetchItemStates(ids);
    expect(fetch.mock.calls.map(([, options]) => JSON.parse(String(options?.body)).workshopIds))
      .toEqual([ids.slice(0, MAX_WORKSHOP_IDS), ids.slice(MAX_WORKSHOP_IDS)]);
    expect(response.ok).toBe(true);
    expect(response.items).toHaveLength(MAX_WORKSHOP_IDS + 1);
  });

  it('skips a failed chunk instead of blocking the rest (polling retries)', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ ok: false, error: 'Steam not running' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ ok: true, items: [] }));
    vi.stubGlobal('fetch', fetch);
    const response = await fetchItemStates(ids);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(response.ok).toBe(false);
    expect(response.error).toBe('Steam not running');
    expect(response.items).toEqual([]);
  });
});
