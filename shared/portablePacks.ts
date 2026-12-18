import type { ModSource } from './constants.js';
import type { ModRuleEntry } from './types.js';

export const PORTABLE_PACK_FORMAT = 'rimwebsort-pack-v1';
// Allow headroom for the selected settings names and draft groups in the 10 MiB JSON API.
export const MAX_PACK_BYTES = 8 * 1024 * 1024;

export interface PackExportRequest {
  name: string;
  description: string;
  modIds: string[];
  settingsFiles: string[];
}

export interface PortableDependency {
  packageId: string;
  name?: string;
  workshopId?: string;
}

export interface PortablePackMod extends PortableDependency {
  name: string;
  source?: ModSource;
  supportedVersions: string[];
  dependencies: PortableDependency[];
}

export interface PortableModPack {
  format: typeof PORTABLE_PACK_FORMAT;
  name: string;
  description: string;
  gameVersion: string;
  mods: PortablePackMod[];
  rules: Record<string, ModRuleEntry>;
  modSettings: Record<string, string>;
}
