import { useEffect, useState, useSyncExternalStore } from 'react';
import { LoaderCircle } from 'lucide-react';
import { getActivities, subscribeActivity } from '../services/activity';

function Elapsed({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.floor((now - startedAt) / 1000);
  if (seconds < 2) return null;
  return (
    <span aria-hidden="true" className="text-xs tabular-nums text-[var(--text-secondary)]">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </span>
  );
}

export function ActivityCard({ label, startedAt, more = 0 }: {
  label: string; startedAt?: number; more?: number;
}) {
  return (
    <div role="status" aria-atomic="true"
      className="flex items-center gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-3 text-sm font-medium text-[var(--text-primary)] shadow-xl">
      <LoaderCircle aria-hidden="true" size={20} className="shrink-0 motion-safe:animate-spin text-[var(--accent)]" />
      <div>
        {label}
        {more > 0 && <div className="text-xs text-[var(--text-secondary)]">
          {more} other {more === 1 ? 'task' : 'tasks'} in progress
        </div>}
      </div>
      {startedAt !== undefined && <Elapsed key={startedAt} startedAt={startedAt} />}
    </div>
  );
}

export function ActivityPopup() {
  const tasks = useSyncExternalStore(subscribeActivity, getActivities, getActivities);
  const current = tasks.at(-1);
  if (!current) return null;
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-16 z-[100] flex justify-center">
      <ActivityCard {...current} more={tasks.length - 1} />
    </div>
  );
}
