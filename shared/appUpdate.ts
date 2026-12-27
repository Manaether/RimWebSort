export const APP_UPDATE_REPO = 'Manaether/RimWebSort';
export const APP_UPDATE_BRANCH = 'main';

export type AppUpdateState =
  | 'unavailable'
  | 'up_to_date'
  | 'update_available'
  | 'blocked';

export interface AppUpdateCommit {
  sha: string;
  shortSha: string;
  subject: string;
  date: string;
}

export interface AppUpdateStatus {
  state: AppUpdateState;
  repo: string;
  branch: string;
  currentSha: string | null;
  currentShortSha: string | null;
  latestSha: string | null;
  latestShortSha: string | null;
  behindCount: number;
  aheadCount: number;
  commits: AppUpdateCommit[];
  checkedAt: string;
  dirty: boolean;
  canUpdate: boolean;
  updating: boolean;
  isDevServer: boolean;
  reason?: string;
  lastError?: string;
}

export interface AppUpdateApplyResponse {
  ok: boolean;
  updated: boolean;
  previousSha: string | null;
  newSha: string | null;
  restarting: boolean;
  restartSession?: string;
  commitsApplied: number;
  message: string;
}
