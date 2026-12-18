import type { ProfilePreview } from './profiles.js';
import type { ModSource } from './constants.js';

export interface SnapshotSummary {
  id: string;
  name: string;
  createdAt: string;
  version: string;
  modCount: number;
  recovery: boolean;
  copied: number;
  bytes: number;
}

export interface SnapshotMod {
  id: string;
  name: string;
  source?: ModSource;
  workshopId?: string;
  mtimeMs?: number;
  sizeBytes?: number;
  supportedVersions?: string[];
  archive?: string;
}

export interface SnapshotPreview extends ProfilePreview {
  mods: Array<SnapshotMod & { status: 'missing' | 'changed' | 'unknown' | 'match' }>;
}
