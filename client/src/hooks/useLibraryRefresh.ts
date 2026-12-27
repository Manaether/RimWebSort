import { useCallback, useEffect, useRef } from 'react';
import { api } from '../api';
import type { AppSettings, RefreshResponse } from '../types';

type Reason = 'manual' | 'changed' | 'reconnect';

export function useLibraryRefresh(
  settings: AppSettings | null,
  applyCatalog: (data: RefreshResponse) => void,
  showToast: (kind: 'error' | 'info', text: string) => void
) {
  const pending = useRef<Reason | null>(null);
  const running = useRef<Promise<RefreshResponse | undefined> | null>(null);

  // Serialize scans and fold events during a request into one follow-up. Manual
  // refreshes and reconnections must bypass the shared watcher snapshot.
  const refresh = useCallback((reason: Reason) => {
    if (!pending.current || reason !== 'changed') pending.current = reason;
    if (running.current) return running.current;

    async function drain() {
      try {
        while (pending.current) {
          const fromWatcher = pending.current === 'changed';
          pending.current = null;
          try {
            const data = await api.refresh(fromWatcher);
            if (pending.current) continue;
            applyCatalog(data);
            return data;
          } catch (error) {
            if (!pending.current) showToast('error', (error as Error).message);
          }
        }
      } finally {
        running.current = null;
      }
    }
    running.current = drain();
    return running.current;
  }, [applyCatalog, showToast]);

  useEffect(() => {
    if (!settings?.autoRefreshLibrary) return;
    const stream = api.libraryEvents();
    let interrupted = false;
    const onChange = () => void refresh('changed');
    stream.addEventListener('changed', onChange);
    stream.onerror = () => {
      if (!interrupted) showToast('info', 'Automatic refresh paused. Rescan is still available.');
      interrupted = true;
    };
    stream.onopen = () => {
      // The event stream retries automatically. A fresh scan catches any missed changes.
      if (interrupted) void refresh('reconnect');
      interrupted = false;
    };
    return () => {
      stream.removeEventListener('changed', onChange);
      stream.onopen = stream.onerror = null;
      stream.close();
    };
  }, [settings, refresh, showToast]);

  return refresh;
}
