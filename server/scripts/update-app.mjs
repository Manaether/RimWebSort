import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const data = path.join(root, 'data');
const startup = process.argv.includes('--startup');

function enabled() {
  try {
    return JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8')).autoUpdateApp === true;
  } catch {
    return false;
  }
}

function git(...args) {
  return execFileSync('git', args, {
    cwd: root,
    windowsHide: true,
    encoding: 'utf8',
    timeout: args[0] === 'fetch' ? 15000 : undefined,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' },
  }).trim();
}

function cleanMain() {
  return git('branch', '--show-current') === 'main'
    && !git('status', '--porcelain', '--untracked-files=normal');
}

function prepareBuild(stage, revision) {
  const archive = path.join(stage, 'source.tar');
  git('archive', '--format=tar', '--output', archive, revision);
  execFileSync('tar.exe', ['-xf', 'source.tar'], { cwd: stage, windowsHide: true });
  for (const command of ['npm.cmd ci --ignore-scripts --include=dev --no-audit --no-fund', 'npm.cmd run build']) {
    execFileSync('cmd.exe', ['/d', '/c', command], { cwd: stage, windowsHide: true, stdio: 'inherit' });
  }
  for (const entry of ['client/index.html', 'server/src/index.js', 'shared/index.js']) {
    fs.accessSync(path.join(stage, 'dist', entry));
  }
}

function update() {
  if (!fs.existsSync(path.join(root, '.git'))) {
    throw new Error('Updates require a Git clone of Manaether/RimWebSort.');
  }
  const remote = git('remote', 'get-url', 'origin');
  if (!/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)Manaether\/RimWebSort(?:\.git)?\/?$/i.test(remote)) {
    throw new Error('Expected the official Manaether/RimWebSort GitHub origin.');
  }
  if (!cleanMain()) throw new Error('Switch to main and save local changes before updating.');
  const current = git('rev-parse', 'HEAD');
  console.log('Checking RimWebSort on GitHub...');
  git('fetch', '--no-tags', 'origin', 'refs/heads/main:refs/remotes/origin/main');
  const next = git('rev-parse', 'refs/remotes/origin/main');
  if (current === next) {
    console.log('RimWebSort is up to date (' + current.slice(0, 8) + ').');
    return;
  }
  if (git('merge-base', current, next) !== current) {
    throw new Error('Local commits prevent a fast-forward update.');
  }
  if (git('ls-tree', '--name-only', next, 'data', 'node_modules', 'dist', 'tools/todds')) {
    throw new Error('The update conflicts with local installation directories.');
  }

  console.log('Preparing RimWebSort ' + current.slice(0, 8) + ' -> ' + next.slice(0, 8));
  fs.mkdirSync(data, { recursive: true });
  const stage = path.join(data, '.rimwebsort-update');
  // Exclusive creation also prevents two launchers from updating the same installation.
  fs.mkdirSync(stage);
  let keepStage = false;
  const moves = [];
  function move(from, to) {
    fs.renameSync(from, to);
    moves.push({ from, to });
  }
  try {
    prepareBuild(stage, next);
    if (!cleanMain() || git('rev-parse', 'HEAD') !== current) {
      throw new Error('The checkout changed during the build.');
    }
    for (const name of ['node_modules', 'dist']) {
      const live = path.join(root, name);
      if (fs.existsSync(live)) move(live, path.join(stage, 'previous-' + name));
      move(path.join(stage, name), live);
    }
    git('-c', 'merge.autoStash=false', 'merge', '--ff-only', '--no-overwrite-ignore', next);
  } catch (error) {
    try {
      for (const { from, to } of moves.reverse()) fs.renameSync(to, from);
    } catch {
      // Keep every remaining backup available for recovery.
      keepStage = true;
      process.exitCode = 1;
      throw new Error('Close running instances and recover previous files from data/.rimwebsort-update.');
    }
    throw error;
  } finally {
    if (!keepStage) {
      try {
        fs.rmSync(stage, { recursive: true, force: true, maxRetries: 3 });
      } catch {
        console.warn('Could not clean data/.rimwebsort-update. Further updates will pause.');
      }
    }
  }
  console.log('Installed RimWebSort ' + next.slice(0, 8) + '.');
}

if (!startup || enabled()) {
  try {
    update();
  } catch (error) {
    console.warn('RimWebSort update skipped.', error.message);
    if (!startup) process.exitCode = 1;
  }
}
