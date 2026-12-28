import { createHash } from 'node:crypto';
import { constants, lstatSync, realpathSync, type Stats } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import type { CompatBuild, ModRecord } from '#shared';
import { localPath, safeName, safeXml } from '../security/filesystem.js';

const MiB = 1024 * 1024;
const MAX_FILE_BYTES = 64 * MiB;
const MAX_ABOUT_BYTES = MiB;
const MAX_CATALOG_BYTES = 256 * MiB;
const MAX_BUILD_FILES = 128;
const MAX_CATALOG_FILES = 2048;
const parser = new XMLParser({ parseTagValue: false, processEntities: false });

type BuildObservation = {
  version?: string;
  hashes?: string[];
  state: 'match' | 'changed' | 'unknown';
  differences: string[];
};

interface AboutMetadata {
  packageId?: string;
  version?: string;
}

function isBuildFile(relativePath: string) {
  if (relativePath.length > 240) return false;
  const parts = relativePath.split('/');
  if (parts.length > 12 || parts.some(part => !safeName(part) || part.startsWith('.') || /[\p{Cc}\p{Cf}]| +\./u.test(part))) return false;
  const versionFolder = /^\d{1,2}\.\d{1,2}$/;
  let base = 0;
  if (/^common$/i.test(parts[0]) || versionFolder.test(parts[0])) base = 1;
  if (/^versions$/i.test(parts[0]) && versionFolder.test(parts[1])) base = 2;
  if (/^compat$/i.test(parts[0])) base = 2;
  if (parts.length < base + 2) return false;
  const extension = path.posix.extname(relativePath).toLowerCase();
  if (base === 0 && parts.length === 4 && /^defs$/i.test(parts[2]) && extension === '.xml') return true;
  return (/^assemblies$/i.test(parts[base]) && extension === '.dll') ||
    (/^(?:defs|patches)$/i.test(parts[base]) && extension === '.xml');
}

function sameFile(a: Stats, b: Stats) {
  return b.isFile() && b.nlink === 1 && a.dev === b.dev && a.ino === b.ino &&
    a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
}

function cleanVersion(value: unknown): string | undefined {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9.+_-]{0,63}$/i.test(value) ? value : undefined;
}

/** Create one reader per catalog assessment so duplicate fingerprints share bounded reads. */
export function createBuildReader() {
  const aboutCache = new Map<string, Promise<AboutMetadata | undefined>>();
  const hashCache = new Map<string, Promise<string | undefined>>();
  let remainingBytes = MAX_CATALOG_BYTES;

  async function read(file: string, limit: number, consume: (chunk: Buffer) => void) {
    try {
      localPath(file);
      if (path.relative(file, realpathSync.native(file)) !== '') return false;
      const before = lstatSync(file);
      if (!before.isFile() || before.nlink !== 1 || before.size > limit || before.size > remainingBytes) return false;
      // Reserve before awaiting to enforce the aggregate cap for concurrent assessments too.
      remainingBytes -= before.size;
      const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        if (!sameFile(before, await handle.stat())) return false;
        // Check the path again before reading from the handle.
        localPath(file);
        if (path.relative(file, realpathSync.native(file)) !== '' || !sameFile(before, lstatSync(file))) return false;
        const buffer = Buffer.alloc(Math.min(before.size, 64 * 1024));
        let offset = 0;
        while (offset < before.size) {
          const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, before.size - offset), offset);
          if (bytesRead === 0) return false;
          consume(buffer.subarray(0, bytesRead));
          offset += bytesRead;
        }
        return sameFile(before, await handle.stat());
      } finally {
        await handle.close();
      }
    } catch {
      return false;
    }
  }

  function cached<T>(cache: Map<string, Promise<T | undefined>>, file: string, load: () => Promise<T | undefined>) {
    const previous = cache.get(file);
    if (previous) return previous;
    if (aboutCache.size + hashCache.size >= MAX_CATALOG_FILES) return Promise.resolve(undefined);
    const result = load();
    cache.set(file, result);
    return result;
  }

  async function readAbout(file: string): Promise<AboutMetadata | undefined> {
    const chunks: Buffer[] = [];
    if (!await read(file, MAX_ABOUT_BYTES, chunk => chunks.push(Buffer.from(chunk)))) return undefined;
    try {
      const metadata = parser.parse(safeXml(Buffer.concat(chunks).toString('utf8')))?.ModMetaData;
      return {
        packageId: typeof metadata?.packageId === 'string' ? metadata.packageId.toLowerCase() : undefined,
        version: cleanVersion(metadata?.modVersion),
      };
    } catch {
      return undefined;
    }
  }

  async function readHash(file: string) {
    const hash = createHash('sha256');
    return await read(file, MAX_FILE_BYTES, chunk => hash.update(chunk)) ? hash.digest('hex') : undefined;
  }

  return async (mod: ModRecord, expected: CompatBuild): Promise<BuildObservation> => {
    if (mod.packageIdLower !== expected.packageId.toLowerCase()) {
      return { state: 'unknown', differences: ['The installed package ID differs from the baseline.'] };
    }
    let root: string;
    try {
      root = localPath(mod.path);
    } catch {
      return { state: 'unknown', differences: ['The installed mod folder could not be verified.'] };
    }
    const about = path.join(root, 'About', 'About.xml');
    const metadata = await cached(aboutCache, about, () => readAbout(about));
    if (metadata?.packageId && metadata.packageId !== mod.packageIdLower) {
      return { state: 'unknown', differences: ['The installed package ID differs from the baseline.'] };
    }
    const version = metadata?.version;
    if (!metadata?.packageId) {
      return { version, state: 'unknown', differences: ['The installed package ID could not be verified.'] };
    }
    const files = expected.files ?? [];
    if (files.length === 0) {
      return { version, state: 'unknown', differences: ['The baseline has no file fingerprints.'] };
    }
    if (files.length > MAX_BUILD_FILES || files.some(file => !isBuildFile(file.path) || !/^[a-f0-9]{64}$/i.test(file.sha256))) {
      return { version, state: 'unknown', differences: ['The baseline contains invalid file fingerprints.'] };
    }

    const differences: string[] = [];
    const hashes: string[] = [];
    const expectedVersion = cleanVersion(expected.version);
    if (version && expectedVersion && version !== expectedVersion) {
      differences.push(`Installed version ${version} differs from baseline version ${expectedVersion}.`);
    }
    let incomplete = false;
    for (const file of files) {
      const absolute = path.join(root, file.path);
      const hash = await cached(hashCache, absolute, () => readHash(absolute));
      if (hash) hashes.push(hash);
      if (hash === undefined) {
        incomplete = true;
        differences.push(`Could not verify ${file.path}.`);
      } else if (hash !== file.sha256.toLowerCase()) {
        differences.push(`File contents differ for ${file.path}.`);
      }
    }
    return { version, hashes: incomplete ? undefined : hashes,
      state: incomplete ? 'unknown' : differences.length ? 'changed' : 'match', differences };
  };
}
