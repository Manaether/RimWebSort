import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

describe('Windows installer and launcher batch scripts', () => {
  it('provides install-rimwebsort.bat and includes it in Windows release packaging', () => {
    const installBatPath = path.join(REPO_ROOT, 'install-rimwebsort.bat');
    const startBatPath = path.join(REPO_ROOT, 'start-rimwebsort.bat');
    const releaseWorkflowPath = path.join(REPO_ROOT, '.github', 'workflows', 'release.yml');

    expect(fs.existsSync(installBatPath)).toBe(true);
    expect(fs.existsSync(startBatPath)).toBe(true);
    expect(fs.existsSync(releaseWorkflowPath)).toBe(true);

    const installBat = fs.readFileSync(installBatPath, 'utf8');
    const startBat = fs.readFileSync(startBatPath, 'utf8');
    const releaseYml = fs.readFileSync(releaseWorkflowPath, 'utf8');

    expect(installBat).toContain('OpenJS.NodeJS.LTS');
    expect(installBat).toContain('!NODE_MAJ! EQU 22 if !NODE_MIN! GEQ 12');
    expect(installBat).toContain('call npm.cmd ci --ignore-scripts');
    expect(installBat).toContain('call npm.cmd run build');
    expect(installBat).toContain('npm.cmd ci --ignore-scripts --omit=dev');
    expect(installBat).toContain('--check');
    expect(installBat).toContain('--no-pause');

    expect(startBat).toContain('install-rimwebsort.bat');
    expect(startBat).toContain('node server\\scripts\\production-build.mjs');
    expect(releaseYml).toContain('server/scripts/production-build.mjs');
    expect(releaseYml).toContain('install-rimwebsort.bat');
    expect(releaseYml).toContain('start-rimwebsort.bat');
  });

  it('rebuilds stale checkouts once, stops on failed builds and leaves portable releases alone', async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'rws build check '));
    const script = 'server/scripts/production-build.mjs';
    const run = () => execFileAsync(process.execPath, [script], { cwd, windowsHide: true });
    const put = (file: string, value = '') => {
      const target = path.join(cwd, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, value);
    };
    try {
      put(script, fs.readFileSync(path.join(REPO_ROOT, script), 'utf8'));
      for (const output of ['client/index.html', 'server/src/index.js', 'server/src/security/http.js', 'shared/index.js'])
        put('dist/' + output);
      expect((await run()).stdout).toBe(''); // Portable, no sources or build stamp.
      for (const input of ['server/src/index.ts', 'client/index.html', 'package-lock.json',
        'vite.config.ts', 'client/tsconfig.json', 'server/tsconfig.json']) put(input);
      put('client/src/services/session.ts', 'before\n');
      put('package.json', JSON.stringify({ scripts: { build: 'node build.cjs' } }));
      put('build.cjs', `
        const fs = require('node:fs');
        fs.appendFileSync('builds', 'x');
        require('node:child_process').execFileSync(process.execPath, ['${script}', '--record']);
      `);
      await run(); // Existing dist from before the launcher update.
      await run();
      put('client/src/services/session.ts', 'after\n');
      await run(); // A pull changed only the browser code.
      put('client/src/services/session.ts', 'after\r\n');
      await run();
      expect(fs.readFileSync(path.join(cwd, 'builds'), 'utf8')).toBe('xx');
      put('shared/new.ts', 'new input');
      put('build.cjs', 'process.exit(1)');
      await expect(run()).rejects.toThrow();
      await expect(run()).rejects.toThrow();
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }, 30_000);

  if (process.platform === 'win32') {
    it('passes read-only environment check with --check --no-pause', async () => {
      const { stdout } = await execFileAsync(
        'cmd.exe',
        ['/d', '/c', 'install-rimwebsort.bat', '--check', '--no-pause'],
        {
          cwd: REPO_ROOT,
          encoding: 'utf8',
          timeout: 25_000,
          windowsHide: true,
        },
      );

      expect(stdout).toContain('[OK] Node.js');
      expect(stdout).toContain('[OK] npm');
      expect(stdout).toContain('Environment check completed successfully.');
    }, 30_000);
  }
});
