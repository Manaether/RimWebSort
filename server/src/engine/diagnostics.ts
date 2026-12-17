import type {
  DiagnosticIssue,
  DiagnosticsResult,
  ModRecord,
  ModRuleEntry,
  ReplacementHint,
  ResolvedInactiveDep,
  ResolvedMissingDep,
  RimSortDbs,
  UserRulesFile,
  VersionCompatibilityStatus,
} from '../types.js';

const OFFICIAL_ORDER = [
  'ludeon.rimworld',
  'ludeon.rimworld.royalty',
  'ludeon.rimworld.ideology',
  'ludeon.rimworld.biotech',
  'ludeon.rimworld.anomaly',
  'ludeon.rimworld.odyssey',
];

const PRE_CORE_HINTS = new Set([
  'zetrith.prepatcher',
  'concordlib.concord',
  'brrainz.harmony',
  'ilyvion.loadingprogress',
  'me.samboycoding.betterloading',
  'fish.prepatcher',
]);

function makeSteamWebUrl(workshopId: string): string {
  return `https://steamcommunity.com/sharedfiles/filedetails/?id=${workshopId}`;
}

function makeSteamClientUrl(workshopId: string): string {
  return `steam://url/CommunityFilePage/${workshopId}`;
}

function makeSearchUrl(query: string): string {
  return `https://steamcommunity.com/workshop/browse/?appid=294100&searchtext=${encodeURIComponent(query)}`;
}

function versionMatchesMajorMinor(supportedVersions: string[], majorMinor: string): boolean {
  return supportedVersions.some((v) => {
    const clean = v.trim().replace(/^v/i, '');
    return clean === majorMinor || clean.startsWith(`${majorMinor}.`);
  });
}

function getMergedRule(
  idLower: string,
  dbs: RimSortDbs,
  userRules: UserRulesFile
): ModRuleEntry {
  const comm = dbs.communityRules[idLower];
  const rsUser = dbs.rimSortUserRules[idLower];
  const localUser = userRules.rules[idLower];
  return {
    loadAfter: [
      ...(comm?.loadAfter || []),
      ...(rsUser?.loadAfter || []),
      ...(localUser?.loadAfter || []),
    ],
    loadBefore: [
      ...(comm?.loadBefore || []),
      ...(rsUser?.loadBefore || []),
      ...(localUser?.loadBefore || []),
    ],
    incompatibleWith: [
      ...(comm?.incompatibleWith || []),
      ...(rsUser?.incompatibleWith || []),
      ...(localUser?.incompatibleWith || []),
    ],
    loadTop: Boolean(comm?.loadTop || rsUser?.loadTop || localUser?.loadTop),
    loadBottom: Boolean(comm?.loadBottom || rsUser?.loadBottom || localUser?.loadBottom),
  };
}

export function runDiagnostics(params: {
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  gameMajorMinor: string;
  rimSortDbs: RimSortDbs;
  userRules: UserRulesFile;
}): DiagnosticsResult {
  const { catalogById, gameMajorMinor, rimSortDbs, userRules } = params;
  const activeLower = params.activeIds.map((id) => id.toLowerCase());
  const activeIndex = new Map<string, number>();
  activeLower.forEach((id, idx) => {
    if (!activeIndex.has(id)) activeIndex.set(id, idx);
  });

  const issues: DiagnosticIssue[] = [];
  const issuesByMod: Record<string, DiagnosticIssue[]> = {};
  const versionStatusByMod: Record<string, VersionCompatibilityStatus> = {};
  const replacementsByMod: Record<string, ReplacementHint> = {};
  const dependentsByMod: Record<string, string[]> = {};

  const pushIssue = (issue: DiagnosticIssue) => {
    issues.push(issue);
    if (!issuesByMod[issue.modId]) issuesByMod[issue.modId] = [];
    issuesByMod[issue.modId].push(issue);
  };

  const ignoredReplacementSet = new Set([
    ...userRules.ignoredMods.map((id) => id.toLowerCase()),
    ...(userRules.ignoredReplacements || []).map((id) => id.toLowerCase()),
  ]);

  for (const [idLower, mod] of Object.entries(catalogById)) {
    if (mod.source === 'official') {
      versionStatusByMod[idLower] = 'compatible';
    } else if (mod.supportedVersions.length === 0) {
      versionStatusByMod[idLower] = rimSortDbs.noVersionWarning.has(idLower)
        ? 'nvw_ok'
        : 'missing_version';
    } else if (versionMatchesMajorMinor(mod.supportedVersions, gameMajorMinor)) {
      versionStatusByMod[idLower] = 'compatible';
    } else if (rimSortDbs.noVersionWarning.has(idLower)) {
      versionStatusByMod[idLower] = 'nvw_ok';
    } else {
      versionStatusByMod[idLower] = 'outdated';
    }

    const isDismissed =
      ignoredReplacementSet.has(idLower) ||
      (mod.workshopId ? ignoredReplacementSet.has(mod.workshopId) : false);
    if (!isDismissed && mod.source !== 'official') {
      // Match strictly by workshopId when available so unrelated player forks sharing a packageId never match
      const rep = mod.workshopId
        ? rimSortDbs.replacementsByWorkshopId[mod.workshopId]
        : rimSortDbs.replacementsByPackageId[idLower];
      const installedSupportsCurrent = versionMatchesMajorMinor(
        mod.supportedVersions,
        gameMajorMinor
      );
      const replacementSupportsCurrent =
        rep &&
        (rep.newVersions.length === 0 ||
          versionMatchesMajorMinor(rep.newVersions, gameMajorMinor));

      if (
        rep &&
        rep.newWorkshopId !== mod.workshopId &&
        (!installedSupportsCurrent || replacementSupportsCurrent)
      ) {
        replacementsByMod[idLower] = rep;
      }
    }
  }

  const missingDepMap = new Map<string, ResolvedMissingDep>();
  const inactiveDepMap = new Map<string, ResolvedInactiveDep>();
  const seenPairs = new Set<string>();

  const coreIdx = activeIndex.get('ludeon.rimworld');

  for (let idx = 0; idx < activeLower.length; idx++) {
    const modId = activeLower[idx];
    const mod = catalogById[modId];
    const modName = mod?.name || modId;

    if (!mod) {
      const steamEntry = rimSortDbs.steamByPackageId[modId];
      const wsId = steamEntry?.workshopId;
      pushIssue({
        id: `unknown:${modId}`,
        severity: 'error',
        category: 'unknown_active',
        modId,
        modName: steamEntry?.name || modId,
        message: `Active mod "${modId}" is not installed on disk.`,
        workshopId: wsId,
        steamWebUrl: wsId ? makeSteamWebUrl(wsId) : undefined,
        steamClientUrl: wsId ? makeSteamClientUrl(wsId) : undefined,
        searchUrl: makeSearchUrl(steamEntry?.name || modId),
      });
      continue;
    }

    const verStatus = versionStatusByMod[modId];
    if (verStatus === 'outdated') {
      pushIssue({
        id: `ver:${modId}`,
        severity: 'warning',
        category: 'outdated_version',
        modId,
        modName,
        message: `Mod supports ${mod.supportedVersions.join(', ')} — does not list RimWorld ${gameMajorMinor}.`,
      });
    } else if (verStatus === 'missing_version') {
      pushIssue({
        id: `ver-missing:${modId}`,
        severity: 'info',
        category: 'missing_version',
        modId,
        modName,
        message: `No <supportedVersions> declared in About.xml.`,
      });
    }

    if (
      mod.source !== 'official' &&
      mod.versionFolders.length > 0 &&
      !mod.versionFolders.includes(gameMajorMinor) &&
      !mod.versionFolders.includes('common') &&
      !mod.versionFolders.includes('Common')
    ) {
      pushIssue({
        id: `folder-ver:${modId}`,
        severity: 'info',
        category: 'folder_version_mismatch',
        modId,
        modName,
        message: `Mod has version folders [${mod.versionFolders.join(', ')}] but no "${gameMajorMinor}" subfolder for your RimWorld ${gameMajorMinor} install.`,
      });
    }

    if (mod.duplicatePaths && mod.duplicatePaths.length > 1) {
      pushIssue({
        id: `dup:${modId}`,
        severity: 'warning',
        category: 'duplicate',
        modId,
        modName,
        message: `Duplicate copies found (${mod.duplicatePaths.length} locations). Using: ${mod.path}`,
      });
    }

    const rep = replacementsByMod[modId];
    if (rep) {
      pushIssue({
        id: `rep:${modId}`,
        severity: 'info',
        category: 'replacement',
        modId,
        modName,
        message: `Superseded by "${rep.newName}" by ${rep.newAuthor || 'community'} (${rep.newVersions.join(', ') || 'updated'}).`,
        workshopId: rep.newWorkshopId,
        steamWebUrl: rep.steamWebUrl,
        steamClientUrl: rep.steamClientUrl,
      });
    }

    const depTargets = new Map<
      string,
      { packageId: string; displayName?: string; workshopId?: string }
    >();
    for (const d of mod.dependencies) {
      depTargets.set(d.packageIdLower, {
        packageId: d.packageId,
        displayName: d.displayName,
        workshopId: d.workshopId,
      });
    }

    if (mod.workshopId && rimSortDbs.steamByWorkshopId[mod.workshopId]) {
      for (const sDep of rimSortDbs.steamByWorkshopId[mod.workshopId].dependencies) {
        const linked = rimSortDbs.steamByWorkshopId[sDep.workshopId];
        if (linked?.packageIdLower && !depTargets.has(linked.packageIdLower)) {
          depTargets.set(linked.packageIdLower, {
            packageId: linked.packageId || linked.packageIdLower,
            displayName: sDep.name || linked.name,
            workshopId: sDep.workshopId,
          });
        }
      }
    }

    for (const [depLower, depInfo] of depTargets.entries()) {
      const installedDep = catalogById[depLower];
      if (!dependentsByMod[depLower]) dependentsByMod[depLower] = [];
      if (!dependentsByMod[depLower].includes(modId)) {
        dependentsByMod[depLower].push(modId);
      }

      if (activeIndex.has(depLower)) {
        const depIdx = activeIndex.get(depLower)!;
        const merged = getMergedRule(modId, rimSortDbs, userRules);
        const loadsBeforeDepExplicit =
          mod.loadBefore.includes(depLower) ||
          mod.forceLoadBefore.includes(depLower) ||
          (merged.loadBefore || []).includes(depLower);
        if (depIdx > idx && !loadsBeforeDepExplicit && !PRE_CORE_HINTS.has(modId)) {
          pushIssue({
            id: `dep-order:${modId}:${depLower}`,
            severity: 'warning',
            category: 'load_order',
            modId,
            modName,
            targetModId: depLower,
            targetModName: installedDep?.name || depInfo.displayName || depLower,
            message: `Loaded before its dependency "${installedDep?.name || depLower}".`,
          });
        }
        continue;
      }

      if (installedDep) {
        const existing = inactiveDepMap.get(depLower) || {
          packageId: installedDep.packageId,
          packageIdLower: depLower,
          name: installedDep.name,
          requiredBy: [],
        };
        if (!existing.requiredBy.includes(modId)) existing.requiredBy.push(modId);
        inactiveDepMap.set(depLower, existing);

        pushIssue({
          id: `dep-inactive:${modId}:${depLower}`,
          severity: 'error',
          category: 'inactive_dependency',
          modId,
          modName,
          targetModId: depLower,
          targetModName: installedDep.name,
          message: `Requires "${installedDep.name}" (${installedDep.packageId}), which is installed but inactive.`,
        });
      } else {
        const steamEntry =
          rimSortDbs.steamByPackageId[depLower] ||
          (depInfo.workshopId ? rimSortDbs.steamByWorkshopId[depInfo.workshopId] : undefined);
        const wsId = depInfo.workshopId || steamEntry?.workshopId;
        const displayName = depInfo.displayName || steamEntry?.name || depInfo.packageId;
        const searchUrl = makeSearchUrl(displayName || depInfo.packageId);

        const existing = missingDepMap.get(depLower) || {
          packageId: depInfo.packageId,
          packageIdLower: depLower,
          displayName,
          requiredBy: [],
          workshopId: wsId,
          steamWebUrl: wsId ? makeSteamWebUrl(wsId) : undefined,
          steamClientUrl: wsId ? makeSteamClientUrl(wsId) : undefined,
          searchUrl,
        };
        if (!existing.requiredBy.includes(modId)) existing.requiredBy.push(modId);
        missingDepMap.set(depLower, existing);

        pushIssue({
          id: `dep-missing:${modId}:${depLower}`,
          severity: 'error',
          category: 'missing_dependency',
          modId,
          modName,
          targetModId: depLower,
          targetModName: displayName,
          message: `Missing required mod "${displayName}" (${depInfo.packageId}).`,
          workshopId: wsId,
          steamWebUrl: wsId ? makeSteamWebUrl(wsId) : undefined,
          steamClientUrl: wsId ? makeSteamClientUrl(wsId) : undefined,
          searchUrl,
        });
      }
    }

    const mergedRules = getMergedRule(modId, rimSortDbs, userRules);
    const incompatSet = new Set([
      ...mod.incompatibleWith,
      ...(mergedRules.incompatibleWith || []),
    ]);
    for (const targetId of incompatSet) {
      if (!activeIndex.has(targetId) || targetId === modId) continue;
      const pairKey = [modId, targetId].sort().join('::');
      if (seenPairs.has(`inc:${pairKey}`)) continue;
      seenPairs.add(`inc:${pairKey}`);
      const targetMod = catalogById[targetId];
      pushIssue({
        id: `incompat:${pairKey}`,
        severity: 'error',
        category: 'incompatibility',
        modId,
        modName,
        targetModId: targetId,
        targetModName: targetMod?.name || targetId,
        message: `Incompatible with active mod "${targetMod?.name || targetId}".`,
      });
    }

    const mustLoadAfter = new Set([
      ...mod.loadAfter,
      ...mod.forceLoadAfter,
      ...(mergedRules.loadAfter || []),
    ]);
    for (const targetId of mustLoadAfter) {
      const targetIdx = activeIndex.get(targetId);
      if (targetIdx === undefined || targetId === modId) continue;
      if (idx < targetIdx) {
        const targetMod = catalogById[targetId];
        pushIssue({
          id: `order-after:${modId}:${targetId}`,
          severity: 'warning',
          category: 'load_order',
          modId,
          modName,
          targetModId: targetId,
          targetModName: targetMod?.name || targetId,
          message: `Should load AFTER "${targetMod?.name || targetId}".`,
        });
      }
    }

    const mustLoadBefore = new Set([
      ...mod.loadBefore,
      ...mod.forceLoadBefore,
      ...(mergedRules.loadBefore || []),
    ]);
    for (const targetId of mustLoadBefore) {
      const targetIdx = activeIndex.get(targetId);
      if (targetIdx === undefined || targetId === modId) continue;
      if (idx > targetIdx) {
        const targetMod = catalogById[targetId];
        pushIssue({
          id: `order-before:${modId}:${targetId}`,
          severity: 'warning',
          category: 'load_order',
          modId,
          modName,
          targetModId: targetId,
          targetModName: targetMod?.name || targetId,
          message: `Should load BEFORE "${targetMod?.name || targetId}".`,
        });
      }
    }

    if (mod.source === 'official' && modId !== 'ludeon.rimworld') {
      if (coreIdx !== undefined && idx < coreIdx) {
        pushIssue({
          id: `dlc-before-core:${modId}`,
          severity: 'error',
          category: 'load_order',
          modId,
          modName,
          targetModId: 'ludeon.rimworld',
          targetModName: 'Core',
          message: `Official expansion "${modName}" must load AFTER Core.`,
        });
      }
    }

    const hasLoadAfterOfficial = OFFICIAL_ORDER.some((offId) => mustLoadAfter.has(offId));
    if (mergedRules.loadTop && !hasLoadAfterOfficial && coreIdx !== undefined && idx > coreIdx) {
      pushIssue({
        id: `load-top:${modId}`,
        severity: 'warning',
        category: 'load_order',
        modId,
        modName,
        message: `Marked loadTop — should load before Core.`,
      });
    }
  }

  if (!activeIndex.has('ludeon.rimworld') && catalogById['ludeon.rimworld']) {
    pushIssue({
      id: 'missing-core',
      severity: 'error',
      category: 'missing_dependency',
      modId: 'ludeon.rimworld',
      modName: 'Core',
      message: 'RimWorld Core (ludeon.rimworld) is not active.',
    });
  }

  const presentOfficial = OFFICIAL_ORDER.filter((id) => activeIndex.has(id));
  for (let i = 1; i < presentOfficial.length; i++) {
    const prev = presentOfficial[i - 1];
    const curr = presentOfficial[i];
    if (activeIndex.get(curr)! < activeIndex.get(prev)!) {
      pushIssue({
        id: `official-order:${curr}`,
        severity: 'warning',
        category: 'load_order',
        modId: curr,
        modName: catalogById[curr]?.name || curr,
        targetModId: prev,
        targetModName: catalogById[prev]?.name || prev,
        message: `Official package "${catalogById[curr]?.name || curr}" should load after "${catalogById[prev]?.name || prev}".`,
      });
    }
  }

  const transitiveSet = new Set<string>();
  const queue = [...inactiveDepMap.keys()];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (transitiveSet.has(current) || activeIndex.has(current)) continue;
    const mod = catalogById[current];
    if (!mod) continue;
    transitiveSet.add(current);
    for (const dep of mod.dependencies) {
      if (!activeIndex.has(dep.packageIdLower) && catalogById[dep.packageIdLower]) {
        queue.push(dep.packageIdLower);
      }
    }
  }

  const counts = {
    errors: issues.filter((i) => i.severity === 'error').length,
    warnings: issues.filter((i) => i.severity === 'warning').length,
    info: issues.filter((i) => i.severity === 'info').length,
    missingDeps: missingDepMap.size,
    inactiveDeps: inactiveDepMap.size,
    outdated: issues.filter((i) => i.category === 'outdated_version').length,
    incompatibilities: issues.filter((i) => i.category === 'incompatibility').length,
    loadOrder: issues.filter((i) => i.category === 'load_order').length,
    duplicates: issues.filter((i) => i.category === 'duplicate').length,
    replacements: issues.filter((i) => i.category === 'replacement').length,
  };

  return {
    issues,
    counts,
    issuesByMod,
    versionStatusByMod,
    missingDeps: [...missingDepMap.values()],
    inactiveDeps: [...inactiveDepMap.values()],
    transitiveInactiveDeps: [...transitiveSet],
    dependentsByMod,
    replacementsByMod,
  };
}
