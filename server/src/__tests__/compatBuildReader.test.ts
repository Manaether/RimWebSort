import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CompatBuild, ModRecord } from '#shared';
import { createBuildReader } from '../services/compatBuildReader.js';

const packageId = 'sample.forge';
const assemblyPath = 'Compat/Api/Assemblies/Foo.dll';
const file = (relative: string, content = 'expected bytes') => ({
  path: relative,
  sha256: createHash('sha256').update(content).digest('hex'),
});

let fixture: string;
let mod: ModRecord;

function install(relative: string, content: string) {
  const destination = path.join(mod.path, relative);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, content);
}

function baseline(files = [file(assemblyPath)], version = '2.1.0'): CompatBuild {
  return { packageId, version, files };
}

beforeEach(() => {
  fixture = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'rws-compat-build-'));
  mod = { packageId, packageIdLower: packageId, path: path.join(fixture, 'Mod') } as ModRecord;
  install('About/About.xml', `<ModMetaData><packageId>${packageId}</packageId><modVersion>2.1.0</modVersion></ModMetaData>`);
  install(assemblyPath, 'expected bytes');
});

afterEach(() => fs.rmSync(fixture, { recursive: true, force: true }));

describe('compatibility build reader', () => {
  it('matches exact DLL and XML fingerprints across supported layouts', async () => {
    const files = [assemblyPath, 'Assemblies/X.dll', '1.6/Patches/X.xml', 'Versions/1.7/Assemblies/X.dll',
      'Common/Defs/Items/Y.xml', 'Compat/ManaOdysseyMultiplayer/Assemblies/X.dll',
      'Mods and Shit/Biotech/Defs/Factions.xml'].map(relative => file(relative));
    for (const entry of files) install(entry.path, 'expected bytes');
    await expect(createBuildReader()(mod, baseline(files))).resolves.toEqual({
      state: 'match', version: '2.1.0', hashes: files.map(f => f.sha256), differences: [],
    });
  });

  it('detects changed bytes even when the version is the same', async () => {
    install(assemblyPath, 'replacement bytes');
    await expect(createBuildReader()(mod, baseline())).resolves.toMatchObject({ state: 'changed', version: '2.1.0' });
  });

  it('detects a declared version difference and permits exact builds without a declared version', async () => {
    await expect(createBuildReader()(mod, baseline(undefined, '2.0.0'))).resolves.toMatchObject({ state: 'changed' });
    install('About/About.xml', `<ModMetaData><packageId>${packageId}</packageId><modVersion>C:/private</modVersion></ModMetaData>`);
    await expect(createBuildReader()(mod, baseline())).resolves.toMatchObject({
      state: 'match', version: undefined, differences: [],
    });
  });

  it('reports the local version when there is no fingerprint', async () => {
    await expect(createBuildReader()(mod, baseline([]))).resolves.toMatchObject({ state: 'unknown', version: '2.1.0' });
  });

  it('returns unknown for missing or oversized file contents', async () => {
    await expect(createBuildReader()(mod, baseline([file('Defs/Missing.xml')]))).resolves.toMatchObject({ state: 'unknown' });
    fs.truncateSync(path.join(mod.path, assemblyPath), 64 * 1024 * 1024 + 1);
    await expect(createBuildReader()(mod, baseline())).resolves.toMatchObject({ state: 'unknown' });
  });

  it.each([
    '../Outside.dll', '/Assemblies/Foo.dll', 'Assemblies/../Foo.dll', 'Assemblies\\Foo.dll',
    'C:/Assemblies/Foo.dll', 'Assemblies/NUL.dll', 'Assemblies/CON .dll', 'Assemblies/file:stream.dll',
    'Assemblies/ folder./Foo.dll', 'Defs/Foo.dll', 'Assemblies//Foo.dll', 'About/About.xml',
  ])('rejects unsafe or out-of-scope paths (%s)', async (relative) => {
    await expect(createBuildReader()(mod, baseline([file(relative)]))).resolves.toMatchObject({
      state: 'unknown', differences: ['The baseline contains invalid file fingerprints.'],
    });
  });

  it('rejects junctions and hard links to files outside the mod', async () => {
    const outside = path.join(fixture, 'Outside');
    fs.mkdirSync(outside);
    const outsideFile = path.join(outside, 'X.dll');
    fs.writeFileSync(outsideFile, 'expected bytes');
    fs.symlinkSync(outside, path.join(mod.path, 'Assemblies'), 'junction');
    fs.mkdirSync(path.join(mod.path, 'Common', 'Assemblies'), { recursive: true });
    fs.linkSync(outsideFile, path.join(mod.path, 'Common', 'Assemblies', 'X.dll'));
    for (const relative of ['Assemblies/X.dll', 'Common/Assemblies/X.dll']) {
      await expect(createBuildReader()(mod, baseline([file(relative)]))).resolves.toMatchObject({ state: 'unknown' });
    }
  });

  it('rejects a package ID mismatch in the catalog or on disk', async () => {
    const read = createBuildReader();
    await expect(read(mod, { ...baseline(), packageId: 'other.mod' })).resolves.toMatchObject({ state: 'unknown' });
    install('About/About.xml', '<ModMetaData><packageId>other.mod</packageId></ModMetaData>');
    await expect(read(mod, baseline())).resolves.toMatchObject({ state: 'unknown' });
  });

  it('requires About.xml to confirm the installed package identity', async () => {
    install('About/About.xml', '<ModMetaData><modVersion>2.1.0</modVersion></ModMetaData>');
    await expect(createBuildReader()(mod, baseline())).resolves.toMatchObject({
      state: 'unknown', version: '2.1.0',
    });
    fs.unlinkSync(path.join(mod.path, 'About', 'About.xml'));
    await expect(createBuildReader()(mod, baseline())).resolves.toMatchObject({ state: 'unknown' });
  });

  it('shares reads in a catalog assessment and refreshes them with a new reader', async () => {
    const read = createBuildReader();
    await expect(read(mod, baseline())).resolves.toMatchObject({ state: 'match' });
    install(assemblyPath, 'replacement bytes');
    await expect(read(mod, baseline())).resolves.toMatchObject({ state: 'match' });
    await expect(createBuildReader()(mod, baseline())).resolves.toMatchObject({ state: 'changed' });
  });
});
