import { makeSteamSearchUrl } from '#shared';
import type { DiagnosticsResult, ModRecord, SaveFileSummary } from '../types';

export type SaveGameVersionStatus =
  | 'exact_match'
  | 'major_minor_match'
  | 'mismatch'
  | 'unknown_save'
  | 'unknown_current'
  | 'unknown_both';

export type SaveModVersionStatus = 'compatible' | 'outdated' | 'unknown';

export type SaveModCategory =
  | 'matching'
  | 'reordered'
  | 'added'
  | 'removed'
  | 'missing';

export type RestoreSaveOrderMode =
  | 'exact_save'
  | 'installed_only'
  | 'reorder_common_only';

export interface SaveCompatibilityEntry {
  packageIdLower: string;
  name: string;
  category: SaveModCategory;
  mod?: ModRecord;
  saveIndex?: number;
  draftIndex?: number;
  delta?: number;
  modVersionStatus: SaveModVersionStatus;
  supportedVersions: string[];
  steamSearchUrl?: string;
  workshopId?: string;
  steamWebUrl?: string;
  steamClientUrl?: string;
}

export interface SaveCompatibilityReport {
  saveVersionRaw: string;
  saveMajorMinor: string | null;
  currentVersionRaw: string;
  currentMajorMinor: string | null;
  gameVersionStatus: SaveGameVersionStatus;
  gameVersionMessage: string;
  matching: SaveCompatibilityEntry[];
  reordered: SaveCompatibilityEntry[];
  addedInDraft: SaveCompatibilityEntry[];
  removedFromDraft: SaveCompatibilityEntry[];
  missingFromLibrary: SaveCompatibilityEntry[];
  allEntries: SaveCompatibilityEntry[];
  unknownVersionCount: number;
  counts: {
    saveTotal: number;
    draftTotal: number;
    matching: number;
    reordered: number;
    added: number;
    removed: number;
    missing: number;
    unknownVersions: number;
  };
}

export interface CompareSaveWithDraftInput {
  save: Pick<SaveFileSummary, 'gameVersion' | 'modIds' | 'modNames'>;
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  currentGameVersion?: string;
  diagnostics?: DiagnosticsResult | null;
}

export function extractMajorMinor(version?: string): string | null {
  const trimmed = (version || '').trim();
  if (!trimmed) return null;
  const match = /^(\d+\.\d+)/.exec(trimmed);
  return match ? match[1] : null;
}

function resolveGameVersionComparison(
  saveVersionRaw: string,
  currentVersionRaw: string
): {
  saveMajorMinor: string | null;
  currentMajorMinor: string | null;
  gameVersionStatus: SaveGameVersionStatus;
  gameVersionMessage: string;
} {
  const saveMajorMinor = extractMajorMinor(saveVersionRaw);
  const currentMajorMinor = extractMajorMinor(currentVersionRaw);

  if (!saveMajorMinor && !currentMajorMinor) {
    return {
      saveMajorMinor,
      currentMajorMinor,
      gameVersionStatus: 'unknown_both',
      gameVersionMessage:
        'Both the save game version and current RimWorld version are unknown.',
    };
  }

  if (!saveMajorMinor) {
    return {
      saveMajorMinor,
      currentMajorMinor,
      gameVersionStatus: 'unknown_save',
      gameVersionMessage: `Save game version is unknown or unrecorded (current installation: ${currentVersionRaw}).`,
    };
  }

  if (!currentMajorMinor) {
    return {
      saveMajorMinor,
      currentMajorMinor,
      gameVersionStatus: 'unknown_current',
      gameVersionMessage: `Current RimWorld installation version is unknown (save recorded: ${saveVersionRaw}).`,
    };
  }

  if (saveVersionRaw.toLowerCase() === currentVersionRaw.toLowerCase()) {
    return {
      saveMajorMinor,
      currentMajorMinor,
      gameVersionStatus: 'exact_match',
      gameVersionMessage: `Exact RimWorld version match (${saveVersionRaw}).`,
    };
  }

  if (saveMajorMinor === currentMajorMinor) {
    return {
      saveMajorMinor,
      currentMajorMinor,
      gameVersionStatus: 'major_minor_match',
      gameVersionMessage: `Same RimWorld ${currentMajorMinor} branch (save: ${saveVersionRaw}, current: ${currentVersionRaw}).`,
    };
  }

  return {
    saveMajorMinor,
    currentMajorMinor,
    gameVersionStatus: 'mismatch',
    gameVersionMessage: `Game version mismatch: save used RimWorld ${saveVersionRaw}, current is ${currentVersionRaw}.`,
  };
}

function resolveModVersionStatus(
  idLower: string,
  mod: ModRecord | undefined,
  currentMajorMinor: string | null,
  diagnostics?: DiagnosticsResult | null
): SaveModVersionStatus {
  if (!mod || mod.supportedVersions.length === 0) {
    return 'unknown';
  }

  const diagStatus = diagnostics?.versionStatusByMod[idLower];
  if (diagStatus) {
    if (diagStatus === 'compatible' || diagStatus === 'nvw_ok') return 'compatible';
    if (diagStatus === 'outdated') return 'outdated';
    return 'unknown';
  }

  if (!currentMajorMinor) {
    return 'unknown';
  }

  const matches = mod.supportedVersions.some((ver) => {
    const verMajorMinor = extractMajorMinor(ver);
    return verMajorMinor === currentMajorMinor || ver.trim() === currentMajorMinor;
  });
  return matches ? 'compatible' : 'outdated';
}

function normalizeOrderedIds(ids: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of ids) {
    const id = raw.trim().toLowerCase();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

export function compareSaveWithDraft({
  save,
  activeIds,
  catalogById,
  currentGameVersion,
  diagnostics,
}: CompareSaveWithDraftInput): SaveCompatibilityReport {
  const saveVersionRaw = (save.gameVersion || '').trim();
  const currentVersionRaw = (currentGameVersion || '').trim();
  const versionInfo = resolveGameVersionComparison(saveVersionRaw, currentVersionRaw);

  const saveEntries: Array<{ idLower: string; saveName: string }> = [];
  const saveSeen = new Set<string>();
  save.modIds.forEach((rawId, idx) => {
    const idLower = rawId.trim().toLowerCase();
    if (!idLower || saveSeen.has(idLower)) return;
    saveSeen.add(idLower);
    const mod = catalogById[idLower];
    const saveName = (save.modNames[idx] || '').trim() || mod?.name || idLower;
    saveEntries.push({ idLower, saveName });
  });

  const draftIds = normalizeOrderedIds(activeIds);
  const saveIndexMap = new Map<string, number>();
  saveEntries.forEach((entry, idx) => saveIndexMap.set(entry.idLower, idx));

  const draftIndexMap = new Map<string, number>();
  draftIds.forEach((idLower, idx) => draftIndexMap.set(idLower, idx));

  const missingDepById = new Map(
    (diagnostics?.missingDeps || []).map((dep) => [dep.packageIdLower, dep])
  );

  const matching: SaveCompatibilityEntry[] = [];
  const reordered: SaveCompatibilityEntry[] = [];
  const addedInDraft: SaveCompatibilityEntry[] = [];
  const removedFromDraft: SaveCompatibilityEntry[] = [];
  const missingFromLibrary: SaveCompatibilityEntry[] = [];

  saveEntries.forEach(({ idLower, saveName }, saveIndex) => {
    const mod = catalogById[idLower];
    const modVersionStatus = resolveModVersionStatus(
      idLower,
      mod,
      versionInfo.currentMajorMinor,
      diagnostics
    );
    const supportedVersions = mod?.supportedVersions || [];
    const draftIndex = draftIndexMap.get(idLower);

    if (draftIndex !== undefined) {
      if (draftIndex === saveIndex) {
        matching.push({
          packageIdLower: idLower,
          name: mod?.name || saveName,
          category: 'matching',
          mod,
          saveIndex,
          draftIndex,
          delta: 0,
          modVersionStatus,
          supportedVersions,
        });
      } else {
        reordered.push({
          packageIdLower: idLower,
          name: mod?.name || saveName,
          category: 'reordered',
          mod,
          saveIndex,
          draftIndex,
          delta: draftIndex - saveIndex,
          modVersionStatus,
          supportedVersions,
        });
      }
      return;
    }

    if (mod) {
      removedFromDraft.push({
        packageIdLower: idLower,
        name: mod.name,
        category: 'removed',
        mod,
        saveIndex,
        modVersionStatus,
        supportedVersions,
      });
      return;
    }

    const resolvedMissing = missingDepById.get(idLower);
    missingFromLibrary.push({
      packageIdLower: idLower,
      name: saveName,
      category: 'missing',
      saveIndex,
      modVersionStatus: 'unknown',
      supportedVersions: [],
      steamSearchUrl:
        resolvedMissing?.searchUrl ||
        makeSteamSearchUrl(saveName !== idLower ? saveName : idLower),
      workshopId: resolvedMissing?.workshopId,
      steamWebUrl: resolvedMissing?.steamWebUrl,
      steamClientUrl: resolvedMissing?.steamClientUrl,
    });
  });

  draftIds.forEach((idLower, draftIndex) => {
    if (saveIndexMap.has(idLower)) return;
    const mod = catalogById[idLower];
    const modVersionStatus = resolveModVersionStatus(
      idLower,
      mod,
      versionInfo.currentMajorMinor,
      diagnostics
    );
    addedInDraft.push({
      packageIdLower: idLower,
      name: mod?.name || idLower,
      category: 'added',
      mod,
      draftIndex,
      modVersionStatus,
      supportedVersions: mod?.supportedVersions || [],
    });
  });

  const allEntries = [
    ...missingFromLibrary,
    ...removedFromDraft,
    ...addedInDraft,
    ...reordered,
    ...matching,
  ];
  const unknownVersionCount = allEntries.filter(
    (entry) => entry.modVersionStatus === 'unknown'
  ).length;

  return {
    saveVersionRaw,
    saveMajorMinor: versionInfo.saveMajorMinor,
    currentVersionRaw,
    currentMajorMinor: versionInfo.currentMajorMinor,
    gameVersionStatus: versionInfo.gameVersionStatus,
    gameVersionMessage: versionInfo.gameVersionMessage,
    matching,
    reordered,
    addedInDraft,
    removedFromDraft,
    missingFromLibrary,
    allEntries,
    unknownVersionCount,
    counts: {
      saveTotal: saveEntries.length,
      draftTotal: draftIds.length,
      matching: matching.length,
      reordered: reordered.length,
      added: addedInDraft.length,
      removed: removedFromDraft.length,
      missing: missingFromLibrary.length,
      unknownVersions: unknownVersionCount,
    },
  };
}

export function buildRestoreSaveOrderIds(
  saveModIds: string[],
  activeIds: string[],
  catalogById: Record<string, ModRecord>,
  mode: RestoreSaveOrderMode
): string[] {
  const saveNormalized = normalizeOrderedIds(saveModIds);
  if (mode === 'exact_save') {
    return saveNormalized;
  }

  if (mode === 'installed_only') {
    return saveNormalized.filter((id) => Boolean(catalogById[id]));
  }

  const activeNormalized = normalizeOrderedIds(activeIds);
  const activeSet = new Set(activeNormalized);
  const saveSet = new Set(saveNormalized);
  const commonInSaveOrder = saveNormalized.filter((id) => activeSet.has(id));

  let commonCursor = 0;
  return activeNormalized.map((id) =>
    saveSet.has(id) ? commonInSaveOrder[commonCursor++] : id
  );
}

export interface SaveFolderName {
  folder: string | null;
  displayName: string;
}

export interface SaveFolderGroup {
  key: string;
  label: string;
  isUnfiled: boolean;
  latestMtimeMs: number;
  saves: Array<{ save: SaveFileSummary; parsed: SaveFolderName }>;
}

export function parseSaveFolderName(saveName: string): SaveFolderName {
  const parts = saveName
    .split('#')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) {
    return { folder: null, displayName: saveName };
  }
  return {
    folder: parts.slice(0, -1).join(' / '),
    displayName: parts[parts.length - 1],
  };
}

export function groupSavesByFolder(saves: SaveFileSummary[]): SaveFolderGroup[] {
  const groups = new Map<string, SaveFolderGroup>();
  for (const save of saves) {
    const parsed = parseSaveFolderName(save.name);
    const key = parsed.folder ?? '';
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        label: parsed.folder ?? 'Unfiled Saves',
        isUnfiled: parsed.folder === null,
        latestMtimeMs: save.mtimeMs,
        saves: [],
      };
      groups.set(key, group);
    } else if (save.mtimeMs > group.latestMtimeMs) {
      group.latestMtimeMs = save.mtimeMs;
    }
    group.saves.push({ save, parsed });
  }

  for (const group of groups.values()) {
    group.saves.sort((a, b) => b.save.mtimeMs - a.save.mtimeMs);
  }

  return [...groups.values()].sort(
    (a, b) =>
      b.latestMtimeMs - a.latestMtimeMs ||
      Number(a.isUnfiled) - Number(b.isUnfiled) ||
      a.label.localeCompare(b.label)
  );
}
