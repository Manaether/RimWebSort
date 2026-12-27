import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';

export function safeName(name: string) {
  return !!name && !/[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(name)
    && !/^(?:con|nul|prn|aux|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?:\.|$)/i.test(name);
}

export function inside(root: string, value: string) {
  const relative = path.relative(root, value);
  return !!root && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

// Validate existing ancestors as well as the leaf, including missing output files.
export function localPath(value: string) {
  if (!path.isAbsolute(value) || /^[\\/]{2}/.test(value)
      || (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(value))) throw new Error('Choose an absolute local path.');
  const root = path.parse(value).root;
  const parts = value.slice(root.length).split(/[\\/]/).filter(Boolean);
  if (!parts.length || parts.some(p => !safeName(p))) throw new Error('Invalid local path.');
  let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    if (fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error('Links and junctions are not allowed here.');
  }
  if (process.env.SystemRoot && inside(process.env.SystemRoot, current)) throw new Error('Protected system folder.');
  return current;
}

export function writeRoot(value: string) {
  const root = localPath(value);
  for (const protectedPath of [os.homedir(), process.cwd(), process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
    if (protectedPath && inside(root, protectedPath)) throw new Error('Choose a dedicated output folder.');
  }
  return root;
}

export function confinedFile(root: string, file: string, limit = Infinity) {
  if (!inside(root, file) || !fs.lstatSync(localPath(file)).isFile() || fs.statSync(file).size > limit)
    throw new Error('Expected a regular file inside the selected folder and within the size limit.');
  return file;
}

export function safeXml(xml: string) {
  if (xml.length > 4 * 1024 * 1024 || /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml))
    throw new Error('Unsupported or oversized XML document.');
  return xml;
}

export function imageFile(root: string, file: string) {
  confinedFile(root, file, 12 * 1024 * 1024);
  const bytes = Buffer.alloc(12);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, bytes); } finally { fs.closeSync(fd); }
  const ext = path.extname(file).toLowerCase();
  if (ext === '.png' && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (['.jpg', '.jpeg'].includes(ext) && bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (ext === '.webp' && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  throw new Error('Unsupported preview format.');
}

export const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

// A cheap identity for a directory at review time. Never follow links during copy.
export function directoryVersion(root: string) {
  localPath(root);
  if (!fs.existsSync(root)) return 'absent';
  const hash = createHash('sha256');
  const visit = (dir: string) => {
    for (const name of fs.readdirSync(dir).sort()) {
      if (!safeName(name)) throw new Error('Unsafe filename.');
      const item = path.join(dir, name);
      const stat = fs.lstatSync(item);
      if (!stat.isFile() && !stat.isDirectory()) throw new Error('Refusing to copy linked or special files.');
      hash.update(JSON.stringify([path.relative(root, item), stat.ino, stat.mtimeMs, stat.size]));
      if (stat.isDirectory()) visit(item);
    }
  };
  visit(root);
  return hash.digest('hex');
}
