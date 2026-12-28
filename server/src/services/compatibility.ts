import { z } from 'zod';
import { MULTIPLAYER_PACKAGE_ID, type CompatAssessment, type CompatBaseline, type CompatBuild,
  type ModRecord, type MpCompatFixEntry } from '#shared';
import { createBuildReader } from './compatBuildReader.js';

const version = z.string().trim().min(1).max(64).regex(/^[\w][\w .+()-]*$/);
const files = z.array(z.object({
  path: z.string().min(1).max(220).regex(/^[\w .()+/-]+$/)
    .refine(p => p.split('/').every(part => !!part && part !== '.' && part !== '..')),
  sha256: z.string().regex(/^[\da-f]{64}$/i).transform(s => s.toLowerCase()),
  assemblyMvid: z.string().guid().optional(),
})).min(1).max(12);
const build = z.object({
  packageId: z.string().trim().max(128).regex(/^[\w-]+(?:\.[\w-]+)+$/),
  version: version.optional(), files,
});
const baseline = z.object({
  patchVersion: version, patchFiles: files.optional(), rimworld: version,
  colonyTogether: build.optional(), multiplayerApi: z.number().int().positive().max(999).optional(),
  targets: z.array(build).min(1).max(12),
  offline: z.enum(['passed', 'pending', 'failed']),
  live: z.enum(['confirmed', 'pending', 'failed']),
  note: z.string().max(360).optional(),
}).refine(record => record.colonyTogether
  ? record.colonyTogether.packageId.toLowerCase() === MULTIPLAYER_PACKAGE_ID && !!record.multiplayerApi
  : !record.multiplayerApi && record.patchFiles?.every(f => f.path.toLowerCase().endsWith('.xml')) === true);

// Never cache an assessment. A repository tree can stay unchanged through many Workshop updates.
export function readBaselines(value: unknown, modVersion?: string): CompatBaseline[] {
  const result = z.object({
    testedAgainst: baseline,
    compatibilityHistory: z.array(baseline).max(24).optional(),
  }).safeParse(value);
  if (!result.success || !modVersion || result.data.testedAgainst.patchVersion !== modVersion) return [];
  return [result.data.testedAgainst, ...(result.data.compatibilityHistory ?? [])];
}

export function evidenceFor(records: CompatBaseline[] | undefined): CompatAssessment {
  const [head, ...history] = records ?? [];
  return { status: 'unknown', reasons: [], baseline: head, history, current: [] };
}

type Reader = ReturnType<typeof createBuildReader>;

async function compare(record: CompatBaseline, lookup: (id: string) => ModRecord | undefined,
  read: Reader, gameVersion: string | undefined, patch?: ModRecord) {
  const current: CompatAssessment['current'] = [];
  const reasons: string[] = [];
  let unknown = false, multiplayerChanged = false, targetChanged = false;
  const missing = (reason: string) => { reasons.push(reason); unknown = true; };

  if ((patch?.duplicatePaths?.length ?? 0) > 1) missing('Multiple copies of the patch were found.');
  if (patch && record.patchFiles) {
    const inspected = await read(patch, { packageId: patch.packageId, files: record.patchFiles });
    if (inspected.state !== 'match') missing('Installed patch files do not match the recorded build or could not be read.');
  }
  if (!gameVersion || (gameVersion.split('.').length === 2 && record.rimworld.split('.').length > 2)) {
    missing('Full RimWorld version unavailable.');
  } else if (gameVersion !== record.rimworld && !gameVersion.startsWith(record.rimworld + '.')) {
    targetChanged = true;
    reasons.push('RimWorld differs from the tested version.');
  }
  async function check(expected: CompatBuild, multiplayer: boolean) {
    const mod = lookup(expected.packageId);
    const name = multiplayer ? 'ColonyTogether' : expected.packageId;
    if (!mod) {
      current.push({ packageId: expected.packageId, installed: false });
      missing(name + ' is missing.');
      return;
    }
    if ((mod.duplicatePaths?.length ?? 0) > 1) {
      current.push({ packageId: expected.packageId, installed: true });
      missing(name + ' has multiple installed copies. The loaded build is uncertain.');
      return;
    }
    const result = await read(mod, expected);
    current.push({ packageId: expected.packageId, installed: true, version: result.version, hashes: result.hashes });
    if (result.state === 'unknown') missing(name + ' could not be verified.');
    if (result.state === 'changed') {
      if (multiplayer) multiplayerChanged = true;
      else targetChanged = true;
      reasons.push(name + (result.version && expected.version && result.version !== expected.version
        ? ' version differs from the tested build.' : ' files differ from the tested build.'));
    }
  }
  if (record.colonyTogether) await check(record.colonyTogether, true);
  for (const target of record.targets) await check(target, false);
  const matches = !unknown && !multiplayerChanged && !targetChanged;
  let status: CompatAssessment['status'] = 'unknown';
  if (multiplayerChanged) status = 'multiplayer_changed';
  else if (targetChanged) status = 'untested_update';
  else if (matches) {
    if (record.live === 'failed' || record.offline === 'failed') {
      status = 'incompatible';
      reasons.push('A recorded test failed for this exact combination.');
    } else if (record.offline === 'passed' || record.live === 'confirmed') {
      status = 'verified';
    } else reasons.push('Build recorded. Testing is pending.');
  }
  return { current, status, reasons, matches };
}

export async function assessCompatibility(fixes: MpCompatFixEntry[], catalog: Record<string, ModRecord>,
  gameVersion?: string, read: Reader = createBuildReader()) {
  const lookup = (id: string) => Object.hasOwn(catalog, id.toLowerCase()) ? catalog[id.toLowerCase()] : undefined;
  for (const fix of fixes) {
    const result = fix.compatibility ??= evidenceFor([]);
    const patch = lookup(fix.packageIdLower);
    const present = !!patch || fix.installStatus !== 'not_installed';
    const installed = patch && await read(patch, { packageId: fix.packageId, files: [] });
    result.installedVersion = installed?.version;
    result.checkedVersion = present ? installed?.version : version.safeParse(fix.modVersion).data;
    result.gameVersion = version.safeParse(gameVersion).data;
    const records = result.baseline ? [result.baseline, ...result.history] : [];
    const candidates = records.filter(record => record.patchVersion === result.checkedVersion);
    if (!candidates.length) {
      result.baseline = undefined;
      result.history = records;
      result.reasons = [present && !installed?.version ? 'Installed patch version unavailable.'
        : 'No test record for this patch version.'];
      continue;
    }
    // A previous target/framework pair is valid only for the same patch release.
    for (const candidate of candidates) {
      const match = await compare(candidate, lookup, read, result.gameVersion, patch);
      if (candidate === candidates[0] || match.matches) {
        result.baseline = candidate;
        result.history = records.filter(r => r !== candidate);
        result.status = match.status;
        result.current = match.current;
        result.reasons = match.reasons;
      }
      if (match.matches) break;
    }
  }
}
