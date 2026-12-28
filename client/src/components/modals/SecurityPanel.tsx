import { runActivity } from '../../services/activity';
import { useEffect, useState } from 'react';
import { compareHashes, type DllScan, type SecurityOverview } from '#shared';
import { request } from '../../api';

export function SecurityPanel() {
  const [state, setState] = useState<SecurityOverview>();
  const [scan, setScan] = useState<DllScan>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [diff, setDiff] = useState<ReturnType<typeof compareHashes>>();
  const run = async (fn: () => Promise<void>, label?: string) => {
    setBusy(true);
    setMessage('');
    try { await (label ? runActivity(label, fn) : fn()); } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  };
  const refresh = (body?: object) => run(async () => {
    setState(await request<SecurityOverview>('/api/security', body && { method: 'PUT', body: JSON.stringify(body) }));
  }, body ? 'Saving repository settings…' : undefined);
  useEffect(() => { void refresh(); }, []);
  const check = (full: boolean, accept?: string) => run(async () => {
    setDiff(undefined);
    setScan(await request<DllScan>('/api/security/scan', { method: 'POST', body: JSON.stringify({ full, accept }) }));
    if (accept) setState(await request<SecurityOverview>('/api/security'));
  }, accept ? 'Updating DLL baseline…' : 'Scanning installed DLLs…');
  const button = 'border rounded px-2 py-1 cursor-pointer disabled:opacity-50';
  return <details className="rounded border p-3" style={{ borderColor: 'var(--border-strong)' }}>
    <summary className="cursor-pointer font-semibold">Security · repositories, DLLs and local activity</summary>
    {message && <p role="alert" className="my-2">{message}</p>}
    {state && <fieldset disabled={busy} className="mt-3 space-y-3 min-w-0">
      <p>Changes here take effect immediately. Repository choices apply to all branches. Each install still requires review.</p>
      {state.repositories.map(({repo, branch, trust}) =>
        <label key={repo + branch} className="flex items-center justify-between gap-2">
          <span className="break-all">{repo} · {branch} · {trust}</span>
          <select className={button} style={{background:'var(--bg-secondary)'}} value={['trusted','blocked'].includes(trust) ? trust : 'default'}
            onChange={event => void refresh({repo, trust:event.target.value})}>
            <option value="default">Default</option><option value="trusted">Trusted</option><option value="blocked">Blocked</option>
          </select>
        </label>)}
      <h3 className="font-semibold">Local and Workshop DLLs</h3>
      <p>Checks all installed DLLs in your saved mod folders, including inactive versions. Quick scans reuse unchanged files. Use a full scan before comparing libraries.</p>
      <div className="flex flex-wrap gap-2">
        <button className={button} onClick={() => void check(false)}>Quick scan</button>
        <button className={button} onClick={() => void check(true)}>Full scan</button>
        {scan && <>
          <button className={button} onClick={() => {
            if (window.confirm('Replace the saved DLL baseline with these hashes?')) void check(true, scan.digest);
          }}>Accept baseline</button>
          <button className={button} onClick={() => void run(async () => {
            await navigator.clipboard.writeText(JSON.stringify(Object.values(scan.hashes).sort()));
            setMessage('Copied hashes only. Share them with the other player to compare libraries.');
          })}>Copy hashes</button>
          <button className={button} onClick={() => void run(async () => {
            const text = await navigator.clipboard.readText();
            if (text.length > 2000000) throw new Error('Hash list too large.');
            let list;
            try { list = JSON.parse(text); } catch { throw new Error('Copy a RimWebSort hash list first.'); }
            if (!Array.isArray(list) || list.length > 25000 || list.some(x => typeof x !== 'string' || !/^[a-f0-9]{64}$/.test(x)))
              throw new Error('Invalid hash list.');
            setDiff(compareHashes(Object.values(scan.hashes), list));
          })}>Compare clipboard</button>
        </>}
      </div>
      {busy && <p role="status">Working…</p>}
      {scan && <details>
        <summary className="cursor-pointer">{Object.keys(scan.hashes).length} {Object.keys(scan.hashes).length === 1 ? 'DLL' : 'DLLs'} · {scan.baseline ? scan.changes.length + ' changes' : 'No accepted baseline'}</summary>
        <div className="max-h-44 overflow-auto break-all">{scan.changes.map(row =>
          <p key={row.name}>{row.status} · {row.name} <code>{scan.hashes[row.name]}</code></p>)}</div>
      </details>}
      {diff && <details open><summary>{diff.missing.length} missing here · {diff.extra.length} extra here</summary>
        <pre className="max-h-32 overflow-auto">{diff.missing.map(h => 'Missing ' + h).concat(diff.extra.map(h => 'Extra ' + h)).join('\n')}</pre>
      </details>}
      <div className="flex items-center gap-2"><strong>Local activity</strong>
        <select className={button} aria-label="Activity retention" value={state.retention} onChange={e => void refresh({retention:Number(e.target.value)})}>
          {[7,30,90].map(days => <option key={days} value={days}>{days} days</option>)}
        </select>
        <button className={button} onClick={() => void refresh()}>Refresh</button>
        <button className={button} onClick={() => { if (window.confirm('Clear local activity history?')) void refresh({clear:true}); }}>Clear</button>
      </div>
      <div className="max-h-32 overflow-auto">{state.events.map((row,i) =>
        <p key={i}>{new Date(row.at).toLocaleString()} · {row.event}</p>)}</div>
    </fieldset>}
  </details>;
}
