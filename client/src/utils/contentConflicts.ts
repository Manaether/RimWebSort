import type { ContentConflict, ContentConflictKind, ModRecord } from '#shared';

export const CONFLICT_LABELS: Record<ContentConflictKind, string> = {
  definition: 'XML definitions',
  assembly: 'Assemblies',
  texture: 'Textures',
  patch: 'Patch targets',
};

// A different load order, file list or severity deserves fresh review.
// IDs stay in memory for this page only.
export function conflictKey(match: ContentConflict) {
  return JSON.stringify([match.kind, match.key, match.severity, match.participants, match.likelyWinner]);
}

export type ConflictFilter = {
  kind: ContentConflictKind | 'all';
  query: string;
  focusId?: string;
  showDismissed: boolean;
};

export function filterConflicts(
  conflicts: ContentConflict[], catalog: Record<string, Pick<ModRecord, 'name'>>,
  dismissed: ReadonlySet<string>, filter: ConflictFilter,
) {
  const query = filter.query.trim().toLowerCase();
  const includes = (text: string) => text.toLowerCase().includes(query);
  const counts: Partial<Record<ContentConflictKind, number>> = {};
  const rows: { id: string; match: ContentConflict }[] = [];
  let hidden = 0;
  let total = 0;
  for (const match of conflicts) {
    if (filter.focusId && !match.participants.some(p => p.id === filter.focusId)) continue;
    if (query && !includes(match.key) && !match.participants.some(p =>
      includes(p.id) || includes(catalog[p.id]?.name ?? '') || p.files.some(includes))) continue;
    const id = conflictKey(match);
    const isDismissed = dismissed.has(id);
    if (isDismissed) hidden++;
    if (filter.showDismissed !== isDismissed) continue;
    counts[match.kind] = (counts[match.kind] ?? 0) + 1;
    total++;
    if (filter.kind === 'all' || filter.kind === match.kind) rows.push({ id, match });
  }
  rows.sort((a, b) => Number(b.match.severity === 'warning') - Number(a.match.severity === 'warning'));
  return { rows, counts, total, hidden };
}
