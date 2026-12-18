import type { FrozenRevision } from './types.js';
import type { ModSource } from './constants.js';

export interface CopyCandidate {
  path: string;
  source: ModSource;
  workshopId?: string;
  frozenAt?: string;
}

export interface FrozenCopyCheck {
  packageId: string;
  name: string;
  available: ModSource | 'frozen' | 'ambiguous' | 'missing' | 'other';
  candidates: CopyCandidate[];
  managed?: boolean;
  paths: string[];
}

export interface LaunchCopyIssue extends FrozenCopyCheck {
  inDraft: boolean;
  inSaved: boolean;
}

export interface LaunchCheck {
  savedIds: string[];
  draftToken: string;
  savedToken: string;
  issues: LaunchCopyIssue[];
}

export function classifyCopyIssues(checks: FrozenCopyCheck[], draft: string[], saved: string[]): LaunchCopyIssue[] {
  const draftIds = new Set(draft.map(id => id.toLowerCase()));
  const savedIds = new Set(saved.map(id => id.toLowerCase()));
  const issues: LaunchCopyIssue[] = [];
  for (const check of checks) {
    if (!['ambiguous', 'missing', 'other'].includes(check.available)) continue;
    const id = check.packageId.toLowerCase();
    const inDraft = draftIds.has(id);
    const inSaved = savedIds.has(id);
    if (inDraft || inSaved) issues.push({ ...check, inDraft, inSaved });
  }
  return issues;
}

export interface CopyInventory {
  path: string;
  sizeBytes: number;
  latestFileMs: number;
  fileCount: number;
  supportedVersions: string[];
}

export interface FrozenComparison {
  revision: FrozenRevision;
  current: FrozenRevision | null;
  localPath: string;
  frozen: CopyInventory;
  workshop: CopyInventory | null;
  differences: { added: number; removed: number; changed: number } | null;
  check: FrozenCopyCheck;
  blocked?: string;
}

export type FrozenSelection = Pick<FrozenRevision, 'workshopId' | 'frozenAt'>;

export interface FrozenSwitch extends FrozenSelection {
  target: 'workshop' | 'frozen';
  expectedCurrent: string | null;
}
