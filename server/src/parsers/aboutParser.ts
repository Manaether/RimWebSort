import { safeXml, confinedFile } from '../security/filesystem.js';
import { OFFICIAL_DLC_NAMES, MOD_SOURCE_RANK } from '#shared';
import fs from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import type {
  BrokenModFolder,
  ModContentFootprint,
  ModDependency,
  ModRecord,
  ModSource,
} from '../types.js';

const xmlParser = new XMLParser({
  maxNestedTags: 96,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
  parseTagValue: false,
  isArray: (name) => name === 'li',
});

function sanitizeXml(raw: string): string {
  const noBom = raw.replace(/^\uFEFF/, '');
  return noBom.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;');
}

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val == null) return [];
  return Array.isArray(val) ? val : [val];
}

function textValue(val: unknown): string {
  if (val == null) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (typeof val === 'object' && '#text' in (val as Record<string, unknown>)) {
    return String((val as Record<string, unknown>)['#text'] ?? '').trim();
  }
  return '';
}

function extractLiStrings(node: unknown): string[] {
  if (!node || typeof node !== 'object') {
    const single = textValue(node);
    return single ? [single] : [];
  }
  const obj = node as Record<string, unknown>;
  const items = asArray(obj.li);
  const out: string[] = [];
  for (const item of items) {
    const t = textValue(item);
    if (t) out.push(t);
  }
  return out;
}

function extractWorkshopIdFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const m = url.match(/[?&]id=(\d+)/i) || url.match(/CommunityFilePage\/(\d+)/i);
  return m ? m[1] : undefined;
}

function selectVersionedNode(byVersionNode: unknown, majorMinor: string): unknown {
  if (!byVersionNode || typeof byVersionNode !== 'object') return undefined;
  const record = byVersionNode as Record<string, unknown>;
  const candidates = [`v${majorMinor}`, majorMinor];
  for (const key of candidates) {
    if (record[key] !== undefined) return record[key];
  }
  for (const key of Object.keys(record)) {
    const clean = key.replace(/^v/i, '');
    if (clean === majorMinor) return record[key];
  }
  return undefined;
}

function parseDependencyList(node: unknown): ModDependency[] {
  if (!node || typeof node !== 'object') return [];
  const items = asArray((node as Record<string, unknown>).li);
  const deps: ModDependency[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const packageId = textValue(obj.packageId);
    if (!packageId) continue;
    const steamWorkshopUrl = textValue(obj.steamWorkshopUrl) || undefined;
    const downloadUrl = textValue(obj.downloadUrl) || undefined;
    deps.push({
      packageId,
      packageIdLower: packageId.toLowerCase(),
      displayName: textValue(obj.displayName) || undefined,
      steamWorkshopUrl,
      downloadUrl,
      workshopId: extractWorkshopIdFromUrl(steamWorkshopUrl) || extractWorkshopIdFromUrl(downloadUrl),
    });
  }
  return deps;
}

function dedupeLower(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const lower = v.trim().toLowerCase();
    if (lower && !seen.has(lower)) {
      seen.add(lower);
      out.push(lower);
    }
  }
  return out;
}

export function parseAboutXmlContent(
  xmlRaw: string,
  options: {
    folderPath: string;
    folderName: string;
    source: ModSource;
    gameMajorMinor: string;
  }
): Omit<ModRecord, 'hasPreview' | 'sizeBytes' | 'mtimeMs' | 'contentFootprint' | 'versionFolders'> | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = xmlParser.parse(sanitizeXml(safeXml(xmlRaw))) as Record<string, unknown>;
  } catch {
    return null;
  }

  const meta = (parsed.ModMetaData || parsed.modmetadata) as Record<string, unknown> | undefined;
  if (!meta || typeof meta !== 'object') return null;

  const folderLower = options.folderName.toLowerCase();
  const officialMeta = options.source === 'official' ? OFFICIAL_DLC_NAMES[folderLower] : undefined;

  const packageId =
    textValue(meta.packageId) ||
    officialMeta?.packageId ||
    `local.${options.folderName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const packageIdLower = packageId.toLowerCase();
  const name = textValue(meta.name) || officialMeta?.name || options.folderName;

  const authorSingle = textValue(meta.author);
  const authorsList = extractLiStrings(meta.authors);
  const authors = authorsList.length > 0 ? authorsList : authorSingle ? [authorSingle] : [];

  const description = textValue(meta.description);
  const supportedVersions = extractLiStrings(meta.supportedVersions);
  const url = textValue(meta.url) || undefined;
  const steamAppId = textValue(meta.steamAppId) || undefined;

  const versionedDepsNode = selectVersionedNode(meta.modDependenciesByVersion, options.gameMajorMinor);
  const baseDeps = parseDependencyList(meta.modDependencies);
  const versionedDeps = parseDependencyList(versionedDepsNode);
  const depMap = new Map<string, ModDependency>();
  for (const d of [...baseDeps, ...versionedDeps]) {
    depMap.set(d.packageIdLower, d);
  }

  const vLoadBefore = extractLiStrings(selectVersionedNode(meta.loadBeforeByVersion, options.gameMajorMinor));
  const vLoadAfter = extractLiStrings(selectVersionedNode(meta.loadAfterByVersion, options.gameMajorMinor));
  const vForceLoadBefore = extractLiStrings(
    selectVersionedNode(meta.forceLoadBeforeByVersion, options.gameMajorMinor)
  );
  const vForceLoadAfter = extractLiStrings(
    selectVersionedNode(meta.forceLoadAfterByVersion, options.gameMajorMinor)
  );
  const vIncompatible = extractLiStrings(
    selectVersionedNode(meta.incompatibleWithByVersion, options.gameMajorMinor)
  );

  const loadBefore = dedupeLower([...extractLiStrings(meta.loadBefore), ...vLoadBefore]);
  const loadAfter = dedupeLower([...extractLiStrings(meta.loadAfter), ...vLoadAfter]);
  const forceLoadBefore = dedupeLower([...extractLiStrings(meta.forceLoadBefore), ...vForceLoadBefore]);
  const forceLoadAfter = dedupeLower([...extractLiStrings(meta.forceLoadAfter), ...vForceLoadAfter]);
  const incompatibleWith = dedupeLower([...extractLiStrings(meta.incompatibleWith), ...vIncompatible]);

  return {
    modKey: `${options.source}:${options.folderName}`,
    packageId,
    packageIdLower,
    name,
    authors,
    description,
    supportedVersions,
    dependencies: [...depMap.values()],
    loadBefore,
    loadAfter,
    forceLoadBefore,
    forceLoadAfter,
    incompatibleWith,
    url,
    steamAppId,
    workshopId: options.source === 'workshop' ? options.folderName : extractWorkshopIdFromUrl(url),
    source: options.source,
    path: options.folderPath,
    folderName: options.folderName,
  };
}

// The metadata lookup, footprint and inventory overlap. Read each directory
// once per visit, and never reuse a partial inventory after an I/O failure.
function createFolderReader() {
  const listings = new Map<string, fs.Dirent[]>();
  const reader = {
    complete: true,
    entries(folder: string): fs.Dirent[] {
      const cached = listings.get(folder);
      if (cached) return cached;
      try {
        const entries = fs.readdirSync(folder, { withFileTypes: true });
        listings.set(folder, entries);
        return entries;
      } catch {
        reader.complete = false;
        return [];
      }
    },
    aboutFile(modPath: string, name: string): string | null {
      const about = reader.entries(modPath).find(e => e.isDirectory() && e.name.toLowerCase() === 'about');
      if (!about) return null;
      const dir = path.join(modPath, about.name);
      const file = reader.entries(dir).find(e => e.isFile() && e.name.toLowerCase() === name);
      return file ? path.join(dir, file.name) : null;
    },
  };
  return reader;
}

function computeDirStatsAndFootprint(
  modPath: string,
  gameMajorMinor: string,
  reader: ReturnType<typeof createFolderReader>
): {
  sizeBytes: number;
  mtimeMs: number;
  versionFolders: string[];
  contentFootprint: ModContentFootprint;
} {
  let sizeBytes = 0;
  let mtimeMs = 0;
  const versionFolders: string[] = [];
  const assemblyNames: string[] = [];
  let hasPatches = false;
  let hasDefs = false;
  let hasLanguages = false;

  try {
    const rootStat = fs.statSync(modPath);
    mtimeMs = rootStat.mtimeMs;
  } catch {
    reader.complete = false;
  }

  const scanRoots: string[] = [modPath];
  for (const entry of reader.entries(modPath)) {
    if (!entry.isDirectory()) continue;
    if (/^(?:v?\d+\.\d+|common)$/i.test(entry.name)) {
      const cleanVer = entry.name.replace(/^v/i, '');
      versionFolders.push(cleanVer);
      if (cleanVer === gameMajorMinor || entry.name.toLowerCase() === 'common') {
        scanRoots.push(path.join(modPath, entry.name));
      }
    }
  }

  for (const root of scanRoots) {
    for (const entry of reader.entries(root)) {
      if (!entry.isDirectory()) continue;
      const lower = entry.name.toLowerCase();
      if (lower === 'patches') hasPatches = true;
      if (lower === 'defs') hasDefs = true;
      if (lower === 'languages') hasLanguages = true;
      if (lower === 'assemblies') {
        for (const file of reader.entries(path.join(root, entry.name))) {
          if (file.name.toLowerCase().endsWith('.dll') && !assemblyNames.includes(file.name)) {
            assemblyNames.push(file.name);
          }
        }
      }
    }
  }

  let visited = 0;
  const stack: string[] = [modPath];
  while (stack.length > 0 && visited < 2500) {
    const current = stack.pop()!;
    for (const entry of reader.entries(current)) {
      visited++;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '.git') stack.push(full);
      } else if (entry.isFile()) {
        try {
          const st = fs.statSync(full);
          sizeBytes += st.size;
          if (st.mtimeMs > mtimeMs) mtimeMs = st.mtimeMs;
        } catch {
          reader.complete = false;
        }
      }
    }
  }

  return {
    sizeBytes,
    mtimeMs,
    versionFolders: [...new Set(versionFolders)].sort(),
    contentFootprint: {
      hasAssemblies: assemblyNames.length > 0,
      assemblyCount: assemblyNames.length,
      assemblyNames,
      hasPatches,
      hasDefs,
      hasLanguages,
    },
  };
}

export function resolvePreviewPath(modPath: string): string | null {
  return createFolderReader().aboutFile(modPath, 'preview.png');
}

export function resolveAboutXmlPath(modPath: string, strict = false): string | null {
  const reader = createFolderReader();
  const about = reader.aboutFile(modPath, 'about.xml');
  // Live copy checks must distinguish a missing file from an incomplete search.
  if (strict && !reader.complete) throw new Error('Cannot read mod metadata directory.');
  return about;
}

interface FolderSnapshot {
  xml: string;
  parsed: NonNullable<ReturnType<typeof parseAboutXmlContent>>;
  record: ModRecord;
}

interface ScanPass {
  previous: Map<string, FolderSnapshot>;
  next: Map<string, FolderSnapshot>;
  changedFolders?: Set<string>;
}

function watchKey(folder: string): string {
  const resolved = path.resolve(folder);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function scanModsDirectory(
  baseDir: string,
  source: ModSource,
  gameMajorMinor: string,
  pass?: ScanPass
): { mods: ModRecord[]; broken: BrokenModFolder[] } {
  const mods: ModRecord[] = [];
  const broken: BrokenModFolder[] = [];
  if (!baseDir || !fs.existsSync(baseDir)) return { mods, broken };

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(baseDir, { withFileTypes: true });
  } catch {
    return { mods, broken };
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.')) continue;

    const folderPath = path.join(baseDir, entry.name);
    const key = `${gameMajorMinor}:${source}:${folderPath}`;
    const previous = pass?.previous.get(key);
    if (previous && pass?.changedFolders && !pass.changedFolders.has(watchKey(folderPath))) {
      pass.next.set(key, previous);
      // Duplicate paths belong to this particular catalog, never the saved mod.
      mods.push({ ...previous.record });
      continue;
    }

    const reader = createFolderReader();
    const aboutXmlPath = reader.aboutFile(folderPath, 'about.xml');

    if (!aboutXmlPath) {
      if (source !== 'official' || OFFICIAL_DLC_NAMES[entry.name.toLowerCase()]) {
        broken.push({
          folderName: entry.name,
          path: folderPath,
          source,
          reason: 'Missing About/About.xml',
        });
      }
      continue;
    }

    let xmlRaw: string;
    try {
      xmlRaw = fs.readFileSync(confinedFile(folderPath, aboutXmlPath, 4 * 1024 * 1024), 'utf8');
    } catch {
      broken.push({
        folderName: entry.name,
        path: folderPath,
        source,
        reason: 'Unable to read About.xml',
      });
      continue;
    }

    const parsed = previous?.xml === xmlRaw ? previous.parsed : parseAboutXmlContent(xmlRaw, {
      folderPath,
      folderName: entry.name,
      source,
      gameMajorMinor,
    });
    if (!parsed) {
      broken.push({
        folderName: entry.name,
        path: folderPath,
        source,
        reason: 'Malformed About.xml',
      });
      continue;
    }

    let workshopId = parsed.workshopId;
    if (!workshopId) {
      const pubFile = reader.aboutFile(folderPath, 'publishedfileid.txt');
      if (pubFile) {
        try {
          const id = fs.readFileSync(confinedFile(folderPath, pubFile, 1024), 'utf8').trim();
          if (/^\d+$/.test(id)) workshopId = id;
        } catch {
          reader.complete = false;
        }
      }
    }

    const record = {
      ...parsed,
      workshopId,
      hasPreview: Boolean(reader.aboutFile(folderPath, 'preview.png')),
      ...computeDirStatsAndFootprint(folderPath, gameMajorMinor, reader),
    };
    if (reader.complete) pass?.next.set(key, { xml: xmlRaw, parsed, record });
    mods.push({ ...record });
  }

  return { mods, broken };
}

interface ScanParams {
  rimWorldPath: string;
  localModsPath: string;
  workshopPath: string;
  gameMajorMinor: string;
}

// Per catalog and in memory only, so a parser reload always starts cold.
export function createModScanner() {
  let folders = new Map<string, FolderSnapshot>();
  let version: string | undefined;
  return (params: ScanParams, gameVersion: string, changedFolders?: Set<string>) => {
    const next = new Map<string, FolderSnapshot>();
    const scanned = scanAllMods(params, {
      previous: version === gameVersion ? folders : new Map(),
      next,
      changedFolders: changedFolders && new Set([...changedFolders].map(watchKey)),
    });
    // Enumerating all three roots even on watcher refresh drops vanished mods.
    folders = next;
    version = gameVersion;
    return scanned;
  };
}

export function scanAllMods(params: ScanParams, pass?: ScanPass): {
  mods: ModRecord[];
  catalogById: Record<string, ModRecord>;
  brokenFolders: BrokenModFolder[];
} {
  const dataPath = path.join(params.rimWorldPath, 'Data');
  const official = scanModsDirectory(dataPath, 'official', params.gameMajorMinor, pass);
  const local = scanModsDirectory(params.localModsPath, 'local', params.gameMajorMinor, pass);
  const workshop = scanModsDirectory(params.workshopPath, 'workshop', params.gameMajorMinor, pass);

  const all = [...official.mods, ...local.mods, ...workshop.mods];
  const brokenFolders = [...official.broken, ...local.broken, ...workshop.broken];

  const grouped = new Map<string, ModRecord[]>();
  for (const mod of all) {
    const list = grouped.get(mod.packageIdLower) || [];
    list.push(mod);
    grouped.set(mod.packageIdLower, list);
  }

  const catalogById: Record<string, ModRecord> = {};
  for (const [idLower, entries] of grouped.entries()) {
    entries.sort((a, b) => MOD_SOURCE_RANK[a.source] - MOD_SOURCE_RANK[b.source]);
    const primary = entries[0];
    if (entries.length > 1) {
      const paths = entries.map((e) => e.path);
      for (const e of entries) {
        e.duplicatePaths = paths;
      }
    }
    catalogById[idLower] = primary;
  }

  return { mods: all, catalogById, brokenFolders };
}
