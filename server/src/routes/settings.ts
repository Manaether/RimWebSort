import type { Router, Request, Response } from 'express';
import { z } from 'zod';
import { parseBody } from './parseBody.js';
import type { RouteContext } from '../services/catalog.js';
import { LAUNCH_MODES, SORT_OPTIONS } from '#shared';

export function registerSettingsRoutes(router: Router, { store, invalidateCache }: RouteContext) {
  router.get('/user-rules', (_req: Request, res: Response) => {
    res.json(store.getUserRules());
  });

  router.put('/user-rules', (req: Request, res: Response) => {
    const schema = z.object({
      rules: z.record(
        z.object({
          loadAfter: z.array(z.string()).optional(),
          loadBefore: z.array(z.string()).optional(),
          loadTop: z.boolean().optional(),
          loadBottom: z.boolean().optional(),
          incompatibleWith: z.array(z.string()).optional(),
          comment: z.string().optional(),
        })
      ),
      ignoredMods: z.array(z.string()).default([]),
      ignoredReplacements: z.array(z.string()).optional(),
    });
    const data = parseBody(schema, req.body, res);
    if (!data) return;
    store.saveUserRules(data);
    res.json(data);
  });

  router.get('/mod-meta', (_req: Request, res: Response) => {
    res.json(store.getModMeta());
  });

  router.put('/mod-meta', (req: Request, res: Response) => {
    const schema = z.record(
      z.object({
        tags: z.array(z.string()),
        color: z.string().optional(),
        notes: z.string().optional(),
      })
    );
    const data = parseBody(schema, req.body, res);
    if (!data) return;
    store.saveModMeta(data);
    res.json(data);
  });

  router.get('/settings', (_req: Request, res: Response) => {
    res.json(store.getSettings());
  });

  router.put('/settings', (req: Request, res: Response) => {
    const schema = z.object({
      rimWorldPath: z.string(),
      workshopPath: z.string(),
      localModsPath: z.string(),
      configPath: z.string(),
      savesPath: z.string(),
      playerLogPath: z.string(),
      rimSortDataPath: z.string(),
      useRimSortDbs: z.boolean(),
      launchMode: z.enum(LAUNCH_MODES),
      launchArgs: z.string(),
      tieBreaker: z.enum(SORT_OPTIONS),
    });
    const data = parseBody(schema, req.body, res);
    if (!data) return;
    const saved = store.saveSettings(data);
    invalidateCache();
    res.json(saved);
  });
}
