import { constants, type Dirent } from 'node:fs';
import { lstat, open, opendir } from 'node:fs/promises';
import path from 'node:path';
import type { ContentConflict, ContentConflictKind, ContentConflictReport, ModRecord } from '#shared';
import { configuredFolders, definitionKeys, parseContentXml, patchTargets } from './contentXml.js';

// Bound both index construction and the response. A large texture pack may
// contain hundreds of thousands of files. No images or assemblies are opened.
const MAX_ENTRIES = 400_000;
const MAX_TARGETS = 500_000;
const MAX_INDEX_CHARS = 48_000_000;
const MAX_KEY_LENGTH = 1024;
const MAX_XML_FILE = 4 * 1024 * 1024;
const MAX_TOTAL_XML = 256 * 1024 * 1024;
const MAX_CONFLICTS = 2_000;
const MAX_EVIDENCE_FILES = 12_000;
const folders = new Map<string, ContentConflictKind>([
  ['defs', 'definition'], ['patches', 'patch'], ['textures', 'texture'], ['assemblies', 'assembly'],
]);

interface ScanOptions {
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  gameVersion: string;
  signal?: AbortSignal;
}

const reasons = {
  definition: 'Multiple mods declare the same Def type and defName. Duplicate definitions may cause loading errors.',
  assembly: 'The same DLL filename occurs in multiple mods. It may be a bundled library. Binary identity and runtime selection are unknown.',
  texture: 'These files share a texture path. A later mod may intentionally replace earlier artwork.',
  patch: 'Operations share a patch target. Additive patches may coexist. Conditions and runtime effects were not evaluated.',
  destructive: 'A remove or replace operation shares this target. It may invalidate another patch depending on load order.',
};

export async function analyzeContentConflicts({
  activeIds, catalogById, gameVersion, signal,
}: ScanOptions): Promise<ContentConflictReport> {
  signal?.throwIfAborted();
  const report: ContentConflictReport = {
    conflicts: [], scannedMods: 0, scannedFiles: 0, warnings: [], truncated: false,
  };
  const active = new Set(activeIds.map(id => id.trim().toLowerCase()));
  const index = new Map<ContentConflictKind, Map<string, ContentConflict['participants']>>();
  const destructive = new Set<string>();
  const ambiguous = new Set<string>();
  let entriesLeft = MAX_ENTRIES;
  let targetsLeft = MAX_TARGETS;
  let charsLeft = MAX_INDEX_CHARS;
  let bytesLeft = MAX_TOTAL_XML;
  let exhausted = false;

  function warn(message: string) {
    if (report.warnings.length < 50) report.warnings.push(message);
    else if (report.warnings.length === 50) {
      report.warnings.push('Additional scan warnings omitted.');
      report.truncated = true;
    }
  }

  function limit(message: string) {
    report.truncated = true;
    warn(message);
  }

  function record(kind: ContentConflictKind, key: string, id: string, file: string, replaces = false) {
    if (key.length > MAX_KEY_LENGTH) {
      limit(id + ': skipped an unusually long conflict key.');
      return;
    }
    if (replaces) destructive.add(key);
    let bucket = index.get(kind);
    if (!bucket) index.set(kind, bucket = new Map());
    let participants = bucket.get(key);
    if (!participants) bucket.set(key, participants = []);
    // Mods are processed in draft order, so only the last owner can repeat.
    const last = participants.at(-1);
    if (last?.id === id) {
      if (last.files.at(-1) !== file) last.files.push(file);
    } else participants.push({ id, files: [file] });
    charsLeft -= key.length + file.length;
    if (--targetsLeft === 0 || charsLeft <= 0) {
      limit('Conflict target limit reached. Some content was not examined.');
      exhausted = true;
    }
  }

  async function list(dir: string, id: string) {
    const entries: Dirent[] = [];
    try {
      for await (const entry of await opendir(dir, { bufferSize: 128 })) {
        signal?.throwIfAborted();
        if (--entriesLeft < 0) {
          limit('Directory entry limit reached. Some folders were not examined.');
          exhausted = true;
          break;
        }
        if (entry.name.startsWith('.')) continue;
        if (entry.isSymbolicLink()) {
          warn(id + ': skipped a linked file or folder.');
          ambiguous.add(id);
          continue;
        }
        entries.push(entry);
      }
    } catch {
      signal?.throwIfAborted();
      warn(id + ': unable to read a folder.');
      ambiguous.add(id);
      return;
    }
    return entries.sort((a, b) => a.name.localeCompare(b.name));
  }

  async function readXml(file: string, id: string, relative: string) {
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > MAX_XML_FILE || stat.size > bytesLeft) {
        limit(id + ': skipped XML outside the scan limits in ' + relative);
        return;
      }
      bytesLeft -= stat.size;
      // Do not read past the checked size even if the Workshop updates mid-scan.
      const content = Buffer.alloc(stat.size);
      let offset = 0;
      while (offset < stat.size) {
        signal?.throwIfAborted();
        const { bytesRead } = await handle.read(content, offset, stat.size - offset);
        if (!bytesRead) throw new Error('Short XML read');
        offset += bytesRead;
      }
      return new TextDecoder('utf-8', { fatal: true }).decode(content);
    } finally {
      await handle.close();
    }
  }

  async function scanFile(kind: ContentConflictKind, relative: string, keyPath: string, id: string, root: string) {
    const ext = path.extname(keyPath);
    if (kind === 'texture') {
      if (!['.png', '.dds'].includes(ext)) return;
      record(kind, keyPath.slice(0, -ext.length), id, relative);
    } else if (kind === 'assembly') {
      if (ext !== '.dll') return;
      record(kind, path.basename(keyPath), id, relative);
    } else {
      if (ext !== '.xml') return;
      try {
        const xml = await readXml(path.join(root, relative), id, relative);
        if (xml === undefined) return;
        if (kind === 'definition') {
          for (const key of definitionKeys(parseContentXml(xml, 'Defs'), active)) {
            record(kind, key, id, relative);
            if (exhausted) break;
          }
        } else {
          for (const target of patchTargets(parseContentXml(xml, 'Patch'), active)) {
            record(kind, target.key, id, relative, target.destructive);
            if (exhausted) break;
          }
        }
      } catch {
        signal?.throwIfAborted();
        warn(id + ': skipped unreadable or malformed XML in ' + relative);
        return;
      }
    }
    report.scannedFiles++;
  }

  for (const id of active) {
    signal?.throwIfAborted();
    if (exhausted) break;
    const mod = Object.hasOwn(catalogById, id) ? catalogById[id] : undefined;
    if (!mod) {
      warn(id + ': active mod missing from the catalog.');
      continue;
    }
    const root = mod.path;
    if (!root || !path.isAbsolute(root) || !(await lstat(root).catch(() => undefined))?.isDirectory()) {
      warn(id + ': mod folder unavailable or linked.');
      continue;
    }
    if ((mod.duplicatePaths?.length ?? 0) > 1) {
      warn(id + ': multiple copies installed. Only the catalog copy was scanned. The loaded copy is unknown.');
      ambiguous.add(id);
    }
    const top = await list(root, id);
    if (exhausted) break;
    if (!top) continue;
    const loadFolders = top.find(item => item.isFile() && item.name.toLowerCase() === 'loadfolders.xml');
    let selected: Set<string> | undefined;
    if (loadFolders) {
      try {
        const xml = await readXml(path.join(root, loadFolders.name), id, loadFolders.name);
        if (xml !== undefined) selected = configuredFolders(parseContentXml(xml, 'loadFolders'), gameVersion, active);
      } catch {
        signal?.throwIfAborted();
      }
      if (!selected) {
        warn(id + ': could not resolve LoadFolders.xml for this game version. Scanned standard folders only.');
        ambiguous.add(id);
      }
    }
    const roots = selected ?? new Set(['', 'common', gameVersion, 'v' + gameVersion]);
    const prefixes = new Set<string>();
    for (const folder of roots) {
      const parts = folder.split('/');
      for (let i = 1; i <= parts.length; i++) prefixes.add(parts.slice(0, i).join('/'));
    }

    async function walk(items: Dirent[], relativeDir: string, depth: number, kind?: ContentConflictKind, inner = '') {
      if (depth > 24) {
        limit(id + ': skipped a deeply nested folder.');
        return;
      }
      for (const item of items) {
        signal?.throwIfAborted();
        if (exhausted) return;
        const relative = relativeDir + item.name;
        const lower = item.name.toLowerCase();
        if (item.isDirectory()) {
          const content = kind ?? (roots.has(relativeDir.slice(0, -1).toLowerCase()) ? folders.get(lower) : undefined);
          if (!content && !prefixes.has(relative.toLowerCase())) continue;
          const entries = await list(path.join(root, relative), id);
          if (entries) await walk(entries, relative + '/', depth + 1, content, kind ? inner + lower + '/' : '');
        } else if (kind && item.isFile()) {
          await scanFile(kind, relative, inner + lower, id, root);
        }
      }
    }
    await walk(top, '', 0);
    report.scannedMods++;
  }

  signal?.throwIfAborted();
  // Emit higher-risk findings first so a texture overhaul cannot crowd them out.
  let evidenceLeft = MAX_EVIDENCE_FILES;
  const priority = ['definition', 'assembly', 'destructive', 'patch', 'texture'] as const;
  for (const category of priority) {
    const kind = category === 'destructive' ? 'patch' : category;
    const bucket = index.get(kind);
    if (!bucket) continue;
    for (const [key, participants] of bucket) {
      if (participants.length < 2) continue;
      if (kind === 'patch' && destructive.has(key) !== (category === 'destructive')) continue;
      for (const owner of participants) evidenceLeft -= owner.files.length;
      if (report.conflicts.length >= MAX_CONFLICTS || evidenceLeft < 0) {
        limit('Additional overlaps omitted because the report reached its size limit.');
        return report;
      }
      const warning = category === 'definition' || category === 'assembly' || category === 'destructive';
      const conflict: ContentConflict = {
        kind, key, participants, severity: warning ? 'warning' : 'info',
        reason: reasons[category],
      };
      if (kind === 'texture' && !exhausted && report.scannedMods === active.size &&
          !participants.some(p => ambiguous.has(p.id))) {
        conflict.likelyWinner = participants.at(-1)!.id;
      }
      report.conflicts.push(conflict);
    }
  }
  return report;
}
