import { isMultiplayerFix, type ModRecord, type MpCompatFixEntry, type MpCompatInstallTarget } from '#shared';
import { isInstalledStatus } from './mpCompatFixes';

export function rowId(row: MpCompatFixEntry) {
  return JSON.stringify([row.sourceRepo, row.sourceBranch, row.folderName, row.packageIdLower]);
}

export function toTarget(row: MpCompatFixEntry): MpCompatInstallTarget {
  return { folderName: row.folderName, repo: row.sourceRepo, branch: row.sourceBranch };
}

// A matching package in the Workshop or a different folder is not the local
// destination that a GitHub install would replace.
export function localModRows(
  entries: MpCompatFixEntry[], mods: ModRecord[], active: Set<string>, isLocal: boolean,
  multiplayerPackageIds?: string[],
): MpCompatFixEntry[] {
  const local = new Map(mods.filter(m => m.source === 'local').map(m => [m.folderName, m]));
  const rows = entries.map((entry): MpCompatFixEntry => {
    const mod = local.get(entry.folderName);
    const matches = mod?.packageIdLower === entry.packageIdLower;
    if (matches) local.delete(entry.folderName);
    return {
      ...entry,
      installStatus: !matches ? 'not_installed'
        : entry.installStatus === 'not_installed' ? 'installed_untracked' : entry.installStatus,
      installedActive: matches && active.has(entry.packageIdLower),
    };
  });
  if (isLocal) {
    for (const mod of local.values()) {
      rows.push({
        folderName: mod.folderName, packageId: mod.packageId, packageIdLower: mod.packageIdLower,
        name: mod.name, description: mod.description, supportedVersions: mod.supportedVersions,
        loadAfter: mod.loadAfter, installStatus: 'installed_untracked', installedActive: active.has(mod.packageIdLower),
        sourceId: '', sourceRepo: '', sourceBranch: '', repoTreeSha: '', repoFileCount: 0,
        targetModName: '', targetPackageIds: [], targetActive: false, targetInstalled: false,
        status: '', covers: '', missing: '',
      });
    }
    const multiplayerIds = new Set(multiplayerPackageIds);
    return rows.filter(row => !isMultiplayerFix(row, multiplayerIds));
  }
  return rows;
}

export function selectedActions(rows: MpCompatFixEntry[], selected: Set<string>) {
  const visible = rows.filter(row => selected.has(rowId(row)));
  const installed = visible.filter(row => isInstalledStatus(row.installStatus));
  return {
    visible,
    installed,
    resync: installed.filter(row => row.sourceRepo),
    install: visible.filter(row => row.sourceRepo && !isInstalledStatus(row.installStatus)),
  };
}
