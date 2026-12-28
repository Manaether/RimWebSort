import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings, LocalRemovalPreview, LocalRemovalResponse, LocalRemovalTarget, ModRecord, ModUserMeta } from '#shared';
import { confinedFile, inside, localPath, safeName, writeRoot } from '../security/filesystem.js';
import { secret } from '../security/http.js';
import { parseAboutXmlContent, resolveAboutXmlPath } from '../parsers/aboutParser.js';

interface RemovalReview {
  expires: number;
  settings: string;
  backupRoot: string;
  rows: (LocalRemovalTarget & { version: string })[];
}

const overlaps = (a: string, b: string) => inside(a, b) || inside(b, a);

function existingPath(value: string) {
  return fs.existsSync(value) ? fs.realpathSync(value) : path.resolve(value);
}

export function checkLocalModRoots(settings: AppSettings, dataDir: string) {
  const local = writeRoot(settings.localModsPath);
  const backups = writeRoot(path.join(dataDir, 'mpcompat-backups'));
  const protectedRoots = [backups, settings.workshopPath, settings.savesPath, settings.configPath,
    settings.rimWorldPath && path.join(settings.rimWorldPath, 'Data'),
    settings.playerLogPath, settings.rimSortDataPath].filter(Boolean).map(existingPath);
  if (protectedRoots.some(root => overlaps(root, local))) {
    throw new Error('Choose a Local Mods folder separate from Workshop, backups, and other protected paths.');
  }
  return { local, backups };
}

function checkTarget(settings: AppSettings, local: string, item: LocalRemovalTarget, mods: ModRecord[], meta: Record<string, ModUserMeta>) {
  const { folderName, packageIdLower } = item;
  if (meta[packageIdLower]?.protection?.lockDelete) throw new Error('Deletion is locked for this mod.');
  if (!safeName(folderName) || folderName.startsWith('.')) throw new Error('Invalid local mod folder name.');
  const folder = localPath(path.join(local, folderName));
  const protectedPaths = [settings.rimWorldPath, process.cwd()];
  if (path.dirname(folder) !== local ||
      protectedPaths.some(value => value && inside(folder, existingPath(value))) ||
      (settings.rimWorldPath && overlaps(folder, existingPath(path.join(settings.rimWorldPath, 'Data'))))) {
    throw new Error('This folder overlaps a protected path.');
  }
  if (!mods.some(mod => mod.source === 'local' && mod.folderName === folderName &&
      mod.packageIdLower === packageIdLower && path.relative(mod.path, folder) === '')) {
    throw new Error('The selected local installation is missing or changed. Rescan and review again.');
  }
  const stat = fs.lstatSync(folder);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Expected a local mod directory.');
  const about = resolveAboutXmlPath(folder, true);
  const parsed = about && parseAboutXmlContent(fs.readFileSync(confinedFile(folder, about, 4 * 1024 * 1024), 'utf8'), {
    folderPath: folder, folderName, source: 'local', gameMajorMinor: '',
  });
  if (!parsed || parsed.packageIdLower !== packageIdLower) {
    throw new Error('About.xml is missing or has a different package ID. Rescan and review again.');
  }
  return folder;
}

// The content hash can compare a cross-volume copy, whose metadata and file IDs differ.
function fingerprint(root: string) {
  localPath(root);
  const identity = createHash('sha256');
  const content = createHash('sha256');
  const buffer = Buffer.alloc(1024 * 1024);
  function visit(file: string) {
    const stat = fs.lstatSync(file);
    const relative = path.relative(root, file);
    identity.update(JSON.stringify([relative, stat.dev, stat.ino, stat.mtimeMs, stat.size]));
    if (stat.isDirectory()) {
      content.update(JSON.stringify([relative, 'directory']));
      for (const name of fs.readdirSync(file).sort()) {
        if (!safeName(name)) throw new Error('Unsafe filename in the mod folder.');
        visit(path.join(file, name));
      }
      return;
    }
    if (!stat.isFile()) throw new Error('Links and special files are not allowed in reviewed mod folders.');
    const fd = fs.openSync(file, 'r');
    try {
      const expected = fs.fstatSync(fd);
      if (expected.dev !== stat.dev || expected.ino !== stat.ino) throw new Error('Folder contents changed during review.');
      const bytes = createHash('sha256');
      let length: number;
      while ((length = fs.readSync(fd, buffer)) > 0) bytes.update(buffer.subarray(0, length));
      const after = fs.fstatSync(fd);
      if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) {
        throw new Error('Folder contents changed during review.');
      }
      content.update(JSON.stringify([relative, 'file', bytes.digest('hex')]));
    } finally {
      fs.closeSync(fd);
    }
  }
  visit(root);
  const digest = content.digest('hex');
  return { content: digest, version: identity.update(digest).digest('hex') };
}

function moveToBackup(folder: string, destination: string, expected: ReturnType<typeof fingerprint>) {
  try {
    fs.renameSync(folder, destination);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
  }

  // Verify a complete recovery copy before removing the source from the catalog.
  fs.cpSync(folder, destination, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
  if (fingerprint(destination).content !== expected.content || fingerprint(folder).version !== expected.version) {
    throw new Error('Folder changed during backup. The original folder was retained.');
  }
  const parked = path.join(path.dirname(folder), '.rimwebsort-removal-' + randomUUID());
  fs.renameSync(folder, parked);
  try {
    if (fingerprint(parked).version !== expected.version) throw new Error('Folder changed during backup.');
  } catch (error) {
    try {
      if (fs.existsSync(folder)) throw new Error('The original path is occupied.');
      fs.renameSync(parked, folder);
    } catch {
      throw new Error('Folder changed during backup. The original is retained at ' + parked);
    }
    throw error;
  }
  // The staged copy is outside the scanner's view and the verified backup is complete.
  try {
    fs.rmSync(parked, { recursive: true });
  } catch {
    return 'The recovery copy is complete. A staged folder remains at ' + parked;
  }
}

export class LocalModRemovalReviews {
  private entries = new Map<string, RemovalReview>();

  preview(items: LocalRemovalTarget[], settings: AppSettings, dataDir: string, mods: ModRecord[],
    meta: Record<string, ModUserMeta>): LocalRemovalPreview {
    if (items.length < 1 || items.length > 50) throw new Error('Select between 1 and 50 local mod folders.');
    const { local, backups } = checkLocalModRoots(settings, dataDir);
    const seen = new Set<string>();
    const rows = items.map(item => {
      const folder = checkTarget(settings, local, item, mods, meta);
      const key = process.platform === 'win32' ? folder.toLowerCase() : folder;
      if (seen.has(key)) throw new Error('Select each local mod folder only once.');
      seen.add(key);
      return { ...item, version: fingerprint(folder).version };
    });
    const reviewId = secret();
    const backupRoot = path.join(backups, randomUUID());
    if (this.entries.size >= 32) this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(reviewId, { expires: Date.now() + 300000, settings: JSON.stringify(settings), backupRoot, rows });
    return { reviewId, backupRoot, rows: items };
  }

  apply(reviewId: string, settings: AppSettings, dataDir: string, mods: ModRecord[],
    meta: Record<string, ModUserMeta>): LocalRemovalResponse {
    const review = this.entries.get(reviewId);
    this.entries.delete(reviewId);
    if (!review || review.expires <= Date.now() || review.settings !== JSON.stringify(settings)) {
      throw new Error('The removal review expired or the settings changed. Review the folders again.');
    }

    const { local, backups } = checkLocalModRoots(settings, dataDir);
    if (path.dirname(review.backupRoot) !== backups) throw new Error('The backup location changed. Review again.');
    fs.mkdirSync(backups, { recursive: true });
    fs.mkdirSync(writeRoot(review.backupRoot));

    const results = review.rows.map(({ version, ...item }) => {
      const destination = path.join(review.backupRoot, item.folderName);
      try {
        const folder = checkTarget(settings, local, item, mods, meta);
        const current = fingerprint(folder);
        if (current.version !== version) throw new Error('Folder contents changed. Review the folder again.');
        const warning = moveToBackup(folder, destination, current);
        return { ...item, ok: true, backupName: item.folderName, ...(warning && { error: warning }) };
      } catch (error) {
        return { ...item, ok: false, error: (error as Error).message };
      }
    });
    return { backupRoot: review.backupRoot, results };
  }
}
