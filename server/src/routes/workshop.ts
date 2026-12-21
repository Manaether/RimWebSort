import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  MAX_WORKSHOP_IDS,
  type WorkshopDownloadResponse,
  type WorkshopItemStateResponse,
  type WorkshopSubscribedResponse,
  type WorkshopSyncResponse,
} from '#shared';
import { parseBody } from './parseBody.js';
import { searchWorkshop } from '../engine/workshopBrowse.js';
import { scanWorkshopSync } from '../engine/workshopSync.js';
import { runSteamUgcAction } from '../engine/steamworks.js';
import type { RouteContext } from '../services/catalog.js';

const MAX_SEARCH_LENGTH = 128;
const MAX_PAGE = 200;

const workshopIdsSchema = z.array(z.string().regex(/^\d+$/)).min(1).max(MAX_WORKSHOP_IDS);

const downloadSchema = z.object({
  workshopIds: workshopIdsSchema,
  highPriority: z.boolean().optional(),
});

const STEAM_UNAVAILABLE = 'Steamworks helper failed — make sure Steam is running';

export function registerWorkshopRoutes(router: Router, context: RouteContext): void {
  const { store } = context;
  router.get('/workshop/browse', async (req: Request, res: Response) => {
    const rawSearch = typeof req.query.search === 'string' ? req.query.search : '';
    const search = rawSearch.trim().slice(0, MAX_SEARCH_LENGTH);
    const rawPage = Number.parseInt(typeof req.query.page === 'string' ? req.query.page : '1', 10);
    const page = Number.isFinite(rawPage) ? Math.min(Math.max(rawPage, 1), MAX_PAGE) : 1;
    try {
      const response = await searchWorkshop({ search, page });
      res.json(response);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Steam Workshop browse failed';
      res.status(502).json({ error: message });
    }
  });

  router.get('/workshop/subscribed', async (_req: Request, res: Response) => {
    const settings = store.getSettings();
    const steam = await runSteamUgcAction({
      rimWorldPath: settings.rimWorldPath,
      action: 'list-subscribed',
      workshopIds: [],
    });
    const response: WorkshopSubscribedResponse = {
      ok: Boolean(steam.ok),
      ids: steam.ok && steam.ids ? [...steam.ids] : [],
      ...(!steam.ok && { error: steam.error || STEAM_UNAVAILABLE }),
    };
    res.status(response.ok ? 200 : 503).json(response);
  });

  router.post('/workshop/item-state', async (req: Request, res: Response) => {
    const body = parseBody(z.object({ workshopIds: workshopIdsSchema }), req.body, res);
    if (!body) return;
    const settings = store.getSettings();
    const steam = await runSteamUgcAction({
      rimWorldPath: settings.rimWorldPath,
      action: 'item-state',
      workshopIds: body.workshopIds,
    });
    const response: WorkshopItemStateResponse = {
      ok: Boolean(steam.ok),
      items: steam.ok && steam.items ? [...steam.items] : [],
      ...(!steam.ok && { error: steam.error || STEAM_UNAVAILABLE }),
    };
    res.status(response.ok ? 200 : 503).json(response);
  });

  router.post('/workshop/download', async (req: Request, res: Response) => {
    const body = parseBody(downloadSchema, req.body, res);
    if (!body) return;
    const settings = store.getSettings();
    const steam = await runSteamUgcAction({
      rimWorldPath: settings.rimWorldPath,
      action: 'download',
      workshopIds: body.workshopIds,
      highPriority: body.highPriority,
    });
    const response: WorkshopDownloadResponse = {
      ok: Boolean(steam.ok),
      downloads: steam.downloads ? [...steam.downloads] : [],
      ...(!steam.ok && { error: steam.error || STEAM_UNAVAILABLE }),
    };
    // Partial success is still a useful answer: installed items stay reported.
    res.status(response.ok || response.downloads.length > 0 ? 200 : 503).json(response);
  });

  router.get('/workshop/sync', async (_req: Request, res: Response) => {
    const settings = store.getSettings();
    const steam = await runSteamUgcAction({
      rimWorldPath: settings.rimWorldPath,
      action: 'list-subscribed',
      workshopIds: [],
    });
    const emptySummary = {
      inSync: 0,
      pendingDownload: 0,
      unsubscribedLeftover: 0,
      missingFiles: 0,
    };
    if (!steam.ok || !steam.ids) {
      const response: WorkshopSyncResponse = {
        ok: false,
        entries: [],
        summary: emptySummary,
        workshopPath: settings.workshopPath || undefined,
        error: steam.error || STEAM_UNAVAILABLE,
      };
      res.status(503).json(response);
      return;
    }
    if (!settings.workshopPath) {
      const response: WorkshopSyncResponse = {
        ok: false,
        entries: [],
        summary: emptySummary,
        error: 'Workshop folder is not configured in settings',
      };
      res.status(400).json(response);
      return;
    }
    // Best-effort catalog names so the preview can show mod titles, not bare IDs.
    const names = new Map<string, string>();
    try {
      for (const mod of context.getState().mods) {
        if (mod.workshopId && !names.has(mod.workshopId)) names.set(mod.workshopId, mod.name);
      }
    } catch {
      // Catalog unavailable: sync still works, entries just lack names.
    }
    const { entries, summary } = scanWorkshopSync({
      subscribedIds: steam.ids,
      workshopPath: settings.workshopPath,
      names,
    });
    const response: WorkshopSyncResponse = {
      ok: true,
      entries,
      summary,
      workshopPath: settings.workshopPath,
    };
    res.json(response);
  });
}
