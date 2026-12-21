import { useSyncExternalStore } from 'react';
import { ACTION_NAMES, localMetrics, OPERATION_NAMES, TOOL_NAMES } from '../services/localMetrics';

const button = 'rounded-md border border-[var(--border-subtle)] px-2 py-1 text-xs hover:bg-[var(--bg-hover)]';

export function LocalMetrics() {
  const { data, unavailable } = useSyncExternalStore(
    localMetrics.subscribe, localMetrics.getSnapshot, localMetrics.getSnapshot,
  );
  const usage = Object.entries({ ...TOOL_NAMES, ...ACTION_NAMES }).map(([id, name]) => ({
    name, count: data?.uses[id as keyof typeof data.uses] ?? 0,
  })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const requests = Object.entries(data?.requests ?? {})
    .sort(([, a], [, b]) => b.failed - a.failed || b.maxMs - a.maxMs);
  const failures = requests.reduce((sum, [, row]) => sum + row.failed, 0);

  return (
    <details className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs">
      <summary className="cursor-pointer font-semibold">
        Local usage &amp; reliability
        <span className="ml-2 font-normal text-[var(--text-secondary)]">
          {unavailable ? 'Storage unavailable' : !data ? 'Off' :
            `Since ${new Date(data.since).toLocaleDateString()} · ${failures} failed requests`}
        </span>
      </summary>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <p className="min-w-48 flex-1 text-[var(--text-secondary)]">
          Store counts and request times in this browser only. No mod names, paths, searches or error messages are saved.
        </p>
        {data ? (
          <>
            <button type="button" className={button} onClick={() => localMetrics.reset(true)}>Reset counts</button>
            <button type="button" className={button} onClick={() => localMetrics.reset(false)}>Turn off &amp; clear</button>
          </>
        ) : unavailable ? (
          <button type="button" className={button} onClick={localMetrics.reload}>Retry storage</button>
        ) : (
          <button type="button" className={button} onClick={() => localMetrics.reset(true)}>Enable local metrics</button>
        )}
      </div>
      {data && (
        <div className="mt-4 grid gap-4 sm:grid-cols-[2fr_3fr]">
          <div>
            <h4 className="font-semibold">Tool opens and action attempts</h4>
            <p className="my-1 text-[var(--text-secondary)]">Opening a tool or dropping mods counts once, even if canceled later.</p>
            <ul className="max-h-52 overflow-auto tabular-nums">
              {usage.map(({ name, count }) => (
                <li key={name} className="flex justify-between gap-2 border-b border-[var(--border-subtle)] py-1 pr-2">
                  <span>{name}</span><span>{count}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="font-semibold">API requests</h4>
            <p className="my-1 text-[var(--text-secondary)]">
              Includes background checks and polling. Failed or partially failed calls appear first. Canceled requests are excluded.
            </p>
            {!requests.length ? <p>No completed requests yet.</p> : (
              <div className="max-h-52 overflow-auto">
                <table className="w-full text-right tabular-nums">
                  <thead className="sticky top-0 bg-[var(--bg-elevated)]">
                    <tr><th className="text-left">Operation</th><th>Calls</th><th>Failed</th><th>Avg ms</th><th>Max ms</th></tr>
                  </thead>
                  <tbody>
                    {requests.map(([id, row]) => (
                      <tr key={id} className="border-b border-[var(--border-subtle)]">
                        <td className="py-1 text-left">{OPERATION_NAMES[id as keyof typeof OPERATION_NAMES]}</td>
                        <td>{row.calls}</td>
                        <td className={row.failed ? 'text-[var(--danger)]' : ''}>{row.failed}</td>
                        <td>{Math.round(row.totalMs / row.calls)}</td><td>{row.maxMs}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </details>
  );
}
