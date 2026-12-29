// Both Windows launch paths use this check. A Git pull leaves ignored dist files
// in place, and the updater also builds archives without a .git directory.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const stamp = path.join(root, 'dist', 'build-inputs.sha256');
const outputs = ['client/index.html', 'server/src/index.js', 'server/src/security/http.js', 'shared/index.js'];
const complete = () => outputs.every(file => fs.existsSync(path.join(root, 'dist', file)));

function fingerprint() {
  const files = ['package.json', 'package-lock.json', 'vite.config.ts', 'client/index.html',
    'client/tsconfig.json', 'server/tsconfig.json', 'server/scripts/production-build.mjs'];
  for (const dir of ['client/src', 'server/src', 'shared', 'client/public']) {
    const folder = path.join(root, dir);
    if (!fs.existsSync(folder)) continue;
    for (const entry of fs.readdirSync(folder, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const file = path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/');
      if (!file.includes('/__tests__/')) files.push(file);
    }
  }
  const hash = createHash('sha256');
  for (const file of files.sort()) {
    const raw = fs.readFileSync(path.join(root, file));
    // Git archives and Windows checkouts can have different line endings.
    const bytes = /\.(?:[cm]?[jt]sx?|json|html|css|svg)$/.test(file)
      ? Buffer.from(raw.toString('utf8').replaceAll('\r\n', '\n')) : raw;
    hash.update(JSON.stringify([file, bytes.length])).update(bytes);
  }
  return hash.digest('hex');
}

if (!fs.existsSync(path.join(root, 'server/src/index.ts'))) {
  // Portable releases have no sources or build tools.
  if (!complete()) throw new Error('Incomplete portable build. Extract the full RimWebSort release again.');
} else if (process.argv.includes('--record')) {
  if (!complete()) throw new Error('Missing production files after build.');
  fs.writeFileSync(stamp, fingerprint());
} else if (!complete() || !fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== fingerprint()) {
  console.log('Missing or outdated RimWebSort build. Rebuilding before launch...');
  if (process.platform === 'win32') {
    execFileSync('cmd.exe', ['/d', '/c', 'npm.cmd run build'], { cwd: root, windowsHide: true, stdio: 'inherit' });
  } else {
    execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
  }
}
