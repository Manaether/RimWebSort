import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { crc32, deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppSettings, ModRecord, TextureProgress } from '#shared';
import { inspectTextures, processTextures, todds } from '../services/textures.js';

const temp: string[] = [];
afterEach(() => {
  for (const dir of temp.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function png(alpha: boolean) {
  function chunk(name: string, data: Buffer) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(name), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(8);
  header.writeUInt32BE(8, 4);
  header[8] = 8;
  header[9] = alpha ? 6 : 2;
  const row = Buffer.alloc(1 + 8 * (alpha ? 4 : 3), 127);
  row[0] = 0;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(8).fill(row)))), chunk('IEND', Buffer.alloc(0)),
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
  const scan = () => inspectTextures(mod, settings, path.join(root, 'data'));
  const progress: TextureProgress = {
    action: 'optimize', total: 1, current: '', changed: 0, completed: 0, errors: [],
    cancelled: false, skipped: 0, running: true,
  };
  return { scan, file, progress, mod };
}

describe('texture conversion', () => {
  it('only considers PNGs in Textures and never overwrites existing DDS files', async () => {
    const { scan, file, progress } = fixture();
    const before = await scan();
    expect(before.summary).toMatchObject({ pending: 2, existing: 1, managed: 0 });
    await processTextures(before, progress, async folder => {
      for (const index of [0, 1]) {
        fs.writeFileSync(path.join(folder, index + '.dds'), Buffer.from('DDS '.padEnd(148)));
      }
    });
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
});
