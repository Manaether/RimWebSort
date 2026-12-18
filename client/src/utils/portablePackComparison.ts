import type { ModRecord, PortableDependency, PortableModPack, PortablePackMod } from '#shared';
import { compareModLists, type ListComparisonResult } from './listComparison';
import { extractMajorMinor } from './saveCompatibility';
import { planSmartActivation } from './smartDependencies';

export interface PortablePackComparison {
  counts: ListComparisonResult['counts'];
  gameVersionMismatch: boolean;
  missingLocal: PortablePackMod[];
  missing: PortablePackMod[];
  missingDependencies: PortableDependency[];
  outsideDependencies: PortableDependency[];
  mismatches: string[];
}

function branches(versions: string[]) {
  return new Set(versions.map(v => extractMajorMinor(v.trim().replace(/^v/i, ''))).filter(Boolean));
}

function compareHints(mod: PortablePackMod, installed: ModRecord, gameVersion: string) {
  const differences: string[] = [];
  if (installed.duplicatePaths && installed.duplicatePaths.length > 1) {
    differences.push('multiple installed copies');
  }
  if (mod.source && mod.source !== installed.source) {
    differences.push(`pack source ${mod.source}, installed source ${installed.source}`);
  }
  if (mod.workshopId && mod.workshopId !== installed.workshopId) {
    differences.push(`Workshop ID ${mod.workshopId}, installed ID ${installed.workshopId || 'unknown'}`);
  }
  const exported = branches(mod.supportedVersions);
  const current = branches(installed.supportedVersions);
  const game = extractMajorMinor(gameVersion);
  if (exported.size && current.size &&
      (exported.size !== current.size || [...exported].some(v => !current.has(v)))) {
    differences.push(`pack lists RimWorld ${[...exported].join(', ')}, installed copy lists ${[...current].join(', ')}`);
  }
  if (game && current.size && !current.has(game)) {
    differences.push(`installed copy does not list RimWorld ${game}`);
  }
  return differences;
}

export function comparePortablePack(
  pack: PortableModPack,
  activeIds: string[],
  catalogById: Record<string, ModRecord>,
  gameVersion: string
): PortablePackComparison {
  const members = new Set(pack.mods.map(mod => mod.packageId.toLowerCase()));
  const catalog: Record<string, ModRecord> = Object.assign(Object.create(null), catalogById);
  const { counts, gameVersionCertainty } = compareModLists({
    base: { id: 'draft', name: 'Current draft', kind: 'draft', activeMods: activeIds, gameVersion },
    target: { id: 'pack', name: pack.name, kind: 'profile', activeMods: [...members], gameVersion: pack.gameVersion },
    catalogById: catalog,
  });
  const missingLocal: PortablePackMod[] = [];
  const missing: PortablePackMod[] = [];
  const mismatches: string[] = [];
  const dependencies = new Map<string, PortableDependency>();
  function recordDependency(dep: PortableDependency) {
    const id = dep.packageId.toLowerCase();
    if (members.has(id)) return;
    const previous = dependencies.get(id);
    dependencies.set(id, {
      packageId: id,
      name: previous?.name || dep.name,
      workshopId: previous?.workshopId || dep.workshopId,
    });
  }

  for (const mod of pack.mods) {
    const installed = catalog[mod.packageId.toLowerCase()];
    if (!installed) {
      (mod.source === 'local' ? missingLocal : missing).push(mod);
    } else {
      const differences = compareHints(mod, installed, gameVersion);
      if (differences.length) mismatches.push(`${mod.name} (${mod.packageId}) — ${differences.join(' · ')}`);
    }

    // Keep the sender's requirements even if the recipient lacks the declaring mod.
    mod.dependencies.forEach(recordDependency);
  }

  // Traverse installed dependencies as well. A dependency active in the draft
  // may still be absent from the incoming order.
  const plan = planSmartActivation({
    targetIds: [...members, ...dependencies.keys()].filter(id => catalog[id]),
    activeIds: [],
    catalogById: catalog,
  });
  plan.inactiveRequirements.forEach(recordDependency);
  for (const dep of plan.missingRequirements) {
    recordDependency({
      packageId: dep.packageIdLower, name: dep.displayName, workshopId: dep.workshopId,
    });
  }
  const missingDependencies: PortableDependency[] = [];
  const outsideDependencies: PortableDependency[] = [];
  for (const dep of dependencies.values()) {
    const installed = catalog[dep.packageId];
    if (installed) {
      outsideDependencies.push({ ...dep, name: installed.name, workshopId: installed.workshopId || dep.workshopId });
    } else missingDependencies.push(dep);
  }

  return {
    counts, gameVersionMismatch: gameVersionCertainty === 'version_changed',
    missingLocal, missing, missingDependencies, outsideDependencies, mismatches,
  };
}
