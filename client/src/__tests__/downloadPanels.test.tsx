import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { DownloadManagerModal } from '../components/modals/DownloadManagerModal';
import { SubscriptionSyncModal } from '../components/modals/SubscriptionSyncModal';
import type { DownloadQueue } from '../hooks/useDownloadQueue';

vi.mock('../hooks/useReport', () => ({
  useReport: () => ({
    report: {
      ok: true,
      entries: ['1', '2', '3', '4'].map(workshopId => ({ workshopId, category: 'pendingDownload' })),
      summary: { pendingDownload: 4, missingFiles: 0, unsubscribedLeftover: 0, inSync: 0 },
    },
  }),
}));

function sampleQueue(): DownloadQueue {
  const unknown = { bytesDownloaded: null, bytesTotal: null };
  return {
    entries: {
      '1': { ...unknown, status: 'pending' },
      '2': { ...unknown, status: 'downloading' },
      '3': { ...unknown, status: 'installed' },
      '4': { ...unknown, status: 'failed' },
    },
    summary: { pending: 1, downloading: 1, installed: 1, failed: 1, total: 4 },
    busy: false, error: null, pollError: null,
    addIds: vi.fn(), removeId: vi.fn(), startDownloads: vi.fn(),
  };
}

it('does not re-submit active or newly completed items from a stale sync report', () => {
  const html = renderToStaticMarkup(<SubscriptionSyncModal queue={sampleQueue()} />);
  expect(html).toContain('Start 2 downloads');
  expect(html).toContain('Installed · Re-check folders');
  expect(html).toContain('Downloading');
});

it('keeps individual retries separate from starting queued items', () => {
  const html = renderToStaticMarkup(<DownloadManagerModal queue={sampleQueue()} />);
  expect(html).toContain('Download (1)');
  expect(html).toContain('Retry download 4');
  expect(html).not.toContain('Retry download 2');
});
