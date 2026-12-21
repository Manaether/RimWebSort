import { STEAM_APP_ID, type WorkshopBrowseResponse, type WorkshopModSummary } from '#shared';

// Steam's Workshop browse page is server-rendered: results live in a JSON blob
// inside <script type="application/json" id="valve-ssr-data">, under
// renderContext.queryData -> queries[] -> entry with queryKey[0] === 'workshop_browse'.
// The page ignores a JSON accept header, so we parse the SSR blob (see ROADMAP 19).

const SSR_SCRIPT_RE = /<script type="application\/json" id="valve-ssr-data"[^>]*>([\s\S]*?)<\/script>/;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

interface RawBrowseResult {
  publishedfileid?: unknown;
  title?: unknown;
  short_description?: unknown;
  preview_url?: unknown;
  creator?: unknown;
  tags?: unknown;
  subscriptions?: unknown;
  lifetime_subscriptions?: unknown;
  favorited?: unknown;
  views?: unknown;
  file_size?: unknown;
  time_created?: unknown;
  time_updated?: unknown;
  star_rating?: unknown;
  total_votes?: unknown;
  banned?: unknown;
  workshop_accepted?: unknown;
}

interface RawBrowseState {
  eresult?: unknown;
  current_page?: unknown;
  total_pages?: unknown;
  total_count?: unknown;
  results?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function asOptionalNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return null;
}

function asOptionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

// Returns the raw workshop_browse state when the HTML carries a parseable blob.
export function extractWorkshopBrowseState(html: string): RawBrowseState | null {
  const script = html.match(SSR_SCRIPT_RE);
  if (!script) return null;
  let outer: unknown;
  try {
    outer = JSON.parse(script[1]);
  } catch {
    return null;
  }
  if (!isRecord(outer) || typeof outer.renderContext !== 'object' || outer.renderContext === null) return null;
  const renderContext = outer.renderContext as Record<string, unknown>;
  if (typeof renderContext.queryData !== 'string') return null;
  let queryData: unknown;
  try {
    queryData = JSON.parse(renderContext.queryData);
  } catch {
    return null;
  }
  if (!isRecord(queryData) || !Array.isArray(queryData.queries)) return null;
  for (const entry of queryData.queries) {
    if (!isRecord(entry)) continue;
    const queryKey = entry.queryKey;
    if (!Array.isArray(queryKey) || queryKey[0] !== 'workshop_browse') continue;
    const state = isRecord(entry.state) ? entry.state.data : undefined;
    if (isRecord(state)) return state as RawBrowseState;
    if (isRecord(entry.data)) return entry.data as RawBrowseState;
  }
  return null;
}

function normalizeResult(raw: RawBrowseResult): WorkshopModSummary | null {
  const workshopId = typeof raw.publishedfileid === 'string' ? raw.publishedfileid : String(raw.publishedfileid ?? '');
  if (!/^\d+$/.test(workshopId)) return null;
  if (raw.banned === true) return null; // banned items cannot be subscribed and only add noise
  const tags = Array.isArray(raw.tags)
    ? raw.tags
        .map((tag) => {
          if (!isRecord(tag)) return '';
          const name = typeof tag.display_name === 'string' ? tag.display_name : tag.tag;
          return typeof name === 'string' ? name : '';
        })
        .filter((name) => name.length > 0)
    : [];
  const rating = typeof raw.star_rating === 'number' && raw.star_rating >= 0 ? raw.star_rating : null;
  return {
    workshopId,
    title: typeof raw.title === 'string' ? raw.title : workshopId,
    description: typeof raw.short_description === 'string' ? raw.short_description : '',
    previewUrl: asOptionalString(raw.preview_url),
    creatorId: asOptionalString(raw.creator),
    tags,
    subscriptions: asNumber(raw.subscriptions),
    lifetimeSubscriptions: asNumber(raw.lifetime_subscriptions),
    favorited: asNumber(raw.favorited),
    views: asNumber(raw.views),
    fileSizeBytes: asNumber(raw.file_size),
    timeCreated: asOptionalNumber(raw.time_created),
    timeUpdated: asOptionalNumber(raw.time_updated),
    rating,
    totalVotes: asNumber(raw.total_votes),
    accepted: raw.workshop_accepted === true,
  };
}

// Pure parse path, shared by the live fetcher and fixture-based tests.
export function parseWorkshopBrowseHtml(
  html: string,
  fallbackQuery: { search: string; page: number },
): WorkshopBrowseResponse {
  const state = extractWorkshopBrowseState(html);
  if (!state || asNumber(state.eresult) !== 1) {
    return {
      query: { search: fallbackQuery.search, page: fallbackQuery.page, totalPages: 0, totalCount: 0 },
      results: [],
    };
  }
  const rawResults = Array.isArray(state.results) ? (state.results as RawBrowseResult[]) : [];
  const results = rawResults
    .map((raw) => normalizeResult(raw))
    .filter((item): item is WorkshopModSummary => item !== null);
  return {
    query: {
      search: fallbackQuery.search,
      page: asNumber(state.current_page) || fallbackQuery.page,
      totalPages: asNumber(state.total_pages),
      totalCount: asNumber(state.total_count),
    },
    results,
  };
}

export function makeBrowseUrl(params: { search: string; page: number }): string {
  const url = new URL('https://steamcommunity.com/workshop/browse/');
  url.searchParams.set('appid', STEAM_APP_ID);
  url.searchParams.set('section', 'readytouseitems');
  if (params.search) url.searchParams.set('searchtext', params.search);
  if (params.page > 1) url.searchParams.set('p', String(params.page));
  return url.toString();
}

export async function searchWorkshop(params: {
  search: string;
  page: number;
  signal?: AbortSignal;
}): Promise<WorkshopBrowseResponse> {
  const url = makeBrowseUrl(params);
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`Steam Workshop browse responded with HTTP ${res.status}`);
  }
  const html = await res.text();
  return parseWorkshopBrowseHtml(html, { search: params.search, page: params.page });
}
