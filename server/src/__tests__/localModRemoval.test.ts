import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings } from '#shared';
import { scanModsDirectory } from '../parsers/aboutParser.js';
import { LocalModRemovalReviews } from '../services/localModRemoval.js';

let root: string;
let dataDir: string;
let settings: AppSettings;
let reviews: LocalModRemovalReviews;
const first = { folderName: 'First local mod', packageIdLower: 'sample.first' };
const second = { folderName: 'Second mod', packageIdLower: 'sample.second' };

function install(base: string, folder: string, packageId: string) {
  const about = path.join(base, folder, 'About');
  fs.mkdirSync(about, { recursive: true });
  fs.writeFileSync(path.join(about, 'About.xml'), '<ModMetaData><name>Test</name><packageId>' + packageId + '</packageId></ModMetaData>');
}

function mods() {
  return [
    ...scanModsDirectory(settings.localModsPath, 'local', '').mods,
    ...scanModsDirectory(settings.workshopPath, 'workshop', '').mods,
  ];
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'rws-local-removal-'));
  dataDir = path.join(root, 'rws');
  settings = {
    rimWorldPath: path.join(root, 'Game'), localModsPath: path.join(root, 'Game', 'Mods'),
    workshopPath: path.join(root, 'Workshop'), configPath: path.join(root, 'ModsConfig.xml'),
    savesPath: '', playerLogPath: '', rimSortDataPath: '', useRimSortDbs: false,
    launchMode: 'steam', launchArgs: '', tieBreaker: 'preserveOrder',
  };
  reviews = new LocalModRemovalReviews();
  install(settings.localModsPath, first.folderName, first.packageIdLower);
  install(settings.localModsPath, second.folderName, second.packageIdLower);
  install(settings.workshopPath, '123456789', first.packageIdLower);
  fs.writeFileSync(settings.configPath, 'unchecked game configuration');
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { force: true, recursive: true });
});

describe('reviewed local mod removal', () => {
  it('backs up only the reviewed physical local copies and consumes the review', () => {
    const preview = reviews.preview([first, second], settings, dataDir, mods(), {});
    expect(preview.rows).toEqual([first, second]);
    expect(fs.existsSync(preview.backupRoot)).toBe(false);
    const result = reviews.apply(preview.reviewId, settings, dataDir, mods(), {});
    expect(result.results).toEqual([
      { ...first, ok: true, backupName: first.folderName },
      { ...second, ok: true, backupName: second.folderName },
    ]);
    expect(result.backupRoot).toBe(preview.backupRoot);
    expect(fs.readdirSync(settings.localModsPath)).toEqual([]);
    expect(fs.readFileSync(path.join(result.backupRoot, first.folderName, 'About', 'About.xml'), 'utf8'))
      .toContain(first.packageIdLower);
    expect(fs.readdirSync(settings.workshopPath)).toEqual(['123456789']);
    expect(fs.readFileSync(settings.configPath, 'utf8')).toBe('unchecked game configuration');
    expect(() => reviews.apply(preview.reviewId, settings, dataDir, mods(), {})).toThrow(/review expired/);
  });

  it('preserves changed or locked folders during a batch', () => {
    const file = path.join(settings.localModsPath, first.folderName, 'data.txt');
    fs.writeFileSync(file, 'original');
    const before = fs.statSync(file);
    const preview = reviews.preview([first, second], settings, dataDir, mods(), {});
    fs.writeFileSync(file, 'modified');
    fs.utimesSync(file, before.atime, before.mtime);
    const result = reviews.apply(preview.reviewId, settings, dataDir, mods(), {
      [second.packageIdLower]: { tags: [], protection: { lockDelete: true } },
    });
    expect(result.results).toEqual([
      { ...first, ok: false, error: 'Folder contents changed. Review the folder again.' },
      { ...second, ok: false, error: 'Deletion is locked for this mod.' },
    ]);
    expect(fs.readFileSync(file, 'utf8')).toBe('modified');
    expect(fs.readdirSync(settings.localModsPath)).toHaveLength(2);
  });

  it('refuses traversal, Workshop entries, duplicates, protected folders and links', () => {
    const catalog = mods();
    const preview = (items: typeof first[]) => reviews.preview(items, settings, dataDir, catalog, {});
    expect(() => preview([{ ...first, folderName: '..' }])).toThrow(/Invalid local mod folder/);
    expect(() => preview([{ ...first, folderName: '123456789' }])).toThrow(/missing or changed/);
    expect(() => preview([first, first])).toThrow(/only once/);
    const linked = path.join(settings.localModsPath, first.folderName, 'Linked');
    fs.symlinkSync(settings.workshopPath, linked, 'junction');
    expect(() => preview([first])).toThrow(/Links and special files/);
    settings.workshopPath = path.join(settings.localModsPath, second.folderName);
    expect(() => preview([second])).toThrow(/protected paths/);
  });

  it('requires a new review after settings change', () => {
    const preview = reviews.preview([first], settings, dataDir, mods(), {});
    expect(() => reviews.apply(preview.reviewId, { ...settings, autoRefreshLibrary: true }, dataDir, mods(), {}))
      .toThrow(/settings changed/);
    expect(fs.existsSync(preview.backupRoot)).toBe(false);
  });

  it('verifies a recovery copy before removing the source across volumes', () => {
    const preview = reviews.preview([first], settings, dataDir, mods(), {});
    vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
      throw Object.assign(new Error('Cross-device rename'), { code: 'EXDEV' });
    });
    const result = reviews.apply(preview.reviewId, settings, dataDir, mods(), {});
    expect(result.results).toEqual([{ ...first, ok: true, backupName: first.folderName }]);
    expect(fs.readdirSync(settings.localModsPath)).toEqual([second.folderName]);
    expect(fs.readFileSync(path.join(result.backupRoot, first.folderName, 'About', 'About.xml'), 'utf8'))
      .toContain(first.packageIdLower);
  });
});
