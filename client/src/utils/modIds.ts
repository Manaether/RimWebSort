/** Preserve the first occurrence and its position, including in saved load orders. */
export function normalizeModIds(ids: readonly string[] = []): string[] {
  const seen = new Set<string>();
  for (const raw of ids) {
    const id = raw.trim().toLowerCase();
    if (id) seen.add(id);
  }
  return [...seen];
}

export function createCollectionId(
  existing: readonly { id: string }[],
  name: string,
  fallback: 'group' | 'pack'
): string {
  const base = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || fallback;
  const ids = new Set(existing.map(item => item.id));
  if (!ids.has(base)) return base;
  let suffix = 2;
  while (ids.has(`${base}-${suffix}`)) suffix++;
  return `${base}-${suffix}`;
}
