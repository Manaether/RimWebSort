import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PROJECT_ROOT } from '../config.js';

const execFileAsync = promisify(execFile);

export interface SteamUgcItemResult {
  workshopId: string;
  ok: boolean;
  failed: boolean;
  timedOut: boolean;
}

export interface SteamUgcActionResult {
  ok: boolean;
  action?: 'status' | 'subscribe' | 'unsubscribe';
  subscribedCount?: number;
  results?: SteamUgcItemResult[];
  error?: string | null;
}

export function resolveSteamApiDll(rimWorldPath: string): string | null {
  if (!rimWorldPath) return null;
  const candidates = [
    path.join(rimWorldPath, 'steam_api64.dll'),
    path.join(rimWorldPath, 'RimWorldWin64_Data', 'Plugins', 'x86_64', 'steam_api64.dll'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function parseSteamworksHelperOutput(stdout: string): SteamUgcActionResult {
  const lines = stdout.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (line.startsWith('RIMWEBSORT_JSON:')) {
      const jsonStr = line.slice('RIMWEBSORT_JSON:'.length);
      try {
        return JSON.parse(jsonStr) as SteamUgcActionResult;
      } catch {
        return { ok: false, error: 'Malformed JSON from Steamworks helper' };
      }
    }
  }
  return { ok: false, error: 'Steamworks helper produced no structured output' };
}

export async function runSteamUgcAction(params: {
  rimWorldPath: string;
  action: 'status' | 'subscribe' | 'unsubscribe';
  workshopIds: string[];
}): Promise<SteamUgcActionResult> {
  const dllPath = resolveSteamApiDll(params.rimWorldPath);
  if (!dllPath) {
    return {
      ok: false,
      error: `steam_api64.dll not found inside "${params.rimWorldPath}"`,
    };
  }

  const scriptPath = path.join(PROJECT_ROOT, 'server', 'scripts', 'steamworks_ugc.py');
  if (!fs.existsSync(scriptPath)) {
    return { ok: false, error: 'Steamworks helper script missing' };
  }

  const args = [scriptPath, '--dll', dllPath, '--action', params.action];
  if (params.workshopIds.length > 0) {
    args.push('--ids', params.workshopIds.join(','));
  }

  const pythonCommands = ['python', 'py'];
  let lastErr: Error | null = null;
  for (const cmd of pythonCommands) {
    const cmdArgs = cmd === 'py' ? ['-3', ...args] : args;
    try {
      const { stdout } = await execFileAsync(cmd, cmdArgs, {
        timeout: 20000,
        windowsHide: true,
      });
      return parseSteamworksHelperOutput(stdout);
    } catch (err) {
      lastErr = err as Error;
    }
  }

  return {
    ok: false,
    error: `Failed to execute Python Steamworks helper: ${lastErr?.message || 'python not found'}`,
  };
}
