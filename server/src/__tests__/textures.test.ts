import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { crc32, deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TEXTURE_OPTIONS, TEXTURE_PRESETS, type AppSettings, type ModRecord, type TextureOptions, type TextureProgress } from '#shared';
import { inspectTextures, processTextures, todds } from '../services/textures.js';

const temp: string[] = [];
afterEach(() => {
  for (const dir of temp.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function png(alpha: boolean, width = 8, height = 8) {
  function chunk(name: string, data: Buffer) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(name), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = alpha ? 6 : 2;
  const row = Buffer.alloc(1 + width * (alpha ? 4 : 3), 127);
  row[0] = 0;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-tex-'));
  temp.push(root);
  const dir = path.join(root, 'Mods', 'Test Mod');
  const textures = path.join(dir, '1.6', 'Textures', 'Items');
  fs.mkdirSync(textures, { recursive: true });
  const file = (name: string) => path.join(textures, name);
  fs.writeFileSync(file('Hat.png'), png(true));
  fs.writeFileSync(file('Base.PNG'), png(false));
  fs.writeFileSync(file('Keep.png'), png(true));
  fs.writeFileSync(file('Keep.DDS'), 'shipped by author');
  fs.writeFileSync(path.join(dir, 'Preview.png'), png(false));
  const mod = { modKey: 'local:Test Mod', path: dir, source: 'local' } as ModRecord;
  const settings = { localModsPath: path.dirname(dir) } as AppSettings;
  const scan = (options?: TextureOptions, signal?: AbortSignal) =>
    inspectTextures(mod, settings, path.join(root, 'data'), options, signal);
  const progress: TextureProgress = {
    action: 'optimize', total: 1, current: '', changed: 0, completed: 0, errors: [],
    cancelled: false, skipped: 0, running: true,
  };
  return { scan, file, progress, mod };
}

async function encodeFixture(folder: string, options = DEFAULT_TEXTURE_OPTIONS) {
  for (const name of fs.readdirSync(folder).filter(name => name.endsWith('.png'))) {
    const bytes = Buffer.from(('DDS ' + options.quality).padEnd(148));
    fs.writeFileSync(path.join(folder, name.replace('.png', '.dds')), bytes);
  }
}

describe('texture conversion', () => {
  it('only considers PNGs in Textures and never overwrites existing DDS files', async () => {
    const { scan, file, progress } = fixture();
    const before = await scan();
    expect(before.summary).toMatchObject({ pending: 2, existing: 1, managed: 0 });
    await processTextures(before, progress, encodeFixture);
    expect(progress.changed).toBe(2);
    expect((await scan()).summary).toMatchObject({ pending: 0, existing: 3, managed: 2 });
    fs.writeFileSync(file('Hat.dds'), 'changed by author');
    const restore = { ...progress, changed: 0, action: 'restore' as const };
    await processTextures(await scan(), restore);
    expect(restore).toMatchObject({ changed: 1, skipped: 1 });
    expect(fs.readFileSync(file('Hat.dds'), 'utf8')).toBe('changed by author');
    expect(fs.readFileSync(file('Keep.DDS'), 'utf8')).toBe('shipped by author');
    expect(fs.existsSync(file('Base.dds'))).toBe(false);
    expect(fs.readFileSync(file('Base.PNG'))).toEqual(png(false));
  });

  it('distinguishes new, missing and stale files and rebuilds only tracked outputs', async () => {
    const { scan, file, progress } = fixture();
    const before = await scan();
    expect(before.summary).toMatchObject({ encodedBytes: 168, unknown: 0 });
    await processTextures(before, progress, encodeFixture);
    expect((await scan()).summary).toMatchObject({ managed: 2, stale: 0, missing: 0 });
    expect((await scan(TEXTURE_PRESETS.Quality)).summary.stale).toBe(2);
    const originalTime = fs.statSync(file('Hat.png')).mtime;
    fs.writeFileSync(file('Hat.png'), png(false));
    fs.utimesSync(file('Hat.png'), originalTime, originalTime);
    fs.unlinkSync(file('Base.dds'));
    fs.writeFileSync(file('New.png'), png(true));
    const changed = await scan();
    expect(changed.summary).toMatchObject({ pending: 1, missing: 1, managed: 1, stale: 1, protected: 0 });
    const rebuild = { ...progress, action: 'rebuild' as const, changed: 0 };
    await processTextures(await scan(TEXTURE_PRESETS.Quality), rebuild, encodeFixture);
    expect(rebuild).toMatchObject({ changed: 2, skipped: 0 });
    expect((await scan(TEXTURE_PRESETS.Quality)).summary).toMatchObject({
      pending: 1, missing: 0, managed: 2, stale: 0,
    });
    expect(fs.readFileSync(file('Hat.png'))).toEqual(png(false));
    expect(fs.readFileSync(file('Hat.dds'), 'utf8')).toMatch(/^DDS 7/);
    expect(fs.existsSync(file('New.dds'))).toBe(false);
    expect(fs.readFileSync(file('Keep.DDS'), 'utf8')).toBe('shipped by author');
  });

  it('rechecks source hashes and output ownership after encoding, including missing outputs', async () => {
    const { scan, file, progress } = fixture();
    await processTextures(await scan(), progress, encodeFixture);
    fs.unlinkSync(file('Base.dds'));
    const original = fs.readFileSync(file('Hat.dds'));
    const rebuild = { ...progress, action: 'rebuild' as const, changed: 0 };
    await processTextures(await scan(TEXTURE_PRESETS.Quality), rebuild, async folder => {
      await encodeFixture(folder);
      fs.writeFileSync(file('Hat.png'), png(false));
      fs.writeFileSync(file('Base.dds'), 'new author DDS');
    });
    expect(rebuild).toMatchObject({ changed: 0, skipped: 2 });
    expect(fs.readFileSync(file('Hat.dds'))).toEqual(original);
    expect(fs.readFileSync(file('Base.dds'), 'utf8')).toBe('new author DDS');
    const next = await scan();
    expect(next.summary).toMatchObject({ protected: 1, managed: 1, stale: 1 });
    await processTextures(next, rebuild, async folder => {
      await encodeFixture(folder);
      fs.writeFileSync(file('Hat.dds'), 'replaced outside RimWebSort');
    });
    expect(fs.readFileSync(file('Hat.dds'), 'utf8')).toBe('replaced outside RimWebSort');
    expect((await scan()).summary).toMatchObject({ managed: 0, protected: 2, stale: 0 });
  });

  it('supports legacy hashes and preserves generated DDS on failed or cancelled rebuilds', async () => {
    const { scan, file, progress } = fixture();
    const before = await scan();
    await processTextures(before, progress, encodeFixture);
    const legacy = JSON.parse(fs.readFileSync(before.manifest, 'utf8'));
    for (const key of Object.keys(legacy)) legacy[key] = legacy[key].outputHash;
    fs.writeFileSync(before.manifest, JSON.stringify(legacy));
    const old = await scan();
    expect(old.summary).toMatchObject({ managed: 2, stale: 2 });
    const rebuild = { ...progress, action: 'rebuild' as const, changed: 0 };
    await processTextures(old, rebuild, async folder => {
      fs.writeFileSync(path.join(folder, '0.dds'), 'broken');
    });
    expect(rebuild).toMatchObject({ changed: 0, skipped: 2 });
    await processTextures(old, rebuild, async folder => {
      await encodeFixture(folder, TEXTURE_PRESETS.Quality);
      rebuild.cancelled = true;
    });
    expect((await scan()).summary).toMatchObject({ managed: 2, stale: 2 });
    expect(fs.readFileSync(file('Hat.dds'), 'utf8')).toMatch(/^DDS 6/);
    await processTextures(old, { ...progress, action: 'restore' });
    expect(fs.existsSync(file('Hat.dds'))).toBe(false);
    expect(fs.existsSync(file('Base.dds'))).toBe(false);
  });

  it('skips unreadable PNG headers, ignores directory links and supports aborted scans', async () => {
    const { scan, file, mod } = fixture();
    fs.writeFileSync(file('Broken.png'), 'broken');
    fs.symlinkSync(mod.path, file('Loop'), 'junction');
    expect((await scan()).summary).toMatchObject({ pending: 2, unknown: 1 });
    await expect(scan(undefined, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('rejects official mods and leaves no output on cancellation', async () => {
    const { scan, mod, progress } = fixture();
    await processTextures(await scan(), progress, async () => { progress.cancelled = true; });
    expect((await scan()).summary.pending).toBe(2);
    mod.source = 'official';
    await expect(scan()).rejects.toThrow('local or Workshop');
  });

  it.runIf(fs.existsSync(todds))('encodes real BC1 and BC7 DDS files with the installed todds', async () => {
    const { scan, file, progress } = fixture();
    await processTextures(await scan(), progress);
    expect(progress.changed).toBe(2);
    for (const name of ['Hat.dds', 'Base.dds']) {
      const dds = fs.readFileSync(file(name));
      expect(dds.toString('ascii', 0, 4)).toBe('DDS ');
      expect(dds.readUInt32LE(28)).toBeGreaterThan(1);
      const format = dds.toString('ascii', 84, 88);
      if (format === 'DX10') {
        expect(dds.readUInt32LE(128)).toBe(name === 'Hat.dds' ? 98 : 71);
      } else {
        expect(name).toBe('Base.dds');
        expect(format).toBe('DXT1');
      }
    }
  });

  it.runIf(fs.existsSync(todds))('limits only the large image, retaining aspect ratio and original PNGs', async () => {
    const { scan, file, progress } = fixture();
    const large = png(true, 1024, 512);
    fs.writeFileSync(file('Hat.png'), large);
    const options: TextureOptions = { ...TEXTURE_PRESETS.Performance, maxSize: 512, mipmaps: false };
    const before = await scan(options);
    expect(before.summary.encodedBytes).toBe(512 * 256 + 32);
    await processTextures(before, progress);
    expect(progress.changed).toBe(2);
    const hat = fs.readFileSync(file('Hat.dds'));
    const base = fs.readFileSync(file('Base.dds'));
    expect([hat.readUInt32LE(16), hat.readUInt32LE(12)]).toEqual([512, 256]);
    expect([base.readUInt32LE(16), base.readUInt32LE(12)]).toEqual([8, 8]);
    expect(hat.readUInt32LE(28)).toBeLessThanOrEqual(1);
    expect(fs.readFileSync(file('Hat.png'))).toEqual(large);
    expect((await scan(options)).summary).toMatchObject({ stale: 0, managed: 2 });
  });
});
