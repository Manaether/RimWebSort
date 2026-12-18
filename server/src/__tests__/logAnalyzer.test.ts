import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parsePlayerLog, resolvePlayerLogPath } from '../engine/logAnalyzer.js';
import type { ModRecord } from '../types.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('logAnalyzer', () => {
  it('groups repeated errors and attributes stack traces to active mods', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-log-'));
    tempDirs.push(root);
    const logPath = path.join(root, 'Player.log');

    fs.writeFileSync(
      logPath,
      [
        'RimWorld 1.7.5041',
        'NullReferenceException: Object reference not set',
        '  at FancyMod.Patch.Postfix () [0x00001]',
        'NullReferenceException: Object reference not set',
        '  at FancyMod.Patch.Postfix () [0x00001]',
        '[Warning] Something minor happened',
      ].join('\n'),
      'utf8'
    );

    const mod: ModRecord = {
      modKey: 'workshop:123',
      packageId: 'author.fancymod',
      packageIdLower: 'author.fancymod',
      name: 'Fancy Mod',
      authors: [],
      description: '',
      supportedVersions: ['1.7'],
      versionFolders: [],
      dependencies: [],
      loadBefore: [],
      loadAfter: [],
      forceLoadBefore: [],
      forceLoadAfter: [],
      incompatibleWith: [],
      source: 'workshop',
      path: 'C:\\mods\\123',
      folderName: '123',
      hasPreview: false,
      sizeBytes: 100,
      mtimeMs: 1,
      contentFootprint: {
        hasAssemblies: true,
        assemblyCount: 1,
        assemblyNames: ['FancyMod.dll'],
        hasPatches: false,
        hasDefs: false,
        hasLanguages: false,
      },
    };

    const parsed = parsePlayerLog(logPath, [mod]);
    expect(parsed.exists).toBe(true);
    expect(parsed.summary.errors).toBe(2);
    expect(parsed.summary.warnings).toBe(1);
    expect(parsed.entries[0].count).toBe(2);
    expect(parsed.entries[0].attributedMods[0].packageIdLower).toBe('author.fancymod');
  });

  it('falls back from missing root Player.log to Logs/Player.log, latest.log, and latest', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-log-fallback-'));
    tempDirs.push(root);
    const logsDir = path.join(root, 'Logs');
    fs.mkdirSync(logsDir, { recursive: true });

    const inLogsPlayer = path.join(logsDir, 'Player.log');
    fs.writeFileSync(inLogsPlayer, '[Error] Boom in Logs/Player.log\n', 'utf8');
    const missingRootPlayer = path.join(root, 'Player.log');

    const first = parsePlayerLog(missingRootPlayer, []);
    expect(first.exists).toBe(true);
    expect(first.path).toBe(inLogsPlayer);
    expect(first.summary.errors).toBe(1);

    // A newer latest.log should win over an older Logs/Player.log
    const latestLog = path.join(root, 'latest.log');
    fs.writeFileSync(latestLog, '[Warning] Newer latest.log\n', 'utf8');
    const now = Date.now() / 1000;
    fs.utimesSync(inLogsPlayer, now - 60, now - 60);
    fs.utimesSync(latestLog, now, now);

    const second = parsePlayerLog(missingRootPlayer, []);
    expect(second.exists).toBe(true);
    expect(second.path).toBe(latestLog);
    expect(second.summary.warnings).toBe(1);

    // A bare "latest" file in Logs/ should also be discovered when it is newest
    const bareLatest = path.join(logsDir, 'latest');
    fs.writeFileSync(bareLatest, '[Error] Bare latest file\n', 'utf8');
    fs.utimesSync(bareLatest, now + 60, now + 60);

    const third = parsePlayerLog(missingRootPlayer, []);
    expect(third.exists).toBe(true);
    expect(third.path).toBe(bareLatest);
    expect(third.summary.errors).toBe(1);
  });

  it('supports directory paths and -logfile launch arguments without throwing on empty dirs', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-log-dir-'));
    tempDirs.push(root);

    const emptyDir = path.join(root, 'EmptyLogs');
    fs.mkdirSync(emptyDir, { recursive: true });
    const emptyRes = parsePlayerLog(emptyDir, []);
    expect(emptyRes.exists).toBe(false);
    expect(emptyRes.entries).toEqual([]);

    const prevLog = path.join(emptyDir, 'Player-prev.log');
    const activeLog = path.join(emptyDir, 'latest.log');
    fs.writeFileSync(prevLog, '[Error] Previous session\n', 'utf8');
    fs.writeFileSync(activeLog, '[Error] Current session\n', 'utf8');
    expect(resolvePlayerLogPath(emptyDir)).toBe(activeLog);

    const customLog = path.join(root, 'custom dir', 'my-rimworld.log');
    fs.mkdirSync(path.dirname(customLog), { recursive: true });
    fs.writeFileSync(customLog, 'Exception: Custom logfile hit\n', 'utf8');

    const missingDefault = path.join(root, 'Player.log');
    const viaLaunchArgs = parsePlayerLog(missingDefault, [], {
      launchArgs: `-quicktest -logfile "${customLog}"`,
    });
    expect(viaLaunchArgs.exists).toBe(true);
    expect(viaLaunchArgs.path).toBe(customLog);
    expect(viaLaunchArgs.summary.errors).toBe(1);
  });
});
