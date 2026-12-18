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
        favorite: z.boolean().optional(),
        protection: z
          .object({
            lockMove: z.boolean().optional(),
            lockDeactivate: z.boolean().optional(),
            lockDelete: z.boolean().optional(),
          })
          .optional(),
      })
    );
    const data = parseBody(schema, req.body, res);
    if (!data) return;
    store.saveModMeta(data);
    res.json(data);
  });

  router.get('/mod-groups', (_req: Request, res: Response) => {
    res.json(store.getModGroups());
  });

  router.put('/mod-groups', (req: Request, res: Response) => {
    const schema = z.record(
      z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          color: z.string().optional(),
          collapsed: z.boolean(),
          modIds: z.array(z.string()),
        })
      )
    );
    const data = parseBody(schema, req.body, res);
    if (!data) return;
    store.saveModGroups(data);
    res.json(data);
  });

  router.get('/mod-packs', (_req: Request, res: Response) => {
    res.json(store.getModPacks());
  });

  router.put('/mod-packs', (req: Request, res: Response) => {
    const schema = z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string(),
        modIds: z.array(z.string()),
        color: z.string().optional(),
        createdAt: z.string(),
        updatedAt: z.string(),
      })
    );
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    store.saveModPacks(parsed.data);
    res.json(parsed.data);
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
