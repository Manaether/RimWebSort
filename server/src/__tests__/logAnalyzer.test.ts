import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parsePlayerLog } from '../engine/logAnalyzer.js';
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
});
