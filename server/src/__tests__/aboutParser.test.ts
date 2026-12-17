import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseAboutXmlContent, scanAllMods } from '../parsers/aboutParser.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('aboutParser', () => {
  it('parses versioned dependencies, bare ampersands, and authors list', () => {
    const xml = `\uFEFF<?xml version="1.0" encoding="utf-8"?>
<ModMetaData>
  <name>Guns & Glory</name>
  <packageId>Test.GunsAndGlory</packageId>
  <authors>
    <li>AuthorOne</li>
    <li>AuthorTwo</li>
  </authors>
  <supportedVersions>
    <li>1.6</li>
    <li>1.7</li>
  </supportedVersions>
  <modDependencies>
    <li>
      <packageId>brrainz.harmony</packageId>
      <displayName>Harmony</displayName>
      <steamWorkshopUrl>steam://url/CommunityFilePage/2009463077</steamWorkshopUrl>
    </li>
  </modDependencies>
  <modDependenciesByVersion>
    <v1.7>
      <li>
        <packageId>oskarpotocki.vanillafactionsexpanded.core</packageId>
        <displayName>VEF</displayName>
      </li>
    </v1.7>
  </modDependenciesByVersion>
  <loadAfter>
    <li>Ludeon.RimWorld</li>
  </loadAfter>
</ModMetaData>`;

    const parsed = parseAboutXmlContent(xml, {
      folderPath: 'C:\\fake\\12345',
      folderName: '12345',
      source: 'workshop',
      gameMajorMinor: '1.7',
    });

    expect(parsed).not.toBeNull();
    expect(parsed!.name).toBe('Guns & Glory');
    expect(parsed!.packageIdLower).toBe('test.gunsandglory');
    expect(parsed!.authors).toEqual(['AuthorOne', 'AuthorTwo']);
    expect(parsed!.workshopId).toBe('12345');
    expect(parsed!.dependencies).toHaveLength(2);
    expect(parsed!.dependencies[0].workshopId).toBe('2009463077');
    expect(parsed!.loadAfter).toEqual(['ludeon.rimworld']);
  });

  it('scans official, local, and workshop mods, detects duplicates & footprint', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-about-'));
    tempDirs.push(root);

    const rwDir = path.join(root, 'RimWorld');
    const localDir = path.join(rwDir, 'Mods');
    const wsDir = path.join(root, 'Workshop');

    fs.mkdirSync(path.join(rwDir, 'Data', 'Core', 'About'), { recursive: true });
    fs.writeFileSync(
      path.join(rwDir, 'Data', 'Core', 'About', 'About.xml'),
      '<ModMetaData><name>Core</name><packageId>ludeon.rimworld</packageId></ModMetaData>'
    );

    fs.mkdirSync(path.join(localDir, 'MyMod', 'About'), { recursive: true });
    fs.mkdirSync(path.join(localDir, 'MyMod', '1.7', 'Assemblies'), { recursive: true });
    fs.writeFileSync(path.join(localDir, 'MyMod', '1.7', 'Assemblies', 'MyMod.dll'), 'dll');
    fs.writeFileSync(
      path.join(localDir, 'MyMod', 'About', 'About.xml'),
      '<ModMetaData><name>My Mod Local</name><packageId>dev.mymod</packageId><supportedVersions><li>1.7</li></supportedVersions></ModMetaData>'
    );

    fs.mkdirSync(path.join(wsDir, '999999', 'About'), { recursive: true });
    fs.writeFileSync(
      path.join(wsDir, '999999', 'About', 'About.xml'),
      '<ModMetaData><name>My Mod WS</name><packageId>dev.mymod</packageId></ModMetaData>'
    );

    fs.mkdirSync(path.join(localDir, 'BrokenFolder'), { recursive: true });

    const res = scanAllMods({
      rimWorldPath: rwDir,
      localModsPath: localDir,
      workshopPath: wsDir,
      gameMajorMinor: '1.7',
    });

    expect(res.mods).toHaveLength(3);
    expect(res.brokenFolders).toHaveLength(1);
    expect(res.catalogById['dev.mymod'].source).toBe('local');
    expect(res.catalogById['dev.mymod'].duplicatePaths).toHaveLength(2);
    expect(res.catalogById['dev.mymod'].contentFootprint.assemblyNames).toEqual(['MyMod.dll']);
  });
});
