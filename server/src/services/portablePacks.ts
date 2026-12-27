import { z } from 'zod';
import { CORE_ID, MAX_PACK_BYTES, MOD_SOURCES, PORTABLE_PACK_FORMAT, type PortableModPack } from '#shared';
import type { DataStore } from '../config.js';
import { isModSettingsName, validateModSettings } from './configFiles.js';
import { userRulesSchema } from './editorSchemas.js';
import { checkPortable } from './portable.js';
import { capture, draftSchema, profileName, saveProfile } from './profiles.js';

const packageId = z.string().trim().min(1).max(255).toLowerCase()
  .refine(id => !/[<>:"/\\|\x00-\x1f]/.test(id) && !(id in Object.prototype));
const settingsFiles = z.array(z.string().refine(isModSettingsName)).default([]);
const header = z.object({ name: profileName, description: z.string().max(10000) }).strict();
export const packRequest = header.extend({ modIds: z.array(packageId).nonempty(), settingsFiles });
const dependency = z.object({
  packageId, name: z.string().optional(), workshopId: z.string().regex(/^\d+$/).optional(),
}).strict();
const member = dependency.extend({
  name: z.string(), source: z.enum(MOD_SOURCES).optional(),
  supportedVersions: z.array(z.string()), dependencies: z.array(dependency),
});
const rule = userRulesSchema.shape.rules.def.valueType.omit({ comment: true }).extend({
  loadAfter: z.array(packageId).optional(), loadBefore: z.array(packageId).optional(),
  incompatibleWith: z.array(packageId).optional(),
}).strict();
const manifest = header.extend({
  format: z.literal(PORTABLE_PACK_FORMAT), gameVersion: z.string(),
  mods: z.array(member).nonempty(), rules: z.record(packageId, rule),
  modSettings: z.record(z.string().refine(isModSettingsName), z.string()),
});

// The preview and profile creation endpoints both validate the full input independently.
export function parsePack(value: unknown): PortableModPack {
  const pack = checkPortable(manifest.parse(value));
  if (Buffer.byteLength(JSON.stringify(pack)) > MAX_PACK_BYTES) {
    throw new Error('Mod pack exceeds 8 MiB. Select fewer settings files.');
  }
  const members = new Set(pack.mods.map(mod => mod.packageId));
  if (members.size !== pack.mods.length) throw new Error('Duplicate package IDs in this mod pack.');
  if (Object.keys(pack.rules).some(id => !members.has(id))) {
    throw new Error('The pack contains rules for mods outside its member list.');
  }
  validateModSettings(pack.modSettings);
  return pack;
}

const importRequest = z.object({
  pack: z.unknown(), groups: draftSchema.shape.groups, settingsFiles,
}).strict();

export function savePackProfile(store: DataStore, body: unknown) {
  const input = importRequest.parse(body);
  const pack = parsePack(input.pack);
  const activeIds = pack.mods.map(mod => mod.packageId);
  if (!activeIds.includes(CORE_ID)) throw new Error('A playthrough profile requires RimWorld Core.');
  const local = capture(store, { activeIds, groups: input.groups }, pack.gameVersion);
  // Start with the recipient's settings. Omitted XML must never become a removal on switch.
  const names = new Map(Object.keys(local.modSettings).map(name => [name.toLowerCase(), name]));
  for (const name of input.settingsFiles) {
    if (!Object.hasOwn(pack.modSettings, name)) throw new Error('Selected settings are missing from the pack.');
    local.modSettings[names.get(name.toLowerCase()) ?? name] = pack.modSettings[name];
  }
  for (const [id, imported] of Object.entries(pack.rules)) {
    const comment = local.rules.rules[id]?.comment;
    local.rules.rules[id] = comment ? { ...imported, comment } : imported;
  }
  return saveProfile(store, pack.name, local);
}
