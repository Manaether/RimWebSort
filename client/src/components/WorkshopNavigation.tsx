import { DownloadCloud, RefreshCw, Store } from 'lucide-react';
import { useWorkshopQueue } from '../hooks/DownloadQueueProvider';
import type { ToolId } from '../services/localMetrics';

const tabs = [
  { id: 'workshop', label: 'Browse', icon: Store },
  { id: 'sync', label: 'Subscriptions', icon: RefreshCw },
  { id: 'downloads', label: 'Downloads', icon: DownloadCloud },
] as const satisfies readonly { id: ToolId; label: string; icon: typeof Store }[];

export type WorkshopTab = typeof tabs[number]['id'];

export function isWorkshopTab(id: string | undefined): id is WorkshopTab {
  return tabs.some(tab => tab.id === id);
}

type NavigationProps = { onSelect: (tab: WorkshopTab) => void };

export function WorkshopShortcut({ onSelect }: NavigationProps) {
  const { summary, busy } = useWorkshopQueue();
  const { pending, downloading, failed, total, installed } = summary;
  const status = [
    downloading && `${downloading} downloading`,
    pending && `${pending} queued`,
    failed && `${failed} failed`,
  ].filter(Boolean).join(' · ');
  return (
    <div className="flex items-center gap-0.5">
      <button type="button" className="tool-button" onClick={() => onSelect('workshop')}>
        <Store size={15} /> Workshop
      </button>
      {(busy || status) && (
        <button type="button" className="tool-button"
          title={`Open downloads · ${installed} of ${total} installed`}
          aria-label={`Open downloads, ${status || 'starting'}`}
          style={failed
            ? { color: 'var(--danger)', background: 'var(--danger-bg)' }
            : { color: 'var(--accent)', background: 'var(--bg-selected)' }}
          onClick={() => onSelect('downloads')}>
          <DownloadCloud size={14} />
          <span className="hidden xl:inline">{status || 'Starting…'}</span>
          <span className="xl:hidden">{total - installed || '…'}</span>
        </button>
      )}
    </div>
  );
}

export function WorkshopNavigation({ active, onSelect }: NavigationProps & { active: WorkshopTab }) {
  const { summary } = useWorkshopQueue();
  return (
    <nav aria-label="Workshop sections"
      className="mb-3 flex shrink-0 flex-wrap gap-1 border-b border-[var(--border-subtle)] pb-2">
      {tabs.map(({ id, label, icon: Icon }) => (
        <button type="button" key={id} className="tool-button"
          aria-pressed={id === active} onClick={() => onSelect(id)}
          style={active === id ? { color: 'var(--accent)', background: 'var(--bg-selected)' } : undefined}>
          <Icon size={15} /> {label}
          {id === 'downloads' && summary.total > 0 && (
            <span className="rounded-full bg-[var(--bg-elevated)] px-1.5 tabular-nums">
              {summary.total}
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}
