// Keep credentials scoped to this origin and tab. A second tab can ask an open tab.
const key = 'rws.session';
// Firefox can send Origin: null on same-origin POSTs under the page's
// no-referrer policy. Send only the local root, never the page path or query.
const localRequest = {
  mode: 'same-origin', redirect: 'error', referrerPolicy: 'same-origin', referrer: '/',
} as const;
let channel: BroadcastChannel | undefined;
export function saveSession(value: string) {
  if (!/^[a-f0-9]{64}$/.test(value)) throw new Error('Invalid session');
  sessionStorage.setItem(key, value);
  channel?.postMessage({ renewed: value });
}

export async function connectSession() {
  const launch = new URLSearchParams(location.hash.slice(1)).get('launch');
  if (launch) history.replaceState(null, '', location.pathname + location.search);
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(key);
    channel.onmessage = ({ data }) => {
      if (data?.request && sessionStorage.getItem(key)) channel?.postMessage({ renewed: sessionStorage.getItem(key) });
      if (/^[a-f0-9]{64}$/.test(data?.renewed)) sessionStorage.setItem(key, data.renewed);
    };
  }
  if (launch) {
    const response = await fetch('/api/session', { ...localRequest, method: 'POST', headers: { 'X-RWS-Launch': launch } });
    if (!response.ok) throw new Error('Launch expired');
    saveSession((await response.json()).session);
    return;
  }
  if (sessionStorage.getItem(key)) {
    if ((await localFetch('/api/session')).ok) return;
    sessionStorage.removeItem(key);
  }
  if (channel) {
    channel.postMessage({ request: true });
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  if (!sessionStorage.getItem(key) || !(await localFetch('/api/session')).ok)
    throw new Error('Missing local session');
}

export function localFetch(url: string, init?: RequestInit) {
  const target = new URL(url, location.href);
  if (target.origin !== location.origin || !target.pathname.startsWith('/api/')) throw new Error('Invalid API destination');
  const headers = new Headers(init?.headers);
  headers.set('X-RWS-Session', sessionStorage.getItem(key) ?? '');
  headers.set('Content-Type', 'application/json');
  return fetch(url, { ...init, ...localRequest, headers, cache: 'no-store' });
}

// The library endpoint sends only "changed" events and comment heartbeats.
export class LibraryStream extends EventTarget {
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private controller = new AbortController();
  private timer?: number;
  constructor() { super(); void this.listen(); }
  close() { this.controller.abort(); window.clearTimeout(this.timer); }
  private async listen() {
    const { signal } = this.controller;
    try {
      const res = await localFetch('/api/library/events', { signal });
      if (res.status === 204) return;
      if (!res.ok || !res.body) throw new Error('Event stream unavailable');
      this.onopen?.();
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = '';
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        const events = (pending + value).replace(/\r\n/g, '\n').split('\n\n');
        pending = events.pop()!;
        for (const event of events)
          if (/^event:\s*changed$/m.test(event)) this.dispatchEvent(new Event('changed'));
      }
    } catch { /* Retry interrupted streams below. */ }
    if (!signal.aborted) {
      this.onerror?.();
      this.timer = window.setTimeout(() => void this.listen(), 3000);
    }
  }
}
