import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { AppSettings, InstallReview, SyncGitMod, SyncListJob, SyncListManifest, SyncListSubscription } from '#shared';
import { writeJsonAtomic } from '../config.js';
import { diagnostic } from '../security/redact.js';
import { sourceTrust } from '../security/downloads.js';
import { history } from '../security/history.js';
import type { RouteContext } from './catalog.js';
import type { ReviewTrees } from './mpCompatRepo.js';
import { checkLibrary, exportManifest, locationSchema, resolveList, subscriptionSchema } from './syncManifest.js';
import { matchesReview, mergeSources, syncGitMods, type ReportSync } from './syncGitMods.js';
import { inspectSyncWorkshop, syncWorkshop } from './syncWorkshop.js';

const subscriptions = z.array(subscriptionSchema).max(100);
const reviewLifetime = 30 * 60_000;
interface Plan {
  manifest: SyncListManifest;
  settings: AppSettings;
  files: InstallReview[];
  git: SyncGitMod[];
  steam: string[];
  expires: number;
}
interface Task {
  link: SyncListSubscription;
  job: SyncListJob;
  abort: AbortController;
  plan?: Plan;
}

export class SyncLists {
  private readonly trees: ReviewTrees = new Map();
  private tasks = new Map<string, Task>();
  private file: string;
  constructor(private context: RouteContext, private network: typeof fetch = (url, opts) => fetch(url, opts)) {
    this.file = path.join(context.store.dataDir, 'synced-lists.json');
  }

  list(): SyncListSubscription[] {
    if (!fs.existsSync(this.file)) return [];
    return subscriptions.parse(JSON.parse(fs.readFileSync(this.file, 'utf8')));
  }

  private find(id: string) {
    const link = this.list().find(row => row.id === id);
    if (!link) throw new Error('Subscription no longer exists.');
    return link;
  }

  private requireIdle() {
    if ([...this.tasks.values()].some(t => t.job.state === 'running'))
      throw new Error('A list sync is already running. Wait for it to finish.');
  }

  save(input: unknown) {
    this.requireIdle();
    const { id, ...location } = locationSchema.parse(input);
    const rows = this.list();
    const old = id ? this.find(id) : undefined;
    const sameFile = (row: SyncListSubscription) => row.repo.toLowerCase() === location.repo.toLowerCase()
      && row.path === location.path && row.branch === location.branch;
    if (rows.some(row => row.id !== id && sameFile(row) && row.pin === location.pin))
      throw new Error('Already following this list.');
    const saved = { ...(old && sameFile(old) ? old : {}), ...location, pin: location.pin, id: id ?? randomUUID() };
    writeJsonAtomic(this.file, subscriptions.parse(id ? rows.map(row => row.id === id ? saved : row) : [...rows, saved]));
    return saved;
  }

  forget(id: string) {
    this.requireIdle();
    writeJsonAtomic(this.file, this.list().filter(row => row.id !== id));
    return { ok: true };
  }

  exportList(name: string, ids: string[]) {
    const state = this.context.rebuildCache();
    return exportManifest(name, ids, state.mods, state.gameVersion.majorMinor, this.context.store.getSettings());
  }

  private task(id: string) {
    const task = this.tasks.get(id);
    if (!task) throw new Error('Review expired. Review the list again.');
    return task;
  }

  job(id: string) { return this.task(id).job; }

  cancel(id: string) {
    const task = this.task(id);
    if (task.job.state === 'running') task.abort.abort();
    if (task.job.state === 'ready') {
      task.job.state = 'cancelled';
      delete task.job.review;
      delete task.plan;
    }
    return task.job;
  }

  private run(task: Task, work: (report: ReportSync, signal: AbortSignal) => Promise<void>) {
    const { job, abort } = task;
    job.state = 'running';
    const report: ReportSync = (phase, done, total, detail) => {
      abort.signal.throwIfAborted();
      Object.assign(job, { phase, done, total, detail });
    };
    void work(report, abort.signal).catch(error => {
      this.context.invalidateCache();
      job.state = abort.signal.aborted ? 'cancelled' : 'failed';
      if (job.state === 'failed') job.error = diagnostic(error instanceof Error ? error.message : 'Sync failed.');
      delete task.plan;
      delete job.review;
    });
    return job;
  }

  preview(id: string) {
    this.requireIdle();
    const link = this.find(id);
    const job: SyncListJob = {
      id: randomUUID(), state: 'running', phase: 'resolve', done: 0, total: 0, detail: 'Resolving list revision',
    };
    const task: Task = { link, job, abort: new AbortController() };
    while (this.tasks.size >= 8) this.tasks.delete(this.tasks.keys().next().value!);
    this.tasks.set(job.id, task);
    return this.run(task, async (report, signal) => {
      const { store } = this.context;
      const { manifest, revision } = await resolveList(store.dataDir, link, this.network, signal);
      report('review', 0, 0, 'Checking installed mods');
      const settings = store.getSettings();
      const state = this.context.rebuildCache();
      const warnings = checkLibrary(manifest, state.mods, settings, state.gameVersion.majorMinor, false);
      const git = manifest.mods.filter((m): m is SyncGitMod => m.source === 'local' || m.source === 'multiplayer');
      const steam = manifest.mods.flatMap(m => m.source === 'workshop' ? [m.workshopId] : []);
      const { sources } = mergeSources(settings, git);
      report('review', 0, steam.length, 'Checking Steam subscriptions');
      const actions = await inspectSyncWorkshop(settings.rimWorldPath, steam, signal);
      signal.throwIfAborted();
      const files = await syncGitMods(git, settings, store.dataDir, this.network, report, signal, { trees: this.trees });
      signal.throwIfAborted();
      const installs = files.filter(row => !matchesReview(row, state.mods, git));
      task.plan = { settings, manifest, git, steam, files, expires: Date.now() + reviewLifetime };
      job.review = { name: manifest.name, commit: revision, mods: manifest.mods, ...actions, installs, sources, warnings };
      job.state = 'ready';
    });
  }

  apply(id: string) {
    this.requireIdle();
    const task = this.task(id);
    const { job, plan, link } = task;
    const review = job.review;
    if (job.state !== 'ready' || !review || !plan || plan.expires <= Date.now())
      throw new Error('Review expired. Review the list again.');
    const { settings, manifest, git, steam, files } = plan;
    const { store } = this.context;
    const validate = () => {
      const current = this.find(link.id);
      // The review screen can pin its own immutable revision without another fetch.
      if ((!isDeepStrictEqual(current, link) && !isDeepStrictEqual(current, { ...link, pin: review.commit }))
        || !isDeepStrictEqual(store.getSettings(), settings))
        throw new Error('Subscription or settings changed. Review the list again.');
      if ([link, ...review.sources].some(s => sourceTrust(store.dataDir, s.repo, s.branch) === 'blocked'))
        throw new Error('Repository blocked in Security.');
    };
    delete job.review;
    delete task.plan;
    const audit = history(store.dataDir);
    const install = async (report: ReportSync, signal: AbortSignal) => {
      validate();
      report('subscribe', 0, steam.length, 'Checking Workshop items');
      await syncWorkshop(settings.rimWorldPath, steam, report, signal, review.subscribe);
      signal.throwIfAborted();
      validate();
      const changed = new Set(review.installs.map(r => r.folderName));
      await syncGitMods(git.filter(m => changed.has(m.folderName)), settings, store.dataDir, this.network,
        report, signal, { approved: review.installs });
      report('verify', 0, 0, 'Checking package IDs and installed versions');
      validate();
      const state = this.context.rebuildCache();
      const warnings = checkLibrary(manifest, state.mods, settings, state.gameVersion.majorMinor, true);
      for (const file of files) {
        if (!matchesReview(file, state.mods, git)) throw new Error('Could not verify ' + file.folderName + '. Review the list again.');
      }
      const { updated } = mergeSources(settings, git);
      if (!isDeepStrictEqual(settings, updated)) store.saveSettings(updated);
      const { name } = manifest;
      const { commit } = review;
      writeJsonAtomic(this.file, this.list().map(row => row.id === link.id ? { ...row, name, lastCommit: commit } : row));
      const activeIds = manifest.mods.map(m => m.packageId);
      const modKeys = activeIds.map(id => state.catalogById[id].modKey);
      report('draft', activeIds.length, activeIds.length, 'Ready to update the draft');
      job.result = { activeIds, modKeys, warnings, name, commit };
      job.state = 'complete';
    };
    return this.run(task, async (report, signal) => {
      try { await install(report, signal); }
      finally {
        audit.log('synced-lists/apply ' + (signal.aborted ? 'cancelled' : job.state === 'complete' ? 'completed' : 'failed'));
      }
    });
  }
}
