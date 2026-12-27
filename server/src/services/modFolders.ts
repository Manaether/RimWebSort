import { randomUUID } from 'node:crypto';
import { directoryVersion, inside, safeName, writeRoot } from '../security/filesystem.js';
import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings, DeletableModSource } from '#shared';

type Removal =
  | { ok: true; deletedPath: string }
  | { ok: false; status: 400 | 403 | 404 | 500; error: string };

export function removeModFolder(
  settings: AppSettings,
  source: DeletableModSource,
  folderName: string,
  dataDir: string
): Removal {
  const root = source === 'local' ? settings.localModsPath : settings.workshopPath;
  if (!root) return { ok: false, status: 400, error: 'Mod root directory is not configured' };
  if (!safeName(folderName) || /[\\/:\0]|[. ]$/.test(folderName)) {
    return { ok: false, status: 400, error: 'Invalid folder name' };
  }
  if (source === 'workshop' && !/^\d+$/.test(folderName)) {
    return { ok: false, status: 400, error: 'Invalid Workshop ID folder name' };
  }
  const target = path.resolve(root, folderName);
  if (path.dirname(target) !== path.resolve(root)) {
    return { ok: false, status: 403, error: 'Target outside allowed mod root' };
  }
  try {
    const stat = fs.lstatSync(target, { throwIfNoEntry: false });
    if (!stat) return { ok: false, status: 404, error: 'Mod folder not found' };
    // Only delete a direct directory child, never a file, junction or symbolic link.
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      return { ok: false, status: 403, error: 'Expected a mod directory' };
    }
    writeRoot(root);
    const protectedPaths = [dataDir, settings.rimWorldPath, settings.savesPath, settings.configPath,
      settings.playerLogPath, settings.rimSortDataPath, process.cwd()];
    if (protectedPaths.some(p => p && inside(target, p))) throw new Error('Protected directory.');
    const version = directoryVersion(target);
    const recoveryRoot = writeRoot(path.join(dataDir, 'removed-mods'));
    fs.mkdirSync(recoveryRoot, { recursive: true });
    const recovery = path.join(recoveryRoot, source + '-' + randomUUID());
    fs.mkdirSync(recovery);
    const destination = path.join(recovery, folderName);
    try {
      fs.renameSync(target, destination);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
      fs.cpSync(target, destination, { recursive: true, errorOnExist: true, force: false });
      if (version !== directoryVersion(target)) throw new Error('Folder changed during backup.');
      fs.rmSync(target, { recursive: true });
    }
    return { ok: true, deletedPath: target };
  } catch (err) {
    return { ok: false, status: 500, error: (err as Error).message };
  }
}
