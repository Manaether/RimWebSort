import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { DllScan } from '#shared';
import { readJsonSafe, writeJsonAtomic } from '../config.js';
import { localPath, sha256, writeRoot } from './filesystem.js';

type Cache = Record<string, { key: string; hash: string }>;
type Roots = { localModsPath: string; workshopPath: string };

export async function scanDlls(dataDir: string, settings: Roots, full: boolean): Promise<DllScan> {
  const cachePath = localPath(path.join(dataDir, 'dll-cache.json'));
  const baselinePath = localPath(path.join(dataDir, 'dll-baseline.json'));
  const cache = readJsonSafe<Cache>(cachePath, {});
  const previous = readJsonSafe<Record<string, string> | null>(baselinePath, null);
  const next: Cache = {};
  const hashes: Record<string, string> = {};
  let files = 0;
  let dlls = 0;
  async function visit(dir: string, prefix: string, depth: number) {
    if (depth > 40) throw new Error('Mod directory is too deeply nested.');
    const entries = await fs.promises.opendir(localPath(dir));
    for await (const entry of entries) {
      if (++files > 2000000) throw new Error('Too many files for one scan.');
      const file = path.join(dir, entry.name);
      const name = prefix + '/' + entry.name;
      if (entry.isSymbolicLink()) throw new Error('Scan incomplete. Linked directories or files are unsupported.');
      if (entry.isDirectory()) await visit(file, name, depth + 1);
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.dll')) continue;
      if (++dlls > 25000) throw new Error('Too many assemblies for one scan.');
      const stamp = async () => {
        const s = await fs.promises.lstat(localPath(file));
        if (!s.isFile() || s.size > 256 * 1024 ** 2) throw new Error('Unsupported or oversized DLL.');
        return sha256(JSON.stringify([file, s.ino, s.mtimeMs, s.ctimeMs, s.size]));
      };
      const key = await stamp();
      let hash = cache[name]?.hash;
      if (full || key !== cache[name]?.key || !hash) {
        const digest = createHash('sha256');
        for await (const chunk of fs.createReadStream(file)) digest.update(chunk);
        if (await stamp() !== key) throw new Error('DLL changed during scan. Scan again.');
        hash = digest.digest('hex');
      }
      next[name] = { key, hash };
      hashes[name] = hash;
    }
  }
  if (!settings.localModsPath && !settings.workshopPath) throw new Error('Set a mod directory first.');
  if (settings.localModsPath) await visit(writeRoot(settings.localModsPath), 'Local', 0);
  if (settings.workshopPath) await visit(writeRoot(settings.workshopPath), 'Workshop', 0);
  const changes: DllScan['changes'] = [];
  for (const name of new Set([...Object.keys(previous ?? {}), ...Object.keys(hashes)])) {
    if (previous?.[name] !== hashes[name])
      changes.push({ name, status: !hashes[name] ? 'removed' : previous?.[name] ? 'changed' : 'new' });
  }
  writeJsonAtomic(cachePath, next);
  return { changes, hashes, baseline: !!previous, digest: sha256(JSON.stringify(Object.entries(hashes).sort())) };
}

export function acceptScan(dataDir: string, scan: DllScan, expected: string) {
  if (scan.digest !== expected) throw new Error('Library changed. Review the latest scan.');
  writeJsonAtomic(localPath(path.join(dataDir, 'dll-baseline.json')), scan.hashes);
}
