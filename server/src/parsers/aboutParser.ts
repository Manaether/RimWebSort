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
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
  parseTagValue: false,
  isArray: (name) => name === 'li',
});

const OFFICIAL_DLC_NAMES: Record<string, { packageId: string; name: string }> = {
  core: { packageId: 'ludeon.rimworld', name: 'Core' },
  royalty: { packageId: 'ludeon.rimworld.royalty', name: 'Royalty' },
  ideology: { packageId: 'ludeon.rimworld.ideology', name: 'Ideology' },
  biotech: { packageId: 'ludeon.rimworld.biotech', name: 'Biotech' },
  anomaly: { packageId: 'ludeon.rimworld.anomaly', name: 'Anomaly' },
  odyssey: { packageId: 'ludeon.rimworld.odyssey', name: 'Odyssey' },
};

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
    parsed = xmlParser.parse(sanitizeXml(xmlRaw)) as Record<string, unknown>;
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

function findFileCaseInsensitive(dirPath: string, targetLower: string): string | null {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && entry.name.toLowerCase() === targetLower) {
        return path.join(dirPath, entry.name);
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function findDirCaseInsensitive(dirPath: string, targetLower: string): string | null {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.toLowerCase() === targetLower) {
        return path.join(dirPath, entry.name);
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function computeDirStatsAndFootprint(
  modPath: string,
  gameMajorMinor: string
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
    // ignore
  }

  const rootEntries = (() => {
    try {
      return fs.readdirSync(modPath, { withFileTypes: true });
    } catch {
      return [];
    }
  })();

  const scanRoots: string[] = [modPath];
  for (const entry of rootEntries) {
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
    const entries = (() => {
      try {
        return fs.readdirSync(root, { withFileTypes: true });
      } catch {
        return [];
      }
    })();
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const lower = entry.name.toLowerCase();
      if (lower === 'patches') hasPatches = true;
      if (lower === 'defs') hasDefs = true;
      if (lower === 'languages') hasLanguages = true;
      if (lower === 'assemblies') {
        try {
          const files = fs.readdirSync(path.join(root, entry.name));
          for (const f of files) {
            if (f.toLowerCase().endsWith('.dll') && !assemblyNames.includes(f)) {
              assemblyNames.push(f);
            }
          }
        } catch {
          // ignore
        }
      }
    }
  }

  let visited = 0;
  const stack: string[] = [modPath];
  while (stack.length > 0 && visited < 2500) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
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
          // ignore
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
  const aboutDir = findDirCaseInsensitive(modPath, 'about');
  if (!aboutDir) return null;
  return findFileCaseInsensitive(aboutDir, 'preview.png');
}

export function resolveAboutXmlPath(modPath: string): string | null {
  const aboutDir = findDirCaseInsensitive(modPath, 'about');
  if (!aboutDir) return null;
  return findFileCaseInsensitive(aboutDir, 'about.xml');
}

export function scanModsDirectory(
  baseDir: string,
  source: ModSource,
  gameMajorMinor: string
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
    const aboutDir = findDirCaseInsensitive(folderPath, 'about');
    const aboutXmlPath = aboutDir ? findFileCaseInsensitive(aboutDir, 'about.xml') : null;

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
      xmlRaw = fs.readFileSync(aboutXmlPath, 'utf8');
    } catch {
      broken.push({
        folderName: entry.name,
        path: folderPath,
        source,
        reason: 'Unable to read About.xml',
      });
      continue;
    }

    const parsed = parseAboutXmlContent(xmlRaw, {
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

    if (!parsed.workshopId && aboutDir) {
      const pubFile = findFileCaseInsensitive(aboutDir, 'publishedfileid.txt');
      if (pubFile) {
        try {
          const id = fs.readFileSync(pubFile, 'utf8').trim();
          if (/^\d+$/.test(id)) parsed.workshopId = id;
        } catch {
          // ignore
        }
      }
    }

    const hasPreview = Boolean(aboutDir && findFileCaseInsensitive(aboutDir, 'preview.png'));
    const stats = computeDirStatsAndFootprint(folderPath, gameMajorMinor);

    mods.push({
      ...parsed,
      hasPreview,
      sizeBytes: stats.sizeBytes,
      mtimeMs: stats.mtimeMs,
      versionFolders: stats.versionFolders,
      contentFootprint: stats.contentFootprint,
    });
  }

  return { mods, broken };
}

export function scanAllMods(params: {
  rimWorldPath: string;
  localModsPath: string;
  workshopPath: string;
  gameMajorMinor: string;
}): {
  mods: ModRecord[];
  catalogById: Record<string, ModRecord>;
  brokenFolders: BrokenModFolder[];
} {
  const dataPath = path.join(params.rimWorldPath, 'Data');
  const official = scanModsDirectory(dataPath, 'official', params.gameMajorMinor);
  const local = scanModsDirectory(params.localModsPath, 'local', params.gameMajorMinor);
  const workshop = scanModsDirectory(params.workshopPath, 'workshop', params.gameMajorMinor);

  const all = [...official.mods, ...local.mods, ...workshop.mods];
  const brokenFolders = [...official.broken, ...local.broken, ...workshop.broken];

  const priorityRank: Record<ModSource, number> = { official: 0, local: 1, workshop: 2 };
  const grouped = new Map<string, ModRecord[]>();
  for (const mod of all) {
    const list = grouped.get(mod.packageIdLower) || [];
    list.push(mod);
    grouped.set(mod.packageIdLower, list);
  }

  const catalogById: Record<string, ModRecord> = {};
  for (const [idLower, entries] of grouped.entries()) {
    entries.sort((a, b) => priorityRank[a.source] - priorityRank[b.source]);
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
