import { useMemo, useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { subscribeWorkshopIds } from '../../services/steam';
import type { IssuesDrawerProps } from './IssuesDrawer';

type Props = Pick<IssuesDrawerProps, 'diagnostics' | 'onToast' | 'onRefresh'>;

export function MissingDependencies({ diagnostics, onToast, onRefresh }: Props) {
  const [subscribingId, setSubscribingId] = useState<string | null>(null);

  const workshopIds = useMemo(
    () => [...new Set(diagnostics.missingDeps.flatMap(dep => dep.workshopId ? [dep.workshopId] : []))],
    [diagnostics.missingDeps]
  );

  const subscribe = async (wsIds: string[], label: string) => {
    setSubscribingId(label);
    try {
      await subscribeWorkshopIds(wsIds);
      await onRefresh?.();
      onToast('success', `Subscribed to ${wsIds.length} mod(s) via Steam (Steam will download shortly)`);
    } catch (err) {
      if (wsIds.length > 1) await onRefresh?.();
      onToast('error', (err as Error).message);
    } finally {
      setSubscribingId(null);
    }
  };

  const copyAllWorkshopUrls = async () => {
    const urls = diagnostics.missingDeps
      .map((m) => m.steamWebUrl || m.searchUrl)
      .filter(Boolean);
    await navigator.clipboard.writeText(urls.join('\n'));
    onToast('success', `Copied ${urls.length} Steam Workshop links`);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          Required mods missing from your disk, with resolved Steam Workshop links.
        </p>
        {diagnostics.missingDeps.length > 0 && (
          <div className="flex items-center gap-1.5">
            {workshopIds.length > 0 && (
              <button
                disabled={subscribingId !== null}
                onClick={() =>
                  void subscribe(
                    workshopIds,
                    'ALL'
                  )
                }
                className="px-2.5 py-1 rounded text-xs font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              >
                {subscribingId === 'ALL'
                  ? 'Subscribing...'
                  : `Subscribe All in Steam (${workshopIds.length})`}
              </button>
            )}
            <button
              onClick={() => void copyAllWorkshopUrls()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border cursor-pointer"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              <Copy className="w-3.5 h-3.5" />
              Copy All URLs
            </button>
          </div>
        )}
      </div>

      {diagnostics.missingDeps.length === 0 ? (
        <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          All required dependencies are installed locally!
        </div>
      ) : (
        <div className="space-y-1.5">
          {diagnostics.missingDeps.map((dep) => (
            <div
              key={dep.packageIdLower}
              className="rounded-md border p-2.5 flex items-center justify-between gap-2 text-xs"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="min-w-0">
                <div className="font-semibold">{dep.displayName}</div>
                <div className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                  {dep.packageId} · Required by {dep.requiredBy.length} active mod(s)
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {dep.workshopId && (
                  <button
                    disabled={subscribingId !== null}
                    onClick={() => void subscribe([dep.workshopId!], dep.workshopId!)}
                    className="px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                  >
                    {subscribingId === dep.workshopId ? 'Subscribing...' : 'Subscribe'}
                  </button>
                )}
                <a
                  href={dep.steamWebUrl || dep.searchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold border"
                  style={{
                    backgroundColor: dep.workshopId ? 'var(--bg-surface)' : 'var(--accent)',
                    borderColor: dep.workshopId ? 'var(--border-subtle)' : 'transparent',
                    color: dep.workshopId ? 'var(--info)' : 'var(--accent-fg)',
                  }}
                >
                  <ExternalLink className="w-3 h-3" />
                  {dep.steamWebUrl ? 'Open Workshop' : 'Search Workshop'}
                </a>
                {dep.steamClientUrl && (
                  <a
                    href={dep.steamClientUrl}
                    className="px-2 py-1 rounded text-[11px] border"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    Steam App
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
