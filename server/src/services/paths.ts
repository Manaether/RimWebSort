import { inside, localPath } from '../security/filesystem.js';
import path from 'node:path';
import { execFile } from 'node:child_process';

export function isWithinRoot(targetPath: string, rootDir: string): boolean {
  return inside(rootDir, targetPath);
}

export function openPathWithShell(targetPath: string): void {
  const steam = /^steam:\/\/(rungameid\/294100(?:\/\/[^\r\n]*)?|url\/CommunityFilePage\/\d+|openurl\/https:\/\/steamcommunity\.com\/sharedfiles\/filedetails\/\?id=\d+)$/.test(targetPath);
  if (!steam) localPath(targetPath);
  const tool = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe')
    : process.platform === 'darwin' ? '/usr/bin/open' : '/usr/bin/xdg-open';
  execFile(tool, [targetPath], { windowsHide: true }, () => {});
}
