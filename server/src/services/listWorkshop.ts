import { OFFICIAL_SET, type ModListEntry, type ModListWorkshopPlan, type ModRecord } from '#shared';
import type { RouteContext } from './catalog.js';

type Catalog = ReturnType<RouteContext['getState']>;
const validId = (id?: string): id is string =>
  typeof id === 'string' && /^[1-9]\d{0,19}$/.test(id) && BigInt(id) < (1n << 64n) - 1n;

// Keep list sharing compatible with plain ModsConfig XML. Game saves and the
// actual ModsConfig.xml writer never receive these optional export comments.
export function withWorkshopHints(xml: string, ids: string[], catalog: Record<string, ModRecord>) {
  const comments: string[] = [];
  for (const id of new Set(ids)) {
    const mod = Object.hasOwn(catalog, id) ? catalog[id] : undefined;
    if (!mod || mod.source === 'official') continue;
    const hint = mod.source === 'local' ? 'local' : mod.workshopId;
    if (hint !== 'local' && !validId(hint)) continue;
    const key = encodeURIComponent(id).replaceAll('-', '%2D');
    comments.push(`  <!-- RimWebSort:workshop ${hint} ${key} -->`);
  }
  return comments.length ? xml.replace('</ModsConfigData>', comments.join('\n') + '\n</ModsConfigData>') : xml;
}

export function readWorkshopHints(xml: string, ids: string[]) {
  const members = new Set(ids);
  const hints = new Map<string, string>();
  for (const [, value, key] of xml.matchAll(/<!-- RimWebSort:workshop (local|\d{1,20}) ([^\s<>]+) -->/g)) {
    if (value !== 'local' && !validId(value)) continue;
    let id: string;
    try { id = decodeURIComponent(key).toLowerCase(); } catch { continue; }
    if (!members.has(id)) continue;
    hints.set(id, hints.has(id) && hints.get(id) !== value ? 'ambiguous' : value);
  }
  return hints.size ? Object.fromEntries(hints) : undefined;
}

export function planListWorkshop(list: ModListEntry, state: Catalog): ModListWorkshopPlan {
  const plan: ModListWorkshopPlan = { items: [], skipped: [] };
  const missing = new Set(list.activeMods.map(id => id.trim().toLowerCase())
    .filter(id => id && !Object.hasOwn(state.catalogById, id)));
  if (!missing.size) return plan;
  const matches = new Map<string, Set<string>>();
  function add(id: string | undefined, workshopId?: string) {
    if (!id || !missing.has(id) || !validId(workshopId)) return;
    if (!matches.has(id)) matches.set(id, new Set());
    matches.get(id)!.add(workshopId);
  }
  // The by-package index keeps only the first fork. Check the full index so a
  // plain list never silently selects one of several different Workshop items.
  const db = state.rimSortDbs;
  for (const row of Object.values(db.steamByWorkshopId)) add(row.packageIdLower, row.workshopId);
  const installed = new Set<string>();
  for (const mod of state.mods) {
    if (mod.source === 'workshop' && mod.workshopId) installed.add(mod.workshopId);
    for (const dep of mod.dependencies) add(dep.packageIdLower, dep.workshopId);
  }
  const seen = new Set<string>();
  for (const packageId of missing) {
    const skip = (reason: ModListWorkshopPlan['skipped'][number]['reason']) =>
      plan.skipped.push({ packageId, reason });
    const hint = list.workshopHints?.[packageId];
    if (OFFICIAL_SET.has(packageId)) { skip('official'); continue; }
    if (hint === 'local') { skip('local'); continue; }
    const options = matches.get(packageId);
    const imported = validId(hint);
    if (hint === 'ambiguous' || (!imported && options && options.size > 1)) { skip('ambiguous'); continue; }
    const workshopId = imported ? hint : options?.values().next().value;
    if (!workshopId) { skip('unresolved'); continue; }
    const row = db.steamByWorkshopId[workshopId];
    if ((row?.packageIdLower && row.packageIdLower !== packageId) || installed.has(workshopId)) {
      skip('ambiguous');
      continue;
    }
    if (seen.has(workshopId)) continue;
    seen.add(workshopId);
    plan.items.push({ packageId, workshopId, name: row?.name,
      source: imported ? 'import' : row ? 'database' : 'dependency' });
  }
  return plan;
}
