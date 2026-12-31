import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { AppSettings, InstallReview, ModRecord, SyncGitMod, SyncListReview, SyncPhase } from '#shared';
import { confinedFile, sha256 } from '../security/filesystem.js';
import { sourceTrust } from '../security/downloads.js';
import { checkLocalModRoots } from './localModRemoval.js';
import { installMpCompatFixes, isRuntimeModFile, type ReviewTrees } from './mpCompatRepo.js';
import { localReceipt } from './syncManifest.js';

export type ReportSync = (phase: SyncPhase, done: number, total: number, detail: string) => void;

export function mergeSources(settings: AppSettings, mods: SyncGitMod[]) {
  const sources: SyncListReview['sources'] = [];
  const updated = { ...settings };
  for (const { source, repo, branch } of mods) {
    const key = source === 'local' ? 'localModRepos' : 'mpCompatRepos';
    const matches = (entry: { repo: string; branch: string }) =>
      entry.repo.toLowerCase() === repo.toLowerCase() && entry.branch === branch;
    if (sources.some(s => s.source === source && matches(s))) continue;
    const existing = updated[key] ?? [];
    const current = existing.find(matches);
    sources.push({ source, repo, branch, change: current ? current.enabled ? 'keep' : 'enable' : 'add' });
    updated[key] = current
      ? existing.map(row => row === current ? { ...row, enabled: true } : row)
      : [...existing, { repo, branch, enabled: true, id: repo.toLowerCase() + '@' + branch }];
    if (updated[key].length > 20) throw new Error('The list would exceed the 20 repository limit for ' + source + ' mods.');
  }
  if (sources.some(s => s.source === 'multiplayer' && s.change !== 'keep')) {
    const primary = updated.mpCompatRepos?.find(r => r.enabled);
    if (primary) {
      updated.mpCompatRepo = primary.repo;
      updated.mpCompatBranch = primary.branch;
    }
  }
  return { sources, updated };
}

function matchesReceipt(pin: SyncGitMod, targetDir: string) {
  const meta = localReceipt({ path: targetDir, folderName: pin.folderName });
  return !!meta && meta.commitSha === pin.commit && meta.repo.toLowerCase() === pin.repo.toLowerCase()
    && meta.branch === pin.branch && (!meta.scope || meta.scope === pin.source);
}

// A receipt alone cannot establish that an installation still matches its commit.
export function matchesReview(review: InstallReview, library: ModRecord[], pins: SyncGitMod[]): boolean {
  const mod = library.find(m => m.source === 'local' && m.folderName === review.folderName);
  const pin = pins.find(p => p.folderName === review.folderName);
  if (!mod || !pin || mod.packageIdLower !== pin.packageId.toLowerCase() || !matchesReceipt(pin, mod.path)) return false;
  const expected = new Set(review.files.map(file => file.name));
  const containsExtras = (folder: string): boolean => fs.readdirSync(folder, { withFileTypes: true }).some(entry => {
    const file = path.join(folder, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Links are not supported in a synced mod folder.');
    if (entry.isDirectory()) return containsExtras(file);
    const name = path.relative(mod.path, file).split(path.sep).join('/');
    return isRuntimeModFile(name) && !expected.has(name);
  });
  if (containsExtras(mod.path)) return false;
  return review.files.every(file => {
    const target = path.join(mod.path, file.name);
    if (!fs.existsSync(target)) return false;
    const safe = confinedFile(mod.path, target, 32 * 1024 ** 2);
    return fs.statSync(safe).size === file.size && sha256(fs.readFileSync(safe)) === file.sha256;
  });
}

export async function syncGitMods(
  mods: SyncGitMod[], settings: AppSettings, dataDir: string, fetchFn: typeof fetch,
  report: ReportSync, signal: AbortSignal, mode: { trees: ReviewTrees } | { approved: InstallReview[] },
) {
  const approved = 'approved' in mode ? mode.approved : undefined;
  const phase = approved ? 'install' : 'review';
  const reviews: InstallReview[] = [];
  if (mods.length) checkLocalModRoots(settings, dataDir);
  const expected = new Map(approved?.map(r => [r.folderName, r]));
  let started = 0;
  for (const scope of ['local', 'multiplayer'] as const) {
    const group = mods.filter(m => m.source === scope);
    if (!group.length) continue;
    const pins = new Map(group.map(m => [m.folderName, m]));
    const result = await installMpCompatFixes({
      dataDir, localModsPath: settings.localModsPath, scope, fetchFn, signal, items: group,
      pins,
      pinReview: 'trees' in mode ? {
        trees: mode.trees,
        matchesReceipt: (folder, dir) => matchesReceipt(pins.get(folder)!, dir),
      } : undefined,
      onStart(folder) {
        signal.throwIfAborted();
        report(phase, started++, mods.length, (approved ? 'Installing ' : 'Checking ') + folder);
      },
      review(row) {
        signal.throwIfAborted();
        if (sourceTrust(dataDir, row.repo, row.branch) === 'blocked') throw new Error('Blocked repository.');
        if (approved && !isDeepStrictEqual(expected.get(row.folderName), row))
          throw new Error('Files or destination changed after review. Review the list again.');
        reviews.push(row);
        return approved ? 'apply' : 'preview';
      },
    });
    signal.throwIfAborted();
    if (!result.ok) throw new Error(result.results.find(r => !r.ok)?.error || 'Could not load a required GitHub mod.');
  }
  if (reviews.length !== mods.length) throw new Error('Incomplete GitHub file review.');
  report(phase, mods.length, mods.length, approved ? 'Repository mods installed' : 'Repository files checked');
  return reviews;
}
