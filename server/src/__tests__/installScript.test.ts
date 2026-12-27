import { execFile } from 'node:child_process';
import fs from 'node:fs';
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
    expect(releaseYml).toContain('install-rimwebsort.bat');
    expect(releaseYml).toContain('start-rimwebsort.bat');
  });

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
