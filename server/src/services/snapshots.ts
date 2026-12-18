import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { MOD_SOURCES, type ProfileContents, type SnapshotSummary, type SnapshotMod, type SnapshotPreview } from '#shared';
import { type DataStore, ensureDir, writeJsonAtomic } from '../config.js';
import type { RouteContext } from './catalog.js';
import { activeProfileSchema, contentsSchema, getActiveProfileId, preview, profileName } from './profiles.js';
import { isWithinRoot } from './paths.js';

type Catalog = ReturnType<RouteContext['getState']>;
const schema = z.object({
  profileId: activeProfileSchema.default('default'),
  id: z.string().uuid(), name: profileName, createdAt: z.string().datetime(),
  recovery: z.boolean(), contents: contentsSchema, bytes: z.number().nonnegative(),
  mods: z.array(z.object({
    id: z.string(), name: z.string(), source: z.enum(MOD_SOURCES).optional(),
    workshopId: z.string().optional(), mtimeMs: z.number().optional(), sizeBytes: z.number().optional(),
    supportedVersions: z.array(z.string()).optional(), archive: z.string().regex(/^\d+$/).optional(),
  })),
});
type Snapshot = z.infer<typeof schema>;

const root = (store: DataStore) => path.join(store.dataDir, 'snapshots');
export const snapshotPath = (store: DataStore, id: string) => path.join(root(store), schema.shape.id.parse(id));

export function readSnapshot(store: DataStore, id: string): Snapshot {
  const file = path.join(snapshotPath(store, id), 'snapshot.json');
  const snapshot = schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (snapshot.id !== id) throw new Error('Snapshot identity mismatch.');
  return snapshot;
}

function summary(snapshot: Snapshot): SnapshotSummary {
  const { id, name, createdAt, recovery, bytes, mods, contents } = snapshot;
  return { id, name, createdAt, recovery, bytes, version: contents.config.version,
    modCount: mods.length, copied: mods.filter(mod => mod.archive).length };
}

export function listSnapshots(store: DataStore) {
  if (!fs.existsSync(root(store))) return [];
  return fs.readdirSync(root(store)).filter(id => schema.shape.id.safeParse(id).success)
    .map(id => summary(readSnapshot(store, id)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function makeSnapshot(store: DataStore, name: string, contents: ProfileContents, state: Catalog, recovery: boolean): Snapshot {
  const mods: SnapshotMod[] = contents.config.activeMods.map(id => {
    const mod = state.catalogById[id.toLowerCase()];
    return !mod ? { id, name: id } : {
      id, name: mod.name, source: mod.source, workshopId: mod.workshopId,
      mtimeMs: mod.mtimeMs, sizeBytes: mod.sizeBytes, supportedVersions: mod.supportedVersions,
    };
  });
  return { id: randomUUID(), profileId: getActiveProfileId(store), createdAt: new Date().toISOString(),
    name, recovery, contents, mods, bytes: 0 };
}

// Publish only a complete directory. A failed copy cannot appear in the restore list.
function publish(store: DataStore, stage: string, snapshot: Snapshot) {
  writeJsonAtomic(path.join(stage, 'snapshot.json'), schema.parse(snapshot));
  fs.renameSync(stage, snapshotPath(store, snapshot.id));
  return summary(snapshot);
}

function begin(store: DataStore) {
  ensureDir(root(store));
  return fs.mkdtempSync(path.join(root(store), '.pending-'));
}

export function saveRecovery(store: DataStore, contents: ProfileContents, state: Catalog) {
  const snapshot = makeSnapshot(store, 'Before restore or profile switch', contents, state, true);
  const stage = begin(store);
  try {
    return publish(store, stage, snapshot);
  } catch (error) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw error;
  }
}

export async function createSnapshot(store: DataStore, name: string, contents: ProfileContents,
  state: Catalog, copyFiles: boolean) {
  const snapshot = makeSnapshot(store, name, contents, state, false);
  const stage = begin(store);
  try {
    if (copyFiles) {
      for (const [index, item] of snapshot.mods.entries()) {
        if (!item.source || item.source === 'official') continue;
        const mod = state.catalogById[item.id.toLowerCase()];
        if (isWithinRoot(fs.realpathSync(stage), fs.realpathSync(mod.path))) {
          throw new Error('Snapshots must be stored outside the mod being copied.');
        }
        item.archive = String(index + 1);
        await fs.promises.cp(mod.path, path.join(stage, 'mods', item.archive), {
          recursive: true, force: false, errorOnExist: true, preserveTimestamps: true,
          async filter(file) {
            const stat = await fs.promises.lstat(file);
            if (stat.isFile()) snapshot.bytes += stat.size;
            else if (!stat.isDirectory()) throw new Error('Cannot archive links or special files in ' + mod.name);
            return true;
          },
        });
      }
    }
    return publish(store, stage, snapshot);
  } catch (error) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw error;
  }
}

export function previewSnapshot(store: DataStore, before: ProfileContents, snapshot: Snapshot,
  state: Catalog): SnapshotPreview {
  const plan = preview(store, before, snapshot.contents);
  const mods = snapshot.mods.map((record): SnapshotPreview['mods'][number] => {
    const item = { ...record };
    if (item.archive && !fs.lstatSync(path.join(snapshotPath(store, snapshot.id), 'mods', item.archive),
      { throwIfNoEntry: false })?.isDirectory()) delete item.archive;
    const current = state.catalogById[item.id.toLowerCase()];
    if (!current) return { ...item, status: 'missing' };
    if (!item.source || !item.mtimeMs) return { ...item, status: 'unknown' };
    const changed = current.source !== item.source || current.workshopId !== item.workshopId
      || current.sizeBytes !== item.sizeBytes || current.mtimeMs !== item.mtimeMs
      || current.supportedVersions.join() !== item.supportedVersions?.join();
    return { ...item, status: changed ? 'changed' : 'match' };
  });
  const token = createHash('sha256').update(JSON.stringify([plan.token, snapshot.id, snapshot.profileId, mods])).digest('hex');
  return { ...plan, token, mods };
}
