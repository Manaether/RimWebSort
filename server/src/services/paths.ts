import path from 'node:path';
import { execFile } from 'node:child_process';

export function isWithinRoot(targetPath: string, rootDir: string): boolean {
  if (!rootDir) return false;
  const resolvedTarget = path.resolve(targetPath).toLowerCase();
  const resolvedRoot = path.resolve(rootDir).toLowerCase();
  return resolvedTarget === resolvedRoot || resolvedTarget.startsWith(resolvedRoot + path.sep);
}

export function openPathWithShell(targetPath: string): void {
  if (process.platform === 'win32') {
    execFile('explorer.exe', [targetPath]);
  } else if (process.platform === 'darwin') {
    execFile('open', [targetPath]);
  } else {
    execFile('xdg-open', [targetPath]);
  }
}
