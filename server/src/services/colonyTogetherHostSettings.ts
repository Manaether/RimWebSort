import { localPath, writeRoot } from '../security/filesystem.js';
import fs from 'node:fs';
import path from 'node:path';
import type { ColonyTogetherHostSettingsResponse } from '#shared';
import { ensureDir, writeJsonAtomic } from '../config.js';

export function resolveHostSettingsPath(configPath: string): string {
  const dataRoot = path.dirname(path.dirname(configPath));
  return path.join(dataRoot, 'ColonyTogetherPrivate', 'host-settings.json');
}

export function readHostSettings(configPath: string): ColonyTogetherHostSettingsResponse {
  const filePath = resolveHostSettingsPath(configPath);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(localPath(filePath));
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) {
      return { exists: false, path: filePath, mtimeMs: 0, settings: null };
    }
  } catch {
    return { exists: false, path: filePath, mtimeMs: 0, settings: null };
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        exists: true,
        path: filePath,
        mtimeMs: stat.mtimeMs,
        settings: null,
        error: 'host-settings.json does not contain a JSON object.',
      };
    }
    return {
      exists: true,
      path: filePath,
      mtimeMs: stat.mtimeMs,
      settings: parsed as Record<string, unknown>,
    };
  } catch (err) {
    return {
      exists: true,
      path: filePath,
      mtimeMs: stat.mtimeMs,
      settings: null,
      error: (err as Error).message,
    };
  }
}

export interface SaveHostSettingsResult {
  status: 200 | 400 | 404;
  body: ColonyTogetherHostSettingsResponse;
}

export function saveHostSettings(opts: {
  configPath: string;
  backupsDir: string;
  patch: Record<string, unknown>;
}): SaveHostSettingsResult {
  const current = readHostSettings(opts.configPath);
  if (!current.exists) {
    return {
      status: 404,
      body: {
        ...current,
        error: 'host-settings.json was not found. Start hosting once in RimWorld to generate it.',
      },
    };
  }
  if (!current.settings) {
    return {
      status: 400,
      body: {
        ...current,
        error: current.error || 'Could not parse existing host-settings.json.',
      },
    };
  }

  ensureDir(writeRoot(opts.backupsDir));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFilename = `host-settings.${stamp}.json`;
  fs.copyFileSync(current.path, path.join(opts.backupsDir, backupFilename), fs.constants.COPYFILE_EXCL);

  const merged: Record<string, unknown> = { ...current.settings, ...opts.patch };
  writeJsonAtomic(current.path, merged);

  const stat = fs.statSync(current.path);
  return {
    status: 200,
    body: {
      exists: true,
      path: current.path,
      mtimeMs: stat.mtimeMs,
      settings: merged,
      backupFilename,
    },
  };
}
