import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings } from '#shared';
import { readRimWorldVersion } from '../config.js';

const QUIET_MS = 3_000;

interface RootWatch {
  identity?: string;
  handle?: fs.FSWatcher;
}

function within(directory: string, filePath: string): boolean {
  const relative = path.relative(directory, filePath);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

// One timer for the entire library, including changes spanning several mod folders.
export function createLibraryWatcher(dataDir: string, onSettled: (changedFolders?: Set<string>) => void) {
  const roots = new Map<string, RootWatch>();
  let pending: NodeJS.Timeout | undefined;
  let changedFolders: Set<string> | undefined = new Set();
  let gameVersion: string | undefined;

  function cancelPending() {
    clearTimeout(pending);
    pending = undefined;
    changedFolders = new Set();
  }

  function changed(folder?: string) {
    // Unknown paths, lost watches and replaced roots require full revalidation.
    if (folder) changedFolders?.add(folder);
    else changedFolders = undefined;
    clearTimeout(pending);
    pending = setTimeout(() => {
      pending = undefined;
      const affected = changedFolders;
      changedFolders = new Set();
      const coverageGap = [...roots.values()].some(root => root.identity && !root.handle);
      onSettled(coverageGap ? undefined : affected);
    }, QUIET_MS);
  }

  // Recheck root identities on heartbeat. Steam can create a missing root
  // or replace it entirely, leaving an existing watch attached to the old folder.
  function sync(settings: AppSettings) {
    // Version.txt is outside Data, but changes which dependencies and DLLs apply.
    const version = settings.rimWorldPath ? readRimWorldVersion(settings.rimWorldPath).full : '';
    if (gameVersion !== undefined && gameVersion !== version) changed();
    gameVersion = version;

    const folders = new Set([
      settings.localModsPath,
      settings.workshopPath,
      settings.rimWorldPath && path.join(settings.rimWorldPath, 'Data'),
    ].filter(Boolean).map(folder => path.resolve(folder)));

    for (const [folder, root] of roots) {
      if (folders.has(folder)) continue;
      root.handle?.close();
      roots.delete(folder);
      changed();
    }

    for (const folder of folders) {
      const root = roots.get(folder);
      let identity: string | undefined;
      try {
        const stat = fs.statSync(folder, { bigint: true });
        if (stat.isDirectory()) identity = `${stat.dev}:${stat.ino}`;
      } catch {
        // The root may be unavailable until a download or drive reconnect.
      }
      if (root && root.identity !== identity) {
        root.handle?.close();
        changed();
      } else if (root?.handle) {
        continue;
      }

      const next: RootWatch = { identity };
      roots.set(folder, next);
      if (!identity) continue;
      try {
        const includesData = within(folder, dataDir);
        const handle = fs.watch(folder, { recursive: true }, (_event, file) => {
          if (roots.get(folder) !== next) return;
          // A broad configured root must not create a loop on mod-history writes.
          if (includesData && file && within(dataDir, path.resolve(folder, file))) return;
          const modFolder = file && path.relative(folder, path.resolve(folder, file)).split(path.sep)[0];
          changed(modFolder && modFolder !== '..' && modFolder !== '.' ? path.join(folder, modFolder) : undefined);
        });
        next.handle = handle;
        // Catch up on edits made while the directory existed but could not be watched.
        if (root && !root.handle && root.identity === identity) changed();
        handle.on('error', () => {
          handle.close();
          next.handle = undefined;
          if (roots.get(folder) === next) changed();
        });
      } catch {
        // Retry on heartbeat. A failed watch must not disable the other roots.
      }
    }
  }

  function close() {
    cancelPending();
    gameVersion = undefined;
    for (const root of roots.values()) root.handle?.close();
    roots.clear();
  }

  return { sync, cancelPending, close };
}
