import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  listBackups,
  parseModsConfigXmlContent,
  readModsConfig,
  restoreBackup,
  saveModsConfigWithBackup,
} from '../parsers/modsConfigParser.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('modsConfigParser', () => {
  it('saves atomically with backup and restores previous backup', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-cfg-'));
    tempDirs.push(root);

    const configPath = path.join(root, 'Config', 'ModsConfig.xml');
    const backupsDir = path.join(root, 'backups');

    saveModsConfigWithBackup({
      configPath,
      backupsDir,
      data: {
        version: '1.7.5041 rev1065',
        activeMods: ['brrainz.harmony', 'ludeon.rimworld'],
        knownExpansions: ['ludeon.rimworld.royalty'],
      },
    });

    saveModsConfigWithBackup({
      configPath,
      backupsDir,
      data: {
        version: '1.7.5041 rev1065',
        activeMods: ['ludeon.rimworld'],
        knownExpansions: ['ludeon.rimworld.royalty'],
      },
    });

    const backups = listBackups(backupsDir);
    expect(backups).toHaveLength(1);
    expect(backups[0].activeCount).toBe(2);

    const restored = restoreBackup({
      backupsDir,
      filename: backups[0].filename,
      configPath,
    });

    expect(restored.activeMods).toEqual(['brrainz.harmony', 'ludeon.rimworld']);
    expect(readModsConfig(configPath).activeMods).toEqual(['brrainz.harmony', 'ludeon.rimworld']);
  });

  it('parses RimSort modlist XML format', () => {
    const parsed = parseModsConfigXmlContent(`<?xml version="1.0" ?>
<ModsConfigData>
  <version>1.7.0</version>
  <activeMods>
    <li>Brrainz.Harmony</li>
    <li>Ludeon.RimWorld</li>
  </activeMods>
</ModsConfigData>`);
    expect(parsed.version).toBe('1.7.0');
    expect(parsed.activeMods).toEqual(['brrainz.harmony', 'ludeon.rimworld']);
  });
});
