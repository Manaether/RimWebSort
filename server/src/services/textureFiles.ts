import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { TEXTURE_ALPHA_FORMATS, TEXTURE_FORMATS, TEXTURE_LIMITS, type TextureOptions } from '#shared';
import { readJsonSafe } from '../config.js';

export const textureOptionsSchema = z.object({
  format: z.enum(TEXTURE_FORMATS),
  alphaFormat: z.enum(TEXTURE_ALPHA_FORMATS),
  quality: z.number().int().min(0).max(7),
  mipmaps: z.boolean(),
  maxSize: z.custom<TextureOptions['maxSize']>(v => TEXTURE_LIMITS.some(size => size === v)),
}).strict();

const entrySchema = z.object({
  outputHash: z.string(),
  sourceHash: z.string(),
  options: textureOptionsSchema,
});
export type TextureEntry = z.infer<typeof entrySchema>;
type Manifest = Record<string, string | TextureEntry>;

export function readTextureManifest(dir: string, dataDir: string) {
  const name = createHash('sha256').update(dir).digest('hex') + '.json';
  const manifest = path.join(dataDir, 'textures', name);
  const raw = readJsonSafe<unknown>(manifest, null);
  const generated: Manifest = Object.create(null);
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === 'string') generated[key] = value;
      else {
        const parsed = entrySchema.safeParse(value);
        if (parsed.success) generated[key] = parsed.data;
      }
    }
  }
  return { manifest, generated };
}

export function outputHash(entry: string | TextureEntry) {
  return typeof entry === 'string' ? entry : entry.outputHash;
}

export async function digestFile(file: string, signal?: AbortSignal) {
  const hash = createHash('sha256');
  let header: Buffer | undefined;
  for await (const chunk of createReadStream(file, { signal })) {
    header ??= chunk;
    hash.update(chunk);
  }
  return { header, digest: hash.digest('hex') };
}

export async function hashFile(file: string, signal?: AbortSignal) {
  return (await digestFile(file, signal)).digest;
}

function mipBytes(width: number, height: number, mipmaps: boolean, blockBytes = 0) {
  let total = 0;
  while (true) {
    total += blockBytes
      ? Math.ceil(width / 4) * Math.ceil(height / 4) * blockBytes
      : width * height * 4;
    if (!mipmaps || (width === 1 && height === 1)) return total;
    width = Math.max(1, Math.floor(width / 2));
    height = Math.max(1, Math.floor(height / 2));
  }
}

function hasAlpha(header: Buffer) {
  if (header[25] === 4 || header[25] === 6) return true;
  // Indexed and RGB images can declare transparency before the first IDAT.
  for (let pos = 33; pos + 8 <= header.length; pos += header.readUInt32BE(pos) + 12) {
    const tag = header.toString('latin1', pos + 4, pos + 8);
    if (tag === 'tRNS') return true;
    if (tag === 'IDAT') return false;
  }
  return true; // Conservative estimate if metadata exceeds the header read.
}

export function estimateTexture(header: Buffer, options: TextureOptions) {
  if (header.length < 33 || header.toString('hex', 0, 16) !== '89504e470d0a1a0a0000000d49484452'
      || ![0, 2, 3, 4, 6].includes(header[25])) return null;
  let width = header.readUInt32BE(16);
  let height = header.readUInt32BE(20);
  if (!width || !height || !Number.isSafeInteger(width * height * 8)) return null;
  const sourceBytes = mipBytes(width, height, options.mipmaps);
  let alpha = hasAlpha(header);
  if (options.maxSize) {
    const longest = Math.max(width, height);
    if (longest > options.maxSize) {
      width = Math.floor(width * options.maxSize / longest);
      height = Math.floor(height * options.maxSize / longest);
      if (!width || !height) return null;
    }
  } else {
    // todds -fs adds transparent pixels and may switch an RGB image to the alpha format.
    if (width % 4 || height % 4) alpha = true;
    width = Math.ceil(width / 4) * 4;
    height = Math.ceil(height / 4) * 4;
  }
  const format = alpha ? options.alphaFormat : options.format;
  return { sourceBytes, encodedBytes: mipBytes(width, height, options.mipmaps, format === 'BC1' ? 8 : 16) };
}

export async function inspectPng(file: string, options: TextureOptions, signal?: AbortSignal) {
  const { header, digest: sourceHash } = await digestFile(file, signal);
  const estimate = header && estimateTexture(header, options);
  return estimate ? { ...estimate, sourceHash } : null;
}
