import { dedicatedServerExecutable, gameExecutable, launchArguments } from '../security/processExecution.js';
import { confinedFile } from '../security/filesystem.js';
import type { Router, Request, Response } from 'express';
import { z } from 'zod';
import { parseBody } from './parseBody.js';
import type { RouteContext } from '../services/catalog.js';
import fs from 'node:fs';
import os from 'node:os';
import { once } from 'node:events';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { FOLDER_KINDS, STEAM_APP_ID } from '#shared';
import { resolveAboutXmlPath } from '../parsers/aboutParser.js';
import type { AppSettings } from '../types.js';
import { isWithinRoot, openPathWithShell } from '../services/paths.js';
import {
  checkFrozenCopies, compareFrozenCopy, FreezeConflict, freezeWorkshopMod, listFrozenRevisions, switchFrozenCopy,
} from '../services/frozenMods.js';
import { recordLaunchSnapshot } from '../engine/updateTracker.js';
import { inspectLaunch } from '../services/launchCheck.js';

export function registerActionsRoutes(router: Router, { store, getState, invalidateCache }: RouteContext) {
  const getAllowedModRoots = (settings: AppSettings): string[] => [
    path.join(settings.rimWorldPath, 'Data'),
    settings.localModsPath,
    settings.workshopPath,
  ];

  const modKeySchema = z.object({ modKey: z.string() });

  function findMod(key: string, settings: AppSettings, res: Response) {
    const state = getState();
    const mod = state.modsByKey[key] || state.catalogById[key.toLowerCase()];
    if (!mod) {
      res.status(404).json({ error: 'Mod not found' });
      return;
    }
    if (!getAllowedModRoots(settings).some((root) => isWithinRoot(mod.path, root))) {
      res.status(403).json({ error: 'Path outside mod roots' });
      return;
    }
    return mod;
  }

  router.post('/actions/open-folder', (req: Request, res: Response) => {
    const schema = z.object({
      modKey: z.string().optional(),
      kind: z.enum(FOLDER_KINDS).default('mod'),
    });
    const data = parseBody(schema, req.body, res);
    if (!data) return;
    const settings = store.getSettings();

    let target = '';
    if (data.kind === 'config') target = path.dirname(settings.configPath);
    else if (data.kind === 'saves') target = settings.savesPath;
    else if (data.kind === 'localMods') target = settings.localModsPath;
    else if (data.kind === 'workshop') target = settings.workshopPath;
    else if (data.modKey) {
      const mod = findMod(data.modKey, settings, res);
      if (!mod) return;
      target = mod.path;
    }

    if (!target || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Target folder does not exist' });
      return;
    }
    openPathWithShell(target);
    res.json({ ok: true, target });
  });

  router.post('/actions/open-about', (req: Request, res: Response) => {
    const data = parseBody(modKeySchema, req.body, res);
    if (!data) return;
    const settings = store.getSettings();
    const mod = findMod(data.modKey, settings, res);
    if (!mod) return;
    const aboutPath = resolveAboutXmlPath(mod.path);
    if (!aboutPath) {
      res.status(404).json({ error: 'About.xml not found' });
      return;
    }
    openPathWithShell(confinedFile(mod.path, aboutPath));
    res.json({ ok: true });
  });

  function freezeError(res: Response, error: unknown) {
    if (error instanceof FreezeConflict) {
      res.status(409).json({ error: error.message });
    } else {
      res.status(500).json({ error: 'Could not access frozen copies. Check folder permissions and available space.' });
    }
  }

  router.get('/actions/frozen-history', (_req: Request, res: Response) => {
    try {
      res.json(listFrozenRevisions(store.getSettings()));
    } catch (error) {
      freezeError(res, error);
    }
  });

  const selectionSchema = z.object({
    workshopId: z.string().regex(/^\d+$/),
    frozenAt: z.string().datetime(),
  });
  const switchSchema = selectionSchema.extend({
    target: z.enum(['workshop', 'frozen']),
    expectedCurrent: z.string().datetime().nullable(),
  });

  const orderSchema = z.object({ activeIds: z.array(z.string()) });
  router.post('/actions/launch-check', (req: Request, res: Response) => {
    const data = parseBody(orderSchema, req.body, res);
    if (!data) return;
    try {
      res.json(inspectLaunch(store.getSettings(), data.activeIds));
    } catch (error) {
      freezeError(res, error);
    }
  });

  router.post('/actions/frozen-check', (req: Request, res: Response) => {
    const data = parseBody(orderSchema, req.body, res);
    if (!data) return;
    try {
      res.json(checkFrozenCopies(store.getSettings(), data.activeIds));
    } catch (error) {
      freezeError(res, error);
    }
  });

  router.post('/actions/frozen-compare', async (req: Request, res: Response) => {
    const data = parseBody(selectionSchema, req.body, res);
    if (!data) return;
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    try {
      res.json(await compareFrozenCopy(store.getSettings(), data, controller.signal));
    } catch (error) {
      if (!controller.signal.aborted) freezeError(res, error);
    }
  });

  router.post('/actions/frozen-switch', (req: Request, res: Response) => {
    const data = parseBody(switchSchema, req.body, res);
    if (!data) return;
    try {
      switchFrozenCopy(store.getSettings(), data);
      invalidateCache();
      res.json({ ok: true });
    } catch (error) {
      freezeError(res, error);
    }
  });

  // Keep the source catalog for one sequential queue. Other API readers must
  // still see new local copies immediately after each successful freeze.
  const freezeSchema = modKeySchema.extend({ batchId: z.string().uuid().optional() });
  let batch: {
    id: string;
    settings: AppSettings;
    state: ReturnType<typeof getState>;
    copied: Set<string>;
    expires: NodeJS.Timeout;
  } | undefined;

  router.post('/actions/freeze-mod', async (req: Request, res: Response) => {
    const data = parseBody(freezeSchema, req.body, res);
    if (!data) return;
    const settings = store.getSettings();
    if (data.batchId && (batch?.id !== data.batchId ||
        batch.settings.localModsPath !== settings.localModsPath ||
        batch.settings.workshopPath !== settings.workshopPath)) {
      clearTimeout(batch?.expires);
      batch = {
        id: data.batchId, settings, state: getState(), copied: new Set(),
        expires: setTimeout(() => { batch = undefined; }, 60_000).unref(),
      };
    }
    const queue = data.batchId ? batch : undefined;
    queue?.expires.refresh();
    const state = queue?.state ?? getState();
    const mod = state.modsByKey[data.modKey];
    if (!mod || mod.source !== 'workshop') {
      res.status(400).json({ error: 'Only workshop mods can be frozen to local Mods/' });
      return;
    }
    try {
      if (queue?.copied.has(mod.packageIdLower)) {
        throw new FreezeConflict('This package was already frozen in the current selection.');
      }
      const destPath = await freezeWorkshopMod(settings, mod, state.mods);
      queue?.copied.add(mod.packageIdLower);
      invalidateCache();
      res.json({ ok: true, destPath });
    } catch (error) {
      freezeError(res, error);
    }
  });

  let serverLauncher: ReturnType<typeof spawn> | undefined;
  router.post('/actions/launch-dedicated-server', async (req: Request, res: Response) => {
    if (!parseBody(z.strictObject({}), req.body, res)) return;
    if (os.platform() !== 'win32') {
      res.status(400).json({ error: 'The dedicated server launcher requires Windows.' });
      return;
    }
    if (serverLauncher) {
      res.status(409).json({ error: 'The dedicated server launcher is already open.' });
      return;
    }
    let exe: string | null;
    try {
      exe = dedicatedServerExecutable(store.getSettings().workshopPath);
    } catch {
      res.status(409).json({ error: 'Cannot verify the RimWorld Multiplayer Workshop installation. Check your Workshop folder.' });
      return;
    }
    if (!exe) {
      res.status(404).json({ error: 'Start-Server.exe is missing. Install or update RimWorld Multiplayer in Steam Workshop.' });
      return;
    }
    try {
      const child = spawn(exe, [], { cwd: path.dirname(exe), detached: true, stdio: 'ignore', shell: false });
      serverLauncher = child;
      child.once('close', () => {
        if (serverLauncher === child) serverLauncher = undefined;
      });
      await once(child, 'spawn');
      child.unref();
      res.json({ ok: true });
    } catch {
      serverLauncher = undefined;
      res.status(500).json({ error: 'Could not open the dedicated server launcher. Check Windows permissions and try again.' });
    }
  });

  router.post('/actions/launch-game', (req: Request, res: Response) => {
    const data = parseBody(z.object({ token: z.string().min(1) }), req.body, res);
    if (!data) return;
    const settings = store.getSettings();
    try {
      if (inspectLaunch(settings, []).savedToken !== data.token) {
        res.status(409).json({ error: 'Installed copies or the saved order changed. Close this check and run again.' });
        return;
      }
    } catch (error) {
      freezeError(res, error);
      return;
    }
    const args = launchArguments(settings.launchArgs);

    if (settings.launchMode === 'exe') {
      const exePath = path.join(settings.rimWorldPath, 'RimWorldWin64.exe');
      if (!fs.existsSync(exePath)) {
        res.status(404).json({ error: `Executable not found: ${exePath}` });
        return;
      }
      const child = spawn(gameExecutable(settings.rimWorldPath), args, {
        cwd: settings.rimWorldPath,
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      store.saveModHistory(
        recordLaunchSnapshot({
          history: store.getModHistory(),
          mods: getState().mods,
          dataDir: store.dataDir,
        })
      );
      res.json({ ok: true, mode: 'exe' });
      return;
    }

    const argStr = args.length > 0 ? `//${args.join(' ')}` : '';
    const steamUrl = `steam://rungameid/${STEAM_APP_ID}${argStr}`;
    openPathWithShell(steamUrl);
    store.saveModHistory(
      recordLaunchSnapshot({
        history: store.getModHistory(),
        mods: getState().mods,
        dataDir: store.dataDir,
      })
    );
    res.json({ ok: true, mode: 'steam', url: steamUrl });
  });
}
