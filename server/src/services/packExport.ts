import { PORTABLE_PACK_FORMAT, type PackExportRequest, type PortableModPack, type PortablePackMod } from '#shared';
import type { DataStore } from '../config.js';
import { resolveDependencies } from '../engine/dependencies.js';
import type { RouteContext } from './catalog.js';
import { readModSettings, validateModSettings } from './configFiles.js';
import { userRulesSchema } from './editorSchemas.js';

type Catalog = ReturnType<RouteContext['getState']>;
const ruleFields = userRulesSchema.shape.rules.def.valueType.omit({ comment: true });

function workshopHint(id?: string) {
  return id && /^\d+$/.test(id) ? id : undefined;
}

function member(packageId: string, { catalogById, rimSortDbs }: Catalog): PortablePackMod {
  const mod = Object.hasOwn(catalogById, packageId) ? catalogById[packageId] : undefined;
  if (!mod) {
    const hint = rimSortDbs.steamByPackageId[packageId];
    return {
      packageId, name: hint?.name || packageId, workshopId: workshopHint(hint?.workshopId),
      supportedVersions: [], dependencies: [],
    };
  }

  // A local fork can share a package ID with a different Workshop item.
  return {
    packageId, name: mod.name, source: mod.source, workshopId: workshopHint(mod.workshopId),
    supportedVersions: mod.supportedVersions,
    dependencies: [...resolveDependencies(mod, rimSortDbs)].map(([id, dependency]) => {
      const installed = catalogById[id];
      const hint = rimSortDbs.steamByPackageId[id];
      return {
        packageId: id,
        name: dependency.displayName || installed?.name || hint?.name,
        workshopId: workshopHint(dependency.workshopId || installed?.workshopId || hint?.workshopId),
      };
    }),
  };
}

export function exportPack(store: DataStore, state: Catalog, input: PackExportRequest): PortableModPack {
  const members = new Set(input.modIds.map(id => id.trim().toLowerCase()).filter(Boolean));
  const rules: PortableModPack['rules'] = {};
  for (const [key, value] of Object.entries(store.getUserRules().rules)) {
    const id = key.trim().toLowerCase();
    if (!members.has(id)) continue;
    const rule = ruleFields.parse(value);
    if (Object.keys(rule).length) rules[id] = rule;
  }

  const selected = new Set(input.settingsFiles);
  const modSettings = selected.size ? readModSettings(store.getSettings().configPath, selected) : {};
  if (Object.keys(modSettings).length !== selected.size) {
    throw new Error('A selected settings file is unavailable. Refresh the list and try again.');
  }
  validateModSettings(modSettings);

  return {
    format: PORTABLE_PACK_FORMAT, name: input.name, description: input.description,
    gameVersion: state.gameVersion.full, mods: [...members].map(id => member(id, state)),
    rules, modSettings,
  };
}
