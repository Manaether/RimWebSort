import type { Router, Response } from 'express';
import { z } from 'zod';
import { parseBody } from './parseBody.js';
import {
  DELETABLE_MOD_SOURCES, MAX_WORKSHOP_IDS, STEAM_ACTIONS, makeSteamClientUrl,
  type SteamUgcResponse,
} from '#shared';
import { runSteamUgcAction } from '../engine/steamworks.js';
import type { RouteContext } from '../services/catalog.js';
import { removeModFolder } from '../services/modFolders.js';
import { openPathWithShell } from '../services/paths.js';

// Older clients send skipRescan. All mutations now defer scans until the next read.
const deleteModSchema = z.object({
  source: z.enum(DELETABLE_MOD_SOURCES),
  folderName: z.string().min(1),
  openSteamPage: z.boolean().optional(),
  skipRescan: z.boolean().optional(),
});

const steamUgcSchema = z.object({
  action: z.enum(STEAM_ACTIONS),
  workshopIds: z.array(z.string().regex(/^\d+$/)).min(1).max(MAX_WORKSHOP_IDS),
  deleteLocalFolder: z.boolean().optional(),
  skipRescan: z.boolean().optional(),
});

export function registerRemovalRoutes(router: Router, { store, invalidateCache }: RouteContext) {
  function deleteMod(body: unknown, res: Response) {
    const data = parseBody(deleteModSchema, body, res);
    if (!data) return;
    const { source, folderName, openSteamPage } = data;
    const removal = removeModFolder(store.getSettings(), source, folderName, store.dataDir);
    // Even an interrupted recursive deletion can change the catalog.
    if (removal.ok || removal.status === 500) invalidateCache();
    if (!removal.ok) {
      res.status(removal.status).json({ error: removal.error });
      return;
    }
    const openedSteam = Boolean(openSteamPage && source === 'workshop');
    if (openedSteam) openPathWithShell(makeSteamClientUrl(folderName));
    res.json({ ...removal, openedSteam });
  }

  router.post('/actions/delete-mod', (req, res) => deleteMod(req.body, res));
  router.delete('/actions/local-mod/:folderName', (req, res) => {
    deleteMod({ source: 'local', folderName: req.params.folderName }, res);
  });

  router.post('/actions/steam-ugc', async (req, res) => {
    const data = parseBody(steamUgcSchema, req.body, res);
    if (!data) return;
    const { action, workshopIds, deleteLocalFolder } = data;
    const settings = store.getSettings();
    const requested = [...new Set(workshopIds)];
    const steam = await runSteamUgcAction({
      rimWorldPath: settings.rimWorldPath,
      action,
      workshopIds: requested,
    });
    invalidateCache();

    const results = steam.results || [];
    const deletedFolders: string[] = [];
    const errors: string[] = [];
    const succeeded = new Set(results.filter(r => r.ok && !r.failed && !r.timedOut).map(r => r.workshopId));
    if (!steam.ok || !requested.every(id => succeeded.has(id))) {
      errors.push(steam.error || 'Steamworks action failed — make sure Steam is running');
    }
    if (action === 'unsubscribe' && deleteLocalFolder !== false && settings.workshopPath) {
      for (const id of requested) {
        if (!succeeded.has(id)) continue;
        const removal = removeModFolder(settings, 'workshop', id, store.dataDir);
        if (removal.ok) deletedFolders.push(id);
        else if (removal.status !== 404) errors.push(`${id}: ${removal.error}`);
      }
    }

    const ok = errors.length === 0;
    res.status(ok ? 200 : 503).json({
      ok, action, results, deletedFolders,
      ...(!ok && { error: errors.join('; ') }),
    } satisfies SteamUgcResponse);
  });
}
