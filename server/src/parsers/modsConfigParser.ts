import { safeXml, localPath, writeRoot, confinedFile } from '../security/filesystem.js';
import { CORE_ID } from '#shared';
import fs from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import type { BackupEntry, ModsConfigData } from '../types.js';
import { ensureDir } from '../config.js';

const xmlParser = new XMLParser({
  maxNestedTags: 96,
  ignoreAttributes: false,
  trimValues: true,
  parseTagValue: false,
  isArray: (name) => name === 'li',
});

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function extractLiList(node: unknown): string[] {
  if (!node || typeof node !== 'object') return [];
  const raw = (node as Record<string, unknown>).li;
  const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out: string[] = [];
  for (const item of arr) {
    const val = typeof item === 'string' ? item.trim() : String(item ?? '').trim();
    if (val) out.push(val.toLowerCase());
  }
  return out;
}

export function parseModsConfigXmlContent(xmlRaw: string): ModsConfigData {
  const cleaned = safeXml(xmlRaw).replace(/^\uFEFF/, '');
  const parsed = xmlParser.parse(cleaned) as Record<string, unknown>;
  const root = (parsed.ModsConfigData || parsed.modsconfigdata || {}) as Record<string, unknown>;

  const version = typeof root.version === 'string' ? root.version.trim() : '';
  const activeMods = extractLiList(root.activeMods);
  const knownExpansions = extractLiList(root.knownExpansions);

  return { version, activeMods, knownExpansions };
}

export function readModsConfig(configPath: string): ModsConfigData {
  if (!configPath || !fs.existsSync(configPath)) {
    return { version: '', activeMods: [CORE_ID], knownExpansions: [] };
  }
  const raw = fs.readFileSync(confinedFile(path.dirname(configPath), configPath, 4 * 1024 * 1024), 'utf8');
  return parseModsConfigXmlContent(raw);
}

export function serializeModsConfigXml(data: ModsConfigData): string {
  const lines: string[] = ['<?xml version="1.0" encoding="utf-8"?>', '<ModsConfigData>'];
  if (data.version) {
    lines.push(`  <version>${escapeXml(data.version)}</version>`);
  }
  lines.push('  <activeMods>');
  for (const modId of data.activeMods) {
    lines.push(`    <li>${escapeXml(modId.toLowerCase())}</li>`);
  }
  lines.push('  </activeMods>');
  lines.push('  <knownExpansions>');
  for (const exp of data.knownExpansions) {
    lines.push(`    <li>${escapeXml(exp.toLowerCase())}</li>`);
  }
  lines.push('  </knownExpansions>');
  lines.push('</ModsConfigData>', '');
  return lines.join('\n');
}

export function saveModsConfigWithBackup(params: {
  configPath: string;
  backupsDir: string;
  data: ModsConfigData;
  maxBackups?: number;
}): { backupFilename: string | null } {
  if (path.basename(localPath(params.configPath)).toLowerCase() !== 'modsconfig.xml') throw new Error('Expected ModsConfig.xml.');
  ensureDir(writeRoot(path.dirname(params.configPath)));
  ensureDir(writeRoot(params.backupsDir));

  let backupFilename: string | null = null;
  if (fs.existsSync(params.configPath)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    backupFilename = `ModsConfig-${stamp}.xml`;
    fs.copyFileSync(params.configPath, path.join(params.backupsDir, backupFilename), fs.constants.COPYFILE_EXCL);
    pruneBackups(params.backupsDir, params.maxBackups ?? 50);
  }

  const xml = serializeModsConfigXml(params.data);
  const tmpPath = `${params.configPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, xml, { encoding: 'utf8', flag: 'wx' });
  fs.renameSync(tmpPath, params.configPath);

  return { backupFilename };
}

function pruneBackups(backupsDir: string, maxBackups: number): void {
  try {
    const files = fs
      .readdirSync(backupsDir)
      .filter((f) => f.startsWith('ModsConfig-') && f.endsWith('.xml'))
      .sort()
      .reverse();
    for (const old of files.slice(maxBackups)) {
      fs.unlinkSync(path.join(backupsDir, old));
    }
  } catch {
    // ignore cleanup failures
  }
}

export function listBackups(backupsDir: string): BackupEntry[] {
  if (!fs.existsSync(backupsDir)) return [];
  const entries: BackupEntry[] = [];
  const files = fs
    .readdirSync(backupsDir)
    .filter((f) => f.startsWith('ModsConfig-') && f.endsWith('.xml'))
    .sort()
    .reverse();

  for (const filename of files) {
    const full = path.join(backupsDir, filename);
    try {
      const stat = fs.statSync(full);
      const parsed = parseModsConfigXmlContent(fs.readFileSync(confinedFile(path.dirname(full), full, 4 * 1024 ** 2), 'utf8'));
      entries.push({
        filename,
        createdAt: stat.mtime.toISOString(),
        sizeBytes: stat.size,
        activeCount: parsed.activeMods.length,
      });
    } catch {
      // ignore corrupted backup
    }
  }
  return entries;
}

export function restoreBackup(params: {
  backupsDir: string;
  filename: string;
  configPath: string;
}): ModsConfigData {
  const base = path.basename(params.filename);
  if (base !== params.filename || !base.endsWith('.xml')) {
    throw new Error('Invalid backup filename');
  }
  const backupPath = path.join(params.backupsDir, base);
  if (!fs.existsSync(backupPath)) {
    throw new Error('Backup not found');
  }
  const parsed = parseModsConfigXmlContent(fs.readFileSync(confinedFile(params.backupsDir, backupPath, 4 * 1024 * 1024), 'utf8'));
  saveModsConfigWithBackup({
    configPath: params.configPath,
    backupsDir: params.backupsDir,
    data: parsed,
  });
  return parsed;
}
