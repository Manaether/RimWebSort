import { safeXml } from '../security/filesystem.js';
import fs from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import type { SaveFileSummary } from '../types.js';

const xmlParser = new XMLParser({
  maxNestedTags: 96,
  ignoreAttributes: false,
  trimValues: true,
  parseTagValue: false,
  isArray: (name) => name === 'li',
});

function readMetaBlockFromRws(filePath: string): string {
  const fd = fs.openSync(filePath, 'r');
  try {
    const chunks: string[] = [];
    let offset = 0;
    const chunkSize = 256 * 1024;
    const maxRead = 2 * 1024 * 1024;

    while (offset < maxRead) {
      const buf = Buffer.alloc(chunkSize);
      const bytesRead = fs.readSync(fd, buf, 0, chunkSize, offset);
      if (bytesRead <= 0) break;
      const text = buf.toString('utf8', 0, bytesRead);
      chunks.push(text);
      const combined = chunks.join('');
      const endIdx = combined.indexOf('</meta>');
      if (endIdx !== -1) {
        return `${combined.slice(0, endIdx + '</meta>'.length)}</savegame>`;
      }
      offset += bytesRead;
    }
    return '';
  } finally {
    fs.closeSync(fd);
  }
}

function extractLiStrings(node: unknown): string[] {
  if (!node || typeof node !== 'object') return [];
  const raw = (node as Record<string, unknown>).li;
  const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return arr.map((v) => String(v ?? '').trim()).filter(Boolean);
}

export function parseSaveFileMeta(filePath: string): SaveFileSummary {
  const stat = fs.statSync(filePath);
  const filename = path.basename(filePath);
  const name = filename.replace(/\.rws$/i, '');

  const metaXml = readMetaBlockFromRws(filePath);
  if (!metaXml) {
    return {
      filename,
      name,
      mtimeMs: stat.mtimeMs,
      sizeBytes: stat.size,
      gameVersion: '',
      modIds: [],
      modNames: [],
    };
  }

  try {
    const parsed = xmlParser.parse(safeXml(metaXml).replace(/^\uFEFF/, '')) as Record<string, unknown>;
    const savegame = (parsed.savegame || {}) as Record<string, unknown>;
    const meta = (savegame.meta || {}) as Record<string, unknown>;
    const gameVersion = typeof meta.gameVersion === 'string' ? meta.gameVersion.trim() : '';
    const modIds = extractLiStrings(meta.modIds).map((id) => id.toLowerCase());
    const modNames = extractLiStrings(meta.modNames);

    return {
      filename,
      name,
      mtimeMs: stat.mtimeMs,
      sizeBytes: stat.size,
      gameVersion,
      modIds,
      modNames,
    };
  } catch {
    return {
      filename,
      name,
      mtimeMs: stat.mtimeMs,
      sizeBytes: stat.size,
      gameVersion: '',
      modIds: [],
      modNames: [],
    };
  }
}

export function listSaveFiles(savesPath: string): SaveFileSummary[] {
  if (!savesPath || !fs.existsSync(savesPath)) return [];
  const files = fs
    .readdirSync(savesPath)
    .filter((f) => f.toLowerCase().endsWith('.rws'))
    .map((f) => path.join(savesPath, f));

  const summaries: SaveFileSummary[] = [];
  for (const filePath of files) {
    try {
      summaries.push(parseSaveFileMeta(filePath));
    } catch {
      // skip unreadable save
    }
  }
  summaries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return summaries;
}
