import { describe, expect, it } from 'vitest';
import { makeBrowseUrl, parseWorkshopBrowseHtml } from '../engine/workshopBrowse.js';

// Synthetic fixture mirroring Steam's server-rendered Workshop browse page:
// results live in the valve-ssr-data JSON blob under renderContext.queryData.
function makeBrowseHtml(state: Record<string, unknown>): string {
  const outer = {
    renderContext: {
      queryData: JSON.stringify({
        queries: [
          { queryKey: ['other_query'], state: { data: { ignored: true } } },
          { queryKey: ['workshop_browse', { p: 1 }], state: { data: state } },
        ],
      }),
    },
  };
  return `<html><head><script type="application/json" id="valve-ssr-data">${JSON.stringify(outer)}</script></head><body></body></html>`;
}

const baseState = {
  eresult: 1,
  current_page: 1,
  total_pages: 5,
  total_count: 150,
  results: [
    {
      publishedfileid: '2890901070',
      title: 'Vanilla Expanded Framework',
      short_description: 'Framework for VE mods',
      preview_url: 'https://images.steamusercontent.com/ugc/abc123/',
      creator: '76561198000000000',
      tags: [
        { tag: 'Mod', display_name: 'Mod' },
        { tag: '1.5', display_name: '1.5' },
      ],
      subscriptions: 500000,
      lifetime_subscriptions: 900000,
      favorited: 12000,
      views: 2000000,
      file_size: '1234567',
      time_created: 1600000000,
      time_updated: 1700000000,
      star_rating: 4.72,
      total_votes: 3000,
      banned: false,
      workshop_accepted: true,
    },
    {
      publishedfileid: '1234567890',
      title: 'Banned Mod',
      star_rating: -1,
      total_votes: 0,
      banned: true,
    },
    {
      publishedfileid: 'not-a-number',
      title: 'Bad id entry',
    },
  ],
};

describe('workshop browse parsing', () => {
  it('normalizes results from the SSR blob', () => {
    const parsed = parseWorkshopBrowseHtml(makeBrowseHtml(baseState), { search: '', page: 1 });
    expect(parsed.query).toEqual({ search: '', page: 1, totalPages: 5, totalCount: 150 });
    // Banned and bad-id entries are dropped.
    expect(parsed.results).toHaveLength(1);
    const item = parsed.results[0];
    expect(item.workshopId).toBe('2890901070');
    expect(item.title).toBe('Vanilla Expanded Framework');
    expect(item.tags).toEqual(['Mod', '1.5']);
    expect(item.subscriptions).toBe(500000);
    expect(item.fileSizeBytes).toBe(1234567);
    expect(item.rating).toBe(4.72);
    expect(item.accepted).toBe(true);
    expect(item.previewUrl).toBe('https://images.steamusercontent.com/ugc/abc123/');
    expect(item.creatorId).toBe('76561198000000000');
  });

  it('maps star_rating -1 to a null rating', () => {
    const html = makeBrowseHtml({
      ...baseState,
      results: [{ publishedfileid: '1', title: 'No votes', star_rating: -1, total_votes: 0 }],
    });
    const parsed = parseWorkshopBrowseHtml(html, { search: 'x', page: 2 });
    expect(parsed.results[0].rating).toBeNull();
    expect(parsed.query.page).toBe(1); // page comes from the blob
    expect(parsed.query.search).toBe('x'); // search echoes the caller's query
  });

  it('returns empty results when the blob is missing or malformed', () => {
    expect(parseWorkshopBrowseHtml('<html>no blob</html>', { search: 'q', page: 1 }).results).toEqual([]);
    expect(parseWorkshopBrowseHtml(
      '<html><script type="application/json" id="valve-ssr-data">{broken</script></html>',
      { search: 'q', page: 1 },
    ).results).toEqual([]);
  });

  it('returns empty results when eresult is not success', () => {
    const parsed = parseWorkshopBrowseHtml(makeBrowseHtml({ ...baseState, eresult: 2 }), {
      search: 'q',
      page: 1,
    });
    expect(parsed.results).toEqual([]);
    expect(parsed.query.totalPages).toBe(0);
  });

  it('falls back to the requested page when the blob omits it', () => {
    const parsed = parseWorkshopBrowseHtml(
      makeBrowseHtml({ eresult: 1, results: [] }),
      { search: '', page: 3 },
    );
    expect(parsed.query.page).toBe(3);
  });

  it('builds browse URLs with appid, search and page params', () => {
    expect(makeBrowseUrl({ search: '', page: 1 })).toContain('appid=294100');
    expect(makeBrowseUrl({ search: '', page: 1 })).not.toContain('searchtext');
    expect(makeBrowseUrl({ search: '', page: 1 })).not.toContain('p=2');
    const url = makeBrowseUrl({ search: 'vanilla expanded', page: 2 });
    // URLSearchParams encodes spaces as '+'.
    expect(url).toContain('searchtext=vanilla+expanded');
    expect(url).toContain('p=2');
  });
});