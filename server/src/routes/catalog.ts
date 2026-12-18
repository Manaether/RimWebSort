import type { Router, Request, Response } from 'express';
import { z } from 'zod';
import { parseBody } from './parseBody.js';
import type { RouteContext } from '../services/catalog.js';
import fs from 'node:fs';
import path from 'node:path';
import { SORT_OPTIONS, type BootstrapResponse, type RefreshResponse } from '#shared';
import { resolvePreviewPath } from '../parsers/aboutParser.js';
import { readModsConfig } from '../parsers/modsConfigParser.js';
import { runDiagnostics } from '../engine/diagnostics.js';
import { sortLoadOrder } from '../engine/sorter.js';
import { reconcileModHistory } from '../engine/updateTracker.js';

export function registerCatalogRoutes(router: Router, { store, getState, rebuildCache }: RouteContext) {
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
      settings,
      userRules,
      modMeta: store.getModMeta(),
      modLists: store.getModLists(),
      modGroups: store.getModGroups(),
      modPacks: store.getModPacks(),
      bisect: store.getBisect(),
    } satisfies BootstrapResponse);
  });

  router.post('/refresh', (_req: Request, res: Response) => {
    res.json(snapshot(rebuildCache()).refresh);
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
    res.sendFile(path.resolve(previewPath));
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

  router.post('/sort/preview', (req: Request, res: Response) => {
    const data = parseBody(activeIdsSchema, req.body, res);
    if (!data) return;
    const settings = store.getSettings();
    const state = getState();
    const userRules = store.getUserRules();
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
      userRules,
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
