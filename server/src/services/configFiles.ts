import { localPath, safeXml } from '../security/filesystem.js';
import fs from 'node:fs';
import path from 'node:path';
import { XMLValidator } from 'fast-xml-parser';

export function isModSettingsName(name: string) {
  return /^Mod_[^<>:"/\\|?*\x00-\x1f]+\.xml$/i.test(name);
}

export function validateModSettings(files: Record<string, string>) {
  const names = new Set<string>();
  for (const [name, content] of Object.entries(files)) {
    if (!isModSettingsName(name) || names.has(name.toLowerCase())) {
      throw new Error('Invalid or duplicate mod settings filename.');
    }
    names.add(name.toLowerCase());
    if (/<!DOCTYPE/i.test(content) || XMLValidator.validate(safeXml(content)) !== true) {
      throw new Error('Invalid XML in ' + name);
    }
  }
}

function configDir(configPath: string) {
  const dir = path.dirname(localPath(configPath));
  if (!path.isAbsolute(configPath) || path.basename(configPath).toLowerCase() !== 'modsconfig.xml'
    || path.resolve(dir) === path.parse(dir).root || !fs.lstatSync(dir).isDirectory()) {
    throw new Error('Choose a ModsConfig.xml file inside an existing configuration folder.');
  }
  const stat = fs.lstatSync(configPath, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw new Error('ModsConfig.xml must be a regular file.');
  return dir;
}

export function listModSettings(configPath: string) {
  return fs.readdirSync(configDir(configPath), { withFileTypes: true })
    .filter(entry => entry.isFile() && isModSettingsName(entry.name))
    .map(entry => entry.name).sort();
}

export function readModSettings(configPath: string, selected?: ReadonlySet<string>) {
  const dir = configDir(configPath);
  const files: Record<string, string> = {};
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!isModSettingsName(entry.name) || (selected && !selected.has(entry.name))) continue;
    if (!entry.isFile()) throw new Error('Mod settings must be regular files.');
    const bytes = fs.readFileSync(path.join(dir, entry.name));
    files[entry.name] = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  }
  return files;
}

// Keep the originals on the same volume until all other profile writes succeed.
export function withModSettings(configPath: string, files: Record<string, string>, commit: () => void) {
  validateModSettings(files);
  const current = readModSettings(configPath);
  const dir = configDir(configPath);
  const stage = fs.mkdtempSync(path.join(dir, '.rimwebsort-'));
  const moves: [string, string][] = [];
  function move(from: string, to: string) {
    fs.renameSync(from, to);
    moves.push([from, to]);
  }
  let keep = false;
  try {
    for (const [name, content] of Object.entries(files)) {
      if (current[name] !== content) fs.writeFileSync(path.join(stage, name), content, { flag: 'wx' });
    }
    for (const name of Object.keys(current)) {
      if (current[name] !== files[name]) move(path.join(dir, name), path.join(stage, 'old-' + name));
    }
    for (const name of Object.keys(files)) {
      if (current[name] !== files[name]) move(path.join(stage, name), path.join(dir, name));
    }
    commit();
  } catch (error) {
    for (const [from, to] of moves.reverse()) {
      try { fs.renameSync(to, from); } catch { keep = true; }
    }
    if (keep) throw new Error('Rollback incomplete. Recovery files are in Config/' + path.basename(stage));
    throw error;
  } finally {
    if (!keep) {
      try { fs.rmSync(stage, { recursive: true, force: true }); }
      catch { console.warn('A settings staging directory could not be cleaned up.'); }
    }
  }
}
