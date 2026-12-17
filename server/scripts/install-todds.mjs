import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

if (process.platform !== 'win32') throw new Error('This installer is for Windows only.');
const folder = path.resolve(import.meta.dirname, '../../tools/todds');
const archive = path.join(folder, '0.4.1.zip');
const url = 'https://github.com/todds-encoder/todds/releases/download/0.4.1/todds_Windows_0.4.1.zip';
const expected = '5ecec319eb49fc87b1a83a62bd0dbbfe8660967e68f0026393d42d3c54d870b8';
const checksum = bytes => createHash('sha256').update(bytes).digest('hex');
await fs.mkdir(folder, { recursive: true });
const cached = await fs.readFile(archive).catch(() => null);
if (!cached || checksum(cached) !== expected) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Download failed: ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (checksum(bytes) !== expected) throw new Error('Unexpected todds archive checksum.');
  await fs.writeFile(archive, bytes);
}
execFileSync('tar.exe', ['-xf', archive, '-C', folder, 'todds.exe'], { windowsHide: true });
console.log('Installed todds 0.4.1 in tools/todds.');
