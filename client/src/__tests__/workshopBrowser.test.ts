import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mergeSubscribedIds, WorkshopSubscriptionAction } from '../components/modals/WorkshopBrowserModal';

describe('Workshop subscription controls', () => {
  const render = (installed: boolean, subscribed: boolean, busy = false) =>
    renderToStaticMarkup(createElement(WorkshopSubscriptionAction, {
      installed, subscribed, busy, onSubscribe: () => {},
    }));

  it('offers an explicit subscription for a local leftover and only one installed marker', () => {
    const html = render(true, false);
    expect(html.match(/Installed/g)).toHaveLength(1);
    expect(html).toContain('>Subscribe</button>');
    expect(html).not.toContain('disabled');
    expect(html).not.toContain('On disk');
  });

  it('blocks duplicate subscription requests while busy or already subscribed', () => {
    expect(render(false, true)).toContain('disabled');
    expect(render(true, false, true)).toContain('disabled');
    expect(render(true, true).match(/Subscribed/g)).toHaveLength(1);
  });
});

describe('mergeSubscribedIds', () => {
  it('takes the authoritative Steam list as the base, dropping stale cached ids', () => {
    // The caller passes only the Steam list plus optimistic marks, so ids
    // that were unsubscribed on Steam no longer linger in the cache.
    const merged = mergeSubscribedIds(['a', 'b'], new Set());
    expect([...merged].sort()).toEqual(['a', 'b']);
  });

  it('keeps optimistic marks made while the fetch was in flight', () => {
    const merged = mergeSubscribedIds(['a'], new Set(['b']));
    expect([...merged].sort()).toEqual(['a', 'b']);
  });

  it('applies an empty authoritative list (everything unsubscribed)', () => {
    expect(mergeSubscribedIds([], new Set()).size).toBe(0);
    expect([...mergeSubscribedIds([], new Set(['b']))]).toEqual(['b']);
  });
});
