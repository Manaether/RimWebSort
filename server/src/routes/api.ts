import { registerTextureRoutes } from './textures.js';
import { Router } from 'express';
import type { DataStore } from '../config.js';
import { registerSecurityRoutes } from './security.js';
import { createRouteContext } from '../services/catalog.js';
import { registerCatalogRoutes } from './catalog.js';
import { registerModListsRoutes } from './modLists.js';
import { registerSyncedListsRoutes } from './syncedLists.js';
import { registerSettingsRoutes } from './settings.js';
import { registerGameFilesRoutes } from './gameFiles.js';
import { registerBisectRoutes } from './bisect.js';
import { registerActionsRoutes } from './actions.js';
import { registerRemovalRoutes } from './removal.js';
import { registerProfileRoutes } from './profiles.js';
import { registerPortablePackRoutes } from './portablePacks.js';
import { registerWorkshopRoutes } from './workshop.js';
import { registerMultiplayerRoutes } from './multiplayer.js';
import { registerAppUpdateRoutes, type AppUpdateRouteOptions } from './appUpdate.js';

export function createApiRouter(store: DataStore, appUpdateOptions?: AppUpdateRouteOptions): Router {
  const router = Router();
  const context = createRouteContext(store);
  registerSecurityRoutes(router, context);
  registerCatalogRoutes(router, context);
  registerModListsRoutes(router, context);
  registerSyncedListsRoutes(router, context);
  registerSettingsRoutes(router, context);
  registerGameFilesRoutes(router, context);
  registerBisectRoutes(router, context);
  registerActionsRoutes(router, context);
  registerRemovalRoutes(router, context);
  registerProfileRoutes(router, context);
  registerPortablePackRoutes(router, context);
  registerTextureRoutes(router, context);
  registerWorkshopRoutes(router, context);
  registerMultiplayerRoutes(router, context);
  registerAppUpdateRoutes(router, context, appUpdateOptions);
  return router;
}
