import { randomBytes, timingSafeEqual } from 'node:crypto';
import { diagnostic } from './redact.js';
import express, { type RequestHandler, type ErrorRequestHandler } from 'express';

export const secret = () => randomBytes(32).toString('hex');
export function localPort(input: string): number {
  if (!/^\d{1,5}$/.test(input) || Number(input) < 1024 || Number(input) > 65535)
    throw new Error('Expected an unprivileged TCP port.');
  return Number(input);
}

function matches(value: string | undefined, expected: string) {
  return !!value && /^[a-f0-9]{64}$/.test(value) && timingSafeEqual(Buffer.from(value), Buffer.from(expected));
}

export function securityBoundary(port: number, dev: boolean, deny: (reason: string) => void, resumed?: string) {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + (dev ? '127.0.0.1:5173' : host);
  const session = resumed && /^[a-f0-9]{64}$/.test(resumed) ? resumed : secret();
  let launch = '';
  let expires = 0;
  function launchUrl() {
    launch = secret();
    expires = Date.now() + 120_000;
    return origin + '/#launch=' + launch;
  }
  const boundary: RequestHandler = (req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'none'; connect-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.steamstatic.com https://*.steamusercontent.com https://*.akamaihd.net; font-src 'self' data:",
    });
    const fail = (status: number, reason: string) => {
      deny(reason);
      res.status(status).json({ error: reason });
    };
    if (req.headers.host !== host) return fail(403, 'Unexpected local host');
    if (!/^\/api(?:\/|$)/i.test(req.path)) return next();
    res.set('Cache-Control', 'no-store');
    const json = res.json.bind(res);
    res.json = body => {
      if (body && typeof body === 'object' && typeof body.error === 'string') {
        return json({ ...body, error: diagnostic(body.error) });
      }
      return json(body);
    };
    const write = !['GET','HEAD'].includes(req.method);
    const from = req.get('origin');
    const site = req.get('sec-fetch-site');
    if ((write || from !== undefined) && from !== origin || site && site !== 'same-origin')
      return fail(403, 'Unexpected request origin');
    if (req.method === 'POST' && req.path === '/api/session') {
      if (!launch || Date.now() >= expires || !matches(req.get('x-rws-launch'), launch))
        return fail(401, 'Invalid or expired launch');
      launch = '';
      res.json({ session });
      return;
    }
    if (!matches(req.get('x-rws-session'), session)) return fail(401, 'Open RimWebSort from its launcher.');
    if (req.method === 'GET' && req.path === '/api/session') {
      res.json({ ok: true });
      return;
    }
    if (write && req.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
      return fail(415, 'Expected JSON');
    next();
  };
  function launchPending(url: string) {
    return !!launch && Date.now() < expires && url === origin + '/#launch=' + launch;
  }
  return { boundary, launchUrl, launchPending };
}

const small = express.json({ limit: '64kb', inflate: false });
const typical = express.json({ limit: '2mb', inflate: false });
const large = express.json({ limit: '10mb', inflate: false });
export const jsonBody: RequestHandler = (req, res, next) => {
  const parse = /^\/api\/(mod-packs|profiles|snapshots|modlists|mod-meta|user-rules)(\/|$)/i.test(req.path)
    ? large : /^\/api\/(app-update|security|actions|settings|workshop|multiplayer\/compat-fixes)(\/|$)/i.test(req.path) ? small : typical;
  parse(req, res, next);
};
export const safeError: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);
  const status = [400, 403, 413, 415].includes(err.status) ? err.status : 500;
  res.status(status).json({ error: status === 413 ? 'Request too large' : status === 500 ? 'Operation failed' : 'Invalid request' });
};
