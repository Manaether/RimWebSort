import fs from 'node:fs/promises';
import path from 'node:path';
import type { AppSettings, FrozenRevision, ModRecord, StorageReport, StorageRow } from '#shared';
import { listFrozenRevisions } from './frozenMods.js';
import { hashFile, outputHash, readTextureManifest } from './textureFiles.js';

type FolderInfo = Pick<StorageRow, 'modKey' | 'name' | 'source' | 'frozenAt'>;
type Candidate = { file: string; row: StorageRow; size: number; expected?: string };
const HASH_BATCH_SIZE = 8;
const MAX_INDEX_CHARS = 48_000_000;
const MAX_INDEX_SIZES = 300_000;
const MAX_HASHES = 500_000;

async function storageFolders(mods: ModRecord[], settings: AppSettings, report: StorageReport, signal?: AbortSignal) {
  let frozen: FrozenRevision[] = [];
  if (settings.localModsPath) {
    try {
      frozen = listFrozenRevisions(settings);
    } catch {
      report.skipped++;
    }
  }
  const revisions = new Map(frozen.map(item => [item.path, item]));
  const folders: (FolderInfo & { path: string })[] = [];
  for (const { modKey, name, source, path: file } of mods) {
    if (source === 'official') continue;
    const root = source === 'local' ? settings.localModsPath : settings.workshopPath;
    const dir = path.resolve(file);
    if (!root || path.dirname(dir) !== path.resolve(root)) {
      report.skipped++;
      continue;
    }
    folders.push({ modKey, name, source, path: dir, frozenAt: revisions.get(dir)?.frozenAt });
    revisions.delete(dir);
  }
  // Give the original Workshop copy priority over local and archived duplicates.
  folders.sort((a, b) => a.source === b.source ? a.modKey.localeCompare(b.modKey) : a.source === 'workshop' ? -1 : 1);
  for (const item of revisions.values()) {
    const source = item.current ? 'local' : 'archive';
    const modKey = source + ':' + item.workshopId + ':' + path.basename(item.path);
    folders.push({ modKey, name: item.name, source, path: item.path, frozenAt: item.frozenAt });
  }
  const roots = new Map<string, FolderInfo>();
  for (const { path: folder, ...info } of folders) {
    signal?.throwIfAborted();
    try {
      if (!(await fs.lstat(folder)).isDirectory()) {
        report.skipped++;
        continue;
      }
      const dir = await fs.realpath(folder);
      if (!roots.has(dir)) roots.set(dir, info);
    } catch {
      report.skipped++;
    }
  }
  return roots;
}

export async function analyzeStorage(
  mods: ModRecord[], settings: AppSettings, dataDir: string, signal?: AbortSignal,
): Promise<StorageReport> {
  signal?.throwIfAborted();
  const report: StorageReport = { mods: [], skipped: 0 };
  const roots = await storageFolders(mods, settings, report, signal);
  const firstBySize = new Map<number, Candidate | null>();
  const digests = new Set<string>();
  const queue: Candidate[] = [];
  // Limit memory for the duplicate index independently of the size totals.
  let pendingChars = 0;

  async function verifyBatch() {
    const batch = queue.splice(0, HASH_BATCH_SIZE);
    const hashes = await Promise.all(batch.map(async ({ file, size }) => {
      try {
        // A candidate can have been queued long after the first directory scan.
        const stat = await fs.lstat(file);
        if (stat.isFile() && stat.size === size && await fs.realpath(file) === file) {
          return await hashFile(file, signal);
        }
      } catch {
        signal?.throwIfAborted();
      }
      report.skipped++;
    }));
    for (const [i, hash] of hashes.entries()) {
      if (!hash) continue;
      const { row, size, expected } = batch[i];
      if (hash === expected) {
        row.textures -= size;
        row.generated += size;
      }
      if (digests.has(hash)) row.duplicates += size;
      else if (digests.size < MAX_HASHES) digests.add(hash);
      else report.skipped++;
    }
  }

  function index(candidate: Candidate) {
    const { file, size, expected } = candidate;
    if (!size) return;
    const first = firstBySize.get(size);
    if (first === undefined && (firstBySize.size >= MAX_INDEX_SIZES || pendingChars + file.length > MAX_INDEX_CHARS)) {
      report.skipped++;
      if (expected) queue.push(candidate);
      return;
    }
    // Hash only size collisions and manifest candidates. Once a size collides,
    // release its first path and keep only digests for every subsequent match.
    if (first === undefined && !expected) {
      pendingChars += file.length;
      firstBySize.set(size, candidate);
      return;
    }
    if (first) {
      pendingChars -= first.file.length;
      queue.push(first);
    }
    firstBySize.set(size, null);
    queue.push(candidate);
  }

  for (const [dir, info] of roots) {
    signal?.throwIfAborted();
    const row: StorageRow = { ...info, textures: 0, assemblies: 0, other: 0, generated: 0, duplicates: 0 };
    report.mods.push(row);
    const { generated } = readTextureManifest(dir, dataDir);
    const stack = [{ folder: dir, textures: false }];
    while (stack.length) {
      signal?.throwIfAborted();
      const current = stack.pop()!;
      try {
        if (await fs.realpath(current.folder) !== current.folder) {
          report.skipped++;
          continue;
        }
        for await (const entry of await fs.opendir(current.folder, { bufferSize: 128 })) {
          signal?.throwIfAborted();
          const file = path.join(current.folder, entry.name);
          if (entry.isDirectory()) {
            if (roots.has(file)) continue; // Nested mod roots get their own row.
            stack.push({ folder: file, textures: current.textures || entry.name.toLowerCase() === 'textures' });
            continue;
          }
          const stat = entry.isFile() && await fs.lstat(file).catch(() => null);
          if (!stat || !stat.isFile()) {
            report.skipped++;
            continue;
          }
          const ext = path.extname(entry.name).toLowerCase();
          const record = ext === '.dds' && generated[path.relative(dir, file)];
          if (ext === '.dds' || (current.textures && ext === '.png')) row.textures += stat.size;
          else if (ext === '.dll') row.assemblies += stat.size;
          else row.other += stat.size;
          index({ row, file, size: stat.size, expected: record ? outputHash(record) : undefined });
          if (queue.length >= HASH_BATCH_SIZE) await verifyBatch();
        }
      } catch {
        signal?.throwIfAborted();
        report.skipped++;
      }
    }
  }
  await verifyBatch();
  signal?.throwIfAborted();
  return report;
}
