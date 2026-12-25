import { describe, expect, it } from 'vitest';
import { activeDownloadIds, applyDownloadPoll, settleEntryStatus } from '../services/downloadQueue';
import type { WorkshopDownloadStatus } from '#shared';

describe('download progress across batches', () => {
  const entry = (status: WorkshopDownloadStatus) => ({ status, bytesDownloaded: null, bytesTotal: null });
  const installed = (workshopId: string) => ({
    workshopId, state: 4, subscribed: true, installed: true, needsUpdate: false,
    downloading: false, bytesDownloaded: null, bytesTotal: null,
  });

  it('keeps earlier work when a later download or retry starts and stops tracking finished rows', () => {
    const first = { '1': entry('downloading'), '2': entry('failed'), '3': entry('pending') };
    expect(activeDownloadIds(first)).toEqual(['1']);
    const retried = { ...first, '2': entry('downloading') };
    expect(activeDownloadIds(retried)).toEqual(['1', '2']);
    const partial = applyDownloadPoll(retried, [installed('1')]);
    expect(activeDownloadIds(partial)).toEqual(['2']);
    expect(activeDownloadIds(applyDownloadPoll(partial, [installed('2')]))).toEqual([]);
  });

  it('ignores stale observations for removed or unstarted items and preserves state after poll errors', () => {
    const entries = { '1': entry('pending'), '2': entry('downloading') };
    expect(applyDownloadPoll(entries, [installed('1'), installed('3')])).toEqual(entries);
    expect(activeDownloadIds(applyDownloadPoll(entries, []))).toEqual(['2']);
  });
});

describe('settleEntryStatus', () => {
  it('keeps tracking a busy old copy and only accepts a current installation', () => {
    const old = { installed: true, needsUpdate: true };
    expect(settleEntryStatus('downloading', { ...old, downloading: true })).toBe('downloading');
    expect(settleEntryStatus('downloading', { ...old, downloading: false })).toBe('failed');
    expect(settleEntryStatus('downloading', { installed: true, downloading: true })).toBe('downloading');
  });

  it('maps an installed idle item to installed', () => {
    expect(settleEntryStatus('downloading', { installed: true, downloading: false }))
      .toBe('installed');
  });

  it('maps a busy item to downloading', () => {
    expect(settleEntryStatus('pending', { installed: false, downloading: true }))
      .toBe('downloading');
  });

  it('marks failed only after a busy item goes idle without installing', () => {
    // busy -> idle without the Installed flag means Steam gave up.
    expect(settleEntryStatus('downloading', { installed: false, downloading: false }))
      .toBe('failed');
  });

  it('keeps a never-started pending item pending on the first poll tick', () => {
    // The download may not have started yet; reporting failed here would be a
    // false terminal state that stops further polls for the item.
    expect(settleEntryStatus('pending', { installed: false, downloading: false }))
      .toBe('pending');
    expect(settleEntryStatus(undefined, { installed: false, downloading: false }))
      .toBe('pending');
  });
});
