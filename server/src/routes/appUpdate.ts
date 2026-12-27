import type { Router, Request, Response } from 'express';
import type { RouteContext } from '../services/catalog.js';
import {
  AppUpdateBlockedError,
  AppUpdateConflictError,
  createAppUpdater,
  type AppUpdater,
} from '../services/appUpdater.js';

export interface AppUpdateRouteOptions {
  updater?: AppUpdater;
  onRequestRestart?: (launchFinisher: () => void) => void;
}

export function registerAppUpdateRoutes(
  router: Router,
  { store }: RouteContext,
  options: AppUpdateRouteOptions = {}
): void {
  const updater = options.updater ?? createAppUpdater({ dataDir: store.dataDir });

  router.get('/app-update/status', async (_req: Request, res: Response) => {
    try {
      res.json(await updater.checkStatus(false));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.post('/app-update/check', async (_req: Request, res: Response) => {
    try {
      res.json(await updater.checkStatus(true));
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.post('/app-update/apply', async (req: Request, res: Response) => {
    try {
      const expected = req.body?.expectedSha;
      if (!/^[a-f0-9]{40}$/.test(expected ?? '')) {
        res.status(400).json({ error: 'Check the update revision before applying.' });
        return;
      }
      const { response, startRestart } = await updater.applyUpdate(expected);
      if (startRestart && options.onRequestRestart) {
        const restart = options.onRequestRestart;
        res.once('finish', () => restart(startRestart));
      }
      res.json(response);
    } catch (err) {
      if (err instanceof AppUpdateConflictError) {
        res.status(409).json({ error: err.message });
        return;
      }
      if (err instanceof AppUpdateBlockedError) {
        res.status(400).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });
}
