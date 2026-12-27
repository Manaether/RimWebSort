import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { privateGithubFetch } from '../services/privateGithub.js';

vi.mock('node:child_process', () => ({ execFile: vi.fn() }));
const cli = vi.mocked(execFile);
const fallback = vi.fn<typeof fetch>();
const sha = 'a'.repeat(40);
const api = 'https://api.github.com/repos/Example/Mods';
const raw = 'https://raw.githubusercontent.com/Example/Mods';
let dataDir: string;

function optIn() {
  fs.writeFileSync(path.join(dataDir, 'github-cli-sources.json'), JSON.stringify(['example/mods@dev/Local']));
  return privateGithubFetch(dataDir, 'Example/Mods', 'dev/Local', fallback);
}

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimwebsort-gh-'));
  cli.mockReset();
  fallback.mockReset();
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('privateGithubFetch', () => {
  it('only activates for a locally allowlisted repo and case-exact branch', () => {
    expect(privateGithubFetch(dataDir, 'Example/Mods', 'dev/Local', fallback)).toBe(fallback);
    fs.writeFileSync(path.join(dataDir, 'github-cli-sources.json'), 'invalid');
    expect(privateGithubFetch(dataDir, 'Example/Mods', 'dev/Local', fallback)).toBe(fallback);
    expect(optIn()).not.toBe(fallback);
    expect(privateGithubFetch(dataDir, 'Example/Mods', 'dev/local', fallback)).toBe(fallback);
    expect(privateGithubFetch(dataDir, 'Example/Other', 'dev/Local', fallback)).toBe(fallback);
    expect(cli).not.toHaveBeenCalled();
  });

  it('reads commit, tree and immutable raw bytes using bounded read-only CLI requests', async () => {
    const bytes = Buffer.from([0, 0x80, 0xff]);
    cli.mockImplementation((_file, _args, _options, callback) => {
      const body = JSON.stringify({ type: 'file', encoding: 'base64', size: bytes.length, content: bytes.toString('base64') });
      callback?.(null, Buffer.from(body) as never, '');
      return {} as ReturnType<typeof execFile>;
    });
    const get = optIn();
    const signal = new AbortController().signal;
    await get(api + '/commits/dev%2FLocal', { signal });
    await get(api + '/git/trees/' + sha + '?recursive=1');
    const response = await get(raw + '/' + sha + '/MPCompat_Mod/Textures/Test%20%231.png');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);

    const baseArgs = ['api', '--hostname', 'github.com', '--method', 'GET'];
    const calls = cli.mock.calls.map(([command, args, options]) => {
      const { maxBuffer, timeout, signal, windowsHide } = options as import('node:child_process').ExecFileOptions;
      return { command, args, maxBuffer, timeout, signal, windowsHide };
    });
    expect(calls).toEqual([
      { command: 'gh', args: [...baseArgs, 'repos/Example/Mods/commits/dev%2FLocal'],
        maxBuffer: 4 * 1024 ** 2, timeout: 20_000, signal, windowsHide: true },
      { command: 'gh', args: [...baseArgs, 'repos/Example/Mods/git/trees/' + sha + '?recursive=1'],
        maxBuffer: 8 * 1024 ** 2, timeout: 20_000, signal: undefined, windowsHide: true },
      { command: 'gh', args: [...baseArgs,
        'repos/Example/Mods/contents/MPCompat_Mod/Textures/Test%20%231.png?ref=' + sha],
        maxBuffer: 2 * 1024 ** 2, timeout: 20_000, signal: undefined, windowsHide: true },
    ]);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('follows only the pinned file blob and rejects incomplete content', async () => {
    const blob = 'b'.repeat(40);
    const replies = [
      { type: 'file', encoding: 'none', size: 2, sha: blob },
      { encoding: 'base64', sha: blob, content: 'AP8=' },
      { type: 'file', encoding: 'base64', size: 10, content: 'AP8=' },
    ];
    cli.mockImplementation((_file, _args, _options, callback) => {
      callback?.(null, Buffer.from(JSON.stringify(replies.shift())) as never, '');
      return {} as ReturnType<typeof execFile>;
    });
    const get = optIn();
    const url = raw + '/' + sha + '/Assemblies/Sample.dll';
    expect(Buffer.from(await (await get(url)).arrayBuffer())).toEqual(Buffer.from([0, 255]));
    expect(cli.mock.calls[1][1]).toContain('repos/Example/Mods/git/blobs/' + blob);
    await expect(get(url)).rejects.toThrow('GitHub CLI could not read');
  });

  it('rejects unexpected requests before launching the CLI', async () => {
    const get = optIn();
    for (const url of [
      api + '/commits/main',
      api + '/commits/dev%2FLocal\n',
      api + '/git/trees/' + sha + '?recursive=1&extra=1',
      api.replace('/Mods', '/Other') + '/commits/dev%2FLocal',
      api.replace('api.github.com', 'api.github.com.evil.test') + '/commits/dev%2FLocal',
      raw + '/main/MPCompat_Mod/About/About.xml',
      raw + '/' + sha + '/MPCompat_Mod/%2e%2e/About.xml',
      raw + '/' + sha + '/MPCompat_Mod/%2F/About.xml',
      raw + '/' + sha + '/MPCompat_Mod/About.xml?ref=main',
    ]) await expect(get(url)).rejects.toThrow('Unsupported request');
    await expect(get(api + '/commits/dev%2FLocal', { method: 'POST' })).rejects.toThrow('Unsupported request');
    expect(cli).not.toHaveBeenCalled();
    expect(fallback).not.toHaveBeenCalled();
  });

  it('returns a fixed error when the command fails', async () => {
    cli.mockImplementation((_file, _args, _options, callback) => {
      callback?.(new Error('private stderr'), '', '');
      return {} as ReturnType<typeof execFile>;
    });
    await expect(optIn()(api + '/commits/dev%2FLocal')).rejects.toThrow(
      'GitHub CLI could not read the configured source. Check GitHub CLI access and try again.',
    );
    expect(fallback).not.toHaveBeenCalled();
  });
});
