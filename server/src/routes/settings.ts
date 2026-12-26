import { userRulesSchema, modMetaSchema, modGroupSchema } from '../services/editorSchemas.js';
import type { Router, Request, Response } from 'express';
import { z } from 'zod';
import { isDeepStrictEqual } from 'node:util';
import { parseBody } from './parseBody.js';
import type { RouteContext } from '../services/catalog.js';
import { LAUNCH_MODES, normalizeMpCompatRepos, SORT_OPTIONS } from '#shared';

export function registerSettingsRoutes(router: Router, { store, invalidateCache }: RouteContext) {
  router.get('/user-rules', (_req: Request, res: Response) => {
    res.json(store.getUserRules());
  });

  const saveRulesSchema = userRulesSchema.extend({ expected: userRulesSchema.optional() });
  router.put('/user-rules', (req: Request, res: Response) => {
    const data = parseBody(saveRulesSchema, req.body, res);
    if (!data) return;
    const { expected, ...rules } = data;
    if (expected && !isDeepStrictEqual(store.getUserRules(), expected)) {
      res.status(409).json({ error: 'Local rules changed in another session. Reload before editing rules.' });
      return;
    }
    store.saveUserRules(rules);
    res.json(rules);
  });

  router.get('/mod-meta', (_req: Request, res: Response) => {
    res.json(store.getModMeta());
  });

  router.put('/mod-meta', (req: Request, res: Response) => {
    const data = parseBody(modMetaSchema, req.body, res);
    if (!data) return;
    store.saveModMeta(data);
    res.json(data);
  });

  router.get('/mod-groups', (_req: Request, res: Response) => {
    res.json(store.getModGroups());
  });

  router.put('/mod-groups', (req: Request, res: Response) => {
    const data = parseBody(z.record(z.array(modGroupSchema)), req.body, res);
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
      autoUpdateApp: z.boolean().default(false),
      autoRefreshLibrary: z.boolean().default(false),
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
      mpCompatRepo: z.string().optional(),
      mpCompatBranch: z.string().optional(),
      mpCompatRepos: z
        .array(
          z.object({
            id: z.string(),
            label: z.string().optional(),
            repo: z.string(),
            branch: z.string(),
            enabled: z.boolean(),
          })
        )
        .max(20)
        .optional(),
    });
    const data = parseBody(schema, req.body, res);
    if (!data) return;
    if (data.mpCompatRepos !== undefined) {
      const normalized = normalizeMpCompatRepos(data.mpCompatRepos);
      data.mpCompatRepos = normalized;
      const primary = normalized.find((r) => r.enabled) ?? normalized[0];
      if (primary) {
        data.mpCompatRepo = primary.repo;
        data.mpCompatBranch = primary.branch;
      }
    }
    const saved = store.saveSettings(data);
    invalidateCache();
    res.json(saved);
  });
}
