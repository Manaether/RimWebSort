import type { ModRecord, MultiplayerManifest, MultiplayerManifestMod } from '../types';
import {
  compareModLists,
  type ComparableModList,
  type ListComparisonResult,
} from './listComparison';

export type SettingsComparison = 'match' | 'mismatch' | 'unknown';

export interface MultiplayerSyncPlan {
  partner: MultiplayerManifest;
  comparison: ListComparisonResult;
  /** Partner mods that exist in the local catalog but are not currently active. */
  enableCandidates: MultiplayerManifestMod[];
  /** Partner mods that are absent from the local catalog entirely. */
  missingContent: MultiplayerManifestMod[];
  /** Partner order restricted to locally known ids, then own extra actives appended. */
  orderToApply: string[];
  settingsComparison: SettingsComparison;
  gameVersionMismatch: boolean;
  compatibilityDifferences: number;
}

export function parseMultiplayerManifest(text: string): {
  manifest?: MultiplayerManifest;
  error?: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: 'That is not valid JSON.' };
  }
  if (!parsed || typeof parsed !== 'object') return { error: 'Manifest is not an object.' };
  const m = parsed as Record<string, unknown>;
  if (m.format !== 'rimwebsort.manifest') {
    return { error: 'Not a RimWebSort multiplayer manifest (bad format).' };
  }
  if (m.version !== 1) return { error: `Unsupported manifest version: ${String(m.version)}` };
  if (!Array.isArray(m.mods)) return { error: 'Manifest has no mods list.' };
  const mods: MultiplayerManifestMod[] = [];
  const seen = new Set<string>();
  for (const raw of m.mods) {
    if (!raw || typeof raw !== 'object') return { error: 'Manifest contains a malformed mod entry.' };
    const entry = raw as Record<string, unknown>;
    const id = typeof entry.id === 'string' ? entry.id.trim().toLowerCase() : '';
    if (!id || seen.has(id)) return { error: 'Manifest contains a missing or duplicate mod id.' };
    seen.add(id);
    const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : id;
    const sizeBytes = typeof entry.sizeBytes === 'number' && Number.isFinite(entry.sizeBytes)
      ? entry.sizeBytes
      : 0;
    mods.push({
      id,
      name,
      sizeBytes,
      ...(typeof entry.workshopId === 'string' && entry.workshopId ? { workshopId: entry.workshopId } : {}),
      ...(typeof entry.version === 'string' && entry.version ? { version: entry.version } : {}),
    });
  }
  return {
    manifest: {
      format: 'rimwebsort.manifest',
      version: 1,
      playerLabel: typeof m.playerLabel === 'string' ? m.playerLabel : '',
      generatedAt: typeof m.generatedAt === 'string' ? m.generatedAt : '',
      ...(typeof m.gameVersion === 'string' && m.gameVersion ? { gameVersion: m.gameVersion } : {}),
      ...(typeof m.settingsHash === 'string' && m.settingsHash ? { settingsHash: m.settingsHash } : {}),
      settingsFileCount: typeof m.settingsFileCount === 'number' ? m.settingsFileCount : 0,
      mods,
    },
  };
}

export function manifestToComparable(manifest: MultiplayerManifest): ComparableModList {
  return {
    id: 'manifest',
    name: manifest.playerLabel || 'Partner manifest',
    kind: 'manifest',
    activeMods: manifest.mods.map((mod) => mod.id),
    ...(manifest.gameVersion ? { gameVersion: manifest.gameVersion } : {}),
    ...(manifest.generatedAt ? { updatedAt: manifest.generatedAt } : {}),
    modVersions: Object.fromEntries(
      manifest.mods
        .filter((mod) => mod.version)
        .map((mod) => [mod.id, mod.version as string])
    ),
  };
}

function compareSettingsHashes(
  partnerHash: string | undefined,
  ownHash: string | undefined
): SettingsComparison {
  if (!partnerHash || !ownHash) return 'unknown';
  return partnerHash === ownHash ? 'match' : 'mismatch';
}

export function buildMultiplayerSyncPlan({
  manifest,
  ownManifest,
  ownActiveIds,
  catalogById,
}: {
  manifest: MultiplayerManifest;
  ownManifest?: MultiplayerManifest;
  ownActiveIds: string[];
  catalogById: Record<string, ModRecord>;
}): MultiplayerSyncPlan {
  const ownActiveLower = new Set(ownActiveIds.map((id) => id.toLowerCase()));
  const enableCandidates: MultiplayerManifestMod[] = [];
  const missingContent: MultiplayerManifestMod[] = [];
  const orderToApply: string[] = [];
  const seenOrder = new Set<string>();
  for (const mod of manifest.mods) {
    const known = Object.hasOwn(catalogById, mod.id);
    if (!known) {
      missingContent.push(mod);
      continue;
    }
    if (!ownActiveLower.has(mod.id)) enableCandidates.push(mod);
    if (!seenOrder.has(mod.id)) {
      seenOrder.add(mod.id);
      orderToApply.push(mod.id);
    }
  }
  for (const id of ownActiveIds.map((id) => id.toLowerCase())) {
    if (!seenOrder.has(id)) {
      seenOrder.add(id);
      orderToApply.push(id);
    }
  }
  const partnerGv = manifest.gameVersion?.trim() || '';
  const ownGv = ownManifest?.gameVersion?.trim() || '';
  const comparison = compareModLists({
    base: {
      id: 'draft',
      name: 'Your current list',
      kind: 'draft',
      activeMods: ownActiveIds,
      modVersions: ownManifest && manifestToComparable(ownManifest).modVersions,
      ...(ownGv ? { gameVersion: ownGv } : {}),
    },
    target: manifestToComparable(manifest),
    catalogById,
  });
  return {
    partner: manifest,
    comparison,
    // The manifest records supported game versions. File timestamps alone
    // provide no evidence that players have different compatibility hints.
    compatibilityDifferences: comparison.updated.filter(
      item => item.versionCertainty === 'version_changed'
    ).length,
    enableCandidates,
    missingContent,
    orderToApply,
    settingsComparison: compareSettingsHashes(manifest.settingsHash, ownManifest?.settingsHash),
    gameVersionMismatch: Boolean(partnerGv && ownGv && partnerGv !== ownGv),
  };
}
