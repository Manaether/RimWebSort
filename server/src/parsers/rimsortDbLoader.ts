import { makeSteamWebUrl, makeSteamClientUrl } from '#shared';
import { safeXml, confinedFile } from '../security/filesystem.js';
import fs from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import type {
  ModListEntry,
  ModRuleEntry,
  ReplacementHint,
  RimSortDbs,
  SteamDbEntry,
} from '../types.js';
import { parseModsConfigXmlContent } from './modsConfigParser.js';

const xmlParser = new XMLParser({
  maxNestedTags: 96,
  ignoreAttributes: false,
  trimValues: true,
  parseTagValue: false,
  isArray: (name) => name === 'li',
});

function normalizeRulesMap(rawRules: Record<string, unknown>): Record<string, ModRuleEntry> {
  const out: Record<string, ModRuleEntry> = {};
  for (const [key, val] of Object.entries(rawRules)) {
    if (!val || typeof val !== 'object') continue;
    const obj = val as Record<string, unknown>;
    const entry: ModRuleEntry = {};

    const extractIds = (field: unknown): string[] | undefined => {
      if (!field) return undefined;
      if (Array.isArray(field)) {
        const list = field.map((v) => String(v).trim().toLowerCase()).filter(Boolean);
        return list.length ? list : undefined;
      }
      if (typeof field === 'object') {
        const keys = Object.keys(field as Record<string, unknown>)
          .map((k) => k.trim().toLowerCase())
          .filter(Boolean);
        return keys.length ? keys : undefined;
      }
      return undefined;
    };

    entry.loadAfter = extractIds(obj.loadAfter);
    entry.loadBefore = extractIds(obj.loadBefore);
    entry.incompatibleWith = extractIds(obj.incompatibleWith);

    const readBoolField = (field: unknown): { value?: boolean; comment?: string } => {
      if (typeof field === 'boolean') return { value: field };
      if (field && typeof field === 'object') {
        const rec = field as Record<string, unknown>;
        return {
          value: Boolean(rec.value),
          comment: typeof rec.comment === 'string' ? rec.comment : undefined,
        };
      }
      return {};
    };

    const top = readBoolField(obj.loadTop);
    const bottom = readBoolField(obj.loadBottom);
    if (top.value) entry.loadTop = true;
    if (bottom.value) entry.loadBottom = true;
    if (top.comment || bottom.comment) {
      entry.comment = top.comment || bottom.comment;
    }

    if (
      entry.loadAfter ||
      entry.loadBefore ||
      entry.incompatibleWith ||
      entry.loadTop ||
      entry.loadBottom
    ) {
      out[key.toLowerCase()] = entry;
    }
  }
  return out;
}

export function loadRimSortDbs(params: {
  rimSortDataPath: string;
  gameMajorMinor: string;
  enabled: boolean;
}): RimSortDbs {
  const empty: RimSortDbs = {
    communityRules: {},
    steamByWorkshopId: {},
    steamByPackageId: {},
    noVersionWarning: new Set(),
    replacementsByPackageId: {},
    replacementsByWorkshopId: {},
    rimSortUserRules: {},
    ignoredMods: new Set(),
    status: {
      enabled: params.enabled,
      communityRulesCount: 0,
      steamDbCount: 0,
      noVersionWarningCount: 0,
      useThisInsteadCount: 0,
      rimSortUserRulesCount: 0,
      rimSortModlistsCount: 0,
      warnings: [],
    },
  };

  if (!params.enabled || !params.rimSortDataPath || !fs.existsSync(params.rimSortDataPath)) {
    return empty;
  }

  const dbsDir = path.join(params.rimSortDataPath, 'dbs');

  const communityPath = path.join(dbsDir, 'Community-Rules-Database', 'communityRules.json');
  if (fs.existsSync(communityPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(communityPath, 'utf8')) as {
        rules?: Record<string, unknown>;
      };
      if (parsed.rules && typeof parsed.rules === 'object') {
        empty.communityRules = normalizeRulesMap(parsed.rules);
        empty.status.communityRulesCount = Object.keys(empty.communityRules).length;
      }
    } catch (err) {
      empty.status.warnings.push(`Failed to load communityRules.json: ${(err as Error).message}`);
    }
  }

  const steamDbPath = path.join(dbsDir, 'Steam-Workshop-Database', 'steamDB.json');
  if (fs.existsSync(steamDbPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(steamDbPath, 'utf8')) as {
        database?: Record<string, Record<string, unknown>>;
      };
      if (raw.database && typeof raw.database === 'object') {
        for (const [wsId, item] of Object.entries(raw.database)) {
          if (!item || typeof item !== 'object') continue;
          const pkgId =
            typeof item.packageId === 'string'
              ? item.packageId
              : typeof item.packageid === 'string'
                ? item.packageid
                : undefined;
          const pkgLower = pkgId ? pkgId.trim().toLowerCase() : undefined;
          const deps: SteamDbEntry['dependencies'] = [];
          if (item.dependencies && typeof item.dependencies === 'object') {
            for (const [depWsId, depVal] of Object.entries(
              item.dependencies as Record<string, unknown>
            )) {
              if (Array.isArray(depVal)) {
                deps.push({
                  workshopId: depWsId,
                  name: typeof depVal[0] === 'string' ? depVal[0] : depWsId,
                  url:
                    typeof depVal[1] === 'string'
                      ? depVal[1]
                      : makeSteamWebUrl(depWsId),
                });
              }
            }
          }
          const compact: SteamDbEntry = {
            workshopId: wsId,
            packageId: pkgId,
            packageIdLower: pkgLower,
            name:
              typeof item.name === 'string'
                ? item.name
                : typeof item.steamName === 'string'
                  ? item.steamName
                  : undefined,
            url: typeof item.url === 'string' ? item.url : undefined,
            authors: typeof item.authors === 'string' ? item.authors : undefined,
            dependencies: deps,
          };
          empty.steamByWorkshopId[wsId] = compact;
          if (pkgLower && !empty.steamByPackageId[pkgLower]) {
            empty.steamByPackageId[pkgLower] = compact;
          }
        }
        empty.status.steamDbCount = Object.keys(empty.steamByWorkshopId).length;
      }
    } catch (err) {
      empty.status.warnings.push(`Failed to load steamDB.json: ${(err as Error).message}`);
    }
  }

  const nvwPath = path.join(dbsDir, 'NoVersionWarning', params.gameMajorMinor, 'ModIdsToFix.xml');
  if (fs.existsSync(nvwPath)) {
    try {
      const parsed = xmlParser.parse(safeXml(fs.readFileSync(confinedFile(path.dirname(nvwPath), nvwPath, 4 * 1024 ** 2), 'utf8'))) as {
        ModIdsToFix?: { li?: string[] };
      };
      const list = parsed.ModIdsToFix?.li || [];
      for (const item of list) {
        if (typeof item === 'string' && item.trim()) {
          empty.noVersionWarning.add(item.trim().toLowerCase());
        }
      }
      empty.status.noVersionWarningCount = empty.noVersionWarning.size;
    } catch (err) {
      empty.status.warnings.push(`Failed to load NoVersionWarning XML: ${(err as Error).message}`);
    }
  }

  const utiPath = path.join(dbsDir, 'UseThisInstead', 'replacements.json');
  if (fs.existsSync(utiPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(utiPath, 'utf8')) as {
        rules?: Array<Record<string, unknown>>;
      };
      const rawByWs = new Map<string, ReplacementHint>();
      const allHints: ReplacementHint[] = [];

      for (const r of parsed.rules || []) {
        const oldPkg = typeof r.oldPackageId === 'string' ? r.oldPackageId.trim().toLowerCase() : '';
        const oldWs = typeof r.oldWorkshopId === 'string' ? r.oldWorkshopId.trim() : '';
        const newWs = typeof r.newWorkshopId === 'string' ? r.newWorkshopId.trim() : '';
        if (!newWs) continue;
        const hint: ReplacementHint = {
          oldPackageIdLower: oldPkg,
          oldWorkshopId: oldWs || undefined,
          newWorkshopId: newWs,
          newName: typeof r.newName === 'string' ? r.newName : newWs,
          newAuthor: typeof r.newAuthor === 'string' ? r.newAuthor : '',
          newPackageId: typeof r.newPackageId === 'string' ? r.newPackageId : '',
          newVersions: Array.isArray(r.newVersions)
            ? r.newVersions.map((v) => String(v))
            : [],
          steamWebUrl: makeSteamWebUrl(newWs),
          steamClientUrl: makeSteamClientUrl(newWs),
        };
        allHints.push(hint);
        if (oldWs) rawByWs.set(oldWs, hint);
      }

      const resolveChain = (startHint: ReplacementHint): ReplacementHint => {
        let curr = startHint;
        const seen = new Set<string>(startHint.oldWorkshopId ? [startHint.oldWorkshopId] : []);
        while (curr.newWorkshopId && rawByWs.has(curr.newWorkshopId) && !seen.has(curr.newWorkshopId)) {
          seen.add(curr.newWorkshopId);
          const next = rawByWs.get(curr.newWorkshopId)!;
          curr = {
            ...next,
            oldPackageIdLower: startHint.oldPackageIdLower,
            oldWorkshopId: startHint.oldWorkshopId,
          };
        }
        return curr;
      };

      for (const hint of allHints) {
        const resolved = resolveChain(hint);
        if (resolved.oldWorkshopId) {
          empty.replacementsByWorkshopId[resolved.oldWorkshopId] = resolved;
        }
        if (resolved.oldPackageIdLower && !empty.replacementsByPackageId[resolved.oldPackageIdLower]) {
          empty.replacementsByPackageId[resolved.oldPackageIdLower] = resolved;
        }
      }
      empty.status.useThisInsteadCount = (parsed.rules || []).length;
    } catch (err) {
      empty.status.warnings.push(`Failed to load UseThisInstead JSON: ${(err as Error).message}`);
    }
  }

  const userRulesPath = path.join(dbsDir, 'userRules.json');
  if (fs.existsSync(userRulesPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(userRulesPath, 'utf8')) as {
        rules?: Record<string, unknown>;
      };
      if (parsed.rules && typeof parsed.rules === 'object') {
        empty.rimSortUserRules = normalizeRulesMap(parsed.rules);
        empty.status.rimSortUserRulesCount = Object.keys(empty.rimSortUserRules).length;
      }
    } catch {
      // ignore
    }
  }

  const ignorePath = path.join(dbsDir, 'ignore.json');
  if (fs.existsSync(ignorePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(ignorePath, 'utf8')) as {
        ignored_mods?: string[];
      };
      for (const m of parsed.ignored_mods || []) {
        if (typeof m === 'string' && m.trim()) empty.ignoredMods.add(m.trim().toLowerCase());
      }
    } catch {
      // ignore
    }
  }

  const modlistsDir = path.join(params.rimSortDataPath, 'modlists');
  if (fs.existsSync(modlistsDir)) {
    try {
      empty.status.rimSortModlistsCount = fs
        .readdirSync(modlistsDir)
        .filter((f) => f.toLowerCase().endsWith('.xml')).length;
    } catch {
      // ignore
    }
  }

  return empty;
}

export function readRimSortModLists(rimSortDataPath: string): ModListEntry[] {
  const modlistsDir = path.join(rimSortDataPath, 'modlists');
  if (!fs.existsSync(modlistsDir)) return [];
  const entries: ModListEntry[] = [];
  const files = fs.readdirSync(modlistsDir).filter((f) => f.toLowerCase().endsWith('.xml'));
  for (const file of files) {
    const full = path.join(modlistsDir, file);
    try {
      const stat = fs.statSync(full);
      const parsed = parseModsConfigXmlContent(fs.readFileSync(full, 'utf8'));
      const baseName = file.replace(/\.xml$/i, '');
      entries.push({
        id: `rimsort:${baseName}`,
        name: baseName,
        description: `Imported from RimSort (${file})`,
        tags: ['RimSort'],
        gameVersion: parsed.version,
        activeMods: parsed.activeMods,
        createdAt: stat.birthtime.toISOString(),
        updatedAt: stat.mtime.toISOString(),
        source: 'rimsort',
      });
    } catch {
      // ignore unreadable modlist
    }
  }
  return entries;
}
