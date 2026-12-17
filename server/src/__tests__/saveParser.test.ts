import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseSaveFileMeta } from '../parsers/saveParser.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('saveParser', () => {
  it('extracts meta block without loading entire save body', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-save-'));
    tempDirs.push(root);
    const savePath = path.join(root, 'ColonyTest.rws');

    const xml = `<?xml version="1.0" encoding="utf-8"?>
<savegame>
  <meta>
    <gameVersion>1.7.5041 rev1065</gameVersion>
    <modIds>
      <li>Brrainz.Harmony</li>
      <li>Ludeon.RimWorld</li>
    </modIds>
    <modNames>
      <li>Harmony</li>
      <li>Core</li>
    </modNames>
  </meta>
  <game>${'x'.repeat(400000)}</game>
</savegame>`;
    fs.writeFileSync(savePath, xml, 'utf8');

    const summary = parseSaveFileMeta(savePath);
    expect(summary.name).toBe('ColonyTest');
    expect(summary.gameVersion).toBe('1.7.5041 rev1065');
    expect(summary.modIds).toEqual(['brrainz.harmony', 'ludeon.rimworld']);
    expect(summary.modNames).toEqual(['Harmony', 'Core']);
  });
});
