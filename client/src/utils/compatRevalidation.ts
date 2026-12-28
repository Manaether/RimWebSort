import type { CompatBaseline, CompatVerdict, MpCompatFixEntry } from '#shared';

export const compatStatusLabels: Record<CompatVerdict, string> = {
  verified: 'Verified',
  untested_update: 'Untested update',
  multiplayer_changed: 'Multiplayer changed',
  incompatible: 'Incompatible',
  unknown: 'Unknown',
};

export function needsCompatReview(row: MpCompatFixEntry) {
  return row.compatibility?.status !== 'verified';
}

function baselineSummary(baseline: CompatBaseline) {
  return {
    patchVersion: baseline.patchVersion,
    rimworld: baseline.rimworld,
    colonyTogether: baseline.colonyTogether && {
      packageId: baseline.colonyTogether.packageId,
      version: baseline.colonyTogether.version,
      hashes: baseline.colonyTogether.files.map(file => file.sha256),
    },
    multiplayerApi: baseline.multiplayerApi,
    targets: baseline.targets.map(({ packageId, version, files }) => ({ packageId, version, hashes: files.map(f => f.sha256) })),
    offline: baseline.offline,
    live: baseline.live,
  };
}

export function compatRevalidationReport(rows: MpCompatFixEntry[]) {
  return {
    schemaVersion: 1,
    fixes: rows.filter(needsCompatReview).map(row => {
      const assessment = row.compatibility;
      return {
        packageId: row.packageIdLower,
        sourceRepo: row.sourceRepo,
        sourceBranch: row.sourceBranch,
        installStatus: row.installStatus,
        status: assessment?.status ?? 'unknown',
        reasons: assessment?.reasons ?? ['Build assessment unavailable.'],
        installedVersion: assessment?.installedVersion,
        offeredVersion: row.modVersion,
        checkedVersion: assessment?.checkedVersion,
        gameVersion: assessment?.gameVersion,
        targetPackageIds: row.targetPackageIds,
        targetWorkshopId: row.targetWorkshopId,
        current: assessment?.current.map(({ packageId, installed, version, hashes }) => ({ packageId, installed, version, hashes })),
        tested: assessment?.baseline && baselineSummary(assessment.baseline),
        history: assessment?.history.map(baselineSummary) ?? [],
      };
    }),
  };
}
