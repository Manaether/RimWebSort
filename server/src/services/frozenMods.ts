import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type {
  AppSettings, CopyInventory, FrozenComparison, FrozenCopyCheck, FrozenRevision, FrozenSelection, FrozenSwitch, ModRecord,
} from '#shared';
import { parseAboutXmlContent, resolveAboutXmlPath } from '../parsers/aboutParser.js';
import { isWithinRoot } from './paths.js';

const HISTORY = '.rimwebsort-frozen';
const MARKER = '.rimwebsort-freeze.json';
const CURRENT_PREFIX = 'RimWebSort-Frozen-';
const metadata = z.object({
  format: z.literal(1),
  workshopId: z.string().regex(/^\d+$/),
  name: z.string(),
  packageId: z.string().min(1),
  frozenAt: z.string().datetime(),
  sizeBytes: z.number().int().nonnegative(),
});

export class FreezeConflict extends Error {}

function directory(folder: string, create = false): boolean {
  const stat = fs.lstatSync(folder, { throwIfNoEntry: false });
  if (!stat && !create) return false;
  if (!stat) fs.mkdirSync(folder);
  else if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new FreezeConflict('Expected a real directory, not a file, link or junction.');
  }
  return true;
}

function checkedRoot(folder: string): string {
  const root = path.resolve(folder);
  if (!path.isAbsolute(folder) || root === path.parse(root).root) {
    throw new FreezeConflict('Configure an absolute mod directory below the drive root.');
  }
  // Check each component before creating a missing local Mods directory.
  for (let part = root; part !== path.dirname(part); part = path.dirname(part)) {
    directory(part);
  }
  return root;
}

function readRevision(folder: string, id: string, current: boolean): FrozenRevision | undefined {
  const file = path.join(folder, MARKER);
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return;
  const raw = fs.readFileSync(file, 'utf8');
  let marker: z.infer<typeof metadata>;
  try {
    marker = metadata.parse(JSON.parse(raw));
  } catch {
    return;
  }
  if (marker.workshopId !== id) return;
  const { workshopId, name, packageId, frozenAt, sizeBytes } = marker;
  return { workshopId, name, packageId, frozenAt, sizeBytes, current, path: folder };
}

export function listFrozenRevisions(settings: AppSettings): FrozenRevision[] {
  const local = checkedRoot(settings.localModsPath);
  if (!directory(local)) return [];
  const revisions: FrozenRevision[] = [];
  const history = path.join(local, HISTORY);
  for (const entry of fs.readdirSync(local, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(CURRENT_PREFIX)) continue;
    const id = entry.name.slice(CURRENT_PREFIX.length);
    const revision = readRevision(path.join(local, entry.name), id, true);
    if (revision) revisions.push(revision);
  }
  if (directory(history)) {
    for (const item of fs.readdirSync(history, { withFileTypes: true })) {
      if (!item.isDirectory() || !/^\d+$/.test(item.name)) continue;
      const archive = path.join(history, item.name);
      for (const entry of fs.readdirSync(archive, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        const revision = readRevision(path.join(archive, entry.name), item.name, false);
        if (revision) revisions.push(revision);
      }
    }
  }
  return revisions.sort((a, b) => b.frozenAt.localeCompare(a.frozenAt));
}

function readPackage(folder: string, source: ModRecord['source']) {
  const about = resolveAboutXmlPath(folder, true);
  return about && parseAboutXmlContent(fs.readFileSync(about, 'utf8'), {
    folderPath: folder, folderName: path.basename(folder), source, gameMajorMinor: '',
  });
}

function checkPackage(folder: string, packageId: string) {
  const parsed = readPackage(folder, 'local');
  if (!parsed || parsed.packageIdLower !== packageId.toLowerCase()) {
    throw new FreezeConflict('About.xml is missing or has a different package ID. Rescan before changing copies.');
  }
  return parsed;
}

function currentRevision(dest: string, id: string, packageId: string): FrozenRevision | undefined {
  if (!directory(dest)) return;
  const revision = readRevision(dest, id, true);
  if (!revision || revision.packageId.toLowerCase() !== packageId.toLowerCase()) {
    throw new FreezeConflict('The destination is not a matching RimWebSort frozen copy.');
  }
  checkPackage(dest, packageId);
  return revision;
}

// All paths come from validated local folders. Never accept a client-supplied path.
function swapRevision(dest: string, previous: FrozenRevision | undefined, incoming?: string) {
  let parked: string | undefined;
  if (previous) {
    const history = path.join(path.dirname(dest), HISTORY);
    const archive = path.join(history, previous.workshopId);
    directory(history, true);
    directory(archive, true);
    parked = path.join(archive, `${previous.frozenAt.replaceAll(':', '-')}-${randomUUID()}`);
    fs.renameSync(dest, parked);
  }
  if (!incoming) return;
  try {
    fs.renameSync(incoming, dest);
  } catch (error) {
    if (parked) fs.renameSync(parked, dest);
    throw error;
  }
}

// Inspect live package IDs without walking every mod's content or relying on a stale catalog.
function inspectCopies(settings: AppSettings, activeIds: string[], revisions: FrozenRevision[]): FrozenCopyCheck[] {
  const checks = new Map<string, FrozenCopyCheck>();
  for (const raw of activeIds) {
    const packageId = raw.trim().toLowerCase();
    if (!packageId || checks.has(packageId)) continue;
    checks.set(packageId, { packageId, name: packageId, available: 'missing', paths: [], candidates: [], managed: false });
  }
  if (!checks.size) return [];
  // Archived revisions identify a managed package, never an installed candidate.
  const current = new Map<string, FrozenRevision>();
  const workshop = new Map<string, FrozenRevision>();
  for (const row of revisions) {
    const check = checks.get(row.packageId.toLowerCase());
    if (!check) continue;
    if (!check.managed) check.name = row.name;
    check.managed = true;
    if (row.current) current.set(row.path, row);
    if (!workshop.has(row.workshopId)) workshop.set(row.workshopId, row);
  }
  const roots: [string, ModRecord['source']][] = [
    [settings.localModsPath, 'local'],
    [settings.workshopPath, 'workshop'],
    [settings.rimWorldPath && path.join(settings.rimWorldPath, 'Data'), 'official'],
  ];
  for (const [root, source] of roots) {
    if (!root || !directory(checkedRoot(root))) continue;
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isSymbolicLink()) throw new FreezeConflict('Cannot verify installed copies through a mod link or junction.');
      if (!entry.isDirectory()) continue;
      const folder = path.resolve(root, entry.name);
      const mod = readPackage(folder, source);
      if (!mod) continue;
      const check = checks.get(mod.packageIdLower);
      if (!check || check.paths.includes(folder)) continue;
      if (!check.candidates.length) check.name = mod.name;
      const revision = source === 'local' ? current.get(folder) : undefined;
      const frozen = revision?.packageId.toLowerCase() === check.packageId ? revision : undefined;
      const original = source === 'workshop' && workshop.get(entry.name)?.packageId.toLowerCase() === check.packageId;
      check.paths.push(folder);
      check.candidates.push({
        path: folder, source, workshopId: frozen?.workshopId ?? mod.workshopId, frozenAt: frozen?.frozenAt,
      });
      if (check.candidates.length > 1) check.available = 'ambiguous';
      else if (frozen) check.available = 'frozen';
      else if (check.managed && !original) check.available = 'other';
      else check.available = source;
    }
  }
  return [...checks.values()];
}

export function checkFrozenCopies(settings: AppSettings, activeIds: string[]) {
  if (!activeIds.length) return [];
  try {
    const revisions = settings.localModsPath ? listFrozenRevisions(settings) : [];
    return inspectCopies(settings, activeIds, revisions);
  } catch (error) {
    if (error instanceof FreezeConflict) throw error;
    throw new FreezeConflict('Cannot verify installed copies. Check access to mod folders and About.xml files, then retry.');
  }
}

function resolveSelection(settings: AppSettings, { workshopId, frozenAt }: FrozenSelection) {
  const local = checkedRoot(settings.localModsPath);
  const workshop = settings.workshopPath && checkedRoot(settings.workshopPath);
  if (workshop && (isWithinRoot(local, workshop) || isWithinRoot(workshop, local))) {
    throw new FreezeConflict('Use separate Workshop and local Mods directories.');
  }
  const revisions = listFrozenRevisions(settings).filter(row => row.workshopId === workshopId);
  const matches = revisions.filter(row => row.frozenAt === frozenAt);
  if (matches.length !== 1) throw new FreezeConflict('Cannot identify this version. Refresh the history and try again.');
  const revision = matches[0];
  const localPath = path.join(local, CURRENT_PREFIX + workshopId);
  const current = currentRevision(localPath, workshopId, revision.packageId);
  const source = workshop && path.join(workshop, workshopId);
  const frozenMod = checkPackage(revision.path, revision.packageId);
  const workshopMod = source && directory(source) ? checkPackage(source, revision.packageId) : null;
  const [check] = inspectCopies(settings, [revision.packageId], revisions);
  const blocked = check.paths.some(folder => folder !== localPath && folder !== source)
    ? 'Another installed mod has this package ID. Resolve the duplicate before switching.' : undefined;
  return { revision, localPath, current, source, frozenMod, workshopMod, check, blocked };
}

async function inventory(root: string, supportedVersions: string[], signal?: AbortSignal) {
  const info: CopyInventory = { path: root, supportedVersions, fileCount: 0, sizeBytes: 0, latestFileMs: 0 };
  const files = new Map<string, number>();
  async function visit(folder: string) {
    for (const entry of await fs.promises.readdir(folder, { withFileTypes: true })) {
      signal?.throwIfAborted();
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        await visit(file);
        continue;
      }
      if (!entry.isFile()) throw new FreezeConflict('Cannot compare links, junctions or special files.');
      if (folder === root && entry.name === MARKER) continue;
      const stat = await fs.promises.stat(file);
      files.set(path.relative(root, file), stat.size);
      info.fileCount++;
      info.sizeBytes += stat.size;
      info.latestFileMs = Math.max(info.latestFileMs, stat.mtimeMs);
    }
  }
  await visit(root);
  return { info, files };
}

async function digest(file: string, signal?: AbortSignal) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file, { signal })) hash.update(chunk);
  return hash.digest('hex');
}

export async function compareFrozenCopy(
  settings: AppSettings, selection: FrozenSelection, signal?: AbortSignal,
): Promise<FrozenComparison> {
  const { revision, localPath, current, source, frozenMod, workshopMod, check, blocked } = resolveSelection(settings, selection);
  const frozen = await inventory(revision.path, frozenMod.supportedVersions, signal);
  const comparison: FrozenComparison = {
    revision, localPath, current: current ?? null, check, blocked, frozen: frozen.info, workshop: null, differences: null,
  };
  if (workshopMod) {
    const workshop = await inventory(source, workshopMod.supportedVersions, signal);
    const differences = { added: 0, removed: frozen.files.size, changed: 0 };
    for (const [name, size] of workshop.files) {
      signal?.throwIfAborted();
      if (!frozen.files.has(name)) {
        differences.added++;
        continue;
      }
      differences.removed--;
      if (frozen.files.get(name) !== size ||
          await digest(path.join(revision.path, name), signal) !== await digest(path.join(source, name), signal)) {
        differences.changed++;
      }
    }
    comparison.workshop = workshop.info;
    comparison.differences = differences;
  }
  return comparison;
}

export function switchFrozenCopy(settings: AppSettings, change: FrozenSwitch) {
  const { revision, localPath, current, workshopMod, blocked } = resolveSelection(settings, change);
  if (blocked) throw new FreezeConflict(blocked);
  if ((current?.frozenAt ?? null) !== change.expectedCurrent) {
    throw new FreezeConflict('The current copy changed. Review the versions again.');
  }
  if (change.target === 'workshop') {
    if (!current || !workshopMod) throw new FreezeConflict('Switching requires an installed Workshop and frozen copy.');
    swapRevision(localPath, current);
  } else {
    if (revision.current) throw new FreezeConflict('This frozen version is already current.');
    swapRevision(localPath, current, revision.path);
  }
}

export async function freezeWorkshopMod(settings: AppSettings, mod: ModRecord, installed: ModRecord[]) {
  const local = checkedRoot(settings.localModsPath);
  const workshop = checkedRoot(settings.workshopPath);
  const id = mod.folderName;
  const source = path.resolve(mod.path);
  if (isWithinRoot(local, workshop) || isWithinRoot(workshop, local) ||
      mod.source !== 'workshop' || !/^\d+$/.test(id) || source !== path.join(workshop, id) || !directory(source)) {
    throw new FreezeConflict('Expected a Workshop ID folder and a separate local Mods directory.');
  }

  const dest = path.join(local, CURRENT_PREFIX + id);
  if (installed.some(item => item.source === 'local' && item.packageIdLower === mod.packageIdLower &&
      path.resolve(item.path) !== dest)) {
    throw new FreezeConflict('Another local copy already uses this package ID. Move it out of Mods before freezing.');
  }
  directory(local, true);
  if (fs.readdirSync(local).some(name => name.toLowerCase().endsWith(`[frozen-${id}]`))) {
    throw new FreezeConflict('A legacy frozen copy already exists. Move it out of Mods before freezing.');
  }
  const previous = currentRevision(dest, id, mod.packageId);
  const history = path.join(local, HISTORY);
  const archive = path.join(history, id);
  directory(history, true);
  directory(archive, true);
  // Keep the staging area private while leaving cp's destination absent.
  const stagingDir = fs.mkdtempSync(path.join(archive, '.staging-'));
  const stage = path.join(stagingDir, 'copy');
  try {
    let sizeBytes = 0;
    await fs.promises.cp(source, stage, {
      recursive: true, force: false, errorOnExist: true, preserveTimestamps: true,
      async filter(file) {
        const stat = await fs.promises.lstat(file);
        if (stat.isFile()) sizeBytes += stat.size;
        else if (!stat.isDirectory()) throw new FreezeConflict('Cannot freeze links, junctions or special files.');
        return true;
      },
    });
    checkPackage(stage, mod.packageId);
    const marker = metadata.parse({
      format: 1, workshopId: id, name: mod.name, packageId: mod.packageId,
      frozenAt: new Date().toISOString(), sizeBytes,
    });
    fs.writeFileSync(path.join(stage, MARKER), JSON.stringify(marker), { flag: 'wx' });

    // Keep the swap synchronous so another request cannot interleave the renames.
    if (currentRevision(dest, id, mod.packageId)?.frozenAt !== previous?.frozenAt) {
      throw new FreezeConflict('The local copy changed while freezing. Rescan and try again.');
    }
    swapRevision(dest, previous, stage);
    return dest;
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}
