import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings, DeletableModSource } from '#shared';

type Removal =
  | { ok: true; deletedPath: string }
  | { ok: false; status: 400 | 403 | 404 | 500; error: string };

export function removeModFolder(
  settings: AppSettings,
  source: DeletableModSource,
  folderName: string
): Removal {
  const root = source === 'local' ? settings.localModsPath : settings.workshopPath;
  if (!root) return { ok: false, status: 400, error: 'Mod root directory is not configured' };
  if (!folderName || /[\\/:\0]|[. ]$/.test(folderName)) {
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
    fs.rmSync(target, { recursive: true, force: true });
    return { ok: true, deletedPath: target };
  } catch (err) {
    return { ok: false, status: 500, error: (err as Error).message };
  }
}
