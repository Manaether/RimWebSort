import { CORE_ID } from '#shared';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ColonyTogetherModAssessment,
  ColonyTogetherProblemRow,
  ColonyTogetherReport,
  ColonyTogetherRiskLevel,
  ColonyTogetherSelfChangingSetting,
  ModRecord,
} from '../types.js';

const COLONY_TOGETHER_WORKSHOP_ID = '3825809806';
const MULTIPLAYER_PACKAGE_ID = 'rimworld.multiplayer';

const ERROR_KINDS = new Set([
  'game-call-unsupported',
  'mod-unsaved-unresolved',
  'load-log',
  'display-tick',
  'manager-prerequisite-timeout',
  'integrity-repair-stopped',
  'settings-missing-name',
  'integrity-reference-probe',
]);

const WARNING_KINDS = new Set([
  'mod-watch',
  'integrity-repair-rebuild',
  'baseline-log',
  'consider',
]);

const IGNORED_NAMESPACES = new Set([
  'rimworld',
  'verse',
  'unityengine',
  'system',
  'colonytogether',
]);

interface RawModScanEntry {
  Key?: string;
  Found?: {
    Counts?: Record<string, unknown>;
    Examples?: unknown[];
  };
}

interface RawGenericProblemsFile {
  role?: unknown;
  total?: unknown;
  distinct?: unknown;
  rows?: Array<{
    kind?: unknown;
    message?: unknown;
    mod?: unknown;
    count?: unknown;
    first?: unknown;
    last?: unknown;
    example?: unknown;
  }>;
}

interface ReadJsonResult<T> {
  exists: boolean;
  mtimeMs: number;
  data: T | null;
}

function readDiagnosticJson<T>(filePath: string): ReadJsonResult<T> {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      return { exists: false, mtimeMs: 0, data: null };
    }
  } catch {
    return { exists: false, mtimeMs: 0, data: null };
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { exists: true, mtimeMs: stat.mtimeMs, data: null };
    }
    return { exists: true, mtimeMs: stat.mtimeMs, data: parsed as T };
  } catch {
    return { exists: true, mtimeMs: stat.mtimeMs, data: null };
  }
}

interface ModMatchProfile {
  idLower: string;
  assemblies: string[];
  packageSegments: string[];
  nameTokens: string[];
  compactName: string;
}

function buildModMatchProfiles(
  catalogById: Record<string, ModRecord>,
  excludedIds: Set<string>
): ModMatchProfile[] {
  const profiles: ModMatchProfile[] = [];
  for (const [idLower, mod] of Object.entries(catalogById)) {
    if (idLower === CORE_ID || excludedIds.has(idLower)) continue;
    const assemblies = (mod.contentFootprint?.assemblyNames || [])
      .map((name) => name.replace(/\.dll$/i, '').trim().toLowerCase())
      .filter(Boolean);
    const packageSegments = idLower
      .split('.')
      .map((seg) => seg.trim())
      .filter((seg) => seg.length >= 4);
    const nameTokens = mod.name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((tok) => tok.length >= 4);
    const compactName = mod.name.toLowerCase().replace(/[^a-z0-9]/g, '');

    profiles.push({
      idLower,
      assemblies,
      packageSegments,
      nameTokens,
      compactName,
    });
  }
  return profiles;
}

function matchesNamespaceToken(tokenLower: string, profile: ModMatchProfile): boolean {
  if (!tokenLower || IGNORED_NAMESPACES.has(tokenLower)) return false;

  if (profile.idLower === tokenLower) return true;
  if (tokenLower.length >= 4 && profile.idLower.includes(tokenLower)) return true;
  if (profile.packageSegments.includes(tokenLower)) return true;

  for (const asm of profile.assemblies) {
    const asmRoot = asm.split('.')[0];
    if (asm === tokenLower || asmRoot === tokenLower) return true;
    if (tokenLower.length >= 4 && asm.includes(tokenLower)) return true;
  }

  if (tokenLower.length >= 4) {
    if (profile.nameTokens.includes(tokenLower)) return true;
    if (profile.compactName.length >= 4 && profile.compactName === tokenLower) return true;
  }

  return false;
}

function attributeProblemRow(
  kind: string,
  message: string,
  rawMod: string | null,
  catalogById: Record<string, ModRecord>,
  profiles: ModMatchProfile[],
  excludedIds: Set<string>
): string[] {
  // 1. Exact match on row.mod?.toLowerCase() in catalogById.
  if (rawMod) {
    const rawModLower = rawMod.trim().toLowerCase();
    if (rawModLower && catalogById[rawModLower]) {
      return [rawModLower];
    }
  }

  // 2. Leading packageId: token in row.message (e.g. "pkg.id: ..." or "TRANSPILER pkg.id: ...").
  const leadingMatch =
    /^(?:(?:TRANSPILER|PREFIX|POSTFIX|FINALIZER|PATCH)\s+)?([a-z0-9_.-]+)\s*:/i.exec(
      message.trim()
    );
  if (leadingMatch) {
    const candidateId = leadingMatch[1].toLowerCase();
    if (
      candidateId !== CORE_ID &&
      !excludedIds.has(candidateId) &&
      catalogById[candidateId]
    ) {
      return [candidateId];
    }
  }

  // 3. capture:gs:<Namespace>.<Type> and C# Namespace.Type prefixes in message.
  const matchedIds = new Set<string>();
  const nsCandidates: string[] = [];

  if (kind.startsWith('capture:gs:')) {
    const target = kind.slice('capture:gs:'.length).trim();
    const parts = target.split('.').filter(Boolean);
    if (parts.length > 0) {
      nsCandidates.push(parts[0].toLowerCase());
      if (parts.length >= 2) {
        nsCandidates.push(`${parts[0]}.${parts[1]}`.toLowerCase());
      }
    }
  }

  const dottedRegex = /\b([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+)\b/g;
  let match: RegExpExecArray | null;
  while ((match = dottedRegex.exec(message)) !== null) {
    const full = match[1].toLowerCase();
    if (full !== CORE_ID && !excludedIds.has(full) && catalogById[full]) {
      matchedIds.add(full);
      continue;
    }
    const parts = full.split('.');
    if (parts[0]) nsCandidates.push(parts[0]);
    if (parts.length >= 2 && parts[1] && parts[1].length >= 4) {
      nsCandidates.push(parts[1]);
    }
  }

  for (const ns of nsCandidates) {
    if (IGNORED_NAMESPACES.has(ns)) continue;
    for (const profile of profiles) {
      if (matchesNamespaceToken(ns, profile)) {
        matchedIds.add(profile.idLower);
      }
    }
  }

  return [...matchedIds];
}

function classifyProblemSeverity(
  kind: string,
  message: string
): 'error' | 'warning' | 'info' {
  if (
    kind.startsWith('capture:') ||
    ERROR_KINDS.has(kind) ||
    /Exception:|error:/i.test(message)
  ) {
    return 'error';
  }
  if (WARNING_KINDS.has(kind) || /warning:/i.test(message)) {
    return 'warning';
  }
  return 'info';
}

export function analyzeColonyTogether(params: {
  dataRoot: string;
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
}): ColonyTogetherReport {
  const { dataRoot, activeIds, catalogById } = params;
  const activeSet = new Set(activeIds.map((id) => id.toLowerCase()));

  const modScanPath = path.join(dataRoot, 'ColonyTogetherPrivate', 'mod-scan.json');
  const selfChangingPath = path.join(
    dataRoot,
    'ColonyTogetherPrivate',
    'settings-self-changing.json'
  );
  const genericProblemsPath = path.join(
    dataRoot,
    'NetworkEvidence',
    'generic-problems.json'
  );

  const modScanRes = readDiagnosticJson<Record<string, RawModScanEntry>>(modScanPath);
  const selfChangingRes = readDiagnosticJson<Record<string, unknown>>(selfChangingPath);
  const genericProblemsRes = readDiagnosticJson<RawGenericProblemsFile>(genericProblemsPath);

  const available = Boolean(
    modScanRes.data || selfChangingRes.data || genericProblemsRes.data
  );

  const multiplayerModIds = new Set<string>([MULTIPLAYER_PACKAGE_ID]);
  for (const [idLower, mod] of Object.entries(catalogById)) {
    if (
      idLower === MULTIPLAYER_PACKAGE_ID ||
      mod.workshopId === COLONY_TOGETHER_WORKSHOP_ID
    ) {
      multiplayerModIds.add(idLower);
    }
  }

  const multiplayerModInstalled = [...multiplayerModIds].some((id) =>
    Boolean(catalogById[id])
  );
  const multiplayerModActive = [...multiplayerModIds].some((id) =>
    activeSet.has(id)
  );

  const scanCategories: Record<string, number> = {};
  const scanByMod = new Map<
    string,
    { total: number; counts: Record<string, number>; examples: string[] }
  >();
  let scannedMods = 0;
  let modsWithScanFindings = 0;

  if (modScanRes.data) {
    for (const [rawKey, entry] of Object.entries(modScanRes.data)) {
      if (!entry || typeof entry !== 'object') continue;
      const idLower = (typeof entry.Key === 'string' && entry.Key.trim()
        ? entry.Key
        : rawKey
      )
        .trim()
        .toLowerCase();
      if (!idLower) continue;

      scannedMods++;
      const rawCounts = entry.Found?.Counts;
      const counts: Record<string, number> = {};
      let modScanTotal = 0;

      if (rawCounts && typeof rawCounts === 'object') {
        for (const [category, value] of Object.entries(rawCounts)) {
          if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
            counts[category] = (counts[category] || 0) + value;
            scanCategories[category] = (scanCategories[category] || 0) + value;
            modScanTotal += value;
          }
        }
      }

      const examples = Array.isArray(entry.Found?.Examples)
        ? entry.Found!.Examples.filter((ex): ex is string => typeof ex === 'string')
        : [];

      if (modScanTotal > 0) modsWithScanFindings++;

      const existing = scanByMod.get(idLower);
      if (existing) {
        existing.total += modScanTotal;
        for (const [cat, val] of Object.entries(counts)) {
          existing.counts[cat] = (existing.counts[cat] || 0) + val;
        }
        for (const ex of examples) {
          if (!existing.examples.includes(ex)) existing.examples.push(ex);
        }
      } else {
        scanByMod.set(idLower, { total: modScanTotal, counts, examples: [...examples] });
      }
    }
  }

  const selfChangingSettings: ColonyTogetherSelfChangingSetting[] = [];
  const selfChangingByMod = new Map<string, Set<string>>();

  if (selfChangingRes.data) {
    for (const [rawKey, rawKeys] of Object.entries(selfChangingRes.data)) {
      const pipeIdx = rawKey.indexOf('|');
      const packageIdLower = (pipeIdx >= 0 ? rawKey.slice(0, pipeIdx) : rawKey)
        .trim()
        .toLowerCase();
      if (!packageIdLower) continue;

      const modClass = pipeIdx >= 0 ? rawKey.slice(pipeIdx + 1).trim() : '';
      const keys = Array.isArray(rawKeys)
        ? rawKeys.filter((k): k is string => typeof k === 'string')
        : [];

      selfChangingSettings.push({
        rawKey,
        packageIdLower,
        modClass,
        keys,
      });

      let keySet = selfChangingByMod.get(packageIdLower);
      if (!keySet) {
        keySet = new Set<string>();
        selfChangingByMod.set(packageIdLower, keySet);
      }
      for (const k of keys) keySet.add(k);
    }
  }

  const profiles = buildModMatchProfiles(catalogById, multiplayerModIds);
  const problemKinds: Record<string, number> = {};
  const problems: ColonyTogetherProblemRow[] = [];
  let role: string | undefined;
  let totalEventsFromRows = 0;

  if (genericProblemsRes.data) {
    if (typeof genericProblemsRes.data.role === 'string' && genericProblemsRes.data.role.trim()) {
      role = genericProblemsRes.data.role.trim();
    }
    const rawRows = Array.isArray(genericProblemsRes.data.rows)
      ? genericProblemsRes.data.rows
      : [];

    for (let idx = 0; idx < rawRows.length; idx++) {
      const row = rawRows[idx];
      if (!row || typeof row !== 'object') continue;
      const kind = typeof row.kind === 'string' ? row.kind : 'unknown';
      const message = typeof row.message === 'string' ? row.message : '';
      const rawMod = typeof row.mod === 'string' ? row.mod : null;
      const count =
        typeof row.count === 'number' && Number.isFinite(row.count) && row.count >= 0
          ? row.count
          : 1;
      const first =
        typeof row.first === 'number' && Number.isFinite(row.first) ? row.first : 0;
      const last =
        typeof row.last === 'number' && Number.isFinite(row.last) ? row.last : 0;
      const example = typeof row.example === 'string' ? row.example : '';

      const attributedModIds = attributeProblemRow(
        kind,
        message,
        rawMod,
        catalogById,
        profiles,
        multiplayerModIds
      );
      const attributedModNames = attributedModIds.map(
        (id) => catalogById[id]?.name || id
      );
      const severity = classifyProblemSeverity(kind, message);

      problemKinds[kind] = (problemKinds[kind] || 0) + 1;
      totalEventsFromRows += count;

      problems.push({
        id: `ct-${idx}-${kind}`,
        kind,
        severity,
        message,
        rawMod,
        attributedModIds,
        attributedModNames,
        count,
        first,
        last,
        example,
      });
    }
  }

  const runtimeByMod = new Map<
    string,
    {
      problemCount: number;
      hitTotal: number;
      hasError: boolean;
      hasWarning: boolean;
      kinds: Set<string>;
    }
  >();

  for (const problem of problems) {
    for (const idLower of problem.attributedModIds) {
      let bucket = runtimeByMod.get(idLower);
      if (!bucket) {
        bucket = {
          problemCount: 0,
          hitTotal: 0,
          hasError: false,
          hasWarning: false,
          kinds: new Set<string>(),
        };
        runtimeByMod.set(idLower, bucket);
      }
      bucket.problemCount += 1;
      bucket.hitTotal += problem.count;
      if (problem.severity === 'error') bucket.hasError = true;
      else if (problem.severity === 'warning') bucket.hasWarning = true;
      bucket.kinds.add(problem.kind);
    }
  }

  const assessedIds = new Set<string>([
    ...activeSet,
    ...scanByMod.keys(),
    ...selfChangingByMod.keys(),
    ...runtimeByMod.keys(),
  ]);

  const modAssessments: Record<string, ColonyTogetherModAssessment> = {};
  let activeHighRiskMods = 0;
  let activeWarningMods = 0;
  let activeCleanMods = 0;

  for (const idLower of assessedIds) {
    const isActive = activeSet.has(idLower);
    const scan = scanByMod.get(idLower);
    const scanCounts = scan?.counts || {};
    const scanTotal = scan?.total || 0;
    const scanExamples = scan?.examples || [];
    const selfKeys = [...(selfChangingByMod.get(idLower) || [])];
    const runtime = runtimeByMod.get(idLower);

    let riskLevel: ColonyTogetherRiskLevel = 'clean';
    if (
      runtime?.hasError ||
      (scanCounts.loadWrites ?? 0) > 0 ||
      (scanCounts.uiWrites ?? 0) >= 50 ||
      (scanCounts.rawClicks ?? 0) >= 10
    ) {
      riskLevel = 'high';
    } else if (runtime?.hasWarning || scanTotal > 0 || selfKeys.length > 0) {
      riskLevel = 'warning';
    }

    if (isActive) {
      if (riskLevel === 'high') activeHighRiskMods++;
      else if (riskLevel === 'warning') activeWarningMods++;
      else activeCleanMods++;
    }

    modAssessments[idLower] = {
      packageIdLower: idLower,
      name: catalogById[idLower]?.name || idLower,
      isActive,
      riskLevel,
      runtimeProblemCount: runtime?.problemCount || 0,
      runtimeHitTotal: runtime?.hitTotal || 0,
      scanTotal,
      scanCounts,
      scanExamples,
      selfChangingSettingKeys: selfKeys,
      problemKinds: [...(runtime?.kinds || [])],
    };
  }

  const runtimeEvents =
    typeof genericProblemsRes.data?.total === 'number' &&
    Number.isFinite(genericProblemsRes.data.total)
      ? genericProblemsRes.data.total
      : totalEventsFromRows;
  const runtimeDistinct =
    typeof genericProblemsRes.data?.distinct === 'number' &&
    Number.isFinite(genericProblemsRes.data.distinct)
      ? genericProblemsRes.data.distinct
      : problems.length;

  return {
    available,
    multiplayerModInstalled,
    multiplayerModActive,
    dataRoot,
    files: {
      modScan: {
        exists: modScanRes.exists,
        path: modScanPath,
        mtimeMs: modScanRes.mtimeMs,
      },
      genericProblems: {
        exists: genericProblemsRes.exists,
        path: genericProblemsPath,
        mtimeMs: genericProblemsRes.mtimeMs,
      },
      selfChangingSettings: {
        exists: selfChangingRes.exists,
        path: selfChangingPath,
        mtimeMs: selfChangingRes.mtimeMs,
      },
    },
    ...(role ? { role } : {}),
    totals: {
      runtimeEvents,
      runtimeDistinct,
      scannedMods,
      modsWithScanFindings,
      selfChangingMods: selfChangingByMod.size,
      activeHighRiskMods,
      activeWarningMods,
      activeCleanMods,
    },
    scanCategories,
    problemKinds,
    problems,
    selfChangingSettings,
    modAssessments,
  };
}
