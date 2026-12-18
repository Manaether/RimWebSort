import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeColonyTogether } from '../engine/colonyTogetherAnalyzer.js';
import type { ModRecord } from '../types.js';

const tempDirs: string[] = [];

function makeTempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimwebsort-ct-'));
  tempDirs.push(dir);
  return dir;
}

function writeJson(root: string, relPath: string, content: unknown): void {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, JSON.stringify(content, null, 2), 'utf8');
}

function mod(id: string, name: string, extra: Partial<ModRecord> = {}): ModRecord {
  const lower = id.toLowerCase();
  return {
    modKey: `workshop:${lower}`,
    packageId: id,
    packageIdLower: lower,
    name,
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
    source: extra.source ?? 'workshop',
    path: path.join(os.tmpdir(), 'mods', lower),
    folderName: lower,
    hasPreview: false,
    sizeBytes: 100,
    mtimeMs: 1,
    contentFootprint: {
      hasAssemblies: false,
      assemblyCount: 0,
      assemblyNames: [],
      hasPatches: false,
      hasDefs: false,
      hasLanguages: false,
      ...extra.contentFootprint,
    },
    ...extra,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('analyzeColonyTogether', () => {
  it('parses all 3 files, attributes problems across all strategies, and classifies risk levels', () => {
    const root = makeTempRoot();

    const catalog: Record<string, ModRecord> = {
      'ludeon.rimworld': mod('ludeon.rimworld', 'Core', { source: 'official' }),
      'colony.together.mp': mod('colony.together.mp', 'ColonyTogether Multiplayer', {
        workshopId: '3825809806',
      }),
      'author.direct': mod('author.direct', 'Direct Mod'),
      'vanillaexpanded.gravship': mod('vanillaexpanded.gravship', 'Vanilla Gravships'),
      'author.capture': mod('author.capture', 'Capture Target', {
        contentFootprint: {
          hasAssemblies: true,
          assemblyCount: 1,
          assemblyNames: ['CaptureAsm.dll'],
          hasPatches: false,
          hasDefs: false,
          hasLanguages: false,
        },
      }),
      'author.patcher': mod('author.patcher', 'Patcher Helper', {
        contentFootprint: {
          hasAssemblies: true,
          assemblyCount: 1,
          assemblyNames: ['PatcherCore.dll'],
          hasPatches: false,
          hasDefs: false,
          hasLanguages: false,
        },
      }),
      'author.uiheavy': mod('author.uiheavy', 'UI Heavy Mod'),
      'author.clicks': mod('author.clicks', 'Raw Clicks Mod'),
      'author.scanwarn': mod('author.scanwarn', 'Scan Warn Mod'),
      'author.settings': mod('author.settings', 'Self Changing Mod'),
      'author.clean': mod('author.clean', 'Clean Mod'),
    };

    writeJson(root, path.join('ColonyTogetherPrivate', 'mod-scan.json'), {
      'author.direct': {
        Key: 'author.direct',
        Found: { Counts: { loadWrites: 2 }, Examples: ['Scribe_Values.Look'] },
      },
      'author.uiheavy': {
        Key: 'author.uiheavy',
        Found: { Counts: { uiWrites: 50 }, Examples: ['Widgets.ButtonText'] },
      },
      'author.clicks': {
        Key: 'author.clicks',
        Found: { Counts: { rawClicks: 10 }, Examples: ['Event.current.Use'] },
      },
      'author.scanwarn': {
        Key: 'author.scanwarn',
        Found: { Counts: { uiWrites: 4 }, Examples: ['MinorUI'] },
      },
      'author.clean': {
        Key: 'author.clean',
        Found: { Counts: {}, Examples: [] },
      },
    });

    writeJson(root, path.join('ColonyTogetherPrivate', 'settings-self-changing.json'), {
      'author.settings|SettingsWindow': ['enableAutoThing', 'pollingRate'],
    });

    writeJson(root, path.join('NetworkEvidence', 'generic-problems.json'), {
      role: 'host',
      total: 12,
      distinct: 5,
      rows: [
        {
          kind: 'mod-watch',
          message: 'Transient tick notice',
          mod: 'author.direct',
          count: 3,
          first: 100,
          last: 200,
          example: 'Direct example',
        },
        {
          kind: 'game-call-unsupported',
          message: 'vanillaexpanded.gravship: called unsupported API',
          mod: null,
          count: 2,
          first: 110,
          last: 120,
          example: 'Gravship call',
        },
        {
          kind: 'capture:gs:CaptureAsm.TickManager',
          message: 'Verse.TickManager.DoSingleTick threw System.Exception',
          mod: null,
          count: 4,
          first: 130,
          last: 140,
          example: 'Capture trace',
        },
        {
          kind: 'baseline-log',
          message: 'TRANSPILER author.patcher: patched PatcherCore.Helper.Run',
          mod: null,
          count: 1,
          first: 150,
          last: 150,
          example: 'Transpiler info',
        },
        {
          kind: 'session-note',
          message: 'RimWorld.PlaySettings.DoPlaySettingsGlobalView checked',
          mod: null,
          count: 2,
          first: 160,
          last: 170,
          example: 'Generic RimWorld prefix ignored',
        },
      ],
    });

    const activeIds = [
      'ludeon.rimworld',
      'colony.together.mp',
      'author.direct',
      'vanillaexpanded.gravship',
      'author.capture',
      'author.patcher',
      'author.uiheavy',
      'author.clicks',
      'author.scanwarn',
      'author.settings',
      'author.clean',
    ];

    const report = analyzeColonyTogether({
      dataRoot: root,
      activeIds,
      catalogById: catalog,
    });

    expect(report.available).toBe(true);
    expect(report.multiplayerModInstalled).toBe(true);
    expect(report.multiplayerModActive).toBe(true);
    expect(report.role).toBe('host');
    expect(report.files.modScan.exists).toBe(true);
    expect(report.files.genericProblems.exists).toBe(true);
    expect(report.files.selfChangingSettings.exists).toBe(true);

    // Attribution checks
    expect(report.problems[0].attributedModIds).toEqual(['author.direct']);
    expect(report.problems[0].severity).toBe('warning');

    expect(report.problems[1].attributedModIds).toEqual(['vanillaexpanded.gravship']);
    expect(report.problems[1].severity).toBe('error');

    expect(report.problems[2].attributedModIds).toEqual(['author.capture']);
    expect(report.problems[2].severity).toBe('error');

    expect(report.problems[3].attributedModIds).toEqual(['author.patcher']);
    expect(report.problems[3].severity).toBe('warning');

    // Generic RimWorld/Verse/ColonyTogether prefixes must not falsely attribute Core
    expect(report.problems[4].attributedModIds).toEqual([]);
    expect(report.problems[4].severity).toBe('info');

    // Risk levels
    expect(report.modAssessments['author.direct'].riskLevel).toBe('high'); // loadWrites > 0 + warning
    expect(report.modAssessments['vanillaexpanded.gravship'].riskLevel).toBe('high'); // runtime error
    expect(report.modAssessments['author.capture'].riskLevel).toBe('high'); // capture:* error
    expect(report.modAssessments['author.uiheavy'].riskLevel).toBe('high'); // uiWrites >= 50
    expect(report.modAssessments['author.clicks'].riskLevel).toBe('high'); // rawClicks >= 10
    expect(report.modAssessments['author.patcher'].riskLevel).toBe('warning'); // runtime warning
    expect(report.modAssessments['author.scanwarn'].riskLevel).toBe('warning'); // scanTotal > 0
    expect(report.modAssessments['author.settings']).toMatchObject({
      riskLevel: 'warning',
      selfChangingSettingKeys: ['enableAutoThing', 'pollingRate'],
    });
    expect(report.modAssessments['author.clean'].riskLevel).toBe('clean');

    expect(report.totals).toEqual({
      runtimeEvents: 12,
      runtimeDistinct: 5,
      scannedMods: 5,
      modsWithScanFindings: 4,
      selfChangingMods: 1,
      activeHighRiskMods: 5,
      activeWarningMods: 3,
      activeCleanMods: 3, // Core, ColonyTogether, Clean Mod
    });
  });

  it('attributes assembly names in C# stack messages when capture kind is not present', () => {
    const root = makeTempRoot();
    const catalog = {
      'author.custom': mod('author.custom', 'Custom Behavior', {
        contentFootprint: {
          hasAssemblies: true,
          assemblyCount: 1,
          assemblyNames: ['CustomBehaviorAsm.dll'],
          hasPatches: false,
          hasDefs: false,
          hasLanguages: false,
        },
      }),
    };

    writeJson(root, path.join('NetworkEvidence', 'generic-problems.json'), {
      rows: [
        {
          kind: 'display-tick',
          message: 'Exception: at CustomBehaviorAsm.HarmonyPatches.DoStuff()',
          mod: null,
          count: 1,
        },
      ],
    });

    const report = analyzeColonyTogether({
      dataRoot: root,
      activeIds: ['author.custom'],
      catalogById: catalog,
    });

    expect(report.available).toBe(true);
    expect(report.problems[0].attributedModIds).toEqual(['author.custom']);
    expect(report.modAssessments['author.custom'].riskLevel).toBe('high');
  });

  it('returns available: false gracefully when files are missing or contain malformed JSON', () => {
    const missingRoot = makeTempRoot();
    const missingReport = analyzeColonyTogether({
      dataRoot: missingRoot,
      activeIds: ['ludeon.rimworld'],
      catalogById: {},
    });

    expect(missingReport.available).toBe(false);
    expect(missingReport.multiplayerModInstalled).toBe(false);
    expect(missingReport.multiplayerModActive).toBe(false);
    expect(missingReport.files.modScan.exists).toBe(false);
    expect(missingReport.files.genericProblems.exists).toBe(false);
    expect(missingReport.files.selfChangingSettings.exists).toBe(false);
    expect(missingReport.problems).toEqual([]);
    expect(missingReport.selfChangingSettings).toEqual([]);

    const malformedRoot = makeTempRoot();
    fs.mkdirSync(path.join(malformedRoot, 'ColonyTogetherPrivate'), { recursive: true });
    fs.mkdirSync(path.join(malformedRoot, 'NetworkEvidence'), { recursive: true });
    fs.writeFileSync(
      path.join(malformedRoot, 'ColonyTogetherPrivate', 'mod-scan.json'),
      '{ not valid json',
      'utf8'
    );
    fs.writeFileSync(
      path.join(malformedRoot, 'ColonyTogetherPrivate', 'settings-self-changing.json'),
      '[]',
      'utf8'
    );
    fs.writeFileSync(
      path.join(malformedRoot, 'NetworkEvidence', 'generic-problems.json'),
      '{"rows": [broken',
      'utf8'
    );

    const malformedReport = analyzeColonyTogether({
      dataRoot: malformedRoot,
      activeIds: ['rimworld.multiplayer'],
      catalogById: { 'rimworld.multiplayer': mod('rimworld.multiplayer', 'Multiplayer') },
    });

    expect(malformedReport.available).toBe(false);
    expect(malformedReport.multiplayerModInstalled).toBe(true);
    expect(malformedReport.multiplayerModActive).toBe(true);
    expect(malformedReport.files.modScan.exists).toBe(true);
    expect(malformedReport.files.genericProblems.exists).toBe(true);
    expect(malformedReport.files.selfChangingSettings.exists).toBe(true);
    expect(malformedReport.problems).toEqual([]);
  });
});
