import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TEXTURE_OPTIONS, type AppSettings, type ModRecord } from '#shared';
import { analyzeStorage } from '../services/storage.js';
import * as textureFiles from '../services/textureFiles.js';

const temp: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const root of temp.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

const hash = (text: string) => createHash('sha256').update(text).digest('hex');
function write(file: string, content: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function fixture() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'rws-storage-'));
  temp.push(root);
  const settings = { localModsPath: path.join(root, 'Mods'), workshopPath: path.join(root, 'Workshop') } as AppSettings;
  const data = path.join(root, 'data');
  const local = { modKey: 'local:Test', name: 'Test', source: 'local', path: path.join(settings.localModsPath, 'Test') } as ModRecord;
  const workshop = { modKey: 'workshop:123', name: 'Test', source: 'workshop', path: path.join(settings.workshopPath, '123') } as ModRecord;
  const scan = (mods: ModRecord[], signal?: AbortSignal) => analyzeStorage(mods, settings, data, signal);
  return { root, data, settings, local, workshop, scan };
}

describe('storage analyzer', () => {
  it('counts each file once and verifies legacy and current manifests, including same-size replacements', async () => {
    const { local, scan, data, root } = fixture();
    const tex = path.join('1.6', 'Textures', 'Art');
    write(path.join(local.path, tex, 'A.PNG'), 'source');
    write(path.join(local.path, tex, 'A.dds'), 'old');
    write(path.join(local.path, tex, 'B.dds'), 'current');
    write(path.join(local.path, tex, 'C.DDS'), 'edited');
    write(path.join(local.path, tex, 'Author.dds'), 'author');
    write(path.join(local.path, 'Assemblies', 'Main.DLL'), 'binary');
    write(path.join(local.path, 'About', 'Preview.png'), 'image');
    // Match the native path used by the texture writer and storage scanner. On
    // Windows, realpathSync can retain a short (8.3) name in the temp directory.
    const manifest = textureFiles.readTextureManifest(await fs.promises.realpath(local.path), data).manifest;
    write(manifest, JSON.stringify({
      [path.join(tex, 'A.dds')]: hash('old'),
      [path.join(tex, 'B.dds')]: { outputHash: hash('current'), sourceHash: hash('source'), options: DEFAULT_TEXTURE_OPTIONS },
      [path.join(tex, 'C.DDS')]: hash('before'),
    }));
    const report = await scan([local, local]);
    expect(report.skipped).toBe(0);
    expect(report.mods).toHaveLength(1);
    expect(report.mods[0]).toMatchObject({ textures: 18, generated: 10, assemblies: 6, other: 5, duplicates: 0 });
    expect(JSON.stringify(report)).not.toContain(path.basename(root));
    expect(fs.readFileSync(path.join(local.path, tex, 'C.DDS'), 'utf8')).toBe('edited');
  });

  it('counts only extra identical bytes across copies and within a mod, skipping unique-size reads', async () => {
    const { workshop, local, scan } = fixture();
    write(path.join(workshop.path, 'original'), 'same');
    write(path.join(local.path, 'different'), 'diff');
    write(path.join(local.path, 'unique'), 'unique');
    for (let i = 0; i < 12; i++) write(path.join(local.path, 'copy' + i), 'same');
    const hashes = vi.spyOn(textureFiles, 'hashFile');
    const report = await scan([local, workshop]);
    expect(report.mods).toMatchObject([
      { source: 'workshop', other: 4, duplicates: 0 },
      { source: 'local', other: 58, duplicates: 48 },
    ]);
    expect(hashes).toHaveBeenCalledTimes(14);
  });

  it('includes current and archived frozen versions once, using actual sizes instead of marker estimates', async () => {
    const { settings, local, scan } = fixture();
    const current = path.join(settings.localModsPath, 'RimWebSort-Frozen-123');
    const archived = path.join(settings.localModsPath, '.rimwebsort-frozen', '123', 'archive');
    const dates = ['2025-01-02T00:00:00.000Z', '2025-01-01T00:00:00.000Z'];
    const markers = dates.map(frozenAt => JSON.stringify({
      format: 1, workshopId: '123', packageId: 'test', name: 'Test', sizeBytes: 12345, frozenAt,
    }));
    for (const [index, dir] of [current, archived].entries()) {
      write(path.join(dir, '.rimwebsort-freeze.json'), markers[index]);
      write(path.join(dir, 'Textures', 'Hat.png'), 'same');
    }
    const report = await scan([{ ...local, path: current }]);
    expect(report.mods).toMatchObject([
      { source: 'local', frozenAt: dates[0], textures: 4, other: markers[0].length, duplicates: 0 },
      { source: 'archive', frozenAt: dates[1], textures: 4, other: markers[1].length, duplicates: 4 },
    ]);
  });

  it('ignores official content, skips links and invalid folders, and reports partial results', async () => {
    const { root, local, workshop, scan } = fixture();
    write(path.join(local.path, 'real'), 'ok');
    write(path.join(root, 'outside', 'secret'), 'outside');
    fs.symlinkSync(path.join(root, 'outside'), path.join(local.path, 'link'), 'junction');
    const report = await scan([local, workshop, { ...local, path: root }, { ...workshop, source: 'official' }]);
    expect(report.skipped).toBe(3);
    expect(report.mods).toMatchObject([{ modKey: local.modKey, other: 2 }]);
  });

  it('retains byte totals if verification fails and propagates cancellation', async () => {
    const { local, scan } = fixture();
    write(path.join(local.path, 'first'), 'same');
    write(path.join(local.path, 'second'), 'same');
    vi.spyOn(textureFiles, 'hashFile').mockRejectedValueOnce(new Error('File moved'));
    expect(await scan([local])).toMatchObject({ skipped: 1, mods: [{ other: 8, duplicates: 0 }] });
    const controller = new AbortController();
    const pending = scan([local], controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
