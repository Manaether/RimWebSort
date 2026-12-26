import type { MpCompatFixEntry } from '../types';

export type MpCompatFilter =
  | 'all'
  | 'for_active'
  | 'installed'
  | 'updates'
  | 'not_installed';

export interface MpCompatSummary {
  total: number;
  installed: number;
  active: number;
  forActiveMods: number;
  missingForActive: number;
  updatesAvailable: number;
  inactiveForActive: number;
}

export function isInstalledStatus(status: MpCompatFixEntry['installStatus']): boolean {
  return status !== 'not_installed';
}

export function sortMpCompatFixes(fixes: MpCompatFixEntry[]): MpCompatFixEntry[] {
  return [...fixes].sort((a, b) => {
    if (a.targetActive !== b.targetActive) return a.targetActive ? -1 : 1;
    const aUpdate = a.installStatus === 'update_available';
    const bUpdate = b.installStatus === 'update_available';
    if (aUpdate !== bUpdate) return aUpdate ? -1 : 1;
    const aInst = isInstalledStatus(a.installStatus);
    const bInst = isInstalledStatus(b.installStatus);
    if (aInst !== bInst) return aInst ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function filterMpCompatFixes(
  fixes: MpCompatFixEntry[],
  filter: MpCompatFilter,
  search: string
): MpCompatFixEntry[] {
  const q = search.trim().toLowerCase();
  return fixes.filter((fix) => {
    switch (filter) {
      case 'for_active':
        if (!fix.targetActive) return false;
        break;
      case 'installed':
        if (!isInstalledStatus(fix.installStatus)) return false;
        break;
      case 'updates':
        if (fix.installStatus !== 'update_available') return false;
        break;
      case 'not_installed':
        if (fix.installStatus !== 'not_installed') return false;
        break;
    }
    if (!q) return true;
    const hay = [
      fix.name,
      fix.folderName,
      fix.packageIdLower,
      fix.targetModName,
      fix.targetWorkshopId ?? '',
      fix.targetPackageIds.join(' '),
      fix.covers,
      fix.missing,
    ].join(' ').toLowerCase();
    return hay.includes(q);
  });
}

export function summarizeMpCompatFixes(fixes: MpCompatFixEntry[]): MpCompatSummary {
  let installed = 0;
  let active = 0;
  let forActiveMods = 0;
  let missingForActive = 0;
  let updatesAvailable = 0;
  let inactiveForActive = 0;

  for (const fix of fixes) {
    const inst = isInstalledStatus(fix.installStatus);
    if (inst) installed++;
    if (fix.installedActive) active++;
    if (fix.installStatus === 'update_available') updatesAvailable++;
    if (fix.targetActive) {
      forActiveMods++;
      if (!inst) missingForActive++;
      else if (!fix.installedActive) inactiveForActive++;
    }
  }

  return {
    total: fixes.length,
    installed,
    active,
    forActiveMods,
    missingForActive,
    updatesAvailable,
    inactiveForActive,
  };
}
