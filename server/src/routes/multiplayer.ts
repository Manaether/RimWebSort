import path from 'node:path';
import type { Router, Request, Response } from 'express';
import { z } from 'zod';
import { parseBody } from './parseBody.js';
import type { RouteContext } from '../services/catalog.js';
import { readModsConfig } from '../parsers/modsConfigParser.js';
import { fetchMpCompatCatalog, installMpCompatFixes } from '../services/mpCompatRepo.js';
import { readHostSettings, saveHostSettings } from '../services/colonyTogetherHostSettings.js';

export function registerMultiplayerRoutes(router: Router, { store, getState, invalidateCache }: RouteContext) {
  const repoSourceSchema = z.object({
    id: z.string(),
    label: z.string().optional(),
    repo: z.string(),
    branch: z.string(),
    enabled: z.boolean(),
  });

  const catalogSchema = z.object({
    activeIds: z.array(z.string()).optional(),
    refresh: z.boolean().optional(),
    repo: z.string().optional(),
    branch: z.string().optional(),
    repos: z.array(repoSourceSchema).max(20).optional(),
  });

  router.post('/multiplayer/compat-fixes', async (req: Request, res: Response) => {
    const data = parseBody(catalogSchema, req.body ?? {}, res);
    if (!data) return;
    try {
      const settings = store.getSettings();
      const state = getState();
      const activeIds = data.activeIds ?? readModsConfig(settings.configPath).activeMods;
      const result = await fetchMpCompatCatalog({
        repos: data.repos ?? (data.repo ? undefined : settings.mpCompatRepos),
        repoInput: data.repo ?? settings.mpCompatRepo,
        branch: data.branch ?? settings.mpCompatBranch,
        dataDir: store.dataDir,
        localModsPath: settings.localModsPath,
        catalogById: state.catalogById,
        activeIds,
        forceRefresh: data.refresh,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  const installItemSchema = z.object({
    folderName: z.string().min(1),
    repo: z.string().optional(),
    branch: z.string().optional(),
  });

  const installSchema = z.object({
    folders: z.array(z.string().min(1)).max(50).optional(),
    items: z.array(installItemSchema).max(50).optional(),
    repo: z.string().optional(),
    branch: z.string().optional(),
  });

  router.post('/multiplayer/compat-fixes/install', async (req: Request, res: Response) => {
    const data = parseBody(installSchema, req.body, res);
    if (!data) return;
    if (!((data.items && data.items.length > 0) || (data.folders && data.folders.length > 0))) {
      res.status(400).json({ error: 'Provide at least one item or folder to install.' });
      return;
    }
    try {
      const settings = store.getSettings();
      const result = await installMpCompatFixes({
        folders: data.folders,
        items: data.items,
        repoInput: data.repo ?? settings.mpCompatRepo,
        branch: data.branch ?? settings.mpCompatBranch,
        dataDir: store.dataDir,
        localModsPath: settings.localModsPath,
      });
      if (result.results.some((item) => item.ok)) {
        invalidateCache();
      }
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/multiplayer/host-settings', (_req: Request, res: Response) => {
    const settings = store.getSettings();
    res.json(readHostSettings(settings.configPath));
  });

  const hostSettingsPatchSchema = z.object({
    patch: z.record(z.unknown()),
  });

  router.put('/multiplayer/host-settings', (req: Request, res: Response) => {
    const data = parseBody(hostSettingsPatchSchema, req.body, res);
    if (!data) return;
    const settings = store.getSettings();
    const result = saveHostSettings({
      configPath: settings.configPath,
      backupsDir: path.join(store.dataDir, 'backups'),
      patch: data.patch,
    });
    res.status(result.status).json(result.body);
  });
}
