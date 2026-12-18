import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings } from '#shared';
import { scanAllMods } from '../parsers/aboutParser.js';
import {
  checkFrozenCopies, compareFrozenCopy, FreezeConflict, freezeWorkshopMod, listFrozenRevisions, switchFrozenCopy,
} from '../services/frozenMods.js';

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function fixture() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'rws-freeze-'));
  tempDirs.push(root);
  const settings: AppSettings = {
    rimWorldPath: path.join(root, 'Game'),
    localModsPath: path.join(root, 'Game', 'Mods'),
    workshopPath: path.join(root, 'Workshop'),
    configPath: '', savesPath: '', playerLogPath: '', rimSortDataPath: '', useRimSortDbs: false,
    launchMode: 'steam', launchArgs: '', tieBreaker: 'preserveOrder',
  };
  const source = path.join(settings.workshopPath, '123');
  fs.mkdirSync(path.join(source, 'About'), { recursive: true });
  fs.mkdirSync(settings.localModsPath, { recursive: true });
  fs.writeFileSync(path.join(source, 'About', 'About.xml'),
    '<ModMetaData><name>Test</name><packageId>Test.Mod</packageId>' +
    '<supportedVersions><li>1.6</li></supportedVersions></ModMetaData>');
  fs.writeFileSync(path.join(source, 'content.txt'), 'old');
  const scan = () => scanAllMods({ ...settings, gameMajorMinor: '1.6' });
  const freeze = async () => {
    const { mods } = scan();
    await freezeWorkshopMod(settings, mods.find(mod => mod.source === 'workshop')!, mods);
    return listFrozenRevisions(settings).find(row => row.current)!;
  };
  const check = () => checkFrozenCopies(settings, ['test.mod']);
  return { settings, source, scan, freeze, check, root };
}

function content(folder: string) {
  return fs.readFileSync(path.join(folder, 'content.txt'), 'utf8');
}

describe('frozen mod copies', () => {
  it('detects duplicates without history and keeps single local and official copies distinct', () => {
    const { settings, source, check } = fixture();
    const local = path.join(settings.localModsPath, 'Standalone');
    fs.cpSync(source, local, { recursive: true });
    expect(checkFrozenCopies(settings, ['TEST.MOD', 'test.mod'])).toMatchObject([{
      packageId: 'test.mod', managed: false, available: 'ambiguous',
      candidates: [{ source: 'local', path: local }, { source: 'workshop', workshopId: '123', path: source }],
    }]);
    const core = path.join(settings.rimWorldPath, 'Data', 'Core', 'About');
    fs.mkdirSync(core, { recursive: true });
    fs.writeFileSync(path.join(core, 'About.xml'), '<ModMetaData><name>Core</name></ModMetaData>');
    expect(checkFrozenCopies({ ...settings, workshopPath: '' }, ['test.mod', 'ludeon.rimworld'])).toMatchObject([
      { available: 'local', paths: [local] }, { available: 'official', paths: [path.dirname(core)] },
    ]);
    expect(checkFrozenCopies({ ...settings, localModsPath: '' }, ['test.mod'])).toMatchObject([
      { available: 'workshop', paths: [source] },
    ]);
    const second = path.join(settings.localModsPath, 'Other');
    fs.renameSync(source, second);
    expect(check()[0].available).toBe('ambiguous');
    expect(check()[0].paths.sort()).toEqual([local, second].sort());
  });

  it('fails closed without disclosing paths when a metadata directory becomes unreadable', () => {
    const { settings, source, check } = fixture();
    fs.cpSync(source, path.join(settings.localModsPath, 'Standalone'), { recursive: true });
    const read = fs.readdirSync;
    vi.spyOn(fs, 'readdirSync').mockImplementation(((folder: string, options: { withFileTypes: true }) => {
      if (folder === path.join(source, 'About')) throw new Error('Access denied: ' + folder);
      return read(folder, options);
    }) as typeof fs.readdirSync);
    expect(check).toThrow(FreezeConflict);
    expect(check).toThrow(/^Cannot verify installed copies\. Check access to mod folders and About.xml files, then retry\.$/);
  });

  it('compares bytes, reports same-size edits and ignores the freeze marker', async () => {
    const { settings, source, freeze } = fixture();
    fs.writeFileSync(path.join(source, 'obsolete.txt'), 'old');
    const first = await freeze();
    const preview = await compareFrozenCopy(settings, first);
    expect(preview.differences).toEqual({ added: 0, removed: 0, changed: 0 });
    expect(preview.frozen).toMatchObject({ fileCount: 3, sizeBytes: first.sizeBytes, supportedVersions: ['1.6'] });
    expect(preview.workshop?.sizeBytes).toBe(first.sizeBytes);

    fs.writeFileSync(path.join(source, 'content.txt'), 'new');
    fs.renameSync(path.join(source, 'obsolete.txt'), path.join(source, 'added.txt'));
    expect((await compareFrozenCopy(settings, first)).differences).toEqual({ added: 1, removed: 1, changed: 1 });
    expect(content(first.path)).toBe('old');
  });

  it('cleans up failed staging and preserves the current copy if a package changes during a batch', async () => {
    const { settings, source, scan, freeze } = fixture();
    const first = await freeze();
    const { mods } = scan();
    const workshop = mods.find(mod => mod.source === 'workshop')!;
    fs.writeFileSync(path.join(source, 'About', 'About.xml'),
      '<ModMetaData><packageId>Changed.Mod</packageId></ModMetaData>');
    await expect(freezeWorkshopMod(settings, workshop, mods)).rejects.toThrow(FreezeConflict);
    expect(listFrozenRevisions(settings)).toEqual([first]);
    expect(content(first.path)).toBe('old');
    expect(fs.readdirSync(path.join(settings.localModsPath, '.rimwebsort-frozen', first.workshopId))).toEqual([]);
  });

  it('retains both revisions after restoring an older copy and rejects stale previews', async () => {
    const { settings, source, freeze, scan } = fixture();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const first = await freeze();
    fs.writeFileSync(path.join(source, 'content.txt'), 'new');
    vi.setSystemTime(new Date('2026-01-02T00:00:00Z'));
    const second = await freeze();
    const history = listFrozenRevisions(settings);
    expect(history.map(row => [row.frozenAt, row.current, content(row.path)])).toEqual([
      [second.frozenAt, true, 'new'], [first.frozenAt, false, 'old'],
    ]);
    expect(() => switchFrozenCopy(settings, {
      ...first, target: 'workshop', expectedCurrent: first.frozenAt,
    })).toThrow(FreezeConflict);
    expect(content(second.path)).toBe('new');
    switchFrozenCopy(settings, { ...first, target: 'frozen', expectedCurrent: second.frozenAt });
    expect(listFrozenRevisions(settings).map(row => [row.current, content(row.path)])).toEqual([
      [false, 'new'], [true, 'old'],
    ]);
    expect(content(source)).toBe('new');
    expect(scan().mods.map(mod => mod.source)).toEqual(['local', 'workshop']);
    expect(scan().brokenFolders).toEqual([]);
  });

  it('reports live launch choices and can restore from history when the Workshop source disappears', async () => {
    const { settings, source, root, check, freeze } = fixture();
    expect(check()).toMatchObject([{ available: 'workshop', managed: false, paths: [source] }]);
    const first = await freeze();
    expect(checkFrozenCopies(settings, ['another.mod'])).toMatchObject([{ available: 'missing', candidates: [] }]);
    expect(check()).toMatchObject([{
      available: 'ambiguous', managed: true, paths: [first.path, source],
      candidates: [
        { source: 'local', workshopId: '123', frozenAt: first.frozenAt, path: first.path },
        { source: 'workshop', workshopId: '123', path: source },
      ],
    }]);
    switchFrozenCopy(settings, { ...first, target: 'workshop', expectedCurrent: first.frozenAt });
    expect(check()).toMatchObject([{ available: 'workshop', paths: [source] }]);
    expect(fs.existsSync(first.path)).toBe(false);
    fs.renameSync(source, path.join(root, 'Offline'));
    expect(check()).toMatchObject([{ available: 'missing', managed: true, paths: [], candidates: [] }]);
    expect(await compareFrozenCopy(settings, first)).toMatchObject({ current: null, workshop: null, differences: null });
    switchFrozenCopy(settings, { ...first, target: 'frozen', expectedCurrent: null });
    expect(check()).toMatchObject([{ available: 'frozen', paths: [first.path] }]);
    expect(() => switchFrozenCopy(settings, {
      ...first, target: 'workshop', expectedCurrent: first.frozenAt,
    })).toThrow(FreezeConflict);
    expect(content(first.path)).toBe('old');
  });

  it('blocks switching and refreezing when an unmanaged local install conflicts', async () => {
    const { settings, source, check, freeze } = fixture();
    const first = await freeze();
    switchFrozenCopy(settings, { ...first, target: 'workshop', expectedCurrent: first.frozenAt });
    const other = path.join(settings.localModsPath, 'Unmanaged');
    fs.renameSync(source, other);
    expect(check()).toMatchObject([{ available: 'other', paths: [other] }]);
    expect((await compareFrozenCopy(settings, first)).blocked).toBeTruthy();
    expect(() => switchFrozenCopy(settings, { ...first, target: 'frozen', expectedCurrent: null })).toThrow(FreezeConflict);
    fs.cpSync(other, source, { recursive: true });
    await expect(freeze()).rejects.toThrow(FreezeConflict);
    expect(content(other)).toBe('old');
    expect(listFrozenRevisions(settings)).toMatchObject([{ current: false, frozenAt: first.frozenAt }]);
  });
});
