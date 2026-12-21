import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildMultiplayerManifest,
  computeSettingsFingerprint,
} from '../engine/multiplayerManifest.js';
import type { ModRecord } from '../types.js';

const tempDirs: string[] = [];

function makeTempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimwebsort-manifest-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function mod(id: string, extra: Partial<ModRecord> = {}): ModRecord {
  const lower = id.toLowerCase();
  return {
    modKey: `workshop:${lower}`,
    packageId: id,
    packageIdLower: lower,
    name: extra.name ?? `Mod ${id}`,
    authors: [],
    description: '',
    supportedVersions: ['1.5', '1.6'],
    versionFolders: [],
    dependencies: [],
    loadBefore: [],
    loadAfter: [],
    forceLoadBefore: [],
    forceLoadAfter: [],
    incompatibleWith: [],
    source: 'workshop',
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
    },
    ...extra,
  };
}

describe('buildMultiplayerManifest', () => {
  it('keeps order, drops unknown ids and duplicates, and picks the latest version', () => {
    const catalog = {
      'a.mod': mod('A.Mod', { workshopId: '123' }),
      'b.mod': mod('B.Mod', { versionFolders: ['1.6', '1.7'] }),
    };
    const manifest = buildMultiplayerManifest({
      activeIds: ['b.mod', 'missing.mod', 'a.mod', 'A.MOD', 'b.mod'],
      catalogById: catalog,
      gameVersion: '1.6',
      configPath: path.join(makeTempRoot(), 'nope', 'ModsConfig.xml'),
    });
    expect(manifest.format).toBe('rimwebsort.manifest');
    expect(manifest.version).toBe(1);
    expect(manifest.gameVersion).toBe('1.6');
    expect(manifest.mods.map((m) => m.id)).toEqual(['b.mod', 'a.mod']);
    expect(manifest.mods[0].version).toBe('1.7');
    expect(manifest.mods[1].workshopId).toBe('123');
    // supportedVersions fallback
    const fallback = buildMultiplayerManifest({
      activeIds: ['a.mod'],
      catalogById: catalog,
      gameVersion: '',
      configPath: path.join(os.tmpdir(), 'does-not-exist-xyz', 'ModsConfig.xml'),
    });
    expect(fallback.mods[0].version).toBe('1.6');
    expect(fallback.gameVersion).toBeUndefined();
    expect(fallback.settingsHash).toBeUndefined();
    expect(fallback.settingsFileCount).toBe(0);
  });

  it('never includes personal paths or raw settings content', () => {
    const root = makeTempRoot();
    const configPath = path.join(root, 'ModsConfig.xml');
    fs.writeFileSync(configPath, '<ModsConfig />', 'utf8');
    fs.writeFileSync(path.join(root, 'Mod_A.xml'), '<Config><secret>x</secret></Config>', 'utf8');
    const manifest = buildMultiplayerManifest({
      activeIds: ['a.mod'],
      catalogById: { 'a.mod': mod('A.Mod') },
      gameVersion: '1.6',
      configPath,
    });
    const json = JSON.stringify(manifest);
    expect(json).not.toContain(root);
    expect(json).not.toContain('secret');
    expect(manifest.settingsFileCount).toBe(1);
    expect(manifest.settingsHash).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('computeSettingsFingerprint', () => {
  it('is stable across identical content and changes with content or file count', () => {
    const root = makeTempRoot();
    const configPath = path.join(root, 'ModsConfig.xml');
    fs.writeFileSync(configPath, '<ModsConfig />', 'utf8');
    fs.writeFileSync(path.join(root, 'Mod_A.xml'), '<A/>', 'utf8');
    fs.writeFileSync(path.join(root, 'Mod_B.xml'), '<B/>', 'utf8');
    const first = computeSettingsFingerprint(configPath);
    const again = computeSettingsFingerprint(configPath);
    expect(first.settingsFileCount).toBe(2);
    expect(again.settingsHash).toBe(first.settingsHash);
    fs.writeFileSync(path.join(root, 'Mod_A.xml'), '<A changed="1"/>', 'utf8');
    const changed = computeSettingsFingerprint(configPath);
    expect(changed.settingsHash).not.toBe(first.settingsHash);
    fs.rmSync(path.join(root, 'Mod_B.xml'));
    expect(computeSettingsFingerprint(configPath).settingsFileCount).toBe(1);
  });

  it('returns an empty fingerprint when the config is unreadable', () => {
    const missing = path.join(makeTempRoot(), 'no-such-dir', 'ModsConfig.xml');
    expect(computeSettingsFingerprint(missing)).toEqual({ settingsFileCount: 0 });
  });
});
