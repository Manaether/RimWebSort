import type { Router } from 'express';
import { z } from 'zod';
import type { SecurityOverview } from '#shared';
import type { RouteContext } from '../services/catalog.js';
import { history } from '../security/history.js';
import { sourceTrust } from '../security/downloads.js';
import { acceptScan, scanDlls } from '../security/fingerprints.js';
import { parseBody } from './parseBody.js';

export function registerSecurityRoutes(router: Router, { store }: RouteContext) {
  const audit = history(store.dataDir);
  const repos = () => {
    const { mpCompatRepos = [], localModRepos = [] } = store.getSettings();
    const all = [...mpCompatRepos, ...localModRepos];
    return [...new Map(all.map(row => [row.repo.toLowerCase() + '@' + row.branch, row])).values()];
  };
  function overview(): SecurityOverview {
    const { retention, events } = audit.load();
    return { retention, events, repositories: repos().map(({ repo, branch }) =>
      ({ repo, branch, trust: sourceTrust(store.dataDir, repo, branch) })) };
  }
  router.get('/security', (_req, res) => { res.json(overview()); });
  const changes = z.union([
    z.strictObject({ clear: z.literal(true) }),
    z.strictObject({ retention: z.union([z.literal(7), z.literal(30), z.literal(90)]) }),
    z.strictObject({ repo: z.string(), trust: z.enum(['trusted', 'blocked', 'default']) }),
  ]);
  router.put('/security', (req, res) => {
    const data = parseBody(changes, req.body, res);
    if (!data) return;
    const state = audit.load();
    if ('clear' in data) state.events = [];
    if ('retention' in data) {
      state.retention = data.retention;
      state.events = state.events.filter(row => Date.parse(row.at) > Date.now() - state.retention * 86400000);
    }
    if ('repo' in data) {
      if (!repos().some(row => row.repo === data.repo)) {
        res.status(400).json({ error: 'Select a configured repository.' }); return;
      }
      const key = data.repo.toLowerCase();
      if (data.trust === 'default') delete state.sources[key];
      else state.sources[key] = data.trust;
    }
    audit.save(state);
    if ('repo' in data) audit.log('Repository policy updated');
    res.json(overview());
  });
  let scanning = false;
  router.post('/security/scan', async (req, res) => {
    const data = parseBody(z.strictObject({ full: z.boolean().optional(), accept: z.string().regex(/^[a-f0-9]{64}$/).optional() }), req.body, res);
    if (!data) return;
    if (scanning) { res.status(409).json({ error: 'Scan in progress.' }); return; }
    scanning = true;
    try {
      const result = await scanDlls(store.dataDir, store.getSettings(), !!data.full || !!data.accept);
      if (data.accept) {
        acceptScan(store.dataDir, result, data.accept);
        audit.log('DLL baseline accepted');
        result.changes = [];
        result.baseline = true;
      }
      res.json(result);
    } catch (error) {
      res.status(400).json({ error: (error as Error).message });
    } finally { scanning = false; }
  });
}
