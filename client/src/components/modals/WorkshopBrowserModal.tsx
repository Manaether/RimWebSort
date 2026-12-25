import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, DownloadCloud, ExternalLink, Loader2, Search, Star } from 'lucide-react';
import type { WorkshopBrowseResponse, WorkshopDownloadStatus, WorkshopModSummary } from '#shared';
import { makeSteamWebUrl } from '#shared';
import { api, ApiError } from '../../api';
import { formatBytes } from '../../utils/format';
import type { DownloadQueue } from '../../hooks/useDownloadQueue';
import { DOWNLOAD_STATUS_LABEL } from '../../services/downloadQueue';

const SORT_OPTIONS = [
  { key: 'relevance', label: 'Relevance' },
  { key: 'subscribers', label: 'Most subscribed' },
  { key: 'rating', label: 'Highest rated' },
  { key: 'updated', label: 'Recently updated' },
  { key: 'size', label: 'Smallest download' },
] as const;
type SortKey = typeof SORT_OPTIONS[number]['key'];

const SUBSCRIBED_STORAGE_KEY = 'rimwebsort-workshop-subscribed';

function loadSubscribedIds(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(SUBSCRIBED_STORAGE_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/**
 * Combine Steam's authoritative subscription list with optimistic marks made
 * while the fetch was in flight. The authoritative list REPLACES the stale
 * localStorage cache so unsubscribed ids drop out instead of lingering.
 */
export function mergeSubscribedIds(steamIds: string[], optimistic: Set<string>): Set<string> {
  return new Set([...steamIds, ...optimistic]);
}

function formatCount(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(value);
}

function sortResults(items: WorkshopModSummary[], sort: SortKey): WorkshopModSummary[] {
  const sorted = [...items];
  switch (sort) {
    case 'subscribers':
      return sorted.sort((a, b) => b.subscriptions - a.subscriptions);
    case 'rating':
      return sorted.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || b.totalVotes - a.totalVotes);
    case 'updated':
      return sorted.sort((a, b) => (b.timeUpdated ?? 0) - (a.timeUpdated ?? 0));
    case 'size':
      return sorted.sort((a, b) => a.fileSizeBytes - b.fileSizeBytes);
    default:
      return sorted; // Steam's relevance order
  }
}

export function WorkshopSubscriptionAction({ installed, subscribed, busy, onSubscribe, status, onQueue }: {
  installed: boolean;
  subscribed: boolean;
  busy: boolean;
  onSubscribe: () => void;
  status?: WorkshopDownloadStatus;
  onQueue?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 mt-2">
      {installed && (
        <span className="rounded-full px-2 py-0.5 text-[10px] font-medium"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}>Installed</span>
      )}
      {!installed && onQueue && (
        <button type="button" className="tool-button" onClick={onQueue}
          title={status ? 'Open downloads' : 'Add to Downloads without subscribing or starting the download'}>
          <DownloadCloud size={14} />
          {status ? DOWNLOAD_STATUS_LABEL[status] : 'Add to queue'}
        </button>
      )}
      <button className="tool-button outlined ml-auto" disabled={busy || subscribed} onClick={onSubscribe}>
        {busy && <Loader2 className="w-3 h-3 animate-spin" />}
        {subscribed ? 'Subscribed' : 'Subscribe'}
      </button>
    </div>
  );
}

interface WorkshopBrowserModalProps {
  installedWorkshopIds: Set<string>;
  queue: DownloadQueue;
  onOpenDownloads: () => void;
  onToast: (kind: 'success' | 'error' | 'info', message: string) => void;
}

export const WorkshopBrowserModal: React.FC<WorkshopBrowserModalProps> = ({
  installedWorkshopIds,
  queue,
  onOpenDownloads,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [data, setData] = useState<WorkshopBrowseResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('relevance');
  const [subscribedIds, setSubscribedIds] = useState<Set<string>>(loadSubscribedIds);
  const [subscribing, setSubscribing] = useState<Set<string>>(new Set());
  const searchRequest = useRef<AbortController | null>(null);
  const pendingMarksRef = useRef<Set<string>>(new Set());

  const browse = useCallback(async (query: string, page: number) => {
    searchRequest.current?.abort();
    const request = new AbortController();
    searchRequest.current = request;
    setLoading(true);
    setError(null);
    try {
      const response = await api.workshopBrowse(query, page, request.signal);
      if (request.signal.aborted) return;
      setData(response);
      if (!response.results.length) setError('No mods matched this search.');
    } catch (err) {
      if (request.signal.aborted) return;
      const message =
        err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Steam Workshop browse failed';
      setError(message);
      setData(null);
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void browse('', 1);
    return () => searchRequest.current?.abort();
  }, [browse]);

  // Real subscription state comes from Steam; localStorage only caches the last
  // known set and covers optimistic marks between refreshes.
  useEffect(() => {
    const request = new AbortController();
    void (async () => {
      try {
        const response = await api.workshopSubscribed(request.signal);
        if (request.signal.aborted || !response.ok) return;
        // Optimistic marks added while the fetch was in flight survive; the
        // stale localStorage cache does not.
        const marked = new Set(pendingMarksRef.current);
        pendingMarksRef.current.clear();
        setSubscribedIds(mergeSubscribedIds(response.ids, marked));
      } catch {
        // Steam unreachable — local markers stay as fallback.
      }
    })();
    return () => request.abort();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SUBSCRIBED_STORAGE_KEY, JSON.stringify([...subscribedIds]));
    } catch { /* The in-memory view still works when storage is full or disabled. */ }
  }, [subscribedIds]);

  const markSubscribed = (id: string) => {
    pendingMarksRef.current.add(id);
    setSubscribedIds(prev => new Set(prev).add(id));
  };

  const handleSubscribe = async (item: WorkshopModSummary) => {
    setSubscribing(prev => new Set(prev).add(item.workshopId));
    try {
      await api.steamUgc({ action: 'subscribe', workshopIds: [item.workshopId] });
      markSubscribed(item.workshopId);
      onToast('success', `Subscribed to ${item.title}`);
    } catch (err) {
      const detail = err instanceof ApiError && err.message ? err.message : 'Steam could not confirm the subscription';
      onToast('error', `Subscribe failed: ${detail}`);
    } finally {
      setSubscribing(prev => {
        const next = new Set(prev);
        next.delete(item.workshopId);
        return next;
      });
    }
  };

  const page = data?.query.page ?? 1;
  const totalPages = data?.query.totalPages ?? 0;
  const visible = useMemo(() => data ? sortResults(data.results, sort) : [], [data, sort]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <form
          className="flex items-center gap-2 flex-1 min-w-[240px]"
          onSubmit={e => {
            e.preventDefault();
            void browse(search.trim(), 1);
          }}
        >
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search mods (e.g. vanilla expanded, colony manager)"
              aria-label="Workshop search"
              className="w-full pl-8 pr-2 py-1.5 rounded-md text-xs border focus-visible:outline-[var(--accent)]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
          <button type="submit" className="tool-button outlined" disabled={loading}>
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Search'}
          </button>
        </form>
        <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          Sort
          <select
            value={sort}
            onChange={e => setSort(e.target.value as SortKey)}
            aria-label="Sort results"
            className="px-1.5 py-1 rounded-md text-xs border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            {SORT_OPTIONS.map(opt => (
              <option key={opt.key} value={opt.key}>{opt.label}</option>
            ))}
          </select>
        </label>
        <span className="text-[11px] text-[var(--text-muted)]">
          {data && `${data.query.totalCount} results · `}Sort applies to this page only.
        </span>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-md border px-3 py-2 mb-3 text-xs" role="alert"
          style={{ borderColor: 'var(--danger)', color: 'var(--danger)', backgroundColor: 'var(--danger-bg)' }}>
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button className="tool-button" onClick={() => void browse(search.trim(), page)}>Retry</button>
        </div>
      )}

      {loading && !data && (
        <div className="grid place-items-center py-10 text-sm text-[var(--text-secondary)]" role="status">
          <Loader2 className="w-5 h-5 animate-spin mb-2" />
          Loading Workshop results…
        </div>
      )}

      <div className={loading ? 'opacity-60 pointer-events-none transition-opacity' : ''}>
        <div className="grid gap-2 grid-cols-1 md:grid-cols-2">
          {visible.map(item => {
            const installed = installedWorkshopIds.has(item.workshopId);
            const subscribed = subscribedIds.has(item.workshopId);
            const busy = subscribing.has(item.workshopId);
            const status = queue.entries[item.workshopId]?.status;
            return (
              <article
                key={item.workshopId}
                className="flex gap-3 rounded-lg border p-2.5"
                style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
              >
                <a href={makeSteamWebUrl(item.workshopId)} target="_blank" rel="noreferrer" className="shrink-0"
                  title="Open on Steam">
                  {item.previewUrl ? (
                    <img src={item.previewUrl} alt="" loading="lazy" width={96} height={54}
                      className="w-24 h-[54px] rounded-md object-cover" style={{ backgroundColor: 'var(--bg-surface)' }} />
                  ) : (
                    <div className="w-24 h-[54px] rounded-md grid place-items-center text-[10px]"
                      style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-muted)' }}>no image</div>
                  )}
                </a>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <a href={makeSteamWebUrl(item.workshopId)} target="_blank" rel="noreferrer"
                      className="text-xs font-semibold leading-snug hover:underline line-clamp-2" title={item.title}>
                      {item.title}
                      <ExternalLink className="inline w-3 h-3 ml-1 -mt-0.5 text-[var(--text-muted)]" />
                    </a>
                    {item.rating !== null && (
                      <span className="flex items-center gap-0.5 text-[11px] tabular-nums shrink-0"
                        title={`${item.totalVotes} votes`}>
                        <Star className="w-3 h-3 fill-current text-[var(--accent)]" />{item.rating.toFixed(2)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] leading-snug line-clamp-2 mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    {item.description}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[10px] tabular-nums"
                    style={{ color: 'var(--text-muted)' }}>
                    <span>{formatCount(item.subscriptions)} subs</span>
                    <span>·</span>
                    <span>{item.fileSizeBytes ? formatBytes(item.fileSizeBytes) : '–'}</span>
                    {item.tags.slice(0, 3).map(tag => (
                      <span key={tag} className="rounded px-1 py-px"
                        style={{ backgroundColor: 'var(--bg-surface)' }}>{tag}</span>
                    ))}
                  </div>
                  <WorkshopSubscriptionAction
                    installed={installed}
                    subscribed={subscribed}
                    busy={busy}
                    status={status}
                    onQueue={() => {
                      if (status) return onOpenDownloads();
                      queue.addIds([item.workshopId], { [item.workshopId]: item.title });
                      onToast('info', 'Added to Downloads. Start the download when ready.');
                    }}
                    onSubscribe={() => void handleSubscribe(item)}
                  />
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-3">
          <button className="tool-button" disabled={loading || page <= 1}
            onClick={() => void browse(data?.query.search ?? '', page - 1)} aria-label="Previous page">
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-xs tabular-nums text-[var(--text-secondary)]">Page {page} / {totalPages}</span>
          <button className="tool-button" disabled={loading || page >= totalPages}
            onClick={() => void browse(data?.query.search ?? '', page + 1)} aria-label="Next page">
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
};
