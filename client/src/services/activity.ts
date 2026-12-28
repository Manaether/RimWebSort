interface Activity {
  label: string;
  startedAt: number;
}

// Track only operations initiated by the user. Background requests share many
// of the same endpoints and should never interrupt the workspace.
const visible = new Set<Activity>();
const listeners = new Set<() => void>();
let snapshot: readonly Activity[] = [];

export function subscribeActivity(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const getActivities = () => snapshot;

function publish() {
  snapshot = [...visible];
  listeners.forEach(listener => listener());
}

export async function runActivity<T>(
  label: string,
  work: () => Promise<T>,
  { immediate, signal }: { immediate?: boolean; signal?: AbortSignal | null } = {},
): Promise<T> {
  const task = { label, startedAt: Date.now() };
  function show() {
    visible.add(task);
    publish();
  }
  // Avoid flashing the popup for fast operations, e.g. a local list rename.
  const timer = immediate ? undefined : setTimeout(show, 180);
  function finish() {
    clearTimeout(timer);
    if (visible.delete(task)) publish();
  }
  if (signal?.aborted) finish();
  else {
    signal?.addEventListener('abort', finish, { once: true });
    if (immediate) show();
  }
  try {
    return await work();
  } finally {
    signal?.removeEventListener('abort', finish);
    finish();
  }
}
