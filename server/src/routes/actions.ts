import type { Router, Request, Response } from 'express';
import { z } from 'zod';
import { parseBody } from './parseBody.js';
import type { RouteContext } from '../services/catalog.js';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { FOLDER_KINDS, STEAM_APP_ID } from '#shared';
import { resolveAboutXmlPath } from '../parsers/aboutParser.js';
import type { AppSettings } from '../types.js';
import { isWithinRoot, openPathWithShell } from '../services/paths.js';
import { recordLaunchSnapshot } from '../engine/updateTracker.js';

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
    openPathWithShell(aboutPath);
    res.json({ ok: true });
  });

  router.post('/actions/freeze-mod', (req: Request, res: Response) => {
    const data = parseBody(modKeySchema, req.body, res);
    if (!data) return;
    const settings = store.getSettings();
    const state = getState();
    const mod = state.modsByKey[data.modKey];
    if (!mod || mod.source !== 'workshop') {
      res.status(400).json({ error: 'Only workshop mods can be frozen to local Mods/' });
      return;
    }
    const safeName = mod.name.replace(/[^a-zA-Z0-9._ -]/g, '_').trim() || mod.folderName;
    const destName = `${safeName} [Frozen-${mod.folderName}]`;
    const destPath = path.join(settings.localModsPath, destName);
    if (!isWithinRoot(destPath, settings.localModsPath)) {
      res.status(403).json({ error: 'Invalid destination path' });
      return;
    }
    fs.mkdirSync(settings.localModsPath, { recursive: true });
    fs.cpSync(mod.path, destPath, { recursive: true, force: true });
    invalidateCache();
    res.json({ ok: true, destPath });
  });

  router.post('/actions/launch-game', (_req: Request, res: Response) => {
    const settings = store.getSettings();
    const args = settings.launchArgs
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (settings.launchMode === 'exe') {
      const exePath = path.join(settings.rimWorldPath, 'RimWorldWin64.exe');
      if (!fs.existsSync(exePath)) {
        res.status(404).json({ error: `Executable not found: ${exePath}` });
        return;
      }
      const child = spawn(exePath, args, {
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
