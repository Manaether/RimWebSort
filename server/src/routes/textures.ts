import fs from 'node:fs';
import type { Router } from 'express';
import { z } from 'zod';
import { DEFAULT_TEXTURE_OPTIONS, DELETABLE_MOD_SOURCES, TEXTURE_ACTIONS, type TextureOverview, type TextureProgress } from '#shared';
import { analyzeStorage } from '../services/storage.js';
import { textureOptionsSchema } from '../services/textureFiles.js';
import { inspectTextures, processTextures, todds } from '../services/textures.js';
import type { RouteContext } from '../services/catalog.js';
import { parseBody } from './parseBody.js';

const selection = z.object({
  modKeys: z.array(z.string().min(1)).min(1),
  options: textureOptionsSchema.default(DEFAULT_TEXTURE_OPTIONS),
});
const jobRequest = selection.extend({ action: z.enum(TEXTURE_ACTIONS) });
const allowed = new Set<string>(DELETABLE_MOD_SOURCES);

export function registerTextureRoutes(router: Router, { getState, store, invalidateCache }: RouteContext) {
  let job: TextureProgress | null = null;

  router.get('/storage', async (_req, res) => {
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    try {
      const report = await analyzeStorage(getState().mods, store.getSettings(), store.dataDir, controller.signal);
      if (!controller.signal.aborted) res.json(report);
    } catch {
      if (!controller.signal.aborted) res.status(500).json({ error: 'Could not analyze mod storage.' });
    }
  });

  router.post('/textures/scan', async (req, res) => {
    const data = parseBody(selection, req.body, res);
    if (!data) return;
    const { modsByKey } = getState();
    const settings = store.getSettings();
    const result: TextureOverview = { installed: fs.existsSync(todds), mods: [] };
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    for (const modKey of new Set(data.modKeys)) {
      if (res.destroyed) return;
      const mod = modsByKey[modKey];
      if (!mod || !allowed.has(mod.source)) continue;
      try {
        result.mods.push((await inspectTextures(mod, settings, store.dataDir, data.options, controller.signal)).summary);
      } catch (error) {
        if (controller.signal.aborted) return;
        result.mods.push({ modKey, pending: 0, existing: 0, managed: 0, stale: 0, missing: 0,
          protected: 0, unknown: 0, sourceBytes: 0, encodedBytes: 0, error: (error as Error).message });
      }
    }
    res.json(result);
  });

  router.get('/textures/job', (_req, res) => res.json(job));
  router.post('/textures/cancel', (_req, res) => {
    if (job?.running) job.cancelled = true;
    res.json(job);
  });

  router.post('/textures/job', (req, res) => {
    const data = parseBody(jobRequest, req.body, res);
    if (!data) return;
    if (job?.running) return res.status(409).json({ error: 'Texture processing is already running.' });
    if (data.action !== 'restore' && !fs.existsSync(todds)) {
      return res.status(503).json({ error: 'Install todds first with npm.cmd run install:todds.' });
    }
    const { modsByKey } = getState();
    const mods = [...new Set(data.modKeys)].map(key => modsByKey[key]);
    if (mods.some(mod => !mod || !allowed.has(mod.source))) {
      return res.status(400).json({ error: 'Only installed local and Workshop mods can be processed.' });
    }
    const { options } = data;
    const settings = store.getSettings();
    const progress: TextureProgress = {
      action: data.action, total: mods.length, completed: 0, current: '', changed: 0,
      skipped: 0, errors: [], running: true, cancelled: false,
    };
    job = progress;
    res.status(202).json(progress);

    async function run() {
      try {
        for (const mod of mods) {
          if (progress.cancelled) break;
          progress.current = mod.name;
          try {
            const scan = await inspectTextures(mod, settings, store.dataDir, options);
            await processTextures(scan, progress);
          } catch (error) {
            progress.errors.push(mod.name + ' — ' + (error as Error).message);
          }
          if (!progress.cancelled) progress.completed++;
        }
      } finally {
        if (progress.changed) invalidateCache();
        progress.running = false;
        progress.current = '';
      }
    }
    void run();
  });
}
