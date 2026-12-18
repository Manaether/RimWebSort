import { describe, expect, it } from 'vitest';
import type { ModRecord, ModUserMeta } from '../types';
import {
  buildAutoCategorizePatches,
  planAutoCategorization,
  suggestModTags,
} from './autoCategorize';

function makeMod(
  id: string,
  name: string,
  extra: Partial<ModRecord> = {}
): ModRecord {
  const lower = id.toLowerCase();
  return {
    modKey: `workshop:${lower}`,
    packageId: id,
    packageIdLower: lower,
    name,
    authors: extra.authors ?? [],
    description: extra.description ?? '',
    supportedVersions: ['1.7'],
    versionFolders: [],
    dependencies: extra.dependencies ?? [],
    loadBefore: [],
    loadAfter: [],
    forceLoadBefore: [],
    forceLoadAfter: [],
    incompatibleWith: [],
    source: extra.source ?? 'workshop',
    path: `C:\\mods\\${lower}`,
    folderName: lower,
    hasPreview: false,
    sizeBytes: 100,
    mtimeMs: 1,
    contentFootprint: {
      hasAssemblies: false,
      assemblyCount: 0,
      assemblyNames: [],
      hasPatches: false,
      hasDefs: false,
      hasLanguages: false,
      ...extra.contentFootprint,
    },
    ...extra,
  };
}

describe('suggestModTags', () => {
  it('suggests core-dlc, framework, vanilla-expanded, multiplayer, and performance tags with reasons', () => {
    const core = makeMod('ludeon.rimworld', 'Core', { source: 'official' });
    expect(suggestModTags(core).suggestedTags).toContain('core-dlc');

    const harmony = makeMod('brrainz.harmony', 'Harmony', {
      contentFootprint: {
        hasAssemblies: true,
        assemblyCount: 1,
        assemblyNames: ['0Harmony.dll'],
        hasPatches: false,
        hasDefs: false,
        hasLanguages: false,
      },
    });
    const harmonySug = suggestModTags(harmony);
    expect(harmonySug.suggestedTags).toContain('framework');
    expect(harmonySug.reasons.framework).toBeTruthy();

    const veWeapons = makeMod(
      'vanillaexpanded.vwe',
      'Vanilla Weapons Expanded',
      {
        authors: ['Oskar Potocki'],
        description: 'Adds new firearms and rifles to RimWorld.',
      }
    );
    const veSug = suggestModTags(veWeapons);
    expect(veSug.suggestedTags).toEqual(
      expect.arrayContaining(['vanilla-expanded', 'weapons'])
    );

    const mp = makeMod('rimworld.multiplayer', 'Multiplayer', {
      description: 'Co-op multiplayer for RimWorld with ColonyTogether support',
    });
    expect(suggestModTags(mp).suggestedTags).toContain('multiplayer');

    const perf = makeMod('krkr.rocketman', 'RocketMan - Performance Mod', {
      description: 'Improves TPS and FPS via GC optimizations.',
    });
    expect(suggestModTags(perf).suggestedTags).toContain('performance');
  });

  it('suggests patch, translation, ui, combat, vehicles, and storage tags from footprint and metadata', () => {
    const translation = makeMod('author.es', 'Spanish Translation Pack', {
      contentFootprint: {
        hasAssemblies: false,
        assemblyCount: 0,
        assemblyNames: [],
        hasPatches: false,
        hasDefs: false,
        hasLanguages: true,
      },
    });
    expect(suggestModTags(translation).suggestedTags).toContain('translation');

    const patchOnly = makeMod('author.patch', 'Compatibility Patch', {
      contentFootprint: {
        hasAssemblies: false,
        assemblyCount: 0,
        assemblyNames: [],
        hasPatches: true,
        hasDefs: false,
        hasLanguages: false,
      },
    });
    expect(suggestModTags(patchOnly).suggestedTags).toContain('patch');

    const uiMod = makeMod('jaxe.rimhud', 'RimHUD', {
      description: 'Displays a customizable HUD tooltip',
    });
    expect(suggestModTags(uiMod).suggestedTags).toContain('ui');

    const vehicleMod = makeMod('author.tank', 'Armored Recon Tank', {
      dependencies: [
        {
          packageId: 'SmashPhil.VehicleFramework',
          packageIdLower: 'smashphil.vehicleframework',
        },
      ],
      description: 'Adds combat artillery tanks.',
    });
    expect(suggestModTags(vehicleMod).suggestedTags).toEqual(
      expect.arrayContaining(['vehicles', 'combat'])
    );

    const storageMod = makeMod('lwm.deepstorage', "LWM's Deep Storage", {
      description: 'Adds shelves and crates for warehouse storage.',
    });
    expect(suggestModTags(storageMod).suggestedTags).toContain('storage');
  });

  it('filters out tags already present in existingTags case-insensitively', () => {
    const mod = makeMod('jaxe.rimhud', 'RimHUD');
    const sug = suggestModTags(mod, ['UI', 'my-custom-tag']);
    expect(sug.existingTags).toEqual(['UI', 'my-custom-tag']);
    expect(sug.suggestedTags).not.toContain('ui');
  });
});

describe('planAutoCategorization and buildAutoCategorizePatches', () => {
  it('plans only mods with pending suggestions and preserves all manual tags and metadata', () => {
    const uiMod = makeMod('jaxe.rimhud', 'RimHUD');
    const plainMod = makeMod('author.misc', 'MiscThing');
    const alreadyTagged = makeMod('krkr.rocketman', 'RocketMan - Performance Mod');

    const modMeta: Record<string, ModUserMeta> = {
      'jaxe.rimhud': {
        tags: ['must-have', 'HUD'],
        notes: 'Keep at top',
        color: '#0ea5e9',
        favorite: true,
        protection: { lockMove: true },
      },
      'krkr.rocketman': {
        tags: ['performance'],
      },
    };
    const metaSnapshot = structuredClone(modMeta);

    const plan = planAutoCategorization([uiMod, plainMod, alreadyTagged], modMeta);
    expect(plan.map((p) => p.packageIdLower)).toEqual(['jaxe.rimhud']);

    const patches = buildAutoCategorizePatches(
      [
        { packageIdLower: 'jaxe.rimhud', acceptedTags: ['ui', 'HUD', '#qol', 'qol'] },
        { packageIdLower: 'krkr.rocketman', acceptedTags: ['performance'] },
      ],
      modMeta
    );

    expect(Object.keys(patches)).toEqual(['jaxe.rimhud']);
    expect(patches['jaxe.rimhud']).toEqual({
      tags: ['must-have', 'HUD', 'ui', 'qol'],
      notes: 'Keep at top',
      color: '#0ea5e9',
      favorite: true,
      protection: { lockMove: true },
    });
    expect(modMeta).toEqual(metaSnapshot);
  });
});
