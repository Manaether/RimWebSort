import { diagnostic } from '../security/redact.js';
import { secret } from '../security/http.js';
import { execFile as execFileCb, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  APP_UPDATE_BRANCH,
  APP_UPDATE_REPO,
  type AppUpdateApplyResponse,
  type AppUpdateCommit,
  type AppUpdateStatus,
} from '#shared';
import { DEFAULT_DATA_DIR, PROJECT_ROOT, ensureDir, readJsonSafe } from '../config.js';

const execFileAsync = promisify(execFileCb);

const OFFICIAL_REMOTE_RE =
  /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)Manaether\/RimWebSort(?:\.git)?\/?$/i;

const REQUIRED_DIST_ENTRIES = [
  'client/index.html',
  'server/src/index.js',
  'shared/index.js',
];

const PROTECTED_PATHS = ['data', 'node_modules', 'dist', 'tools/todds'];
const LAST_ERROR_FILENAME = 'last-update-error.json';
const STAGE_DIRNAME = '.rimwebsort-update';
const RUNNER_FILENAME = '.rimwebsort-update-runner.mjs';
const FETCH_TIMEOUT_MS = 15_000;
const GIT_MAX_BUFFER = 8 * 1024 * 1024;

export function isOfficialRemote(remoteUrl: string): boolean {
  return OFFICIAL_REMOTE_RE.test(remoteUrl.trim());
}

export class AppUpdateConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AppUpdateConflictError';
  }
}

export class AppUpdateBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AppUpdateBlockedError';
  }
}

export interface AppUpdaterConfig {
  rootDir?: string;
  dataDir?: string;
  isDev?: boolean;
  port?: number;
  remoteValidator?: (remoteUrl: string) => boolean;
  buildStagedRevision?: (stageDir: string) => Promise<void>;
  spawnFinisher?: (scriptPath: string, args: string[], restartSession: string) => void;
}

export interface AppUpdateApplyResult {
  response: AppUpdateApplyResponse;
  startRestart?: () => void;
}

export interface AppUpdater {
  checkStatus(fetchRemote: boolean): Promise<AppUpdateStatus>;
  applyUpdate(expectedSha?: string): Promise<AppUpdateApplyResult>;
}

interface LastUpdateErrorFile {
  at?: string;
  message?: string;
}

function shortSha(sha: string | null): string | null {
  return sha ? sha.slice(0, 8) : null;
}

function gitEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'Never',
  };
}

function gitSync(rootDir: string, args: string[], timeoutMs?: number): string {
  return execFileSync('git', args, {
    cwd: rootDir,
    windowsHide: true,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: GIT_MAX_BUFFER,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: gitEnv(),
  }).trim();
}

async function gitAsync(rootDir: string, args: string[], timeoutMs?: number): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd: rootDir,
    windowsHide: true,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: GIT_MAX_BUFFER,
    env: gitEnv(),
  });
  return stdout.trim();
}

function extractCommandError(err: unknown, fallback: string): string {
  if (err && typeof err === 'object') {
    const stderr = (err as { stderr?: unknown }).stderr;
    if (typeof stderr === 'string' && stderr.trim()) {
      return diagnostic(stderr.trim().split(/\r?\n/)[0]);
    }
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) {
      return diagnostic(msg.trim());
    }
  }
  return fallback;
}

async function defaultBuildStagedRevision(stageDir: string): Promise<void> {
  const isWin = process.platform === 'win32';
  const commands = [
    'npm ci --ignore-scripts --include=dev --no-audit --no-fund',
    'npm run build',
  ];
  for (const command of commands) {
    const options = { cwd: stageDir, windowsHide: true, maxBuffer: GIT_MAX_BUFFER, env: gitEnv() };
    if (isWin) {
      await execFileAsync('cmd.exe', ['/d', '/c', command.replace(/^npm /, 'npm.cmd ')], options);
    } else {
      const [bin, ...args] = command.split(' ');
      await execFileAsync(bin, args, options);
    }
  }
}

function verifyDistEntries(stageDir: string): void {
  for (const entry of REQUIRED_DIST_ENTRIES) {
    fs.accessSync(path.join(stageDir, 'dist', entry));
  }
}

function parseCommits(output: string): AppUpdateCommit[] {
  if (!output) return [];
  const commits: AppUpdateCommit[] = [];
  for (const line of output.split(/\r?\n/)) {
    if (!line) continue;
    const [sha, sSha, subject, date] = line.split('\x1f');
    if (!sha) continue;
    commits.push({
      sha,
      shortSha: sSha || sha.slice(0, 8),
      subject: subject || '(no subject)',
      date: date || '',
    });
  }
  return commits;
}

function readLastError(dataDir: string): string | undefined {
  const raw = readJsonSafe<LastUpdateErrorFile | null>(path.join(dataDir, LAST_ERROR_FILENAME), null);
  if (!raw || typeof raw.message !== 'string' || !raw.message.trim()) {
    return undefined;
  }
  return raw.message.trim();
}

function clearLastError(dataDir: string): void {
  try {
    fs.rmSync(path.join(dataDir, LAST_ERROR_FILENAME), { force: true });
  } catch {
    // Ignore missing/locked last error file.
  }
}

function swapDirectories(
  rootDir: string,
  stageDir: string,
  names: string[],
  commit: () => void
): void {
  const moves: Array<{ from: string; to: string }> = [];
  const move = (from: string, to: string) => {
    fs.renameSync(from, to);
    moves.push({ from, to });
  };
  try {
    for (const name of names) {
      const live = path.join(rootDir, name);
      if (fs.existsSync(live)) {
        move(live, path.join(stageDir, `previous-${name}`));
      }
      move(path.join(stageDir, name), live);
    }
    commit();
  } catch (err) {
    for (const { from, to } of moves.reverse()) {
      try {
        fs.renameSync(to, from);
      } catch {
        // Leave remaining backups in stageDir for manual recovery.
      }
    }
    throw err;
  }
}

export function buildFinishUpdateScript(): string {
  return `import { execFileSync } from 'node:child_process';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--no-respawn') {
      opts.noRespawn = true;
    } else if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > 0) {
        opts[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else if (i + 1 < argv.length) {
        opts[arg.slice(2)] = argv[++i];
      }
    }
  }
  return opts;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPidAlive(pid) {
  if (!pid || !Number.isFinite(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

async function waitForExit(pid, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (isPidAlive(pid) && Date.now() < deadline) {
    await sleep(150);
  }
}

function writeError(dataDir, message) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(
      path.join(dataDir, '${LAST_ERROR_FILENAME}'),
      JSON.stringify({ at: new Date().toISOString(), message }, null, 2),
      'utf8'
    );
  } catch {
    // Ignore error persistence failures.
  }
}

function spawnServer(rootDir, port) {
  const entry = path.join(rootDir, 'dist', 'server', 'src', 'index.js');
  if (!fs.existsSync(entry)) return;
  const env = { ...process.env };
  if (port) env.PORT = String(port);
  const child = spawn(process.execPath, [entry], {
    cwd: rootDir,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env,
  });
  child.unref();
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const restartSession = process.env.RWS_RESTART;
  delete process.env.RWS_RESTART;
  const rootDir = opts.root;
  const stageDir = opts.stage;
  const dataDir = opts.data;
  const target = opts.target;
  const pid = Number(opts.pid || 0);
  const port = opts.port || '';
  const swapModules = opts['swap-modules'] === '1';
  const noRespawn = Boolean(opts.noRespawn);

  const moves = [];
  const move = (from, to) => {
    fs.renameSync(from, to);
    moves.push({ from, to });
  };

  let succeeded = false;
  try {
    await waitForExit(pid, 12000);
    const git = (...args) => execFileSync('git', args, { cwd: rootDir, windowsHide: true, encoding: 'utf8' }).trim();
    if (git('branch', '--show-current') !== 'main' || git('rev-parse', 'HEAD') !== opts.previous ||
        git('status', '--porcelain', '--untracked-files=normal')) throw new Error('Checkout changed before restart.');
    const names = swapModules ? ['node_modules', 'dist'] : ['dist'];
    for (const name of names) {
      const live = path.join(rootDir, name);
      if (fs.existsSync(live)) {
        move(live, path.join(stageDir, 'previous-' + name));
      }
      move(path.join(stageDir, name), live);
    }
    execFileSync(
      'git',
      ['-c', 'merge.autoStash=false', 'merge', '--ff-only', '--no-overwrite-ignore', target],
      {
        cwd: rootDir,
        windowsHide: true,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' },
      }
    );
    try {
      fs.rmSync(path.join(dataDir, '${LAST_ERROR_FILENAME}'), { force: true });
    } catch {
      // Ignore missing file.
    }
    succeeded = true;
  } catch (err) {
    let rollbackFailed = false;
    for (const { from, to } of moves.reverse()) {
      try {
        fs.renameSync(to, from);
      } catch {
        rollbackFailed = true;
      }
    }
    const baseMsg = 'Update failed. Check the checkout and close other instances.';
    writeError(
      dataDir,
      rollbackFailed
        ? baseMsg + ' (Rollback incomplete; recover files from data/${STAGE_DIRNAME}.)'
        : baseMsg
    );
    if (!rollbackFailed) {
      try {
        fs.rmSync(stageDir, { recursive: true, force: true, maxRetries: 3 });
      } catch {
        // Leave stage for cleanup.
      }
    }
    process.exitCode = 1;
  } finally {
    if (succeeded) {
      try {
        fs.rmSync(stageDir, { recursive: true, force: true, maxRetries: 3 });
      } catch {
        // Ignore cleanup failure.
      }
    }
    if (!noRespawn) {
      try {
        if (restartSession) process.env.RWS_RESTART = restartSession;
        spawnServer(rootDir, port);
      } catch {
        // Ignore respawn errors.
      }
    }
    try {
      fs.rmSync(fileURLToPath(import.meta.url), { force: true });
    } catch {
      // Ignore self-removal errors.
    }
  }
}

void main();
`;
}

export function createAppUpdater(config: AppUpdaterConfig = {}): AppUpdater {
  const rootDir = path.resolve(config.rootDir ?? PROJECT_ROOT);
  const dataDir = path.resolve(config.dataDir ?? DEFAULT_DATA_DIR);
  const isDev = config.isDev ?? process.argv.includes('--dev');
  const port = config.port ?? Number(process.env.PORT || (isDev ? 4174 : 4173));
  const validateRemote = config.remoteValidator ?? isOfficialRemote;
  const buildStaged = config.buildStagedRevision ?? defaultBuildStagedRevision;
  const spawnFinisher = config.spawnFinisher ?? ((scriptPath: string, args: string[], restartSession: string) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      env: { ...process.env, RWS_RESTART: restartSession },
      cwd: rootDir,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  });

  let updating = false;

  const baseStatus = (checkedAt: string): AppUpdateStatus => ({
    state: 'unavailable',
    repo: APP_UPDATE_REPO,
    branch: APP_UPDATE_BRANCH,
    currentSha: null,
    currentShortSha: null,
    latestSha: null,
    latestShortSha: null,
    behindCount: 0,
    aheadCount: 0,
    commits: [],
    checkedAt,
    dirty: false,
    canUpdate: false,
    updating,
    isDevServer: isDev,
    lastError: readLastError(dataDir),
  });

  async function checkStatus(fetchRemote: boolean): Promise<AppUpdateStatus> {
    return inspectStatus(fetchRemote, false);
  }

  async function inspectStatus(fetchRemote: boolean, ignoreUpdating: boolean): Promise<AppUpdateStatus> {
    const checkedAt = new Date().toISOString();
    const status = baseStatus(checkedAt);

    if (!fs.existsSync(path.join(rootDir, '.git'))) {
      return {
        ...status,
        reason: 'Updates require a Git clone of Manaether/RimWebSort. ZIP installations use manual updates.',
      };
    }

    let remoteUrl: string;
    try {
      remoteUrl = gitSync(rootDir, ['remote', 'get-url', 'origin']);
    } catch {
      return {
        ...status,
        reason: 'No Git "origin" remote is configured for this installation.',
      };
    }

    if (!validateRemote(remoteUrl)) {
      return {
        ...status,
        reason: 'Expected the official Manaether/RimWebSort GitHub origin.',
      };
    }

    let branch = '';
    let currentSha: string;
    let dirty = false;
    try {
      branch = gitSync(rootDir, ['branch', '--show-current']);
      currentSha = gitSync(rootDir, ['rev-parse', 'HEAD']);
      dirty = Boolean(gitSync(rootDir, ['status', '--porcelain', '--untracked-files=normal']));
    } catch (err) {
      return {
        ...status,
        reason: extractCommandError(err, 'Could not inspect the local Git checkout.'),
      };
    }

    status.branch = branch || '(detached)';
    status.currentSha = currentSha;
    status.currentShortSha = shortSha(currentSha);
    status.dirty = dirty;

    if (fetchRemote) {
      try {
        await gitAsync(
          rootDir,
          ['fetch', '--no-tags', 'origin', 'refs/heads/main:refs/remotes/origin/main'],
          FETCH_TIMEOUT_MS
        );
      } catch (err) {
        throw new Error(`Could not reach GitHub to check for updates: ${extractCommandError(err, 'git fetch failed')}`);
      }
    }

    let latestSha: string | null = null;
    try {
      latestSha = gitSync(rootDir, ['rev-parse', '--verify', 'refs/remotes/origin/main']);
    } catch {
      if (fetchRemote) {
        throw new Error('Could not resolve origin/main after fetching from GitHub.');
      }
      latestSha = currentSha;
    }

    status.latestSha = latestSha;
    status.latestShortSha = shortSha(latestSha);

    if (latestSha !== currentSha) {
      const countsRaw = gitSync(rootDir, ['rev-list', '--left-right', '--count', 'HEAD...refs/remotes/origin/main']);
      const [aheadStr, behindStr] = countsRaw.split(/\s+/);
      status.aheadCount = Number.parseInt(aheadStr || '0', 10) || 0;
      status.behindCount = Number.parseInt(behindStr || '0', 10) || 0;

      if (status.behindCount > 0) {
        const logOut = gitSync(rootDir, [
          'log',
          '--max-count=15',
          '--format=%H%x1f%h%x1f%s%x1f%cI',
          'HEAD..refs/remotes/origin/main',
        ]);
        status.commits = parseCommits(logOut);
      }
    }

    if (branch !== APP_UPDATE_BRANCH) {
      return {
        ...status,
        state: 'blocked',
        canUpdate: false,
        reason: `Switch to the ${APP_UPDATE_BRANCH} branch before updating (currently on ${branch || 'detached HEAD'}).`,
      };
    }

    if (dirty) {
      return {
        ...status,
        state: 'blocked',
        canUpdate: false,
        reason: 'Save or discard local changes before updating.',
      };
    }

    if (status.behindCount === 0) {
      return {
        ...status,
        state: 'up_to_date',
        canUpdate: false,
      };
    }

    if (status.aheadCount > 0) {
      return {
        ...status,
        state: 'blocked',
        canUpdate: false,
        reason: 'Local commits prevent a fast-forward update.',
      };
    }

    const protectedHits = gitSync(rootDir, ['ls-tree', '--name-only', latestSha, ...PROTECTED_PATHS]);
    if (protectedHits) {
      return {
        ...status,
        state: 'blocked',
        canUpdate: false,
        reason: 'The update conflicts with local installation directories.',
      };
    }

    return {
      ...status,
      state: 'update_available',
      canUpdate: ignoreUpdating || !updating,
    };
  }

  async function applyUpdate(expectedSha?: string): Promise<AppUpdateApplyResult> {
    if (updating) {
      throw new AppUpdateConflictError('An update is already in progress.');
    }
    updating = true;

    const stageDir = path.join(dataDir, STAGE_DIRNAME);
    const runnerPath = path.join(dataDir, RUNNER_FILENAME);
    let stageCreated = false;
    let handoffToFinisher = false;

    try {
      const status = await inspectStatus(true, true);
      if (expectedSha && expectedSha !== status.latestSha)
        throw new AppUpdateConflictError('Update revision changed. Review the new commits first.');
      if (status.state === 'up_to_date') {
        return {
          response: {
            ok: true,
            updated: false,
            previousSha: status.currentSha,
            newSha: status.currentSha,
            restarting: false,
            commitsApplied: 0,
            message: 'RimWebSort is already up to date.',
          },
        };
      }

      if (!status.canUpdate || !status.currentSha || !status.latestSha) {
        throw new AppUpdateBlockedError(status.reason || 'RimWebSort cannot be updated right now.');
      }

      const previousSha = status.currentSha;
      const latestSha = status.latestSha;

      ensureDir(dataDir);
      try {
        fs.mkdirSync(stageDir);
        stageCreated = true;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
          throw new AppUpdateConflictError(
            `Another update is in progress or left data/${STAGE_DIRNAME} behind.`
          );
        }
        throw err;
      }

      const depChanges = gitSync(rootDir, [
        'diff',
        '--name-only',
        previousSha,
        latestSha,
        '--',
        'package.json',
        'package-lock.json',
      ]);
      const swapNodeModules = Boolean(depChanges);

      // Use a relative archive filename with cwd: stageDir so Windows tar.exe
      // does not misinterpret drive-letter colons as remote hosts.
      await gitAsync(rootDir, [
        'archive',
        '--format=tar',
        '--output',
        path.join(stageDir, 'source.tar'),
        latestSha,
      ]);
      const tarBin = process.platform === 'win32' ? 'tar.exe' : 'tar';
      await execFileAsync(tarBin, ['-xf', 'source.tar'], { cwd: stageDir, windowsHide: true });

      await buildStaged(stageDir);
      verifyDistEntries(stageDir);

      const branchNow = gitSync(rootDir, ['branch', '--show-current']);
      const headNow = gitSync(rootDir, ['rev-parse', 'HEAD']);
      const dirtyNow = Boolean(gitSync(rootDir, ['status', '--porcelain', '--untracked-files=normal']));
      if (branchNow !== APP_UPDATE_BRANCH || dirtyNow || headNow !== previousSha) {
        throw new AppUpdateBlockedError('The local checkout changed during the update build.');
      }

      clearLastError(dataDir);

      if (isDev) {
        const names = swapNodeModules ? ['node_modules', 'dist'] : ['dist'];
        swapDirectories(rootDir, stageDir, names, () => {
          gitSync(rootDir, ['-c', 'merge.autoStash=false', 'merge', '--ff-only', '--no-overwrite-ignore', latestSha]);
        });
        fs.rmSync(stageDir, { recursive: true, force: true, maxRetries: 3 });
        stageCreated = false;
        return {
          response: {
            ok: true,
            updated: true,
            previousSha,
            newSha: latestSha,
            restarting: false,
            commitsApplied: status.behindCount,
            message: `Updated RimWebSort to ${latestSha.slice(0, 8)}.`,
          },
        };
      }

      fs.writeFileSync(runnerPath, buildFinishUpdateScript(), { encoding: 'utf8', flag: 'wx' });
      const runnerArgs = [
        '--root', rootDir,
        '--stage', stageDir,
        '--data', dataDir,
        '--target', latestSha,
        '--previous', previousSha,
        '--pid', String(process.pid),
        '--port', String(port),
        '--swap-modules', swapNodeModules ? '1' : '0',
      ];
      const restartSession = secret();
      handoffToFinisher = true;
      return {
        response: {
          ok: true,
          updated: true,
          previousSha,
          newSha: latestSha,
          restarting: true,
          restartSession,
          commitsApplied: status.behindCount,
          message: `Built RimWebSort ${latestSha.slice(0, 8)}. Restarting server to apply update…`,
        },
        startRestart: () => spawnFinisher(runnerPath, runnerArgs, restartSession),
      };
    } catch (err) {
      if (!handoffToFinisher) {
        if (stageCreated && !['previous-node_modules', 'previous-dist'].some(name => fs.existsSync(path.join(stageDir, name)))) {
          try {
            fs.rmSync(stageDir, { recursive: true, force: true, maxRetries: 3 });
          } catch {
            // Leave stage for cleanup if locked.
          }
        }
        try {
          if (stageCreated) fs.rmSync(runnerPath, { force: true });
        } catch {
          // Ignore runner cleanup failure.
        }
      }
      throw err;
    } finally {
      if (!handoffToFinisher) {
        updating = false;
      }
    }
  }

  return { checkStatus, applyUpdate };
}
