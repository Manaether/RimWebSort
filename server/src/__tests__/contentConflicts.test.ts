import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ModRecord } from '#shared';
import { analyzeContentConflicts } from '../engine/contentConflicts.js';

const temporary: string[] = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-conflicts-'));
  temporary.push(root);
  const catalogById: Record<string, ModRecord> = {};
  function write(id: string, file: string, body = '') {
    const dir = path.join(root, id);
    catalogById[id] ??= { packageIdLower: id, path: dir } as ModRecord;
    const dest = path.join(dir, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, body);
    return dest;
  }
  function scan(activeIds = ['a', 'b'], signal?: AbortSignal) {
    return analyzeContentConflicts({ activeIds, catalogById, gameVersion: '1.6', signal });
  }
  return { write, scan, catalogById, root };
}

describe('content conflicts', () => {
  it('groups matching textures by relative stem and provides file evidence in draft order', async () => {
    const { write, scan, root } = fixture();
    write('a', 'Textures/Items/Icon.png');
    write('a', 'Textures/Items/Icon.dds');
    write('a', 'Textures/Items/Only.png');
    write('a', 'Textures/Items/Only.dds');
    write('b', '1.6/Textures/items/ICON.DDS');
    write('b', 'Textures/Other/Only.png');
    write('b', '1.5/Textures/Items/Only.png');
    write('c', 'Textures/Items/Only.png');
    const report = await scan(['B', 'a', 'A']);
    expect(report).toMatchObject({ warnings: [], scannedMods: 2, scannedFiles: 6, truncated: false });
    expect(report.conflicts).toHaveLength(1);
    expect(report.conflicts[0]).toMatchObject({
      kind: 'texture', key: 'items/icon', severity: 'info', likelyWinner: 'a',
      participants: [
        { id: 'b', files: ['1.6/Textures/items/ICON.DDS'] },
        { id: 'a', files: ['Textures/Items/Icon.dds', 'Textures/Items/Icon.png'] },
      ],
    });
    expect(JSON.stringify(report)).not.toContain(root);
    expect((await scan()).conflicts[0].likelyWinner).toBe('b');
  });

  it('checks Def type and name, ignores templates, unmet requirements and nested payloads', async () => {
    const { write, scan } = fixture();
    write('a', 'Common/Defs/Items.xml', '<?xml version="1.0"?><Defs>' +
      '<ThingDef><defName>0001</defName><nested><defName>Nested</defName></nested></ThingDef>' +
      '<ThingDef ParentName="Base"><defName>Steel</defName></ThingDef>' +
      '<ThingDef MayRequire="missing"><defName>Optional</defName></ThingDef>' +
      '<ThingDef Abstract="True"><defName>Template</defName></ThingDef>' +
      '</Defs>');
    write('b', 'v1.6/Defs/More.xml', '<Defs>' +
      '<RecipeDef><defName>Steel</defName></RecipeDef>' +
      ['Nested', 'Optional', 'Template', '1', 'Steel'].map(name =>
        '<ThingDef MayRequireAnyOf="missing,A"><defName>' + name + '</defName></ThingDef>').join('') +
      '</Defs>');
    const report = await scan();
    expect(report.warnings).toEqual([]);
    expect(report.conflicts).toHaveLength(1);
    expect(report.conflicts[0]).toMatchObject({ kind: 'definition', key: 'ThingDef:Steel', severity: 'warning' });
    expect(report.conflicts[0].likelyWinner).toBeUndefined();
  });

  it('reports DLL filename collisions without execution and identifies nested patch targets', async () => {
    const { write, scan } = fixture();
    write('a', 'Assemblies/Library.dll', 'This is not a DLL');
    write('b', '1.6/Assemblies/Plugins/LIBRARY.DLL', 'Other bytes');
    write('a', 'Patches/One.xml', '<Patch><Operation Class="PatchOperationSequence"><operations>' +
      '<li Class="PatchOperationReplace"><xpath>Defs/ThingDef[defName="Steel"]</xpath>' +
      '<value><xpath>Payload</xpath></value></li>' +
      '<li Class="PatchOperationAdd"><xpath>Defs/Other</xpath></li>' +
      '</operations></Operation></Patch>');
    write('b', 'Patches/Two.xml', '<Patch>' +
      '<Operation Class="PatchOperationAdd"><xpath>Defs/ThingDef[defName=\'Steel\']</xpath></Operation>' +
      '<Operation Class="PatchOperationAdd"><xpath>Defs/Other</xpath></Operation>' +
      '<Operation Class="PatchOperationRemove"><xpath>Payload</xpath></Operation>' +
      '</Patch>');
    const report = await scan();
    expect(report.conflicts).toHaveLength(3);
    expect(report.conflicts).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'assembly', key: 'library.dll', severity: 'warning' }),
      expect.objectContaining({ kind: 'patch', key: "Defs/ThingDef[defName='Steel']", severity: 'warning' }),
      expect.objectContaining({ kind: 'patch', key: 'Defs/Other', severity: 'info' }),
    ]));
    expect(report.conflicts.every(c => !c.likelyWinner)).toBe(true);
  });

  it('respects explicit LoadFolders and simple active-mod conditions without following XML paths', async () => {
    const { write, scan } = fixture();
    write('a', 'LoadFolders.xml', '<loadFolders><v1.5><li>/</li></v1.5><v1.6>' +
      '<li IfModActive="B">Compat/B</li><li IfModNotActive="b">Other</li></v1.6></loadFolders>');
    write('a', 'Compat/B/Textures/Shared.png');
    write('a', 'Other/Textures/Shared.png');
    write('a', 'Textures/Shared.png');
    write('b', 'Textures/Shared.png');
    const report = await scan();
    expect(report.warnings).toEqual([]);
    expect(report.conflicts[0].participants[0].files).toEqual(['Compat/B/Textures/Shared.png']);
    write('a', 'LoadFolders.xml', '<loadFolders><v1.6><li>../b</li></v1.6></loadFolders>');
    const fallback = await scan();
    expect(fallback.warnings.join(' ')).toContain('LoadFolders.xml');
    expect(fallback.conflicts[0].participants[0].files).toEqual(['Textures/Shared.png']);
    expect(fallback.conflicts[0].likelyWinner).toBeUndefined();
  });

  it('skips unsafe, malformed and oversized XML and reports uncertainty for unavailable or duplicate mods', async () => {
    const { write, scan, catalogById, root } = fixture();
    write('a', 'Defs/Bad.xml', '<Defs><ThingDef></Defs>');
    write('a', 'Defs/Entity.xml', '<!DOCTYPE Defs><Defs/>');
    const big = write('a', 'Defs/Large.xml');
    fs.truncateSync(big, 4 * 1024 * 1024 + 1);
    write('a', 'Textures/A.png');
    write('b', 'Textures/A.png');
    catalogById.a.duplicatePaths = [catalogById.a.path, path.join(root, 'second-copy')];
    catalogById.gone = { path: path.join(root, 'gone') } as ModRecord;
    const report = await scan();
    expect(report.truncated).toBe(true);
    expect(report.conflicts[0].likelyWinner).toBeUndefined();
    expect(report.warnings.join(' ')).toMatch(/multiple copies/);
    expect(report.warnings.join(' ')).toContain('Bad.xml');
    expect(report.warnings.join(' ')).toContain('Entity.xml');
    expect(report.warnings.join(' ')).toContain('Large.xml');
    const missing = await scan(['gone', 'unknown', 'constructor']);
    expect(missing.warnings).toHaveLength(3);
    expect(missing.scannedMods).toBe(0);
    expect(missing.warnings.join(' ')).not.toContain(root);
  });

  it('skips linked folders at the mod root and nested in content', async () => {
    const { write, scan, catalogById, root } = fixture();
    write('a', 'Textures/Linked/Icon.png');
    write('b', 'Textures/Other.png');
    fs.symlinkSync(path.join(root, 'a', 'Textures', 'Linked'), path.join(root, 'b', 'Textures', 'Linked'), 'junction');
    fs.symlinkSync(path.join(root, 'a'), path.join(root, 'copy'), 'junction');
    catalogById.copy = { path: path.join(root, 'copy') } as ModRecord;
    const report = await scan(['a', 'b', 'copy']);
    expect(report.conflicts).toEqual([]);
    expect(report.warnings).toHaveLength(2);
  });

  it('honors cancellation without returning a false clean report', async () => {
    const { write, scan } = fixture();
    write('a', 'Defs/Example.xml', '<Defs/>');
    const controller = new AbortController();
    const running = scan(['a'], controller.signal);
    controller.abort();
    await expect(running).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('keeps high-risk findings ahead of large additive patch lists and flags truncation', async () => {
    const { write, scan } = fixture();
    const many = Array.from({ length: 2001 }, (_, index) =>
      '<Operation Class="PatchOperationAdd"><xpath>Defs/Item' + index + '</xpath></Operation>'
    ).join('');
    for (const id of ['a', 'b']) {
      write(id, 'Patches/All.xml', '<Patch>' + many +
        '<Operation Class="PatchOperationRemove"><xpath>Defs/Important</xpath></Operation></Patch>');
    }
    const report = await scan();
    expect(report.conflicts[0]).toMatchObject({ severity: 'warning', key: 'Defs/Important' });
    expect(report.conflicts).toHaveLength(2000);
    expect(report.truncated).toBe(true);
    expect(report.warnings.join(' ')).toContain('omitted');
  });
});
