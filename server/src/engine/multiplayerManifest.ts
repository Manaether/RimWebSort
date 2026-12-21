import crypto from 'node:crypto';
import type { ModRecord, MultiplayerManifest } from '#shared';
import { readModSettings } from '../services/configFiles.js';

function lastVersion(mod: ModRecord): string | undefined {
  const folder = mod.versionFolders[mod.versionFolders.length - 1];
  if (folder) return folder;
  const supported = mod.supportedVersions[mod.supportedVersions.length - 1];
  return supported || undefined;
}

/** SHA-256 over sorted Mod_*.xml name/content pairs. Undefined when unreadable. */
export function computeSettingsFingerprint(configPath: string): {
  settingsHash?: string;
  settingsFileCount: number;
} {
  try {
    const files = readModSettings(configPath);
    const names = Object.keys(files).sort((a, b) => a.localeCompare(b));
    const digest = crypto.createHash('sha256');
    for (const name of names) {
      digest.update(name.toLowerCase());
      digest.update('\n');
      digest.update(files[name]);
      digest.update('\n');
    }
    return { settingsHash: digest.digest('hex').slice(0, 16), settingsFileCount: names.length };
  } catch {
    return { settingsFileCount: 0 };
  }
}

export function buildMultiplayerManifest(input: {
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  gameVersion: string;
  configPath: string;
}): MultiplayerManifest {
  const seen = new Set<string>();
  const mods: MultiplayerManifest['mods'] = [];
  for (const id of input.activeIds) {
    const mod = input.catalogById[id.toLowerCase()];
    if (!mod || seen.has(mod.packageIdLower)) continue;
    seen.add(mod.packageIdLower);
    const version = lastVersion(mod);
    mods.push({
      id: mod.packageIdLower,
      name: mod.name,
      ...(mod.workshopId ? { workshopId: mod.workshopId } : {}),
      ...(version ? { version } : {}),
      sizeBytes: mod.sizeBytes,
    });
  }
  const settings = computeSettingsFingerprint(input.configPath);
  return {
    format: 'rimwebsort.manifest',
    version: 1,
    playerLabel: '',
    generatedAt: new Date().toISOString(),
    gameVersion: input.gameVersion || undefined,
    ...(settings.settingsHash ? { settingsHash: settings.settingsHash } : {}),
    settingsFileCount: settings.settingsFileCount,
    mods,
  };
}
