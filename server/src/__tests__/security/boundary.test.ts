import { diagnostic } from '../../security/redact.js';
import express from 'express';
import { describe, it, expect, vi } from 'vitest';
import { localPort, securityBoundary, jsonBody, safeError } from '../../security/http.js';

describe('local browser boundary', () => {
  it('only accepts local unprivileged ports', () => {
    expect(localPort('4173')).toBe(4173);
    for (const raw of ['80','0','65536','4173/','-1','127.0.0.1']) expect(() => localPort(raw)).toThrow();
  });

  it.each([false, true])('requires a one-time launch and same-origin requests (dev %s)', async dev => {
    const app = express();
    const log = vi.fn();
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    try {
      const port = (server.address() as { port: number }).port;
      const base = 'http://127.0.0.1:' + port;
      const security = securityBoundary(port, dev, log);
      app.use(security.boundary, jsonBody);
      app.all('/api/settings', (_req, res) => { res.json({ ok: true }); });
      app.use(safeError);
      const old = security.launchUrl();
      const url = new URL(security.launchUrl());
      expect(security.launchPending(old)).toBe(false);
      expect(security.launchPending(url.href)).toBe(true);
      const origin = url.origin;
      const start = (value: string) => fetch(base + '/api/session', { method:'POST',
        headers: { origin, 'X-RWS-Launch': value.split('=')[1] } });
      expect((await start(old)).status).toBe(401);
      const response = await start(url.href);
      expect(response.status).toBe(200);
      expect(security.launchPending(url.href)).toBe(false);
      const { session } = await response.json();
      expect((await start(url.href)).status).toBe(401);
      const headers = { origin, 'X-RWS-Session': session, 'Content-Type': 'application/json' };
      const api = base + '/api/settings';
      expect((await fetch(api)).status).toBe(401);
      const valid = await fetch(api, {headers});
      expect(valid.status).toBe(200);
      expect(valid.headers.get('cache-control')).toBe('no-store');
      expect(valid.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
      expect(valid.headers.has('access-control-allow-origin')).toBe(false);
      const post = (overrides = {}, body = '{}') => fetch(api, { method:'POST', headers:{...headers, ...overrides}, body });
      expect((await post()).status).toBe(200);
      expect((await post({origin:'null'})).status).toBe(403);
      expect((await post({origin:'https://example.invalid'})).status).toBe(403);
      expect((await post({'Sec-Fetch-Site':'cross-site'})).status).toBe(403);
      expect((await post({'Content-Type':'text/plain'})).status).toBe(415);
      expect((await post({}, JSON.stringify({ text: 'a'.repeat(67000) }))).status).toBe(413);
      expect((await post({}, '{')).status).toBe(400);
      expect(JSON.stringify(log.mock.calls)).not.toContain(session);
    } finally { server.closeAllConnections(); server.close(); }
  });

  it('rejects unknown Host values before routing', () => {
    const deny = vi.fn();
    const next = vi.fn();
    const res = { set: vi.fn(), status:vi.fn().mockReturnThis(), json:vi.fn() };
    securityBoundary(4173, false, deny).boundary({ headers:{host:'example.invalid:4173'} } as never, res as never, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});

it('omits sensitive details from diagnostics', () => {
  const cleaned = diagnostic('password=sensitive https://name:secret@example.invalid C:/Users/example/library');
  expect(cleaned).not.toMatch(/sensitive|secret|Users/);
});
