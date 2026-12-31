import type { Router, Response } from 'express';
import { z } from 'zod';
import { parseBody } from './parseBody.js';
import type { RouteContext } from '../services/catalog.js';
import { SyncLists } from '../services/syncedLists.js';
import { locationSchema } from '../services/syncManifest.js';
import { diagnostic } from '../security/redact.js';

const byId = z.strictObject({ id: z.uuid() });
const exportRequest = z.strictObject({
  name: z.string().trim().min(1).max(200),
  activeIds: z.array(z.string().min(1).max(256)).min(1).max(3000),
});

export function registerSyncedListsRoutes(router: Router, context: RouteContext) {
  const sync = new SyncLists(context);
  const respond = (res: Response, run: () => unknown) => {
    try { res.json(run()); }
    catch (error) {
      res.status(400).json({ error: diagnostic(error instanceof Error ? error.message : 'List request failed.') });
    }
  };
  router.get('/synced-lists', (_req, res) => respond(res, () => sync.list()));
  router.post('/synced-lists', (req, res) => {
    const input = parseBody(locationSchema, req.body, res);
    if (input) respond(res, () => sync.save(input));
  });
  router.delete('/synced-lists/:id', (req, res) => {
    const input = parseBody(byId, req.params, res);
    if (input) respond(res, () => sync.forget(input.id));
  });
  router.post('/synced-lists/export', (req, res) => {
    const input = parseBody(exportRequest, req.body, res);
    if (input) respond(res, () => sync.exportList(input.name, input.activeIds));
  });
  router.get('/synced-lists/jobs/:id', (req, res) => {
    const input = parseBody(byId, req.params, res);
    if (input) respond(res, () => sync.job(input.id));
  });
  for (const action of ['preview', 'apply', 'cancel'] as const) {
    router.post('/synced-lists/' + action, (req, res) => {
      const input = parseBody(byId, req.body, res);
      if (input) respond(res, () => sync[action](input.id));
    });
  }
}
