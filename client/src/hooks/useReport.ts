import { useEffect, useState } from 'react';

// Pass a stable API function or a callback keyed by the report inputs.
// Only input changes and explicit retries should start another request.
export function useReport<T>(load: ((signal: AbortSignal) => Promise<T>) | null) {
  const [report, setReport] = useState<T | null>(null);
  const [loading, setLoading] = useState(Boolean(load));
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError(null);
    load(signal)
      .then(data => {
        if (!signal.aborted) setReport(data);
      })
      .catch(err => {
        if (signal.aborted) return;
        setReport(null);
        setError(err instanceof Error && err.message ? err.message : 'Report unavailable');
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [load, attempt]);

  return { report, loading, error, reload: () => setAttempt(n => n + 1) };
}
