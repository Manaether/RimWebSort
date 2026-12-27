import { confinedFile } from '../security/filesystem.js';
import { CORE_ID } from '#shared';
import type { Router, Request, Response } from 'express';
import { z } from 'zod';
import { parseBody } from './parseBody.js';
import type { RouteContext } from '../services/catalog.js';
import fs from 'node:fs';
import path from 'node:path';
import { listBackups, readModsConfig, restoreBackup, saveModsConfigWithBackup } from '../parsers/modsConfigParser.js';
import { listSaveFiles, parseSaveFileMeta } from '../parsers/saveParser.js';
import { parsePlayerLog } from '../engine/logAnalyzer.js';
import { analyzeColonyTogether } from '../engine/colonyTogetherAnalyzer.js';
import { buildMultiplayerManifest } from '../engine/multiplayerManifest.js';
import type { ModsConfigData } from '../types.js';
import { isWithinRoot } from '../services/paths.js';
import { inspectLaunch } from '../services/launchCheck.js';

export function registerGameFilesRoutes(router: Router, { store, getState }: RouteContext) {
  const saveConfigSchema = z.object({
    activeMods: z.array(z.string()),
    knownExpansions: z.array(z.string()).optional(),
    launchReview: z.object({ draftToken: z.string(), savedIds: z.array(z.string()) }).optional(),
  });

  router.post('/mods-config/save', (req: Request, res: Response) => {
    const data = parseBody(saveConfigSchema, req.body, res);
    if (!data) return;
    const settings = store.getSettings();
    if (data.launchReview) {
      try {
        const fresh = inspectLaunch(settings, data.activeMods);
        if (fresh.draftToken !== data.launchReview.draftToken ||
            JSON.stringify(fresh.savedIds) !== JSON.stringify(data.launchReview.savedIds)) {
          res.status(409).json({ error: 'Draft copies or saved order changed. Close this check and run again.' });
          return;
        }
      } catch {
        res.status(409).json({ error: 'Could not verify the library. Check folder access and run again.' });
        return;
      }
    }
    const state = getState();
    const existing = readModsConfig(settings.configPath);
    const knownExpansions =
      data.knownExpansions ??
      (existing.knownExpansions.length > 0
        ? existing.knownExpansions
        : state.mods
            .filter((m) => m.source === 'official' && m.packageIdLower !== CORE_ID)
            .map((m) => m.packageIdLower));

    const payload: ModsConfigData = {
      version: state.gameVersion.full || existing.version,
      activeMods: data.activeMods.map((id) => id.toLowerCase()),
      knownExpansions,
    };

    const result = saveModsConfigWithBackup({
      configPath: settings.configPath,
      backupsDir: path.join(store.dataDir, 'backups'),
      data: payload,
    });

    res.json({ ok: true, modsConfig: payload, backupFilename: result.backupFilename });
  });

  router.get('/backups', (_req: Request, res: Response) => {
    res.json(listBackups(path.join(store.dataDir, 'backups')));
  });

  router.post('/backups/:filename/restore', (req: Request, res: Response) => {
    const settings = store.getSettings();
    try {
      const restored = restoreBackup({
        backupsDir: path.join(store.dataDir, 'backups'),
        filename: String(req.params.filename || ''),
        configPath: settings.configPath,
      });
      res.json({ ok: true, modsConfig: restored });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/saves', (_req: Request, res: Response) => {
    const settings = store.getSettings();
    res.json(listSaveFiles(settings.savesPath));
  });

  router.get('/saves/:filename', (req: Request, res: Response) => {
    const settings = store.getSettings();
    const filename = path.basename(String(req.params.filename || ''));
    const full = path.join(settings.savesPath, filename);
    if (!isWithinRoot(full, settings.savesPath) || !fs.existsSync(full)) {
      res.status(404).json({ error: 'Save file not found' });
      return;
    }
    if (!/\.rws$/i.test(filename)) { res.status(400).end(); return; }
    res.json(parseSaveFileMeta(confinedFile(settings.savesPath, full)));
  });

  router.get('/logs/player', (_req: Request, res: Response) => {
    const settings = store.getSettings();
    const state = getState();
    const modsConfig = readModsConfig(settings.configPath);
    const activeMods = modsConfig.activeMods
      .map((id) => state.catalogById[id])
      .filter(Boolean);
    const result = parsePlayerLog(settings.playerLogPath, activeMods, {
      configPath: settings.configPath,
      launchArgs: settings.launchArgs,
    });
    res.json(result);
  });

  router.get('/multiplayer/manifest', (_req: Request, res: Response) => {
    try {
      const settings = store.getSettings();
      const state = getState();
      res.json(
        buildMultiplayerManifest({
          activeIds: readModsConfig(settings.configPath).activeMods,
          catalogById: state.catalogById,
          gameVersion: state.gameVersion.full || '',
          configPath: settings.configPath,
        })
      );
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  const colonyTogetherSchema = z.object({
    activeIds: z.array(z.string()).optional(),
  });

  router.post('/multiplayer/colony-together', (req: Request, res: Response) => {
    const data = parseBody(colonyTogetherSchema, req.body ?? {}, res);
    if (!data) return;
    const settings = store.getSettings();
    const state = getState();
    const activeIds = data.activeIds ?? readModsConfig(settings.configPath).activeMods;
    const dataRoot = path.dirname(path.dirname(settings.configPath));
    res.json(
      analyzeColonyTogether({
        dataRoot,
        activeIds,
        catalogById: state.catalogById,
      })
    );
  });
}
