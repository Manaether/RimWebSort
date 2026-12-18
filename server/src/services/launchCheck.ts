import { createHash } from 'node:crypto';
import { classifyCopyIssues, type AppSettings, type FrozenCopyCheck, type LaunchCheck } from '#shared';
import { readModsConfig } from '../parsers/modsConfigParser.js';
import { checkFrozenCopies } from './frozenMods.js';

// Bind each decision to its own ordered IDs and live candidates. Directory
// enumeration order and changes affecting only the other choice are irrelevant.
function orderToken(settings: AppSettings, ids: string[], checks: Map<string, FrozenCopyCheck>) {
  const order = ids.map(raw => {
    const id = raw.toLowerCase();
    const check = checks.get(id);
    return [id, check?.available, check?.managed, check?.candidates.map(copy => JSON.stringify(copy)).sort()];
  });
  const { configPath, rimWorldPath, launchMode, launchArgs } = settings;
  return createHash('sha256').update(JSON.stringify([configPath, rimWorldPath, launchMode, launchArgs, order])).digest('hex');
}

export function inspectLaunch(settings: AppSettings, draft: string[]): LaunchCheck {
  const savedIds = readModsConfig(settings.configPath).activeMods;
  const ids = [...new Set([...draft, ...savedIds].map(id => id.toLowerCase()))];
  const checks = checkFrozenCopies(settings, ids);
  const byId = new Map(checks.map(check => [check.packageId.toLowerCase(), check]));
  return {
    savedIds,
    draftToken: orderToken(settings, draft, byId),
    savedToken: orderToken(settings, savedIds, byId),
    issues: classifyCopyIssues(checks, draft, savedIds),
  };
}
