import { STEAM_APP_ID, STEAM_ACTIONS, type SteamUgcAction, type SteamUgcItemResult } from '#shared';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PROJECT_ROOT } from '../config.js';

const execFileAsync = promisify(execFile);

type SteamHelperAction = 'status' | SteamUgcAction;

const helperOutput = z.object({
  ok: z.boolean(),
  action: z.enum(['status', ...STEAM_ACTIONS]).optional(),
  subscribedCount: z.number().optional(),
  error: z.string().nullish(),
  results: z.array(z.object({
    workshopId: z.string().regex(/^\d+$/),
    ok: z.boolean(),
    failed: z.boolean(),
    timedOut: z.boolean(),
  }) satisfies z.ZodType<SteamUgcItemResult>).optional(),
});

export type SteamUgcActionResult = z.infer<typeof helperOutput>;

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
        return helperOutput.parse(JSON.parse(jsonStr));
      } catch {
        return { ok: false, error: 'Malformed JSON from Steamworks helper' };
      }
    }
  }
  return { ok: false, error: 'Steamworks helper produced no structured output' };
}

export async function runSteamUgcAction(params: {
  rimWorldPath: string;
  action: SteamHelperAction;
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

  const args = [scriptPath, '--app-id', STEAM_APP_ID, '--dll', dllPath, '--action', params.action];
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
      const response = parseSteamworksHelperOutput(stdout);
      if ((response.ok || response.results?.length) && response.action !== params.action) {
        return { ok: false, error: 'Unexpected action in Steamworks response' };
      }
      return response;
    } catch (err) {
      lastErr = err as Error;
      // A timeout may happen after Steam accepted the request. Never replay it.
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') break;
    }
  }

  return {
    ok: false,
    error: `Failed to execute Python Steamworks helper: ${lastErr?.message || 'python not found'}`,
  };
}
