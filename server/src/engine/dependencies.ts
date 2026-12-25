import type { ModDependency, ModRecord, RimSortDbs } from '../types.js';

/** About.xml takes precedence when both sources declare the same package. */
export function resolveDependencies(
  mod: ModRecord,
  dbs: RimSortDbs,
  onDeclaration?: (id: string, source: 'aboutXml' | 'rimSortDb') => void
): Map<string, ModDependency> {
  const deps = new Map(mod.dependencies.map((dep) => [dep.packageIdLower, dep]));
  if (onDeclaration) {
    for (const id of deps.keys()) onDeclaration(id, 'aboutXml');
  }
  const steam = mod.workshopId ? dbs.steamByWorkshopId[mod.workshopId] : undefined;
  for (const dep of steam?.dependencies ?? []) {
    const linked = dbs.steamByWorkshopId[dep.workshopId];
    const id = linked?.packageIdLower;
    if (!id) continue;
    onDeclaration?.(id, 'rimSortDb');
    if (deps.has(id)) continue;
    deps.set(id, {
      packageId: linked.packageId || id,
      packageIdLower: id,
      displayName: dep.name || linked.name,
      workshopId: dep.workshopId,
    });
  }
  return deps;
}

export function expandWithDependencies(
  seedIds: string[],
  includeDependency: (id: string) => boolean,
  { catalogById, rimSortDbs }: { catalogById: Record<string, ModRecord>; rimSortDbs: RimSortDbs }
): string[] {
  // Set iteration visits newly appended IDs once, including in cyclic graphs.
  const result = new Set(seedIds.map((id) => id.toLowerCase()));
  for (const id of result) {
    const mod = catalogById[id];
    if (!mod) continue;
    for (const depId of resolveDependencies(mod, rimSortDbs).keys()) {
      if (includeDependency(depId)) result.add(depId);
    }
  }
  return [...result];
}
