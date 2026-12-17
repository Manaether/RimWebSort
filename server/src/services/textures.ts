import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import type { AppSettings, ModRecord, TextureScan, TextureProgress } from '#shared';
import { PROJECT_ROOT, readJsonSafe, writeJsonAtomic } from '../config.js';

const run = promisify(execFile);
export const todds = path.join(PROJECT_ROOT, 'tools', 'todds', process.platform === 'win32' ? 'todds.exe' : 'todds');
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const batchSize = 128;

interface Texture {
  png: string;
  dds: string;
}

export async function inspectTextures(mod: ModRecord, settings: AppSettings, dataDir: string) {
  const root = mod.source === 'local' ? settings.localModsPath : settings.workshopPath;
  const source = path.resolve(mod.path);
  if (mod.source === 'official' || !root || path.dirname(source) !== path.resolve(root)
      || !(await fs.lstat(source)).isDirectory()) {
    throw new Error('Expected an installed local or Workshop mod directory.');
  }
  const dir = await fs.realpath(source);
  const manifest = path.join(dataDir, 'textures', hash(dir) + '.json');
  const generated = readJsonSafe<Record<string, string>>(manifest, {});
  const pending: Texture[] = [];
  const managed: Texture[] = [];
  const summary: TextureScan = { modKey: mod.modKey, pending: 0, existing: 0, managed: 0 };

  async function visit(folder: string, textures: boolean) {
    const entries = await fs.readdir(folder, { withFileTypes: true });
    const files = new Map(entries.map(entry => [entry.name.toLowerCase(), entry]));
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const full = path.join(folder, entry.name);
      const name = entry.name.toLowerCase();
      if (entry.isDirectory()) {
        await visit(full, textures || name === 'textures');
      } else if (textures && entry.isFile() && name.endsWith('.png')) {
        const sibling = files.get(name.slice(0, -4) + '.dds');
        const dds = path.join(folder, sibling?.name ?? entry.name.slice(0, -4) + '.dds');
        if (!sibling) pending.push({ png: full, dds });
        else {
          summary.existing++;
          if (sibling.isFile() && generated[path.relative(dir, dds)]) managed.push({ png: full, dds });
        }
      }
    }
  }
  await visit(dir, false);
  summary.pending = pending.length;
  summary.managed = managed.length;
  return { dir, pending, managed, manifest, generated, summary };
}

export async function encodeTextures(folder: string) {
  // RimSort's BC1/BC7 preset. Input is a private batch of PNG copies only.
  await run(todds, ['-f', 'BC1', '-af', 'BC7', '-vf', '-fs', '.'], {
    cwd: folder, windowsHide: true, timeout: 15 * 60_000,
  });
}

export async function processTextures(
  scan: Awaited<ReturnType<typeof inspectTextures>>,
  progress: TextureProgress,
  encode = encodeTextures
) {
  const { dir, pending, managed, manifest, generated } = scan;
  const restoring = progress.action === 'restore';
  const files = restoring ? managed : pending;
  for (let start = 0; start < files.length && !progress.cancelled; start += batchSize) {
    const batch = files.slice(start, start + batchSize);
    const work = restoring ? null : await fs.mkdtemp(path.join(os.tmpdir(), 'rimwebsort-todds-'));
    try {
      const sources: number[] = [];
      if (work) {
        for (const [i, file] of batch.entries()) {
          if (progress.cancelled) break;
          sources.push((await fs.stat(file.png)).mtimeMs);
          await fs.copyFile(file.png, path.join(work, i + '.png'));
        }
        if (!progress.cancelled) await encode(work);
      }
      for (const [i, { png, dds }] of batch.entries()) {
        if (progress.cancelled) break;
        const key = path.relative(dir, dds);
        // Recheck the directory after encoding in case Steam replaced it.
        const source = await fs.lstat(png);
        if (!source.isFile() || (work && source.mtimeMs !== sources[i])
            || await fs.realpath(path.dirname(dds)) !== path.dirname(dds)) {
          progress.skipped++;
          continue;
        }
        if (work) {
          const output = path.join(work, i + '.dds');
          const bytes = await fs.readFile(output).catch(() => null);
          if (!bytes || bytes.length < 128 || bytes.toString('ascii', 0, 4) !== 'DDS ') {
            progress.skipped++;
            continue;
          }
          await fs.copyFile(output, dds, constants.COPYFILE_EXCL);
          generated[key] = hash(bytes);
        } else {
          if (!(await fs.lstat(dds)).isFile() || hash(await fs.readFile(dds)) !== generated[key]) {
            progress.skipped++;
            continue;
          }
          await fs.unlink(dds);
          delete generated[key];
        }
        progress.changed++;
      }
    } finally {
      try {
        writeJsonAtomic(manifest, generated);
      } finally {
        if (work) await fs.rm(work, { recursive: true, force: true });
      }
    }
  }
}
