import { useState } from 'react';
import { CloudDownload, ExternalLink } from 'lucide-react';
import { makeSteamWebUrl, type ModListEntry, type ModListWorkshopPlan, type ModRecord } from '#shared';
import { api } from '../../api';
import { subscribeWorkshopIds, type WorkshopSubscriptionProgress } from '../../services/steam';

const reasons = {
  official: 'Game or DLC',
  local: 'Install separately',
  ambiguous: 'Conflicting matches',
  unresolved: 'No Workshop ID',
};

interface Props {
  list: ModListEntry;
  catalog: Record<string, ModRecord>;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onRefresh?: () => Promise<void>;
}

export function ListWorkshop({ list, catalog, busy, setBusy, onRefresh }: Props) {
  const [plan, setPlan] = useState<ModListWorkshopPlan>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(0);
  const [progress, setProgress] = useState<WorkshopSubscriptionProgress>();
  const [confirmed, setConfirmed] = useState(0);
  const items = plan?.items.filter(item => !Object.hasOwn(catalog, item.packageId)) ?? [];
  const skipped = plan?.skipped.filter(item => !Object.hasOwn(catalog, item.packageId)) ?? [];

  async function review() {
    setChecking(true);
    setPlan(undefined);
    setError('');
    setConfirmed(0);
    setPending(0);
    try {
      const preview = await api.listWorkshopPlan(list.id);
      setPlan(preview);
      if (preview.items.length) {
        const subscriptions = await api.workshopSubscribed();
        if (!subscriptions.ok) throw new Error(subscriptions.error || 'Could not check Steam subscriptions.');
        const existing = new Set(subscriptions.ids);
        const remaining = preview.items.filter(item => !existing.has(item.workshopId));
        setPending(preview.items.length - remaining.length);
        setPlan({ ...preview, items: remaining });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setChecking(false);
    }
  }

  async function subscribe() {
    if (busy || checking || error || confirmed || !items.length) return;
    setBusy(true);
    setProgress({ total: items.length, processed: 0, confirmed: 0 });
    try {
      await subscribeWorkshopIds(items.map(item => item.workshopId), setProgress);
      setConfirmed(items.length);
    } catch (err) {
      // Re-read Steam before offering another attempt after a partial or uncertain result.
      setError((err as Error).message);
    } finally {
      setProgress(undefined);
      setBusy(false);
    }
  }

  const button = 'tool-button outlined disabled:opacity-50';
  return (
    <div className="space-y-2 border-t pt-2" style={{ borderColor: 'var(--border-subtle)' }}>
      <div className="flex flex-wrap items-center gap-2">
        <button className={button} disabled={checking || busy} onClick={() => void review()}>
          <CloudDownload size={14} />
          {checking ? 'Checking…' : plan || error ? 'Check again' : 'Subscribe missing Workshop mods'}
        </button>
        {plan && !checking && !error && !confirmed && items.length > 0 && (
          <button className="rounded px-3 py-1.5 font-semibold cursor-pointer disabled:opacity-60"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            disabled={busy} onClick={() => void subscribe()}>
            {progress ? `Subscribing… ${progress.processed}/${progress.total}` : `Subscribe all (${items.length})`}
          </button>
        )}
        {plan && !checking && !busy && <>
          {onRefresh && <button className={button} onClick={() => void onRefresh()}>Rescan library</button>}
          <button className={button} onClick={() => { setPlan(undefined); setError(''); setConfirmed(0); setPending(0); }}>Dismiss</button>
        </>}
      </div>
      <div role="status" className="space-y-1 text-[var(--text-secondary)]">
        {error && <p className="text-[var(--danger)]">{error} Use Check again to refresh Steam status before retrying.</p>}
        {confirmed > 0 && <p>Steam confirmed {confirmed} {confirmed === 1 ? 'subscription' : 'subscriptions'}. Rescan after downloads finish.</p>}
        {pending > 0 && <p>{pending} already subscribed. Check Steam for pending downloads.</p>}
        {plan && !checking && !error && !confirmed && !items.length && !pending && <p>No new Workshop subscriptions available.</p>}
      </div>
      {plan && !checking && <>
        {items.length > 0 && !confirmed && <details>
          <summary className="cursor-pointer">Review Workshop matches ({items.length})</summary>
          <p className="my-1 text-[var(--text-muted)]">Check IDs from shared lists before subscribing. Your active list stays unchanged.</p>
          <ul className="max-h-44 overflow-y-auto">
            {items.map(item => <li key={item.workshopId} className="flex gap-2 items-center py-1">
              <span className="min-w-0 flex-1 break-all">{item.name || item.packageId}</span>
              <span className="text-[var(--text-muted)]">{item.source}</span>
              <a className="inline-flex items-center gap-1 text-[var(--info)]" target="_blank" rel="noreferrer"
                href={makeSteamWebUrl(item.workshopId)}>{item.workshopId} <ExternalLink size={12} /></a>
            </li>)}
          </ul>
        </details>}
        {skipped.length > 0 && <details>
          <summary className="cursor-pointer">Skipped ({skipped.length})</summary>
          <ul className="max-h-36 overflow-y-auto text-[var(--text-secondary)]">
            {skipped.map(item => <li className="break-all py-0.5" key={item.packageId}>
              {item.packageId} · {reasons[item.reason]}
            </li>)}
          </ul>
        </details>}
        {skipped.some(item => item.reason === 'unresolved' || item.reason === 'ambiguous') &&
          <p className="text-[var(--text-muted)]">For missing IDs, import a new ModsConfig XML export from the sender’s updated RimWebSort.</p>}
      </>}
    </div>
  );
}
