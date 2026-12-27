import path from 'node:path';
import { spawn } from 'node:child_process';
import { localPort } from '../security/http.js';

export function browserCommand(url: string, copy: boolean, platform = process.platform) {
  const match = /^http:\/\/127\.0\.0\.1:(\d{4,5})\/#launch=[a-f0-9]{64}$/.exec(url);
  if (!match) throw new Error('Invalid local launch URL.');
  localPort(match[1]);
  if (platform !== 'win32') {
    if (copy) throw new Error('Clipboard command is only available on Windows.');
    return { file: platform === 'darwin' ? '/usr/bin/open' : '/usr/bin/xdg-open', args: [url] };
  }
  // Send the private URL through standard input. No URL or user input in PowerShell source.
  const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  if (copy) return { file: path.join(system, 'clip.exe'), args: [], input: url };
  return {
    file: path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    args: ['-NoProfile', '-NonInteractive', '-Command',
      'Start-Process -FilePath ([Console]::In.ReadLine()) -ErrorAction Stop'],
    input: url,
  };
}

export async function launchBrowser(url: string, copy = false) {
  const { file, args, input } = browserCommand(url, copy);
  return new Promise<void>((resolve, reject) => {
    const child = spawn(file, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', reject);
    child.stdin.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(new Error('Desktop command failed.')));
    child.stdin.end(input);
  });
}
