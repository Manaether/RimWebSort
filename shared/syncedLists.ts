import type { GithubModScope, InstallReview } from './multiplayer.js';

export const SYNC_LIST_FORMAT = 'rimwebsort-sync-v1';
export interface SyncListLocation {
  repo: string;
  branch: string;
  path: string;
  pin?: string;
}
export interface SyncListSubscription extends SyncListLocation {
  id: string;
  name?: string;
  lastCommit?: string;
}
interface ListMod { packageId: string; name: string }
export interface SyncGitMod extends ListMod {
  source: GithubModScope;
  repo: string;
  branch: string;
  folderName: string;
  commit: string;
}
export interface SyncSteamMod extends ListMod {
  source: 'workshop';
  workshopId: string;
  manifest?: string;
  version?: string;
}
export type SyncListMod = SyncGitMod | SyncSteamMod | (ListMod & { source: 'official' });
export interface SyncListManifest {
  format: typeof SYNC_LIST_FORMAT;
  name: string;
  gameVersion: string;
  mods: SyncListMod[];
}

export type SyncPhase = 'resolve' | 'review' | 'subscribe' | 'download' | 'install' | 'verify' | 'draft';
export interface SyncListReview {
  name: string;
  commit: string;
  mods: SyncListMod[];
  subscribe: string[];
  download: string[];
  sources: { source: GithubModScope; repo: string; branch: string; change: 'add' | 'enable' | 'keep' }[];
  installs: InstallReview[];
  warnings: string[];
}
export interface SyncListJob {
  id: string;
  state: 'running' | 'ready' | 'complete' | 'failed' | 'cancelled';
  phase: SyncPhase;
  done: number;
  total: number;
  detail: string;
  review?: SyncListReview;
  result?: { activeIds: string[]; modKeys: string[]; warnings: string[]; name: string; commit: string };
  error?: string;
}
