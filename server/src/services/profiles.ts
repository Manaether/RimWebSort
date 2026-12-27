import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { SORT_OPTIONS, type ProfileContents, type ProfilePreview, type ProfileSummary } from '#shared';
import { type DataStore, readJsonSafe, writeJsonAtomic } from '../config.js';
import { readModsConfig, saveModsConfigWithBackup } from '../parsers/modsConfigParser.js';
import { readModSettings, validateModSettings, withModSettings } from './configFiles.js';
import { modGroupSchema, modMetaSchema, userRulesSchema } from './editorSchemas.js';

export const profileName = z.string().trim().min(1).max(100);
export const draftSchema = z.object({
  activeIds: z.array(z.string().trim().min(1)),
  groups: z.array(modGroupSchema),
});
export type Draft = z.infer<typeof draftSchema>;
export const contentsSchema = z.object({
  config: z.object({
    version: z.string(),
    activeMods: draftSchema.shape.activeIds,
    knownExpansions: z.array(z.string()),
  }),
  rules: userRulesSchema,
  metadata: modMetaSchema,
  groups: draftSchema.shape.groups,
  tieBreaker: z.enum(SORT_OPTIONS),
  modSettings: z.record(z.string(), z.string()),
});

const idSchema = z.string().regex(/^profile-[0-9a-f-]{36}$/);
export const activeProfileSchema = z.union([idSchema, z.literal('default')]);
const profileSchema = contentsSchema.extend({
  format: z.literal('rimwebsort-profile-v1'),
  name: profileName,
  id: idSchema,
  updatedAt: z.string().datetime(),
});
type Profile = z.infer<typeof profileSchema>;

const folder = (store: DataStore) => path.join(store.dataDir, 'profiles');
const activeFile = (store: DataStore) => path.join(folder(store), 'active.json');
const profileFile = (store: DataStore, id: string) => path.join(folder(store), idSchema.parse(id) + '.json');

export function getActiveProfileId(store: DataStore): string {
  const id = readJsonSafe(activeFile(store), 'default');
  return idSchema.safeParse(id).success && fs.existsSync(profileFile(store, id)) ? id : 'default';
}

export function readProfile(store: DataStore, id: string): Profile {
  const profile = profileSchema.parse(JSON.parse(fs.readFileSync(profileFile(store, id), 'utf8')));
  if (profile.id !== id) throw new Error('Profile identity mismatch.');
  return profile;
}

function summary(profile: Profile, current: string): ProfileSummary {
  return {
    id: profile.id, name: profile.name, updatedAt: profile.updatedAt, current: profile.id === current,
    modCount: profile.config.activeMods.length, settingsCount: Object.keys(profile.modSettings).length,
    recovery: false,
  };
}

export function listProfiles(store: DataStore) {
  const current = getActiveProfileId(store);
  if (!fs.existsSync(folder(store))) return [];
  return fs.readdirSync(folder(store)).filter(name => /^profile-[0-9a-f-]{36}\.json$/.test(name))
    .map(name => summary(readProfile(store, name.slice(0, -5)), current))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function saveProfile(store: DataStore, name: string, contents: ProfileContents, id?: string) {
  if (id) readProfile(store, id);
  validateModSettings(contents.modSettings);
  const profile = profileSchema.parse({
    ...contents, name, format: 'rimwebsort-profile-v1', id: id ?? 'profile-' + randomUUID(),
    updatedAt: new Date().toISOString(),
  });
  writeJsonAtomic(profileFile(store, profile.id), profile);
  return summary(profile, getActiveProfileId(store));
}

export function capture(store: DataStore, draft: Draft, version: string): ProfileContents {
  const settings = store.getSettings();
  const config = readModsConfig(settings.configPath);
  const modSettings = readModSettings(settings.configPath);
  validateModSettings(modSettings);
  return contentsSchema.parse({
    config: { ...config, version: version || config.version, activeMods: draft.activeIds },
    groups: draft.groups, metadata: store.getModMeta(), rules: store.getUserRules(),
    modSettings, tieBreaker: settings.tieBreaker,
  });
}

export function preview(store: DataStore, before: ProfileContents, after: ProfileContents): ProfilePreview {
  validateModSettings(after.modSettings);
  const { configPath } = store.getSettings();
  const token = createHash('sha256').update(JSON.stringify([
    before, after, configPath, readModsConfig(configPath), getActiveProfileId(store),
  ])).digest('hex');
  return {
    token, activeMods: after.config.activeMods, gameVersion: after.config.version,
    rulesCount: Object.keys(after.rules.rules).length, metadataCount: Object.keys(after.metadata).length,
    groupCount: after.groups.length, tieBreaker: after.tieBreaker,
    writeFiles: Object.keys(after.modSettings).filter(name => before.modSettings[name] !== after.modSettings[name]),
    removeFiles: Object.keys(before.modSettings).filter(name => !(name in after.modSettings)),
  };
}

export function applyContents(store: DataStore, after: ProfileContents, profileId: string) {
  const settings = store.getSettings();
  const groups = store.getModGroups();
  const current = getActiveProfileId(store);
  const rules = store.getUserRules();
  const meta = store.getModMeta();
  const saved = readModsConfig(settings.configPath);
  withModSettings(settings.configPath, after.modSettings, () => {
    const rollback: Array<() => void> = [];
    try {
      store.saveUserRules(after.rules);
      rollback.push(() => store.saveUserRules(rules));
      store.saveModMeta(after.metadata);
      rollback.push(() => store.saveModMeta(meta));
      store.saveModGroups({ ...groups, [profileId]: after.groups });
      rollback.push(() => store.saveModGroups(groups));
      store.saveSettings({ ...settings, tieBreaker: after.tieBreaker });
      rollback.push(() => store.saveSettings(settings));
      writeJsonAtomic(activeFile(store), profileId);
      rollback.push(() => writeJsonAtomic(activeFile(store), current));
      saveModsConfigWithBackup({
        configPath: settings.configPath, backupsDir: path.join(store.dataDir, 'backups'),
        data: { ...saved, activeMods: after.config.activeMods, version: saved.version || after.config.version },
      });
    } catch (error) {
      let incomplete = false;
      for (const undo of rollback.reverse()) {
        try { undo(); } catch { incomplete = true; }
      }
      if (incomplete) throw new Error('Could not roll back all changes. Use the recovery snapshot.');
      throw error;
    }
  });
}
