import path from 'node:path';
import fs from 'node:fs';
import { confinedFile } from './filesystem.js';

export function launchArguments(input: string) {
  if (input.length > 4096 || /[\x00-\x1f]/.test(input) || (input.match(/"/g)?.length ?? 0) % 2)
    throw new Error('Invalid launch arguments.');
  const tokens = input.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  return tokens.map(token => token.replaceAll('"', ''));
}

// Search PATH explicitly so Windows cannot select a helper in the working directory.
export function findTool(command: string) {
  const filename = command + (process.platform === 'win32' ? '.exe' : '');
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!path.isAbsolute(dir) || path.resolve(dir) === process.cwd()) continue;
    const file = path.join(dir, filename);
    if (!fs.existsSync(file)) continue;
    try {
      const resolved = fs.realpathSync(file);
      if (fs.statSync(resolved).isFile()) return resolved;
    } catch { /* Continue with other configured directories. */ }
  }
  return null;
}

export function gameExecutable(root: string) {
  return confinedFile(root, path.join(root, 'RimWorldWin64.exe'));
}
