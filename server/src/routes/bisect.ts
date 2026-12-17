import { BISECT_OUTCOMES } from '#shared';
import type { Router, Request, Response } from 'express';
import { z } from 'zod';
import { parseBody } from './parseBody.js';
import type { RouteContext } from '../services/catalog.js';
import { startBisectSession, stepBisectSession } from '../engine/bisect.js';

export function registerBisectRoutes(router: Router, { store, getState }: RouteContext) {
  router.get('/bisect', (_req: Request, res: Response) => {
    res.json(store.getBisect());
  });

  router.post('/bisect/start', (req: Request, res: Response) => {
    const schema = z.object({
      activeIds: z.array(z.string()),
      pinnedIds: z.array(z.string()).default([]),
    });
    const data = parseBody(schema, req.body, res);
    if (!data) return;
    const state = getState();
    const session = startBisectSession({
      activeIds: data.activeIds,
      pinnedIds: data.pinnedIds,
      catalogById: state.catalogById,
      rimSortDbs: state.rimSortDbs,
      userRules: store.getUserRules(),
    });
    store.saveBisect(session);
    res.json(session);
  });

  router.post('/bisect/step', (req: Request, res: Response) => {
    const schema = z.object({ outcome: z.enum(BISECT_OUTCOMES) });
    const data = parseBody(schema, req.body, res);
    if (!data) return;
    const current = store.getBisect();
    if (!current) {
      res.status(404).json({ error: 'No active bisect session' });
      return;
    }
    const state = getState();
    const next = stepBisectSession({
      session: current,
      outcome: data.outcome,
      catalogById: state.catalogById,
      rimSortDbs: state.rimSortDbs,
      userRules: store.getUserRules(),
    });
    store.saveBisect(next);
    res.json(next);
  });

  router.post(['/bisect/finish', '/bisect/cancel'], (_req: Request, res: Response) => {
    const current = store.getBisect();
    store.saveBisect(null);
    res.json({ ok: true, restoredActiveIds: current?.originalActiveIds || [] });
  });
}
