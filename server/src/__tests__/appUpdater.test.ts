import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppUpdateApplyResponse, AppUpdateStatus } from '#shared';
import { DataStore } from '../config.js';
import {
  AppUpdateBlockedError,
  AppUpdateConflictError,
  createAppUpdater,
  isOfficialRemote,
  type AppUpdater,
} from '../services/appUpdater.js';
import { registerAppUpdateRoutes } from '../routes/appUpdate.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test User',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test User',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      GIT_TERMINAL_PROMPT: '0',
    },
  }).trim();
}

function writeDistStub(stageDir: string, marker: string): void {
  fs.mkdirSync(path.join(stageDir, 'dist', 'client'), { recursive: true });
  fs.mkdirSync(path.join(stageDir, 'dist', 'server', 'src'), { recursive: true });
  fs.mkdirSync(path.join(stageDir, 'dist', 'shared'), { recursive: true });
  fs.writeFileSync(path.join(stageDir, 'dist', 'client', 'index.html'), `<html>${marker}</html>`, 'utf8');
  fs.writeFileSync(path.join(stageDir, 'dist', 'server', 'src', 'index.js'), `// ${marker}\n`, 'utf8');
  fs.writeFileSync(path.join(stageDir, 'dist', 'shared', 'index.js'), `// ${marker}\n`, 'utf8');
}

function setupRepoFixture() {
  const base = makeTempDir('rws-updater-');
  const originDir = path.join(base, 'origin.git');
  const seedDir = path.join(base, 'seed');
  const cloneDir = path.join(base, 'clone');
  const dataDir = path.join(cloneDir, 'data');

  fs.mkdirSync(originDir, { recursive: true });
  git(originDir, ['init', '--bare', '-b', 'main']);

  git(base, ['clone', originDir, seedDir]);
  git(seedDir, ['checkout', '-b', 'main']);
  fs.writeFileSync(path.join(seedDir, '.gitignore'), 'dist/\ndata/\nnode_modules/\n', 'utf8');
  fs.writeFileSync(path.join(seedDir, 'README.md'), 'initial\n', 'utf8');
  git(seedDir, ['add', '.gitignore', 'README.md']);
  git(seedDir, ['commit', '-m', 'chore: initial commit']);
  git(seedDir, ['push', '-u', 'origin', 'main']);

  git(base, ['clone', originDir, cloneDir]);
  writeDistStub(cloneDir, 'old-build');
  fs.mkdirSync(dataDir, { recursive: true });

  const initialSha = git(cloneDir, ['rev-parse', 'HEAD']);

  const pushRemoteCommit = (relPath: string, content: string, message: string, forceAdd = false): string => {
    const full = path.join(seedDir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
    git(seedDir, forceAdd ? ['add', '-f', relPath] : ['add', relPath]);
    git(seedDir, ['commit', '-m', message]);
    git(seedDir, ['push', 'origin', 'main']);
    return git(seedDir, ['rev-parse', 'HEAD']);
  };

  return { base, originDir, seedDir, cloneDir, dataDir, initialSha, pushRemoteCommit };
}

async function withServer(
  app: express.Express,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // Ignore cleanup issues on Windows.
    }
  }
});

describe('isOfficialRemote', () => {
  it('accepts official HTTPS and SSH URLs for Manaether/RimWebSort', () => {
    expect(isOfficialRemote('https://github.com/Manaether/RimWebSort.git')).toBe(true);
    expect(isOfficialRemote('https://github.com/Manaether/RimWebSort')).toBe(true);
    expect(isOfficialRemote('https://github.com/manaether/rimwebsort/')).toBe(true);
    expect(isOfficialRemote('git@github.com:Manaether/RimWebSort.git')).toBe(true);
    expect(isOfficialRemote('ssh://git@github.com/Manaether/RimWebSort.git')).toBe(true);
  });

  it('rejects forks, other repos, and local paths', () => {
    expect(isOfficialRemote('https://github.com/SomeoneElse/RimWebSort.git')).toBe(false);
    expect(isOfficialRemote('https://github.com/Manaether/OtherRepo.git')).toBe(false);
    expect(isOfficialRemote('C:\\repos\\RimWebSort')).toBe(false);
    expect(isOfficialRemote('')).toBe(false);
  });
});

describe('createAppUpdater', () => {
  it('returns unavailable when directory is not a git clone', async () => {
    const dir = makeTempDir('rws-nogit-');
    const updater = createAppUpdater({ rootDir: dir, dataDir: path.join(dir, 'data') });
    const status = await updater.checkStatus(false);
    expect(status.state).toBe('unavailable');
    expect(status.canUpdate).toBe(false);
    expect(status.reason).toMatch(/ZIP/i);
  });

  it('returns unavailable when origin is not official', async () => {
    const { cloneDir, dataDir } = setupRepoFixture();
    const updater = createAppUpdater({
      rootDir: cloneDir,
      dataDir,
      remoteValidator: isOfficialRemote,
    });
    const status = await updater.checkStatus(false);
    expect(status.state).toBe('unavailable');
    expect(status.canUpdate).toBe(false);
    expect(status.reason).toMatch(/official/i);
  });

  it('reports up_to_date on clean main matching origin/main', async () => {
    const { cloneDir, dataDir, initialSha } = setupRepoFixture();
    const updater = createAppUpdater({
      rootDir: cloneDir,
      dataDir,
      remoteValidator: () => true,
    });
    const status = await updater.checkStatus(true);
    expect(status.state).toBe('up_to_date');
    expect(status.currentSha).toBe(initialSha);
    expect(status.latestSha).toBe(initialSha);
    expect(status.behindCount).toBe(0);
    expect(status.canUpdate).toBe(false);
  });

  it('reports blocked when working tree is dirty or not on main', async () => {
    const { cloneDir, dataDir, pushRemoteCommit } = setupRepoFixture();
    pushRemoteCommit('README.md', 'v2\n', 'feat: update readme');

    fs.writeFileSync(path.join(cloneDir, 'README.md'), 'dirty\n', 'utf8');
    const updater = createAppUpdater({
      rootDir: cloneDir,
      dataDir,
      remoteValidator: () => true,
    });
    const dirtyStatus = await updater.checkStatus(true);
    expect(dirtyStatus.state).toBe('blocked');
    expect(dirtyStatus.dirty).toBe(true);
    expect(dirtyStatus.canUpdate).toBe(false);

    fs.writeFileSync(path.join(cloneDir, 'README.md'), 'initial\n', 'utf8');
    git(cloneDir, ['checkout', '-b', 'feature/test']);
    const branchStatus = await updater.checkStatus(false);
    expect(branchStatus.state).toBe('blocked');
    expect(branchStatus.branch).toBe('feature/test');
    expect(branchStatus.canUpdate).toBe(false);
  });

  it('detects incoming commits from origin/main', async () => {
    const { cloneDir, dataDir, pushRemoteCommit } = setupRepoFixture();
    pushRemoteCommit('a.txt', 'hello\n', 'feat: add a');
    const latest = pushRemoteCommit('b.txt', 'world\n', 'fix: add b');

    const updater = createAppUpdater({
      rootDir: cloneDir,
      dataDir,
      remoteValidator: () => true,
    });
    const status = await updater.checkStatus(true);
    expect(status.state).toBe('update_available');
    expect(status.latestSha).toBe(latest);
    expect(status.behindCount).toBe(2);
    expect(status.aheadCount).toBe(0);
    expect(status.commits).toHaveLength(2);
    expect(status.commits[0].subject).toBe('fix: add b');
    expect(status.commits[1].subject).toBe('feat: add a');
    expect(status.canUpdate).toBe(true);
  });

  it('blocks update when local branch has diverged commits', async () => {
    const { cloneDir, dataDir, pushRemoteCommit } = setupRepoFixture();
    pushRemoteCommit('remote.txt', 'r\n', 'feat: remote commit');
    fs.writeFileSync(path.join(cloneDir, 'local.txt'), 'l\n', 'utf8');
    git(cloneDir, ['add', 'local.txt']);
    git(cloneDir, ['commit', '-m', 'feat: local commit']);

    const updater = createAppUpdater({
      rootDir: cloneDir,
      dataDir,
      remoteValidator: () => true,
    });
    const status = await updater.checkStatus(true);
    expect(status.state).toBe('blocked');
    expect(status.aheadCount).toBe(1);
    expect(status.behindCount).toBe(1);
    expect(status.canUpdate).toBe(false);
    expect(status.reason).toMatch(/fast-forward/i);
  });

  it('blocks update when incoming commit touches protected directory', async () => {
    const { cloneDir, dataDir, pushRemoteCommit } = setupRepoFixture();
    pushRemoteCommit('data/conflict.txt', 'bad\n', 'chore: accidental data commit', true);

    const updater = createAppUpdater({
      rootDir: cloneDir,
      dataDir,
      remoteValidator: () => true,
    });
    const status = await updater.checkStatus(true);
    expect(status.state).toBe('blocked');
    expect(status.canUpdate).toBe(false);
    expect(status.reason).toMatch(/conflicts/i);
  });

  it('applies update directly in dev mode with rollback-safe dist swap', async () => {
    const { cloneDir, dataDir, pushRemoteCommit } = setupRepoFixture();
    const latest = pushRemoteCommit('README.md', 'new-version\n', 'feat: new version');

    const updater = createAppUpdater({
      rootDir: cloneDir,
      dataDir,
      isDev: true,
      remoteValidator: () => true,
      buildStagedRevision: async (stageDir) => {
        writeDistStub(stageDir, 'new-build');
      },
    });

    await expect(updater.applyUpdate('0'.repeat(40))).rejects.toThrow('revision changed');
    const { response, startRestart } = await updater.applyUpdate(latest);
    expect(startRestart).toBeUndefined();
    expect(response.ok).toBe(true);
    expect(response.updated).toBe(true);
    expect(response.restarting).toBe(false);
    expect(response.newSha).toBe(latest);
    expect(response.commitsApplied).toBe(1);

    expect(git(cloneDir, ['rev-parse', 'HEAD'])).toBe(latest);
    expect(fs.readFileSync(path.join(cloneDir, 'dist', 'client', 'index.html'), 'utf8')).toContain('new-build');
    expect(fs.readFileSync(path.join(cloneDir, 'README.md'), 'utf8')).toContain('new-version');
    expect(fs.existsSync(path.join(dataDir, '.rimwebsort-update'))).toBe(false);
  });

  it('stages update and generates working finisher script in production mode', async () => {
    const { cloneDir, dataDir, pushRemoteCommit } = setupRepoFixture();
    const latest = pushRemoteCommit('README.md', 'prod-version\n', 'feat: prod version');

    let capturedScript = '';
    let capturedArgs: string[] = [];

    const updater = createAppUpdater({
      rootDir: cloneDir,
      dataDir,
      isDev: false,
      port: 4173,
      remoteValidator: () => true,
      buildStagedRevision: async (stageDir) => {
        writeDistStub(stageDir, 'prod-build');
      },
      spawnFinisher: (scriptPath, args) => {
        capturedScript = scriptPath;
        capturedArgs = args;
      },
    });

    const { response, startRestart } = await updater.applyUpdate();
    expect(response.ok).toBe(true);
    expect(response.updated).toBe(true);
    expect(response.restarting).toBe(true);
    expect(response.newSha).toBe(latest);
    expect(startRestart).toBeTypeOf('function');

    startRestart!();
    expect(fs.existsSync(capturedScript)).toBe(true);

    // Run finisher with pid=0 and --no-respawn to simulate post-exit swap safely.
    const testArgs = capturedArgs.map((arg, idx) => (capturedArgs[idx - 1] === '--pid' ? '0' : arg));
    execFileSync(process.execPath, [capturedScript, ...testArgs, '--no-respawn'], { cwd: cloneDir });

    expect(git(cloneDir, ['rev-parse', 'HEAD'])).toBe(latest);
    expect(fs.readFileSync(path.join(cloneDir, 'dist', 'client', 'index.html'), 'utf8')).toContain('prod-build');
    expect(fs.readFileSync(path.join(cloneDir, 'README.md'), 'utf8')).toContain('prod-version');
    expect(fs.existsSync(path.join(dataDir, '.rimwebsort-update'))).toBe(false);
    expect(fs.existsSync(capturedScript)).toBe(false);
  });

  it('cleans up stage and leaves live checkout untouched when build fails', async () => {
    const { cloneDir, dataDir, initialSha, pushRemoteCommit } = setupRepoFixture();
    pushRemoteCommit('README.md', 'broken\n', 'feat: broken build');

    const updater = createAppUpdater({
      rootDir: cloneDir,
      dataDir,
      isDev: true,
      remoteValidator: () => true,
      buildStagedRevision: async () => {
        throw new Error('simulated build failure');
      },
    });

    await expect(updater.applyUpdate()).rejects.toThrow('simulated build failure');
    expect(git(cloneDir, ['rev-parse', 'HEAD'])).toBe(initialSha);
    expect(fs.readFileSync(path.join(cloneDir, 'dist', 'client', 'index.html'), 'utf8')).toContain('old-build');
    expect(fs.existsSync(path.join(dataDir, '.rimwebsort-update'))).toBe(false);
  });
});

describe('app-update HTTP routes', () => {
  function makeSampleStatus(overrides: Partial<AppUpdateStatus> = {}): AppUpdateStatus {
    return {
      state: 'update_available',
      repo: 'Manaether/RimWebSort',
      branch: 'main',
      currentSha: '1111111111111111',
      currentShortSha: '11111111',
      latestSha: '2222222222222222',
      latestShortSha: '22222222',
      behindCount: 1,
      aheadCount: 0,
      commits: [{ sha: '2222222222222222', shortSha: '22222222', subject: 'feat: test', date: '2026-12-26T00:00:00Z' }],
      checkedAt: '2026-12-26T00:00:00Z',
      dirty: false,
      canUpdate: true,
      updating: false,
      isDevServer: false,
      ...overrides,
    };
  }

  it('serves status, check, and apply with restart hook', async () => {
    const dataDir = makeTempDir('rws-route-');
    const store = new DataStore(dataDir);
    const restartCalls = vi.fn();
    const updater: AppUpdater = {
      checkStatus: vi.fn(async (fetchRemote) =>
        makeSampleStatus({ behindCount: fetchRemote ? 2 : 1 })
      ),
      applyUpdate: vi.fn(async () => ({
        response: {
          ok: true,
          updated: true,
          previousSha: '1111111111111111',
          newSha: '2222222222222222',
          restarting: true,
          commitsApplied: 2,
          message: 'Restarting…',
        } satisfies AppUpdateApplyResponse,
        startRestart: vi.fn(),
      })),
    };

    const app = express();
    app.use(express.json());
    const router = express.Router();
    registerAppUpdateRoutes(router, {
      store,
      getState: () => { throw new Error('unused'); },
      rebuildCache: () => { throw new Error('unused'); },
      invalidateCache: () => {},
    }, { updater, onRequestRestart: restartCalls });
    app.use('/api', router);

    await withServer(app, async (baseUrl) => {
      const s = await fetch(`${baseUrl}/api/app-update/status`);
      expect(s.status).toBe(200);
      expect(((await s.json()) as AppUpdateStatus).behindCount).toBe(1);

      const c = await fetch(`${baseUrl}/api/app-update/check`, { method: 'POST' });
      expect(c.status).toBe(200);
      expect(((await c.json()) as AppUpdateStatus).behindCount).toBe(2);

      const a = await fetch(`${baseUrl}/api/app-update/apply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedSha: 'a'.repeat(40) }) });
      expect(a.status).toBe(200);
      expect(((await a.json()) as AppUpdateApplyResponse).restarting).toBe(true);
    });

    expect(restartCalls).toHaveBeenCalledTimes(1);
  });

  it('maps blocked, conflict, and fetch errors to 400, 409, and 502', async () => {
    const dataDir = makeTempDir('rws-route-err-');
    const store = new DataStore(dataDir);
    let applyError: Error = new AppUpdateBlockedError('dirty checkout');
    const updater: AppUpdater = {
      checkStatus: vi.fn(async () => { throw new Error('network down'); }),
      applyUpdate: vi.fn(async () => { throw applyError; }),
    };

    const app = express();
    app.use(express.json());
    const router = express.Router();
    registerAppUpdateRoutes(router, {
      store,
      getState: () => { throw new Error('unused'); },
      rebuildCache: () => { throw new Error('unused'); },
      invalidateCache: () => {},
    }, { updater });
    app.use('/api', router);

    await withServer(app, async (baseUrl) => {
      const checkRes = await fetch(`${baseUrl}/api/app-update/check`, { method: 'POST' });
      expect(checkRes.status).toBe(502);

      const blockedRes = await fetch(`${baseUrl}/api/app-update/apply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedSha: 'a'.repeat(40) }) });
      expect(blockedRes.status).toBe(400);

      applyError = new AppUpdateConflictError('update already running');
      const conflictRes = await fetch(`${baseUrl}/api/app-update/apply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedSha: 'a'.repeat(40) }) });
      expect(conflictRes.status).toBe(409);
    });
  });
});
