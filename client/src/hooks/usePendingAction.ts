import { useRef, useState } from 'react';

// Keep the lock local to the form. It covers the whole operation, including
// follow-up work such as a rescan after saving settings.
export function usePendingAction() {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(failure: string, operation: () => Promise<unknown>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await operation();
    } catch (err) {
      setError(err instanceof Error ? failure + ' ' + err.message : failure);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return { busy, error, run, clearError: () => setError(''), isPending: () => pending.current };
}
