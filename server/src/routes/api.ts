import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { DataStore, readRimWorldVersion } from '../config.js';
import { resolveAboutXmlPath, resolvePreviewPath, scanAllMods } from '../parsers/aboutParser.js';
import {
  listBackups,
  parseModsConfigXmlContent,
  readModsConfig,
  restoreBackup,
  saveModsConfigWithBackup,
  serializeModsConfigXml,
} from '../parsers/modsConfigParser.js';
import { loadRimSortDbs, readRimSortModLists } from '../parsers/rimsortDbLoader.js';
import { listSaveFiles, parseSaveFileMeta } from '../parsers/saveParser.js';
import { runDiagnostics } from '../engine/diagnostics.js';
import { sortLoadOrder } from '../engine/sorter.js';
import { parsePlayerLog } from '../engine/logAnalyzer.js';
import { startBisectSession, stepBisectSession } from '../engine/bisect.js';
import { runSteamUgcAction } from '../engine/steamworks.js';
import type {
  AppSettings,
  BrokenModFolder,
  ModListEntry,
  ModRecord,
  ModsConfigData,
  RimSortDbs,
} from '../types.js';

interface CachedState {
  mods: ModRecord[];
  catalogById: Record<string, ModRecord>;
  modsByKey: Record<string, ModRecord>;
  brokenFolders: BrokenModFolder[];
  rimSortDbs: RimSortDbs;
  gameVersion: { full: string; majorMinor: string };
}

function isWithinRoot(targetPath: string, rootDir: string): boolean {
  if (!rootDir) return false;
  const resolvedTarget = path.resolve(targetPath).toLowerCase();
  const resolvedRoot = path.resolve(rootDir).toLowerCase();
  return resolvedTarget === resolvedRoot || resolvedTarget.startsWith(resolvedRoot + path.sep);
}

function openPathWithShell(targetPath: string): void {
  if (process.platform === 'win32') {
    execFile('explorer.exe', [targetPath]);
  } else if (process.platform === 'darwin') {
    execFile('open', [targetPath]);
  } else {
    execFile('xdg-open', [targetPath]);
  }
}

export function createApiRouter(store: DataStore): Router {
  const router = Router();
  let cache: CachedState | null = null;

  const rebuildCache = (): CachedState => {
    const settings = store.getSettings();
    const gameVersion = readRimWorldVersion(settings.rimWorldPath);
    const scanned = scanAllMods({
      rimWorldPath: settings.rimWorldPath,
      localModsPath: settings.localModsPath,
      workshopPath: settings.workshopPath,
      gameMajorMinor: gameVersion.majorMinor,
    });
    const modsByKey: Record<string, ModRecord> = {};
    for (const mod of scanned.mods) {
      modsByKey[mod.modKey] = mod;
    }
    const rimSortDbs = loadRimSortDbs({
      rimSortDataPath: settings.rimSortDataPath,
      gameMajorMinor: gameVersion.majorMinor,
      enabled: settings.useRimSortDbs,
    });
    cache = {
      mods: scanned.mods,
      catalogById: scanned.catalogById,
      modsByKey,
      brokenFolders: scanned.brokenFolders,
      rimSortDbs,
      gameVersion,
    };
    return cache;
  };

  const getState = (): CachedState => cache || rebuildCache();

  const getAllowedModRoots = (settings: AppSettings): string[] => [
    path.join(settings.rimWorldPath, 'Data'),
    settings.localModsPath,
    settings.workshopPath,
  ];

  router.get('/bootstrap', (_req: Request, res: Response) => {
    const settings = store.getSettings();
    const state = getState();
    const modsConfig = readModsConfig(settings.configPath);
    const userRules = store.getUserRules();
    const modMeta = store.getModMeta();
    const modLists = store.getModLists();
    const diagnostics = runDiagnostics({
      activeIds: modsConfig.activeMods,
      catalogById: state.catalogById,
      gameMajorMinor: state.gameVersion.majorMinor,
      rimSortDbs: state.rimSortDbs,
      userRules,
    });

    res.json({
      gameVersion: state.gameVersion,
      mods: state.mods,
      brokenFolders: state.brokenFolders,
      modsConfig,
      diagnostics,
      userRules,
      modMeta,
      modLists,
      rimSortDbStatus: state.rimSortDbs.status,
      settings,
      bisect: store.getBisect(),
    });
  });

  router.post('/refresh', (_req: Request, res: Response) => {
    const settings = store.getSettings();
    const state = rebuildCache();
    const modsConfig = readModsConfig(settings.configPath);
    const userRules = store.getUserRules();
    const diagnostics = runDiagnostics({
      activeIds: modsConfig.activeMods,
      catalogById: state.catalogById,
      gameMajorMinor: state.gameVersion.majorMinor,
      rimSortDbs: state.rimSortDbs,
      userRules,
    });
    res.json({
      gameVersion: state.gameVersion,
      mods: state.mods,
      brokenFolders: state.brokenFolders,
      modsConfig,
      diagnostics,
      rimSortDbStatus: state.rimSortDbs.status,
    });
  });

  router.get('/preview/:modKey', (req: Request, res: Response) => {
    const state = getState();
    const modKey = decodeURIComponent(String(req.params.modKey || ''));
    const mod = state.modsByKey[modKey] || state.catalogById[modKey.toLowerCase()];
    if (!mod) {
      res.status(404).send('Mod not found');
      return;
    }
    const previewPath = resolvePreviewPath(mod.path);
    if (!previewPath || !fs.existsSync(previewPath)) {
      res.status(404).send('No preview');
      return;
    }
    res.sendFile(path.resolve(previewPath));
  });

  const activeIdsSchema = z.object({
    activeIds: z.array(z.string()),
    tieBreaker: z.enum(['preserveOrder', 'alphabetical']).optional(),
  });

  router.post('/diagnostics', (req: Request, res: Response) => {
    const parsed = activeIdsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const state = getState();
    const userRules = store.getUserRules();
    const diagnostics = runDiagnostics({
      activeIds: parsed.data.activeIds,
      catalogById: state.catalogById,
      gameMajorMinor: state.gameVersion.majorMinor,
      rimSortDbs: state.rimSortDbs,
      userRules,
    });
    res.json(diagnostics);
  });

  router.post('/sort/preview', (req: Request, res: Response) => {
    const parsed = activeIdsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const settings = store.getSettings();
    const state = getState();
    const userRules = store.getUserRules();
    const result = sortLoadOrder({
      activeIds: parsed.data.activeIds,
      catalogById: state.catalogById,
      rimSortDbs: state.rimSortDbs,
      userRules,
      tieBreaker: parsed.data.tieBreaker || settings.tieBreaker,
    });
    const beforeDiag = runDiagnostics({
      activeIds: parsed.data.activeIds,
      catalogById: state.catalogById,
      gameMajorMinor: state.gameVersion.majorMinor,
      rimSortDbs: state.rimSortDbs,
      userRules,
    });
    const afterDiag = runDiagnostics({
      activeIds: result.sortedIds,
      catalogById: state.catalogById,
      gameMajorMinor: state.gameVersion.majorMinor,
      rimSortDbs: state.rimSortDbs,
      userRules,
    });
    const remainingLoadOrderIssues = afterDiag.issues.filter((i) => i.category === 'load_order');
    res.json({
      ...result,
      beforeLoadOrderIssues: beforeDiag.counts.loadOrder,
      afterLoadOrderIssues: afterDiag.counts.loadOrder,
      remainingLoadOrderIssues,
    });
  });

  const saveConfigSchema = z.object({
    activeMods: z.array(z.string()),
    knownExpansions: z.array(z.string()).optional(),
  });

  router.post('/mods-config/save', (req: Request, res: Response) => {
    const parsed = saveConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const settings = store.getSettings();
    const state = getState();
    const existing = readModsConfig(settings.configPath);
    const knownExpansions =
      parsed.data.knownExpansions ??
      (existing.knownExpansions.length > 0
        ? existing.knownExpansions
        : state.mods
            .filter((m) => m.source === 'official' && m.packageIdLower !== 'ludeon.rimworld')
            .map((m) => m.packageIdLower));

    const payload: ModsConfigData = {
      version: state.gameVersion.full || existing.version,
      activeMods: parsed.data.activeMods.map((id) => id.toLowerCase()),
      knownExpansions,
    };

    const result = saveModsConfigWithBackup({
      configPath: settings.configPath,
      backupsDir: path.join(store.dataDir, 'backups'),
      data: payload,
    });

    res.json({ ok: true, modsConfig: payload, backupFilename: result.backupFilename });
  });

  router.get('/backups', (_req: Request, res: Response) => {
    res.json(listBackups(path.join(store.dataDir, 'backups')));
  });

  router.post('/backups/:filename/restore', (req: Request, res: Response) => {
    const settings = store.getSettings();
    try {
      const restored = restoreBackup({
        backupsDir: path.join(store.dataDir, 'backups'),
        filename: String(req.params.filename || ''),
        configPath: settings.configPath,
      });
      res.json({ ok: true, modsConfig: restored });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  const modListSchema = z.object({
    name: z.string().min(1).max(120),
    description: z.string().max(1000).default(''),
    tags: z.array(z.string()).default([]),
    activeMods: z.array(z.string()),
    gameVersion: z.string().optional(),
  });

  router.get('/modlists', (_req: Request, res: Response) => {
    res.json(store.getModLists());
  });

  router.post('/modlists', (req: Request, res: Response) => {
    const parsed = modListSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const state = getState();
    const now = new Date().toISOString();
    const entry: ModListEntry = {
      id: `list-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: parsed.data.name.trim(),
      description: parsed.data.description,
      tags: parsed.data.tags,
      gameVersion: parsed.data.gameVersion || state.gameVersion.full,
      activeMods: parsed.data.activeMods.map((id) => id.toLowerCase()),
      createdAt: now,
      updatedAt: now,
      source: 'local',
    };
    const lists = store.getModLists();
    lists.unshift(entry);
    store.saveModLists(lists);
    res.json(entry);
  });

  router.put('/modlists/:id', (req: Request, res: Response) => {
    const parsed = modListSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const lists = store.getModLists();
    const idx = lists.findIndex((l) => l.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Mod list not found' });
      return;
    }
    const updated: ModListEntry = {
      ...lists[idx],
      ...parsed.data,
      activeMods: parsed.data.activeMods
        ? parsed.data.activeMods.map((id) => id.toLowerCase())
        : lists[idx].activeMods,
      updatedAt: new Date().toISOString(),
    };
    lists[idx] = updated;
    store.saveModLists(lists);
    res.json(updated);
  });

  router.delete('/modlists/:id', (req: Request, res: Response) => {
    const lists = store.getModLists();
    const filtered = lists.filter((l) => l.id !== req.params.id);
    store.saveModLists(filtered);
    res.json({ ok: true });
  });

  router.post('/modlists/import-rimsort', (_req: Request, res: Response) => {
    const settings = store.getSettings();
    const imported = readRimSortModLists(settings.rimSortDataPath);
    const existing = store.getModLists();
    const existingIds = new Set(existing.map((l) => l.id));
    let added = 0;
    for (const item of imported) {
      if (!existingIds.has(item.id)) {
        existing.push(item);
        added++;
      } else {
        const idx = existing.findIndex((l) => l.id === item.id);
        if (idx !== -1) existing[idx] = item;
      }
    }
    store.saveModLists(existing);
    res.json({ importedCount: imported.length, addedCount: added, lists: existing });
  });

  router.post('/modlists/import-xml', (req: Request, res: Response) => {
    const schema = z.object({ name: z.string().min(1), xml: z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    try {
      const config = parseModsConfigXmlContent(parsed.data.xml);
      const now = new Date().toISOString();
      const entry: ModListEntry = {
        id: `xml-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: parsed.data.name.trim(),
        description: 'Imported from XML',
        tags: ['Imported'],
        gameVersion: config.version,
        activeMods: config.activeMods,
        createdAt: now,
        updatedAt: now,
        source: 'xml',
      };
      const lists = store.getModLists();
      lists.unshift(entry);
      store.saveModLists(lists);
      res.json(entry);
    } catch (err) {
      res.status(400).json({ error: `Invalid XML: ${(err as Error).message}` });
    }
  });

  router.post('/modlists/export', (req: Request, res: Response) => {
    const schema = z.object({
      format: z.enum(['xml', 'markdown', 'text', 'workshopIds']),
      activeMods: z.array(z.string()),
      name: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const state = getState();
    const ids = parsed.data.activeMods.map((id) => id.toLowerCase());

    if (parsed.data.format === 'xml') {
      const xml = serializeModsConfigXml({
        version: state.gameVersion.full,
        activeMods: ids,
        knownExpansions: ids.filter(
          (id) => state.catalogById[id]?.source === 'official' && id !== 'ludeon.rimworld'
        ),
      });
      res.json({ content: xml, mime: 'application/xml' });
      return;
    }

    if (parsed.data.format === 'workshopIds') {
      const wsIds = ids
        .map((id) => state.catalogById[id]?.workshopId || state.rimSortDbs.steamByPackageId[id]?.workshopId)
        .filter(Boolean);
      res.json({ content: wsIds.join('\n'), mime: 'text/plain' });
      return;
    }

    if (parsed.data.format === 'markdown') {
      const lines = [`# ${parsed.data.name || 'RimWorld Mod List'} (${ids.length} mods)`, ''];
      ids.forEach((id, i) => {
        const mod = state.catalogById[id];
        const wsId = mod?.workshopId || state.rimSortDbs.steamByPackageId[id]?.workshopId;
        const name = mod?.name || id;
        const link = wsId
          ? ` — [Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=${wsId})`
          : '';
        lines.push(`${i + 1}. **${name}** (\`${id}\`)${link}`);
      });
      res.json({ content: lines.join('\n'), mime: 'text/markdown' });
      return;
    }

    const lines = ids.map((id, i) => {
      const mod = state.catalogById[id];
      return `${i + 1}. ${mod?.name || id} [${id}]`;
    });
    res.json({ content: lines.join('\n'), mime: 'text/plain' });
  });

  router.get('/saves', (_req: Request, res: Response) => {
    const settings = store.getSettings();
    res.json(listSaveFiles(settings.savesPath));
  });

  router.get('/saves/:filename', (req: Request, res: Response) => {
    const settings = store.getSettings();
    const filename = path.basename(String(req.params.filename || ''));
    const full = path.join(settings.savesPath, filename);
    if (!isWithinRoot(full, settings.savesPath) || !fs.existsSync(full)) {
      res.status(404).json({ error: 'Save file not found' });
      return;
    }
    res.json(parseSaveFileMeta(full));
  });

  router.get('/user-rules', (_req: Request, res: Response) => {
    res.json(store.getUserRules());
  });

  router.put('/user-rules', (req: Request, res: Response) => {
    const schema = z.object({
      rules: z.record(
        z.object({
          loadAfter: z.array(z.string()).optional(),
          loadBefore: z.array(z.string()).optional(),
          loadTop: z.boolean().optional(),
          loadBottom: z.boolean().optional(),
          incompatibleWith: z.array(z.string()).optional(),
          comment: z.string().optional(),
        })
      ),
      ignoredMods: z.array(z.string()).default([]),
      ignoredReplacements: z.array(z.string()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    store.saveUserRules(parsed.data);
    res.json(parsed.data);
  });

  router.get('/mod-meta', (_req: Request, res: Response) => {
    res.json(store.getModMeta());
  });

  router.put('/mod-meta', (req: Request, res: Response) => {
    const schema = z.record(
      z.object({
        tags: z.array(z.string()),
        color: z.string().optional(),
        notes: z.string().optional(),
      })
    );
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    store.saveModMeta(parsed.data);
    res.json(parsed.data);
  });

  router.post('/actions/open-folder', (req: Request, res: Response) => {
    const schema = z.object({
      modKey: z.string().optional(),
      kind: z.enum(['mod', 'config', 'saves', 'localMods', 'workshop']).default('mod'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const settings = store.getSettings();
    const state = getState();

    let target = '';
    if (parsed.data.kind === 'config') target = path.dirname(settings.configPath);
    else if (parsed.data.kind === 'saves') target = settings.savesPath;
    else if (parsed.data.kind === 'localMods') target = settings.localModsPath;
    else if (parsed.data.kind === 'workshop') target = settings.workshopPath;
    else if (parsed.data.modKey) {
      const mod =
        state.modsByKey[parsed.data.modKey] ||
        state.catalogById[parsed.data.modKey.toLowerCase()];
      if (!mod) {
        res.status(404).json({ error: 'Mod not found' });
        return;
      }
      const allowed = getAllowedModRoots(settings).some((r) => isWithinRoot(mod.path, r));
      if (!allowed) {
        res.status(403).json({ error: 'Path outside mod roots' });
        return;
      }
      target = mod.path;
    }

    if (!target || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Target folder does not exist' });
      return;
    }
    openPathWithShell(target);
    res.json({ ok: true, target });
  });

  router.post('/actions/open-about', (req: Request, res: Response) => {
    const schema = z.object({ modKey: z.string() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const settings = store.getSettings();
    const state = getState();
    const mod =
      state.modsByKey[parsed.data.modKey] || state.catalogById[parsed.data.modKey.toLowerCase()];
    if (!mod) {
      res.status(404).json({ error: 'Mod not found' });
      return;
    }
    const allowed = getAllowedModRoots(settings).some((r) => isWithinRoot(mod.path, r));
    if (!allowed) {
      res.status(403).json({ error: 'Path outside mod roots' });
      return;
    }
    const aboutPath = resolveAboutXmlPath(mod.path);
    if (!aboutPath) {
      res.status(404).json({ error: 'About.xml not found' });
      return;
    }
    openPathWithShell(aboutPath);
    res.json({ ok: true });
  });

  router.post('/actions/freeze-mod', (req: Request, res: Response) => {
    const schema = z.object({ modKey: z.string() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const settings = store.getSettings();
    const state = getState();
    const mod = state.modsByKey[parsed.data.modKey];
    if (!mod || mod.source !== 'workshop') {
      res.status(400).json({ error: 'Only workshop mods can be frozen to local Mods/' });
      return;
    }
    const safeName = mod.name.replace(/[^a-zA-Z0-9._ -]/g, '_').trim() || mod.folderName;
    const destName = `${safeName} [Frozen-${mod.folderName}]`;
    const destPath = path.join(settings.localModsPath, destName);
    if (!isWithinRoot(destPath, settings.localModsPath)) {
      res.status(403).json({ error: 'Invalid destination path' });
      return;
    }
    fs.mkdirSync(settings.localModsPath, { recursive: true });
    fs.cpSync(mod.path, destPath, { recursive: true, force: true });
    rebuildCache();
    res.json({ ok: true, destPath });
  });

  router.post('/actions/delete-mod', (req: Request, res: Response) => {
    const schema = z.object({
      source: z.enum(['local', 'workshop']),
      folderName: z.string().min(1),
      openSteamPage: z.boolean().optional(),
      skipRescan: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const { source, folderName, openSteamPage, skipRescan } = parsed.data;
    if (path.basename(folderName) !== folderName || folderName === '.' || folderName === '..') {
      res.status(400).json({ error: 'Invalid folder name' });
      return;
    }
    if (source === 'workshop' && !/^\d+$/.test(folderName)) {
      res.status(400).json({ error: 'Invalid Workshop ID folder name' });
      return;
    }

    const settings = store.getSettings();
    const rootDir = source === 'local' ? settings.localModsPath : settings.workshopPath;
    if (!rootDir) {
      res.status(400).json({ error: 'Mod root directory is not configured' });
      return;
    }
    const target = path.join(rootDir, folderName);
    if (!isWithinRoot(target, rootDir) || path.resolve(target) === path.resolve(rootDir)) {
      res.status(403).json({ error: 'Target path outside allowed mod root' });
      return;
    }
    if (!fs.existsSync(target)) {
      res.status(404).json({ error: 'Mod folder not found' });
      return;
    }

    fs.rmSync(target, { recursive: true, force: true });
    let openedSteam = false;
    if (openSteamPage && source === 'workshop') {
      openPathWithShell(`steam://url/CommunityFilePage/${folderName}`);
      openedSteam = true;
    }
    if (!skipRescan) {
      rebuildCache();
    }
    res.json({ ok: true, deletedPath: target, openedSteam });
  });

  router.post('/actions/steam-ugc', async (req: Request, res: Response) => {
    const schema = z.object({
      action: z.enum(['unsubscribe', 'subscribe']),
      workshopIds: z.array(z.string().regex(/^\d+$/)).min(1).max(100),
      deleteLocalFolder: z.boolean().optional(),
      skipRescan: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const settings = store.getSettings();
    const ugcRes = await runSteamUgcAction({
      rimWorldPath: settings.rimWorldPath,
      action: parsed.data.action,
      workshopIds: parsed.data.workshopIds,
    });

    if (!ugcRes.ok) {
      res.status(503).json({
        error: ugcRes.error || 'Steamworks action failed — make sure Steam is running',
        results: ugcRes.results || [],
      });
      return;
    }

    const deletedFolders: string[] = [];
    if (
      parsed.data.action === 'unsubscribe' &&
      parsed.data.deleteLocalFolder !== false &&
      settings.workshopPath
    ) {
      for (const r of ugcRes.results || []) {
        if (!r.ok) continue;
        const target = path.join(settings.workshopPath, r.workshopId);
        if (
          isWithinRoot(target, settings.workshopPath) &&
          path.resolve(target) !== path.resolve(settings.workshopPath) &&
          fs.existsSync(target)
        ) {
          fs.rmSync(target, { recursive: true, force: true });
          deletedFolders.push(r.workshopId);
        }
      }
    }

    if (deletedFolders.length > 0 && !parsed.data.skipRescan) {
      rebuildCache();
    }

    res.json({
      ok: true,
      action: parsed.data.action,
      results: ugcRes.results || [],
      deletedFolders,
    });
  });

  router.delete('/actions/local-mod/:folderName', (req: Request, res: Response) => {
    const settings = store.getSettings();
    const folderName = path.basename(String(req.params.folderName || ''));
    const target = path.join(settings.localModsPath, folderName);
    if (
      !folderName ||
      !isWithinRoot(target, settings.localModsPath) ||
      target === path.resolve(settings.localModsPath)
    ) {
      res.status(403).json({ error: 'Invalid local mod folder' });
      return;
    }
    if (!fs.existsSync(target)) {
      res.status(404).json({ error: 'Local mod folder not found' });
      return;
    }
    fs.rmSync(target, { recursive: true, force: true });
    rebuildCache();
    res.json({ ok: true });
  });

  router.post('/actions/launch-game', (_req: Request, res: Response) => {
    const settings = store.getSettings();
    const args = settings.launchArgs
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (settings.launchMode === 'exe') {
      const exePath = path.join(settings.rimWorldPath, 'RimWorldWin64.exe');
      if (!fs.existsSync(exePath)) {
        res.status(404).json({ error: `Executable not found: ${exePath}` });
        return;
      }
      const child = spawn(exePath, args, {
        cwd: settings.rimWorldPath,
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      res.json({ ok: true, mode: 'exe' });
      return;
    }

    const argStr = args.length > 0 ? `//${args.join(' ')}` : '';
    const steamUrl = `steam://rungameid/294100${argStr}`;
    openPathWithShell(steamUrl);
    res.json({ ok: true, mode: 'steam', url: steamUrl });
  });

  router.get('/logs/player', (_req: Request, res: Response) => {
    const settings = store.getSettings();
    const state = getState();
    const modsConfig = readModsConfig(settings.configPath);
    const activeMods = modsConfig.activeMods
      .map((id) => state.catalogById[id])
      .filter(Boolean);
    const result = parsePlayerLog(settings.playerLogPath, activeMods);
    res.json(result);
  });

  router.get('/bisect', (_req: Request, res: Response) => {
    res.json(store.getBisect());
  });

  router.post('/bisect/start', (req: Request, res: Response) => {
    const schema = z.object({
      activeIds: z.array(z.string()),
      pinnedIds: z.array(z.string()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const state = getState();
    const session = startBisectSession({
      activeIds: parsed.data.activeIds,
      pinnedIds: parsed.data.pinnedIds,
      catalogById: state.catalogById,
      rimSortDbs: state.rimSortDbs,
      userRules: store.getUserRules(),
    });
    store.saveBisect(session);
    res.json(session);
  });

  router.post('/bisect/step', (req: Request, res: Response) => {
    const schema = z.object({ outcome: z.enum(['broken', 'works']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const current = store.getBisect();
    if (!current) {
      res.status(404).json({ error: 'No active bisect session' });
      return;
    }
    const state = getState();
    const next = stepBisectSession({
      session: current,
      outcome: parsed.data.outcome,
      catalogById: state.catalogById,
      rimSortDbs: state.rimSortDbs,
      userRules: store.getUserRules(),
    });
    store.saveBisect(next);
    res.json(next);
  });

  router.post('/bisect/finish', (_req: Request, res: Response) => {
    const current = store.getBisect();
    store.saveBisect(null);
    res.json({ ok: true, restoredActiveIds: current?.originalActiveIds || [] });
  });

  router.post('/bisect/cancel', (_req: Request, res: Response) => {
    const current = store.getBisect();
    store.saveBisect(null);
    res.json({ ok: true, restoredActiveIds: current?.originalActiveIds || [] });
  });

  router.get('/settings', (_req: Request, res: Response) => {
    res.json(store.getSettings());
  });

  router.put('/settings', (req: Request, res: Response) => {
    const schema = z.object({
      rimWorldPath: z.string(),
      workshopPath: z.string(),
      localModsPath: z.string(),
      configPath: z.string(),
      savesPath: z.string(),
      playerLogPath: z.string(),
      rimSortDataPath: z.string(),
      useRimSortDbs: z.boolean(),
      launchMode: z.enum(['steam', 'exe']),
      launchArgs: z.string(),
      tieBreaker: z.enum(['preserveOrder', 'alphabetical']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const saved = store.saveSettings(parsed.data);
    rebuildCache();
    res.json(saved);
  });

  return router;
}
