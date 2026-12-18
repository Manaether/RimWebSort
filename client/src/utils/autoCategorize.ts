import type { ModRecord, ModUserMeta } from '../types';

export interface ModTagSuggestion {
  packageIdLower: string;
  existingTags: string[];
  suggestedTags: string[];
  reasons: Record<string, string>;
}

export interface AutoCategorizePlanItem extends ModTagSuggestion {
  mod: ModRecord;
}

export function suggestModTags(
  mod: ModRecord,
  existingTags: string[] = []
): ModTagSuggestion {
  const existingSet = new Set(
    existingTags.map((t) => t.trim().toLowerCase()).filter(Boolean)
  );
  const suggestedTags: string[] = [];
  const reasons: Record<string, string> = {};

  const addSuggestion = (tag: string, reason: string) => {
    if (existingSet.has(tag) || reasons[tag]) return;
    suggestedTags.push(tag);
    reasons[tag] = reason;
  };

  const nameLower = mod.name.toLowerCase();
  const pkgLower = mod.packageIdLower;
  const authorsLower = mod.authors.join(' ').toLowerCase();
  const descLower = (mod.description || '').toLowerCase();
  const fp = mod.contentFootprint;
  const asmLower = fp.assemblyNames.join(' ').toLowerCase();
  const titleAndId = `${nameLower} ${pkgLower}`;
  const depIdsLower = mod.dependencies.map((d) =>
    (d.packageIdLower || d.packageId).toLowerCase()
  );

  if (mod.source === 'official') {
    addSuggestion('core-dlc', 'Official RimWorld Core or DLC package');
  }

  if (
    /\b(harmony|hugslib|framework|library|corelib|prepatcher|fishery|xmlextensions)\b/i.test(
      `${titleAndId} ${asmLower}`
    ) ||
    /(?:^|\.)(?:harmony|hugslib|framework|lib)(?:\.|$)/i.test(pkgLower) ||
    (fp.hasAssemblies &&
      !fp.hasDefs &&
      !fp.hasPatches &&
      mod.source !== 'official' &&
      /\b(api|helper|util|lib)\b/i.test(`${titleAndId} ${descLower}`))
  ) {
    addSuggestion('framework', 'Framework, library, or modding API');
  }

  if (
    /oskarpotocki|vanillaexpanded|\bvanilla\s+[a-z]+\s+expanded\b/i.test(
      `${authorsLower} ${titleAndId}`
    )
  ) {
    addSuggestion('vanilla-expanded', 'Vanilla Expanded series mod');
  }

  if (
    /\b(multiplayer|colonytogether|co-?op)\b|rimworld\.multiplayer/i.test(
      `${titleAndId} ${descLower}`
    )
  ) {
    addSuggestion('multiplayer', 'Multiplayer or ColonyTogether mod');
  }

  if (
    /\b(ui|hud|tooltip|tooltips|rethemed|icons?|menu|toolbar|dubs\s+mint|rimhud|color\s*coded)\b/i.test(
      titleAndId
    ) ||
    /\b(user interface|main tab|work tab|mod menu)\b/i.test(descLower)
  ) {
    addSuggestion('ui', 'User interface or HUD enhancement');
  }

  if (
    /\b(performance|fps|tps|rocketman|dubs\s+performance|fish\s*optimizer|optimizer|gc\s*fix|garbage\s*collector)\b/i.test(
      `${titleAndId} ${descLower}`
    )
  ) {
    addSuggestion('performance', 'Performance, TPS, or FPS optimization');
  }

  if (
    /\b(combat|combat\s+extended|ce\s+patch|tactical|ballistics|turret|artillery|warfare|melee|ammo)\b/i.test(
      `${titleAndId} ${descLower}`
    )
  ) {
    addSuggestion('combat', 'Combat mechanics or warfare');
  }

  if (
    /\b(weapons?|guns?|firearms?|rifles?|pistols?|swords?|armory|arsenal|blaster|laser)\b/i.test(
      `${titleAndId} ${descLower}`
    )
  ) {
    addSuggestion('weapons', 'Adds or modifies weapons');
  }

  if (
    /\b(apparel|armou?r|clothing|outfit|helmets?|power\s+armou?r|uniforms?|gear)\b/i.test(
      `${titleAndId} ${descLower}`
    )
  ) {
    addSuggestion('apparel', 'Adds or modifies apparel and armor');
  }

  if (
    /\b(factions?|empire|pirates?|raiders?|kingdom|clan|tribal\s+faction)\b/i.test(
      titleAndId
    ) ||
    /\bnew\s+faction\b/i.test(descLower)
  ) {
    addSuggestion('factions', 'Adds or expands factions');
  }

  if (
    /\b(races?|xenotypes?|biotech\s+genes?|har|alien\s+race|androids?|ratkin|kurin|revia)\b/i.test(
      titleAndId
    ) ||
    /\b(playable\s+race|new\s+xenotype|alien\s+species)\b/i.test(descLower)
  ) {
    addSuggestion('races', 'Adds playable races or xenotypes');
  }

  if (
    /\b(biomes?|biome|weather|terrain|geological|landforms?|map\s+gen|world\s+gen)\b/i.test(
      `${titleAndId} ${descLower}`
    )
  ) {
    addSuggestion('biomes', 'Biomes, terrain, or world generation');
  }

  if (
    /\b(animals?|fauna|wildlife|pets?|mounts?|giddy-?up|alpha\s+animals|megafauna|insects?)\b/i.test(
      titleAndId
    ) ||
    /\bnew\s+animals?\b/i.test(descLower)
  ) {
    addSuggestion('animals', 'Adds or modifies animals and creatures');
  }

  if (
    /\b(furniture|decor|props|beds?|tables?|architecture|floors?|walls?|doors?)\b/i.test(
      titleAndId
    ) ||
    /\badds?\s+(?:new\s+)?furniture\b/i.test(descLower)
  ) {
    addSuggestion('furniture', 'Furniture, props, or architectural structures');
  }

  if (
    /\b(vehicles?|vehicle\s+framework|cars?|trucks?|tanks?|helicopters?|boats?|ships?|gravship|srts)\b/i.test(
      titleAndId
    ) ||
    depIdsLower.some((id) => id.includes('vehicleframework'))
  ) {
    addSuggestion('vehicles', 'Vehicles, aircraft, or transport');
  }

  if (
    /\b(storage|shelves?|shelf|crates?|warehouse|deep\s+storage|adaptive\s+storage|stack\s+xxl|ogre\s*stack)\b/i.test(
      `${titleAndId} ${descLower}`
    )
  ) {
    addSuggestion('storage', 'Storage containers or stack size');
  }

  if (
    /\b(qol|quality\s+of\s+life|allow\s+tool|smart\s+speed|smarter|pick\s+up\s+and\s+haul|common\s+sense|replace\s+stuff|blueprint|planning|camera\+?)\b/i.test(
      titleAndId
    ) ||
    /\bquality[\s-]of[\s-]life\b/i.test(descLower)
  ) {
    addSuggestion('qol', 'Quality-of-life improvement');
  }

  if (
    /\b(audio|soundtrack|music|sounds?|sfx|voice|ambient)\b/i.test(titleAndId) ||
    /\badds?\s+(?:new\s+)?(?:music|sound\s+effects?)\b/i.test(descLower)
  ) {
    addSuggestion('audio', 'Music or audio overhaul');
  }

  if (
    /\b(textures?|retexture|hd\s+pack|graphics\+?|sprites?|visuals?|hair|beard|faces?)\b/i.test(
      titleAndId
    ) ||
    /\bretexture\b/i.test(descLower)
  ) {
    addSuggestion('textures', 'Retexture or visual asset replacement');
  }

  if (
    (fp.hasLanguages && !fp.hasAssemblies && !fp.hasDefs) ||
    /\b(translation|localized|language\s+pack)\b/i.test(titleAndId)
  ) {
    addSuggestion(
      'translation',
      fp.hasLanguages && !fp.hasAssemblies && !fp.hasDefs
        ? 'Contains Languages/ translations without assemblies or Defs'
        : 'Translation or localization pack'
    );
  }

  if (
    (fp.hasPatches && !fp.hasAssemblies && !fp.hasDefs) ||
    /\b(compat(?:ibility)?\s+patch|ce\s+patch|patch\s+for)\b/i.test(titleAndId)
  ) {
    addSuggestion(
      'patch',
      fp.hasPatches && !fp.hasAssemblies && !fp.hasDefs
        ? 'Contains XML Patches/ without assemblies or Defs'
        : 'Compatibility patch'
    );
  }

  return {
    packageIdLower: mod.packageIdLower,
    existingTags: [...existingTags],
    suggestedTags,
    reasons,
  };
}

export function planAutoCategorization(
  mods: ModRecord[],
  modMeta: Record<string, ModUserMeta>
): AutoCategorizePlanItem[] {
  const items: AutoCategorizePlanItem[] = [];
  for (const mod of mods) {
    const existing = modMeta[mod.packageIdLower]?.tags ?? [];
    const suggestion = suggestModTags(mod, existing);
    if (suggestion.suggestedTags.length > 0) {
      items.push({ ...suggestion, mod });
    }
  }
  return items;
}

export function buildAutoCategorizePatches(
  selections: Array<{ packageIdLower: string; acceptedTags: string[] }>,
  modMeta: Record<string, ModUserMeta>
): Record<string, ModUserMeta> {
  const patches: Record<string, ModUserMeta> = {};

  for (const sel of selections) {
    const idLower = sel.packageIdLower.toLowerCase();
    const prev = modMeta[idLower];
    const existingTags = prev?.tags ?? [];
    const seenLower = new Set(
      existingTags.map((t) => t.trim().toLowerCase()).filter(Boolean)
    );

    const additions: string[] = [];
    for (const rawTag of sel.acceptedTags) {
      const clean = rawTag.trim().replace(/^#+/, '');
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (seenLower.has(lower)) continue;
      seenLower.add(lower);
      additions.push(clean);
    }

    if (additions.length === 0) continue;

    patches[idLower] = {
      ...(prev ?? { tags: [] }),
      tags: [...existingTags, ...additions],
    };
  }

  return patches;
}
