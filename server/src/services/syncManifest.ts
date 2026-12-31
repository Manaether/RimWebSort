import fs from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import { z } from 'zod';
import {
  CORE_ID, OFFICIAL_SET, SYNC_LIST_FORMAT, isMultiplayerFix, parseGitHubRepoSlug, safeXml,
  type AppSettings, type ModRecord, type SyncListLocation, type SyncListManifest, type SyncListMod, type SyncSteamMod,
} from '#shared';
import { confinedFile, safeName } from '../security/filesystem.js';
import { download, sourceTrust } from '../security/downloads.js';
import { privateGithubFetch } from './privateGithub.js';
import { MPCOMPAT_META_FILE } from './mpCompatRepo.js';
import { resolveAboutXmlPath } from '../parsers/aboutParser.js';

const label = z.string().trim().min(1).max(200).regex(/^[^\x00-\x1f]+$/);
const commit = z.string().regex(/^[a-f0-9]{40}$/i).transform(s => s.toLowerCase());
const repo = z.string().trim().max(220).transform(s => parseGitHubRepoSlug(s)?.slug ?? '')
  .refine(s => !!s && s.split('/').every(part => !part.startsWith('.')), 'Enter a GitHub owner/repository.');
const branch = z.string().trim().min(1).max(150).regex(/^[a-zA-Z0-9._/-]+$/)
  .refine(s => !s.includes('..') && s.split('/').every(part => safeName(part) && !part.startsWith('.')), 'Invalid branch.');
const folder = z.string().min(1).max(200).refine(s => safeName(s) && !s.startsWith('.') && s === s.trim());
export const locationSchema = z.strictObject({
  repo, branch, pin: commit.optional(),
  path: z.string().trim().max(400).refine(s => /\.json$/i.test(s)
    && s.split('/').every(part => folder.safeParse(part).success), 'Enter a repository-relative JSON path.'),
  id: z.uuid().optional(),
});
export const subscriptionSchema = locationSchema.extend({ id: z.uuid(), name: label.optional(), lastCommit: commit.optional() });
const base = { packageId: z.string().trim().min(1).max(256).regex(/^[a-zA-Z0-9_.-]+$/).toLowerCase(), name: label };
const gitSource = { ...base, repo, branch, folderName: folder, commit };
const schema = z.strictObject({
  format: z.literal(SYNC_LIST_FORMAT), name: label, gameVersion: z.string().max(100),
  mods: z.array(z.discriminatedUnion('source', [
    z.strictObject({ ...base, source: z.literal('official') }),
    z.strictObject({ ...base, source: z.literal('workshop'), workshopId: z.string().regex(/^[1-9]\d{0,19}$/),
      manifest: z.string().regex(/^\d{1,20}$/).optional(), version: label.optional() }),
    z.strictObject({ ...gitSource, source: z.literal('local') }),
    z.strictObject({ ...gitSource, source: z.literal('multiplayer') }),
  ])).min(1).max(3000),
});

export function parseList(input: unknown): SyncListManifest {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Error('Invalid synced list at ' + (issue.path.join('.') || 'root') + '. Export a fresh RimWebSort JSON list.');
  }
  const ids = new Set<string>(), destinations = new Set<string>();
  for (const mod of result.data.mods) {
    if (ids.has(mod.packageId)) throw new Error('Duplicate package in list: ' + mod.packageId);
    ids.add(mod.packageId);
    if ((mod.source === 'official') !== OFFICIAL_SET.has(mod.packageId)) {
      throw new Error('Invalid source for ' + mod.packageId);
    }
    if (mod.source === 'official') continue;
    const target = mod.source === 'workshop' ? 'steam:' + mod.workshopId : 'mods:' + mod.folderName.toLowerCase();
    if (destinations.has(target)) throw new Error('Duplicate mod destination for ' + mod.name);
    destinations.add(target);
  }
  if (!ids.has(CORE_ID)) throw new Error('The synced list must include RimWorld Core.');
  return result.data;
}

export async function resolveList(dataDir: string, location: SyncListLocation, network: typeof fetch, signal?: AbortSignal) {
  const { repo, path: file, branch, pin } = location;
  if (sourceTrust(dataDir, repo, branch) === 'blocked') throw new Error('List repository is blocked in Security.');
  const reader = privateGithubFetch(dataDir, repo, branch, network);
  const revision = pin ?? commit.parse(JSON.parse((await download(
    'https://api.github.com/repos/' + repo + '/commits/' + encodeURIComponent(branch), reader, 4 * 1024 ** 2, signal,
  )).toString('utf8')).sha);
  const url = 'https://raw.githubusercontent.com/' + repo + '/' + revision + '/' + file.split('/').map(encodeURIComponent).join('/');
  const bytes = await download(url, reader, 2 * 1024 ** 2, signal);
  let input: unknown;
  try { input = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')); }
  catch { throw new Error('That repository file is not valid JSON. Export a synced list from RimWebSort.'); }
  return { manifest: parseList(input), revision };
}

function installedManifests(workshop: string) {
  const builds = new Map<string, string>();
  if (!workshop) return builds;
  try {
    const root = path.resolve(workshop, '../..');
    const file = confinedFile(root, path.join(root, 'appworkshop_294100.acf'), 32 * 1024 ** 2);
    const text = fs.readFileSync(file, 'utf8').split('"WorkshopItemsInstalled"')[1]?.split('"WorkshopItemDetails"')[0];
    for (const match of text?.matchAll(/"(\d+)"\s*\{([^{}]*)\}/g) ?? []) {
      const id = /"manifest"\s*"(\d+)"/.exec(match[2])?.[1];
      if (id) builds.set(match[1], id);
    }
  } catch { /* Custom libraries may lack Steam's appworkshop file. */ }
  return builds;
}

const parser = new XMLParser({ parseTagValue: false, maxNestedTags: 96 });
function workshopVersion(mod: ModRecord) {
  const file = resolveAboutXmlPath(mod.path);
  if (!file) return;
  const xml = fs.readFileSync(confinedFile(mod.path, file, 4 * 1024 ** 2), 'utf8');
  const version = parser.parse(safeXml(xml))?.ModMetaData?.modVersion;
  return typeof version === 'string' ? version.trim() || undefined : undefined;
}

export function localReceipt(mod: Pick<ModRecord, 'path' | 'folderName'>) {
  const filename = path.join(mod.path, MPCOMPAT_META_FILE);
  try {
    const data = JSON.parse(fs.readFileSync(confinedFile(mod.path, filename, 16 * 1024), 'utf8'));
    const parsed = z.object({ repo, branch, folderName: folder, commitSha: commit,
      scope: z.enum(['local', 'multiplayer']).optional() }).parse(data);
    if (parsed.folderName === mod.folderName) return parsed;
  } catch { /* Unmanaged mod. Never guess its repository or commit. */ }
}

export function exportManifest(name: string, ids: string[], library: ModRecord[], gameVersion: string, settings: AppSettings) {
  const builds = installedManifests(settings.workshopPath);
  const mods: SyncListMod[] = ids.map(id => {
    const matches = library.filter(m => m.packageIdLower === id.toLowerCase());
    if (matches.length !== 1) throw new Error('Resolve missing or duplicate copies of ' + id + ' before exporting.');
    const m = matches[0];
    const base = { name: m.name, packageId: m.packageIdLower };
    if (m.source === 'official') return { ...base, source: 'official' };
    if (m.source === 'workshop') {
      if (!m.workshopId) throw new Error('Missing Workshop ID for ' + m.name);
      return { ...base, source: 'workshop', workshopId: m.workshopId, version: workshopVersion(m), manifest: builds.get(m.workshopId) };
    }
    const meta = localReceipt(m);
    if (!meta) throw new Error(m.name + ' has no verified repository commit. Install it through Local Mods or Multiplayer before exporting.');
    const configured = settings.mpCompatRepos?.some(r => r.repo.toLowerCase() === meta.repo.toLowerCase() && r.branch === meta.branch);
    const source = meta.scope ?? (configured || isMultiplayerFix(m, new Set()) ? 'multiplayer' : 'local');
    return { ...base, source, repo: meta.repo, branch: meta.branch, folderName: m.folderName, commit: meta.commitSha };
  });
  const manifest = parseList({ format: SYNC_LIST_FORMAT, name, gameVersion, mods });
  checkRequiredMods(manifest, library);
  return manifest;
}

function checkRequiredMods(manifest: SyncListManifest, library: ModRecord[]) {
  const active = new Set(manifest.mods.map(m => m.packageId));
  for (const mod of library) {
    if (!active.has(mod.packageIdLower)) continue;
    for (const dep of mod.dependencies) {
      if (dep.packageIdLower && !active.has(dep.packageIdLower))
        throw new Error(mod.name + ' requires ' + dep.packageIdLower + '. Add it to the shared list and export again.');
    }
  }
}

export function checkLibrary(manifest: SyncListManifest, library: ModRecord[], settings: AppSettings, gameVersion: string, final: boolean) {
  const warnings: string[] = [];
  if (manifest.gameVersion && gameVersion && manifest.gameVersion !== gameVersion)
    warnings.push('RimWorld version differs. List ' + manifest.gameVersion + ', installed ' + gameVersion + '.');
  const builds = installedManifests(settings.workshopPath);
  if (!builds.size && manifest.mods.some(m => m.source === 'workshop'))
    warnings.push('Steam build records are unavailable. Check that the configured Workshop folder is the library Steam updates.');
  for (const mod of manifest.mods) {
    const matches = library.filter(m => m.packageIdLower === mod.packageId);
    const found = matches[0];
    if (matches.length > 1) throw new Error('Resolve duplicate copies of ' + mod.name + ' and review again.');
    if (!found) {
      if (mod.source === 'official' || final) throw new Error('Required mod is missing: ' + mod.name);
      continue;
    }
    if (mod.source === 'official') {
      if (found.source !== 'official') throw new Error('Expected official content for ' + mod.name);
    } else if (mod.source === 'workshop') {
      if (found.source !== 'workshop' || found.workshopId !== mod.workshopId) throw new Error('Conflicting source for ' + mod.name);
      compareSteam(mod, found, builds, warnings);
    } else if (found.source !== 'local' || found.folderName !== mod.folderName) {
      throw new Error('A different copy of ' + mod.name + ' already exists. No mods were removed.');
    }
  }
  if (final) checkRequiredMods(manifest, library);
  return warnings;
}

function compareSteam(mod: SyncSteamMod, current: ModRecord, builds: Map<string, string>, warnings: string[]) {
  const version = workshopVersion(current);
  const build = builds.get(mod.workshopId);
  if (mod.version && mod.version !== version) warnings.push(mod.name + ' version: list ' + mod.version + ', installed ' + (version ?? 'unknown') + '.');
  if (mod.manifest && mod.manifest !== build) warnings.push(mod.name + ' Steam build: list ' + mod.manifest + ', installed ' + (build ?? 'unknown') + '.');
}
