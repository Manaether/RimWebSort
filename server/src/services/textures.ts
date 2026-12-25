import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import {
  DEFAULT_TEXTURE_OPTIONS, sameTextureOptions, textureEncoderArgs,
  type AppSettings, type ModRecord, type TextureOptions, type TextureScan, type TextureProgress,
} from '#shared';
import { PROJECT_ROOT, writeJsonAtomic } from '../config.js';
import { digestFile, hashFile, inspectPng, outputHash, readTextureManifest } from './textureFiles.js';

const run = promisify(execFile);
export const todds = path.join(PROJECT_ROOT, 'tools', 'todds', process.platform === 'win32' ? 'todds.exe' : 'todds');
const batchSize = 128;

interface Texture {
  png: string;
  dds: string;
  sourceHash?: string;
  expectedHash?: string;
}

export async function inspectTextures(
  mod: ModRecord, settings: AppSettings, dataDir: string,
  options: TextureOptions = DEFAULT_TEXTURE_OPTIONS, signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const root = mod.source === 'local' ? settings.localModsPath : settings.workshopPath;
  const source = path.resolve(mod.path);
  if (mod.source === 'official' || !root || path.dirname(source) !== path.resolve(root)
      || !(await fs.lstat(source)).isDirectory()) {
    throw new Error('Expected an installed local or Workshop mod directory.');
  }
  const dir = await fs.realpath(source);
  const { manifest, generated } = readTextureManifest(dir, dataDir);
  const pending: Texture[] = [];
  const managed: Texture[] = [];
  const rebuild: Texture[] = [];
  const summary: TextureScan = {
    modKey: mod.modKey, pending: 0, existing: 0, managed: 0, stale: 0, missing: 0,
    protected: 0, sourceBytes: 0, encodedBytes: 0, unknown: 0,
  };

  async function visit(folder: string, textures: boolean) {
    const entries = await fs.readdir(folder, { withFileTypes: true });
    const files = new Map(entries.map(entry => [entry.name.toLowerCase(), entry]));
    for (const entry of entries) {
      signal?.throwIfAborted();
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const full = path.join(folder, entry.name);
      const name = entry.name.toLowerCase();
      if (entry.isDirectory()) {
        await visit(full, textures || name === 'textures');
      } else if (textures && entry.isFile() && name.endsWith('.png')) {
        const sibling = files.get(name.slice(0, -4) + '.dds');
        const dds = path.join(folder, sibling?.name ?? entry.name.slice(0, -4) + '.dds');
        const tracked = generated[path.relative(dir, dds)];
        const file: Texture = { png: full, dds };
        if (sibling) {
          summary.existing++;
          if (!tracked) continue;
          if (!sibling.isFile() || await hashFile(dds, signal) !== outputHash(tracked)) {
            summary.protected++;
            continue;
          }
          file.expectedHash = outputHash(tracked);
          managed.push(file);
        }
        const info = await inspectPng(full, options, signal);
        if (!info) {
          summary.unknown++;
          continue;
        }
        file.sourceHash = info.sourceHash;
        summary.sourceBytes += info.sourceBytes;
        summary.encodedBytes += info.encodedBytes;
        if (!tracked) pending.push(file);
        else if (!sibling) {
          summary.missing++;
          rebuild.push(file);
        } else if (typeof tracked === 'string' || tracked.sourceHash !== info.sourceHash
            || !sameTextureOptions(tracked.options, options)) {
          // Legacy manifests only identify the output, so freshness is unknown.
          summary.stale++;
          rebuild.push(file);
        }
      }
    }
  }
  await visit(dir, false);
  summary.pending = pending.length;
  summary.managed = managed.length;
  return { dir, pending, managed, rebuild, manifest, generated, summary, options };
}

export async function encodeTextures(folder: string, options: TextureOptions = DEFAULT_TEXTURE_OPTIONS) {
  await run(todds, [...textureEncoderArgs(options), '.'], {
    cwd: folder, windowsHide: true, timeout: 15 * 60_000,
  });
}

async function safeSource({ png }: Texture) {
  const parent = path.dirname(png);
  return await fs.realpath(parent) === parent && (await fs.lstat(png)).isFile();
}

async function stillGenerated({ dds, expectedHash }: Texture) {
  const before = await fs.lstat(dds, { bigint: true });
  if (!before.isFile() || await hashFile(dds) !== expectedHash) return false;
  const after = await fs.lstat(dds, { bigint: true });
  return before.ino === after.ino && before.ctimeNs === after.ctimeNs && before.mtimeNs === after.mtimeNs;
}

async function encodedHash(output: string) {
  const { header, digest } = await digestFile(output);
  return header && header.length >= 128 && header.toString('ascii', 0, 4) === 'DDS ' ? digest : undefined;
}

async function publish(file: Texture, output: string) {
  if (!file.expectedHash) {
    // Both new and missing outputs must still be absent, even after a Workshop update.
    await fs.copyFile(output, file.dds, constants.COPYFILE_EXCL);
    return true;
  }
  // Stage on the destination volume so a failed encode or partial write cannot
  // destroy the old DDS. Verify ownership immediately before atomic replacement.
  const temp = path.join(path.dirname(file.dds), '.' + randomUUID() + '.tmp');
  await fs.copyFile(output, temp, constants.COPYFILE_EXCL);
  try {
    if (!await stillGenerated(file)) return false;
    await fs.rename(temp, file.dds);
    return true;
  } finally {
    await fs.rm(temp, { force: true });
  }
}

async function skipIfChanged(operation: () => Promise<boolean>) {
  try {
    return await operation();
  } catch (error) {
    if (['EEXIST', 'ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return false;
    throw error;
  }
}

export async function processTextures(
  scan: Awaited<ReturnType<typeof inspectTextures>>,
  progress: TextureProgress,
  encode = encodeTextures
) {
  const { dir, pending, managed, rebuild, manifest, generated, options } = scan;
  const files = { optimize: pending, restore: managed, rebuild }[progress.action];
  const restoring = progress.action === 'restore';
  if (restoring) progress.skipped += scan.summary.protected;
  for (let start = 0; start < files.length && !progress.cancelled; start += batchSize) {
    const changedAtStart = progress.changed;
    const batch = files.slice(start, start + batchSize);
    const work = restoring ? null : await fs.mkdtemp(path.join(os.tmpdir(), 'rimwebsort-todds-'));
    try {
      const staged = new Set<number>();
      if (work) {
        for (const [i, file] of batch.entries()) {
          if (progress.cancelled) break;
          const copied = await skipIfChanged(async () => {
            if (!await safeSource(file)) return false;
            const copy = path.join(work, i + '.png');
            await fs.copyFile(file.png, copy);
            if (await hashFile(copy) === file.sourceHash) return true;
            await fs.unlink(copy);
            return false;
          });
          if (copied) staged.add(i);
          else progress.skipped++;
        }
        if (staged.size && !progress.cancelled) await encode(work, options);
      }
      for (const [i, file] of batch.entries()) {
        if (progress.cancelled) break;
        if (work && !staged.has(i)) continue;
        const key = path.relative(dir, file.dds);
        const changed = await skipIfChanged(async () => {
          if (!await safeSource(file)) return false;
          if (work) {
            const output = path.join(work, i + '.dds');
            const hash = await encodedHash(output);
            if (!hash || !file.sourceHash || await hashFile(file.png) !== file.sourceHash
                || progress.cancelled || !await publish(file, output)) return false;
            generated[key] = { outputHash: hash, sourceHash: file.sourceHash, options };
          } else {
            if (!await stillGenerated(file) || progress.cancelled) return false;
            await fs.unlink(file.dds);
            delete generated[key];
          }
          return true;
        });
        if (changed) progress.changed++;
        else progress.skipped++;
      }
    } finally {
      try {
        if (progress.changed > changedAtStart) writeJsonAtomic(manifest, generated);
      } finally {
        if (work) await fs.rm(work, { recursive: true, force: true });
      }
    }
  }
}
