export function activeDependents(
  requested: Set<string>,
  active: Set<string>,
  dependentsByMod: Record<string, string[]> = {}
): string[] {
  const result = new Set<string>();
  for (const id of requested) {
    for (const dependent of dependentsByMod[id] || []) {
      if (active.has(dependent) && !requested.has(dependent)) result.add(dependent);
    }
  }
  return [...result];
}
