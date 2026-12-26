// The only keys allowed in local metrics. Never store request URLs, payloads,
// error text, library content, or a history of individual events.
const TOOL_NAMES = {
  conflicts: 'Conflict analyzer',
  issues: 'Diagnostics', graph: 'Dependency graph', sort: 'Sort preview',
  textures: 'Optimize textures', frozen: 'Frozen copies', save: 'Save configuration',
  launch: 'Launch review', profiles: 'Playthrough profiles', snapshots: 'Snapshots',
  modlists: 'Mod lists', packs: 'Mod packs', saves: 'Game saves', updates: 'Mod updates',
  categorize: 'Auto-tag mods', rules: 'Rules', logs: 'Game logs', multiplayer: 'Multiplayer',
  workshop: 'Workshop · Browse', downloads: 'Workshop · Downloads', sync: 'Workshop · Subscriptions',
  dashboard: 'Dashboard', bisect: 'Bisect', settings: 'Settings', appUpdate: 'App update',
};
export type ToolId = keyof typeof TOOL_NAMES;
const ACTION_NAMES = {
  activateDrop: 'Drop into Active', deactivateDrop: 'Drop into Inactive',
  reorderDrop: 'Reorder by dragging', run: 'Run game', playerSync: 'Player Sync tab',
};
export const USAGE_NAMES = { ...TOOL_NAMES, ...ACTION_NAMES };
type UsageId = keyof typeof USAGE_NAMES;

// Group requests separately because one action can trigger several calls,
// and automatic refreshes and polling also use the same API.
export const OPERATION_NAMES = {
  'content-conflicts': 'Scan content conflicts', storage: 'Analyze storage',
  bootstrap: 'Startup', refresh: 'Scan library', diagnostics: 'Diagnostics',
  'dependency-graph': 'Build dependency graph', sort: 'Sorting', 'mods-config': 'Save configuration',
  backups: 'Backups', modlists: 'Mod lists', saves: 'Game saves', 'user-rules': 'Rules',
  'mod-meta': 'Mod notes and tags', 'mod-groups': 'Mod groups', 'mod-packs': 'Mod packs',
  profiles: 'Profiles', snapshots: 'Snapshots', updates: 'Mod updates', logs: 'Game logs',
  bisect: 'Bisect', settings: 'Settings', 'app-update': 'App update', textures: 'Texture jobs', 'textures/progress': 'Texture polling',
  'multiplayer/manifest': 'Player manifest', 'multiplayer/colony-together': 'Multiplayer audit',
  'multiplayer/compat-fixes': 'Multiplayer fixes', 'multiplayer/host-settings': 'Multiplayer host settings',
  'workshop/browse': 'Workshop search', 'workshop/subscribed': 'Subscriptions',
  'workshop/item-state': 'Download polling', 'workshop/download': 'Download requests',
  'workshop/sync': 'Subscription sync', 'actions/steam-ugc': 'Steam actions',
  'actions/launch-check': 'Launch checks', 'actions/launch-game': 'Launch game',
  'actions/frozen-history': 'Copy history', 'actions/frozen-switch': 'Switch copy',
  'actions/frozen-compare': 'Compare copies', 'actions/freeze-mod': 'Freeze mod',
  'actions/delete-mod': 'Delete mod', 'actions/open-folder': 'Open folder',
  'actions/open-about': 'Open About.xml',
};
type Operation = keyof typeof OPERATION_NAMES;
type Totals = { calls: number; failed: number; totalMs: number; maxMs: number };
type Metrics = {
  since: number;
  uses: Partial<Record<UsageId, number>>;
  requests: Partial<Record<Operation, Totals>>;
};

const KEY = 'rimwebsort.metrics.v1';
const count = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
const keys = <T extends object>(obj: T) => Object.keys(obj) as (keyof T)[];

function parse(raw: string | null): Metrics | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!count(data?.since) || data.since > Date.now()) return null;
    const result: Metrics = { since: data.since, uses: {}, requests: {} };
    for (const id of keys(USAGE_NAMES)) {
      const value = data.uses?.[id];
      if (count(value)) result.uses[id] = value;
    }
    for (const id of keys(OPERATION_NAMES)) {
      const { calls, failed, totalMs, maxMs } = data.requests?.[id] ?? {};
      if ([calls, failed, totalMs, maxMs].every(count) && calls > 0 && failed <= calls) {
        result.requests[id] = { calls, failed, totalMs, maxMs };
      }
    }
    return result;
  } catch {
    return null;
  }
}

function operation(url: string, method: string): Operation | undefined {
  if (!url.startsWith('/api/')) return;
  const path = url.slice(5).split('?')[0];
  if (path === 'textures/job' && method === 'GET') return 'textures/progress';
  const group = path.split('/')[0];
  for (const key of [path, group]) {
    if (Object.hasOwn(OPERATION_NAMES, key)) return key as Operation;
  }
}

export function createLocalMetrics(storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  const listeners = new Set<() => void>();
  let snapshot: { data: Metrics | null; unavailable: boolean } = { data: null, unavailable: false };
  let generation = 0;
  function publish(data: Metrics | null, unavailable = false) {
    snapshot = { data, unavailable };
    for (const listener of listeners) listener();
  }
  function reload() {
    try {
      const next = parse(storage().getItem(KEY));
      if (next?.since !== snapshot.data?.since) generation++;
      publish(next);
    } catch { publish(null, true); }
  }
  reload();

  // A different tab may have cleared or updated the counters before its
  // storage event arrives. Never restore cleared data from a stale snapshot.
  function currentData() {
    if (!snapshot.data) return null;
    try {
      const current = parse(storage().getItem(KEY));
      if (current?.since === snapshot.data.since) return current;
      generation++;
      publish(current);
    } catch { publish(null, true); }
    return null;
  }

  function write(data: Metrics | null) {
    try {
      if (data) storage().setItem(KEY, JSON.stringify(data));
      else storage().removeItem(KEY);
      publish(data);
    } catch {
      // Storage restrictions or quota must never break the action being measured.
      publish(null, true);
    }
  }

  return {
    reload,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    reset(enabled: boolean) {
      generation++;
      write(enabled ? { since: Date.now(), uses: {}, requests: {} } : null);
    },
    record(id: UsageId) {
      if (!Object.hasOwn(USAGE_NAMES, id)) return;
      const data = currentData();
      if (!data) return;
      write({ ...data, uses: { ...data.uses, [id]: (data.uses[id] ?? 0) + 1 } });
    },
    async measure<T>(url: string, run: () => Promise<T>, method = 'GET'): Promise<T> {
      const id = snapshot.data && operation(url, method);
      if (!id) return run();
      const epoch = generation;
      const start = performance.now();
      let failed = false;
      let cancelled = false;
      try {
        const result = await run();
        failed = (result as { ok?: boolean } | null)?.ok === false;
        return result;
      } catch (error) {
        cancelled = (error as Error | null)?.name === 'AbortError';
        failed = true;
        throw error;
      } finally {
        const data = !cancelled && epoch === generation && currentData();
        if (data) {
          const ms = Math.max(0, Math.round(performance.now() - start));
          const prev = data.requests[id] ?? { calls: 0, failed: 0, totalMs: 0, maxMs: 0 };
          const totals = {
            calls: prev.calls + 1, failed: prev.failed + Number(failed),
            totalMs: prev.totalMs + ms, maxMs: Math.max(prev.maxMs, ms),
          };
          write({ ...data, requests: { ...data.requests, [id]: totals } });
        }
      }
    },
  };
}

export const localMetrics = createLocalMetrics(() => window.localStorage);
if (typeof window !== 'undefined') {
  window.addEventListener('storage', e => {
    if (e.key === KEY || e.key === null) localMetrics.reload();
  });
}
