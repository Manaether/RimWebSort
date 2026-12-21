import fs from 'node:fs';
import path from 'node:path';
import type {
  WorkshopSyncCategory,
  WorkshopSyncEntry,
  WorkshopSyncSummary,
} from '#shared';

export interface WorkshopSyncScanInput {
  subscribedIds: string[];
  workshopPath: string;
  names?: Map<string, string>; // workshopId -> catalog name, best effort
}

export interface WorkshopSyncScanResult {
  entries: WorkshopSyncEntry[];
  summary: WorkshopSyncSummary;
}

const EMPTY_SUMMARY = (): WorkshopSyncSummary => ({
  inSync: 0,
  pendingDownload: 0,
  unsubscribedLeftover: 0,
  missingFiles: 0,
});

const compareIds = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true });

const byId = (a: WorkshopSyncEntry, b: WorkshopSyncEntry) => compareIds(a.workshopId, b.workshopId);

/** Numeric Workshop folders directly under the Workshop root. Unreadable root → []. */
export function listWorkshopFolders(workshopPath: string): string[] {
  if (!workshopPath) return [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(workshopPath, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory() && /^\d+$/.test(entry.name))
    .map((entry) => entry.name);
}

function folderHasContent(folderPath: string): boolean {
  try {
    return fs.readdirSync(folderPath).length > 0;
  } catch {
    // Cannot inspect: assume content exists rather than raising a false alarm.
    return true;
  }
}

/**
 * Compare Steam subscriptions against Workshop folders on disk.
 * - subscribed + folder with content      → inSync (counted, not listed)
 * - subscribed + empty folder             → missingFiles
 * - subscribed + no folder                → pendingDownload
 * - folder + not subscribed               → unsubscribedLeftover
 */
export function scanWorkshopSync(input: WorkshopSyncScanInput): WorkshopSyncScanResult {
  const summary = EMPTY_SUMMARY();
  const subscribed = new Set(input.subscribedIds.filter((id) => /^\d+$/.test(id)));
  const folders = new Set(listWorkshopFolders(input.workshopPath));
  const entries: WorkshopSyncEntry[] = [];
  const nameFor = (workshopId: string): string | undefined => input.names?.get(workshopId);

  for (const workshopId of [...subscribed].sort(compareIds)) {
    if (!folders.has(workshopId)) {
      summary.pendingDownload += 1;
      entries.push({
        workshopId,
        category: 'pendingDownload',
        subscribed: true,
        installed: false,
        ...(nameFor(workshopId) !== undefined && { name: nameFor(workshopId) }),
      });
      continue;
    }
    if (!folderHasContent(path.join(input.workshopPath, workshopId))) {
      summary.missingFiles += 1;
      entries.push({
        workshopId,
        category: 'missingFiles',
        subscribed: true,
        installed: true,
        ...(nameFor(workshopId) !== undefined && { name: nameFor(workshopId) }),
      });
      continue;
    }
    summary.inSync += 1;
  }

  for (const workshopId of [...folders].sort(compareIds)) {
    if (subscribed.has(workshopId)) continue;
    summary.unsubscribedLeftover += 1;
    entries.push({
      workshopId,
      category: 'unsubscribedLeftover',
      subscribed: false,
      installed: true,
      ...(nameFor(workshopId) !== undefined && { name: nameFor(workshopId) }),
    });
  }

  entries.sort(byId);
  return { entries, summary };
}

export type { WorkshopSyncCategory };
