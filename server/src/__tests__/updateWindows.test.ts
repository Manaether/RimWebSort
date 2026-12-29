import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, it, vi } from 'vitest';
import { createAppUpdater } from '../services/appUpdater.js';

const { sync, asyncCommand } = vi.hoisted(() => ({ sync: vi.fn(), asyncCommand: vi.fn() }));
vi.mock('node:child_process', () => ({
  execFileSync: sync,
  execFile: Object.assign(vi.fn(), { [promisify.custom]: asyncCommand }),
  spawn: vi.fn(),
}));

it('hides console windows for update checks, extraction and both npm commands', async () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-window-'));
  const dataDir = path.join(rootDir, 'data');
  try {
    fs.mkdirSync(path.join(rootDir, '.git'));
    fs.mkdirSync(dataDir);
    sync.mockImplementation((_file, args) => {
      switch (args[0]) {
        case 'remote': return 'https://github.com/Manaether/RimWebSort.git';
        case 'branch': return 'main';
        case 'rev-parse': return (args[1] === 'HEAD' ? 'a' : 'b').repeat(40);
        case 'rev-list': return '0 1';
        default: return '';
      }
    });
    asyncCommand.mockImplementation(async (_file, args) => {
      // Stop after the last build command, before anything is swapped or restarted.
      if (args.join(' ').endsWith('run build')) throw new Error('test build stopped');
      return { stdout: '' };
    });
    const updater = createAppUpdater({ rootDir, dataDir, isDev: false });
    await expect(updater.applyUpdate()).rejects.toThrow('test build stopped');
    const windows = process.platform === 'win32';
    const npm = windows ? 'cmd.exe' : 'npm';
    expect(asyncCommand.mock.calls.map(([file]) => file)).toEqual([
      'git', 'git', windows ? 'tar.exe' : 'tar', npm, npm,
    ]);
    for (const [file, , options] of [...sync.mock.calls, ...asyncCommand.mock.calls]) {
      expect(options.windowsHide, file).toBe(true);
    }
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
