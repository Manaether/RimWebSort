import type { Router } from 'express';
import type { RouteContext } from '../services/catalog.js';
import { listModSettings } from '../services/configFiles.js';
import { exportPack } from '../services/packExport.js';
import { packRequest, parsePack, savePackProfile } from '../services/portablePacks.js';
import { handle } from './handle.js';

export function registerPortablePackRoutes(router: Router, { store, getState }: RouteContext) {
  router.get('/mod-packs/settings', handle(() => listModSettings(store.getSettings().configPath)));
  router.post('/mod-packs/export', handle(req => {
    const input = packRequest.parse(req.body);
    return parsePack(exportPack(store, getState(), input));
  }));
  router.post('/mod-packs/preview', handle(req => parsePack(req.body)));
  router.post('/mod-packs/profile', handle(req => savePackProfile(store, req.body)));
}
