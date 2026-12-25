import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DownloadQueueProvider } from '../hooks/DownloadQueueProvider';
import { WorkshopModal } from '../components/modals/WorkshopModal';
import { WorkshopShortcut, isWorkshopTab, type WorkshopTab } from '../components/WorkshopNavigation';
import { WorkshopSubscriptionAction } from '../components/modals/WorkshopBrowserModal';

const summary = vi.hoisted(() => ({ total: 0, pending: 0, downloading: 0, installed: 0, failed: 0 }));
vi.mock('../hooks/useDownloadQueue', () => ({
  useDownloadQueue: () => ({ summary, entries: {}, busy: false }),
}));

describe('Workshop navigation', () => {
  it.each(['workshop', 'sync', 'downloads'] as WorkshopTab[])('uses one dialog for %s', active => {
    expect(isWorkshopTab(active)).toBe(true);
    const html = renderToStaticMarkup(
      <DownloadQueueProvider>
        <WorkshopModal active={active} onSelect={vi.fn()} onToast={vi.fn()}
          installedWorkshopIds={new Set()} onClose={vi.fn()} />
      </DownloadQueueProvider>
    );
    expect(html.match(/aria-label="Close dialog"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toContain('Browse');
    expect(html).toContain('Subscriptions');
    expect(html).toContain('Downloads');
    expect(html.includes('aria-label="Workshop search"')).toBe(active === 'workshop');
  });

  it('only shows the extra shortcut when work needs attention', () => {
    const render = () => renderToStaticMarkup(
      <DownloadQueueProvider><WorkshopShortcut onSelect={vi.fn()} /></DownloadQueueProvider>
    );
    expect(render()).not.toContain('Open downloads');
    Object.assign(summary, { total: 8, downloading: 3, pending: 2, failed: 1, installed: 2 });
    expect(render()).toContain('3 downloading · 2 queued · 1 failed');
    Object.assign(summary, { total: 8, downloading: 0, pending: 0, failed: 0, installed: 8 });
    expect(render()).not.toContain('Open downloads');
  });

  it('keeps subscribing separate from adding an item to Downloads', () => {
    const props = { busy: false, onSubscribe: vi.fn(), onQueue: vi.fn() };
    const html = renderToStaticMarkup(<WorkshopSubscriptionAction {...props} installed={false} subscribed />);
    expect(html).toContain('Add to queue');
    expect(html).toContain('Subscribed');
    const queued = renderToStaticMarkup(
      <WorkshopSubscriptionAction {...props} installed={false} subscribed={false} status="pending" />
    );
    expect(queued).toContain('Open downloads');
    expect(queued).toContain('Queued');
    expect(queued).not.toContain('Add to queue');
  });
});
