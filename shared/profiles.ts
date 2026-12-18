import type { SortOption } from './constants.js';
import type { ModGroup, ModsConfigData, ModUserMeta, UserRulesFile } from './types.js';

export interface ProfileContents {
  config: ModsConfigData;
  tieBreaker: SortOption;
  rules: UserRulesFile;
  metadata: Record<string, ModUserMeta>;
  groups: ModGroup[];
  modSettings: Record<string, string>;
}

export interface PortableProfile extends ProfileContents {
  format: 'rimwebsort-profile-v1';
  name: string;
}

export interface ProfileSummary {
  id: string;
  name: string;
  updatedAt: string;
  modCount: number;
  settingsCount: number;
  current: boolean;
  recovery: boolean;
}

export interface ProfilePreview {
  token: string;
  activeMods: string[];
  gameVersion: string;
  rulesCount: number;
  metadataCount: number;
  groupCount: number;
  tieBreaker: SortOption;
  writeFiles: string[];
  removeFiles: string[];
}
