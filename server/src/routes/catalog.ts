import { imageFile } from '../security/filesystem.js';
import type { Router, Request, Response } from 'express';
import { z } from 'zod';
import { parseBody } from './parseBody.js';
import type { RouteContext } from '../services/catalog.js';
import { createLibraryWatcher } from '../services/libraryWatcher.js';
import { getActiveProfileId } from '../services/profiles.js';
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../config.js';
import { SORT_OPTIONS, withoutLocalSortRules, type BootstrapResponse, type RefreshResponse } from '#shared';
import { resolvePreviewPath } from '../parsers/aboutParser.js';
import { readModsConfig } from '../parsers/modsConfigParser.js';
import { runDiagnostics } from '../engine/diagnostics.js';
import { buildDependencyGraph } from '../engine/dependencyGraph.js';
import { sortLoadOrder } from '../engine/sorter.js';
import { analyzeContentConflicts } from '../engine/contentConflicts.js';
import { reconcileModHistory } from '../engine/updateTracker.js';

export function registerCatalogRoutes(router: Router, { store, getState, rebuildCache, invalidateCache }: RouteContext) {
  function snapshot(state: ReturnType<typeof getState>) {
    const settings = store.getSettings();
    const modsConfig = readModsConfig(settings.configPath);
    const userRules = store.getUserRules();
    const diagnostics = runDiagnostics({
      activeIds: modsConfig.activeMods,
      catalogById: state.catalogById,
      gameMajorMinor: state.gameVersion.majorMinor,
      rimSortDbs: state.rimSortDbs,
      userRules,
    });
    const { nextHistory } = reconcileModHistory({
      previous: store.getModHistory(),
      mods: state.mods,
      dataDir: store.dataDir,
    });
    store.saveModHistory(nextHistory);
    const refresh = {
      gameVersion: state.gameVersion,
      mods: state.mods,
      brokenFolders: state.brokenFolders,
      modsConfig,
      diagnostics,
      rimSortDbStatus: state.rimSortDbs.status,
    } satisfies RefreshResponse;
    return { refresh, settings, userRules };
  }

  router.get('/bootstrap', (_req: Request, res: Response) => {
    const { refresh, settings, userRules } = snapshot(getState());
    res.json({
      ...refresh,
      gitCheckout: fs.existsSync(path.join(PROJECT_ROOT, '.git')),
      activeProfileId: getActiveProfileId(store),
      settings,
      userRules,
      modMeta: store.getModMeta(),
      modLists: store.getModLists(),
      modGroups: store.getModGroups(),
      modPacks: store.getModPacks(),
      bisect: store.getBisect(),
    } satisfies BootstrapResponse);
  });

  const subscribers = new Set<Response>();
  const watcher = createLibraryWatcher(store.dataDir, (changedFolders) => {
    invalidateCache(changedFolders);
    for (const stream of subscribers) stream.write('event: changed\ndata: 1\n\n');
  });
  let heartbeat: NodeJS.Timeout | undefined;

  router.get('/library/events', (_req: Request, res: Response) => {
    const settings = store.getSettings();
    if (!settings.autoRefreshLibrary) {
      res.status(204).end();
      return;
    }

    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');
    subscribers.add(res);
    res.once('close', () => {
      subscribers.delete(res);
      if (subscribers.size) return;
      clearInterval(heartbeat);
      heartbeat = undefined;
      watcher.close();
      // The next bootstrap must include edits made while there were no listeners.
      invalidateCache();
    });
    watcher.sync(settings);
    heartbeat ??= setInterval(() => {
      const current = store.getSettings();
      if (!current.autoRefreshLibrary) {
        for (const stream of subscribers) stream.end();
        return;
      }
      watcher.sync(current);
      for (const stream of subscribers) stream.write(': keep-alive\n\n');
    }, 15_000);
  });

  // Tabs receiving the same notification share one scan and one history update.
  const refreshed = new WeakMap<ReturnType<typeof getState>, RefreshResponse>();
  router.post('/refresh', (req: Request, res: Response) => {
    const automatic = req.query.auto === '1';
    const state = automatic ? getState() : rebuildCache();
    let response = refreshed.get(state);
    if (!response) {
      response = snapshot(state).refresh;
      refreshed.set(state, response);
    }
    if (!automatic && subscribers.size === 1) watcher.cancelPending();
    res.json(response);
  });

  router.get('/updates', (_req: Request, res: Response) => {
    const { report } = reconcileModHistory({
      previous: store.getModHistory(),
      mods: getState().mods,
      dataDir: store.dataDir,
    });
    res.json(report);
  });

  router.get('/preview/:modKey', (req: Request, res: Response) => {
    const state = getState();
    const modKey = decodeURIComponent(String(req.params.modKey || ''));
    const mod = state.modsByKey[modKey] || state.catalogById[modKey.toLowerCase()];
    if (!mod) {
      res.status(404).send('Mod not found');
      return;
    }
    const previewPath = resolvePreviewPath(mod.path);
    if (!previewPath || !fs.existsSync(previewPath)) {
      res.status(404).send('No preview');
      return;
    }
    try {
      res.type(imageFile(mod.path, previewPath));
      res.sendFile(path.resolve(previewPath));
    } catch { res.status(415).end(); }
  });

  const activeIdsSchema = z.object({
    activeIds: z.array(z.string()),
    tieBreaker: z.enum(SORT_OPTIONS).optional(),
    pinnedIds: z.array(z.string()).optional(),
  });

  router.post('/diagnostics', (req: Request, res: Response) => {
    const data = parseBody(activeIdsSchema, req.body, res);
    if (!data) return;
    const state = getState();
    const userRules = store.getUserRules();
    const diagnostics = runDiagnostics({
      activeIds: data.activeIds,
      catalogById: state.catalogById,
      gameMajorMinor: state.gameVersion.majorMinor,
      rimSortDbs: state.rimSortDbs,
      userRules,
    });
    res.json(diagnostics);
  });

  router.post('/dependency-graph', (req: Request, res: Response) => {
    const data = parseBody(activeIdsSchema, req.body, res);
    if (!data) return;
    const state = getState();
    const graph = buildDependencyGraph({
      catalogById: state.catalogById,
      rimSortDbs: state.rimSortDbs,
      userRules: store.getUserRules(),
      activeIds: data.activeIds,
    });
    res.json(graph);
  });

  router.post('/content-conflicts', async (req: Request, res: Response) => {
    const data = parseBody(activeIdsSchema.pick({ activeIds: true }), req.body, res);
    if (!data) return;
    const state = getState();
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    try {
      const report = await analyzeContentConflicts({
        activeIds: data.activeIds,
        catalogById: state.catalogById,
        gameVersion: state.gameVersion.majorMinor,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) res.json(report);
    } catch {
      if (!controller.signal.aborted) res.status(500).json({ error: 'Could not scan active mod content.' });
    }
  });

  const sortSchema = activeIdsSchema.extend({
    disabledRules: z.array(z.union([
      z.object({ modId: z.string(), field: z.enum(['loadAfter', 'loadBefore']), target: z.string() }).strict(),
      z.object({ modId: z.string(), field: z.enum(['loadTop', 'loadBottom']) }).strict(),
    ])).optional(),
  });

  router.post('/sort/preview', (req: Request, res: Response) => {
    const data = parseBody(sortSchema, req.body, res);
    if (!data) return;
    const settings = store.getSettings();
    const state = getState();
    const originalRules = store.getUserRules();
    let userRules;
    try {
      userRules = withoutLocalSortRules(originalRules, data.disabledRules ?? []);
    } catch {
      res.status(409).json({ error: 'One or more local rules changed. Reopen Sort and review again.' });
      return;
    }
    const pinnedIds =
      data.pinnedIds ??
      Object.entries(store.getModMeta())
        .filter(([, m]) => m.protection?.lockMove)
        .map(([id]) => id);
    const result = sortLoadOrder({
      activeIds: data.activeIds,
      catalogById: state.catalogById,
      rimSortDbs: state.rimSortDbs,
      userRules,
      tieBreaker: data.tieBreaker || settings.tieBreaker,
      pinnedIds,
    });
    const beforeDiag = runDiagnostics({
      activeIds: data.activeIds,
      catalogById: state.catalogById,
      gameMajorMinor: state.gameVersion.majorMinor,
      rimSortDbs: state.rimSortDbs,
      userRules: originalRules,
    });
    const afterDiag = runDiagnostics({
      activeIds: result.sortedIds,
      catalogById: state.catalogById,
      gameMajorMinor: state.gameVersion.majorMinor,
      rimSortDbs: state.rimSortDbs,
      userRules,
    });
    const remainingLoadOrderIssues = afterDiag.issues.filter((i) => i.category === 'load_order');
    res.json({
      ...result,
      beforeLoadOrderIssues: beforeDiag.counts.loadOrder,
      afterLoadOrderIssues: afterDiag.counts.loadOrder,
      remainingLoadOrderIssues,
    });
  });
}
