import {
  DEFAULT_MPCOMPAT_BRANCH,
  DEFAULT_MPCOMPAT_REPO,
  DEFAULT_MPCOMPAT_REPOS,
  normalizeMpCompatRepos,
  STEAM_APP_ID,
} from '#shared';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { resolvePlayerLogPath } from './engine/logAnalyzer.js';
import type { AppSettings, BisectSession, ModGroupsByProfile, ModHistoryFile, ModListEntry, ModPack, ModUserMeta, UserRulesFile } from './types.js';

export const PROJECT_ROOT = path.dirname(createRequire(import.meta.url).resolve('#manifest'));
export const DEFAULT_DATA_DIR = path.join(PROJECT_ROOT, 'data');

function existingOrFallback(candidates: string[], fallback: string): string {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return fallback;
}

function parseSteamLibraryFolders(vdfPath: string): string[] {
  const libs: string[] = [];
  if (!fs.existsSync(vdfPath)) return libs;
  try {
    const content = fs.readFileSync(vdfPath, 'utf8');
    const regex = /"path"\s+"([^"]+)"/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(content)) !== null) {
      const normalized = match[1].replace(/\\\\/g, '\\');
      if (normalized && !libs.includes(normalized)) {
        libs.push(normalized);
      }
    }
  } catch {
    // Ignore malformed VDF
  }
  return libs;
}

export function detectDefaultSettings(): AppSettings {
  const home = os.homedir();
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const steamCandidates = [
    path.join(programFilesX86, 'Steam'),
    'C:\\Steam',
    'D:\\Steam',
    'D:\\SteamLibrary',
    'E:\\SteamLibrary',
  ];

  const libraries = new Set<string>();
  for (const root of steamCandidates) {
    if (fs.existsSync(root)) libraries.add(root);
    const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf');
    for (const lib of parseSteamLibraryFolders(vdf)) {
      libraries.add(lib);
    }
  }

  const rwCandidates: string[] = [];
  const wsCandidates: string[] = [];
  for (const lib of libraries) {
    rwCandidates.push(path.join(lib, 'steamapps', 'common', 'RimWorld'));
    wsCandidates.push(path.join(lib, 'steamapps', 'workshop', 'content', STEAM_APP_ID));
  }

  const rimWorldPath = existingOrFallback(
    rwCandidates,
    path.join(programFilesX86, 'Steam', 'steamapps', 'common', 'RimWorld')
  );
  const workshopPath = existingOrFallback(
    wsCandidates,
    path.join(programFilesX86, 'Steam', 'steamapps', 'workshop', 'content', STEAM_APP_ID)
  );
  const localModsPath = path.join(rimWorldPath, 'Mods');

  const localLowBase = path.join(home, 'AppData', 'LocalLow', 'Ludeon Studios', 'RimWorld by Ludeon Studios');
  const configPath = path.join(localLowBase, 'Config', 'ModsConfig.xml');
  const savesPath = path.join(localLowBase, 'Saves');
  const playerLogPath = resolvePlayerLogPath(path.join(localLowBase, 'Logs', 'Player.log'), {
    configPath,
  });

  const rimSortCandidates = [
    path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'RimSort'),
    path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'RimSort'),
  ];
  const rimSortDataPath = existingOrFallback(rimSortCandidates, rimSortCandidates[0]);

  return {
    autoUpdateApp: false,
    autoRefreshLibrary: false,
    rimWorldPath,
    workshopPath,
    localModsPath,
    configPath,
    savesPath,
    playerLogPath,
    rimSortDataPath,
    useRimSortDbs: true,
    launchMode: 'steam',
    launchArgs: '',
    tieBreaker: 'preserveOrder',
    mpCompatRepo: DEFAULT_MPCOMPAT_REPO,
    mpCompatBranch: DEFAULT_MPCOMPAT_BRANCH,
    mpCompatRepos: DEFAULT_MPCOMPAT_REPOS.map((r) => ({ ...r })),
    localModRepos: [],
  };
}

export function readRimWorldVersion(rimWorldPath: string): { full: string; majorMinor: string } {
  const versionFile = path.join(rimWorldPath, 'Version.txt');
  try {
    if (fs.existsSync(versionFile)) {
      const full = fs.readFileSync(versionFile, 'utf8').trim();
      const match = full.match(/^(\d+\.\d+)/);
      return {
        full,
        majorMinor: match ? match[1] : '1.7',
      };
    }
  } catch {
    // fallback below
  }
  return { full: '1.7', majorMinor: '1.7' };
}

export function ensureDir(dirPath: string): void {
  fs.mkdirSync(dirPath, { recursive: true });
}

export function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', flag: 'wx' });
  fs.renameSync(tmpPath, filePath);
}

export class DataStore {
  public readonly dataDir: string;

  constructor(dataDir = DEFAULT_DATA_DIR) {
    this.dataDir = dataDir;
    ensureDir(this.dataDir);
    ensureDir(path.join(this.dataDir, 'backups'));
  }

  getSettings(): AppSettings {
    const defaults = detectDefaultSettings();
    const saved = readJsonSafe<Partial<AppSettings>>(path.join(this.dataDir, 'settings.json'), {});
    const merged: AppSettings = { ...defaults, ...saved };
    merged.localModRepos = normalizeMpCompatRepos(saved.localModRepos ?? []);
    merged.mpCompatRepos = normalizeMpCompatRepos(
      saved.mpCompatRepos,
      saved.mpCompatRepo,
      saved.mpCompatBranch
    );
    return merged;
  }

  saveSettings(settings: AppSettings): AppSettings {
    writeJsonAtomic(path.join(this.dataDir, 'settings.json'), settings);
    return settings;
  }

  getModLists(): ModListEntry[] {
    return readJsonSafe<ModListEntry[]>(path.join(this.dataDir, 'modlists.json'), []);
  }

  saveModLists(lists: ModListEntry[]): void {
    writeJsonAtomic(path.join(this.dataDir, 'modlists.json'), lists);
  }

  getUserRules(): UserRulesFile {
    return readJsonSafe<UserRulesFile>(path.join(this.dataDir, 'user-rules.json'), {
      rules: {},
      ignoredMods: [],
    });
  }

  saveUserRules(rules: UserRulesFile): void {
    writeJsonAtomic(path.join(this.dataDir, 'user-rules.json'), rules);
  }

  getModMeta(): Record<string, ModUserMeta> {
    return readJsonSafe<Record<string, ModUserMeta>>(path.join(this.dataDir, 'mod-meta.json'), {});
  }

  saveModMeta(meta: Record<string, ModUserMeta>): void {
    writeJsonAtomic(path.join(this.dataDir, 'mod-meta.json'), meta);
  }

  getModGroups(): ModGroupsByProfile {
    return readJsonSafe<ModGroupsByProfile>(path.join(this.dataDir, 'mod-groups.json'), {});
  }

  saveModGroups(groups: ModGroupsByProfile): void {
    writeJsonAtomic(path.join(this.dataDir, 'mod-groups.json'), groups);
  }

  getModPacks(): ModPack[] {
    return readJsonSafe<ModPack[]>(path.join(this.dataDir, 'mod-packs.json'), []);
  }

  saveModPacks(packs: ModPack[]): void {
    writeJsonAtomic(path.join(this.dataDir, 'mod-packs.json'), packs);
  }

  getModHistory(): ModHistoryFile {
    return readJsonSafe<ModHistoryFile>(path.join(this.dataDir, 'mod-history.json'), {
      entries: {},
      previousScanChanges: [],
    });
  }

  saveModHistory(history: ModHistoryFile): void {
    writeJsonAtomic(path.join(this.dataDir, 'mod-history.json'), history);
  }

  getBisect(): BisectSession | null {
    return readJsonSafe<BisectSession | null>(path.join(this.dataDir, 'bisect.json'), null);
  }

  saveBisect(session: BisectSession | null): void {
    writeJsonAtomic(path.join(this.dataDir, 'bisect.json'), session);
  }
}
