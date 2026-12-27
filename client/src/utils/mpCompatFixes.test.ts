import { describe, expect, it } from 'vitest';
import type { MpCompatFixEntry } from '../types';
import {
  filterMpCompatFixes,
  sortMpCompatFixes,
  summarizeMpCompatFixes,
} from './mpCompatFixes';

function makeFix(overrides: Partial<MpCompatFixEntry>): MpCompatFixEntry {
  return {
    folderName: overrides.folderName ?? 'MPCompat_Test',
    packageId: overrides.packageId ?? 'mpcompat.test',
    packageIdLower: (overrides.packageId ?? 'mpcompat.test').toLowerCase(),
    name: overrides.name ?? 'Test Fix',
    supportedVersions: ['1.7'],
    description: '',
    loadAfter: [],
    targetModName: overrides.targetModName ?? 'Target Mod',
    targetPackageIds: overrides.targetPackageIds ?? ['target.mod'],
    status: overrides.status ?? 'partial',
    covers: overrides.covers ?? 'Fixes UI.',
    missing: overrides.missing ?? '',
    repoTreeSha: 'sha1',
    repoFileCount: 3,
    sourceId: overrides.sourceId ?? 'manaether/colonytogether-mpcompat',
    sourceRepo: overrides.sourceRepo ?? 'Manaether/ColonyTogether-MPCompat',
    sourceBranch: overrides.sourceBranch ?? 'main',
    sourceLabel: overrides.sourceLabel ?? 'Manaether',
    installStatus: overrides.installStatus ?? 'not_installed',
    installedActive: overrides.installedActive ?? false,
    targetInstalled: overrides.targetInstalled ?? false,
    targetActive: overrides.targetActive ?? false,
    ...overrides,
  };
}

describe('mpCompatFixes utils', () => {
  const sample = [
    makeFix({ folderName: 'MPCompat_Z', name: 'Z Fix', installStatus: 'not_installed', targetActive: false }),
    makeFix({ folderName: 'MPCompat_A', name: 'A Fix', installStatus: 'installed', installedActive: true, targetActive: true }),
    makeFix({ folderName: 'MPCompat_U', name: 'U Fix', installStatus: 'update_available', installedActive: false, targetActive: true }),
    makeFix({
      folderName: 'MPCompat_M',
      name: 'M Fix',
      installStatus: 'not_installed',
      targetActive: true,
      targetWorkshopId: '12345',
      sourceId: 'community/mpcompat',
      sourceRepo: 'Community/MPCompat',
      sourceLabel: 'Community',
    }),
    makeFix({ folderName: 'MPCompat_L', name: 'L Fix', installStatus: 'installed_untracked', installedActive: false, targetActive: false }),
  ];

  it('sorts recommended (target-active needing install/enable/update) fixes first', () => {
    expect(sortMpCompatFixes(sample).map((f) => f.folderName)).toEqual([
      'MPCompat_U',
      'MPCompat_M',
      'MPCompat_A',
      'MPCompat_L',
      'MPCompat_Z',
    ]);
  });

  it('filters by category, repository source, and free-text search', () => {
    expect(filterMpCompatFixes(sample, 'recommended', '').map((f) => f.folderName)).toEqual([
      'MPCompat_U',
      'MPCompat_M',
    ]);
    expect(filterMpCompatFixes(sample, 'for_active', '').map((f) => f.folderName)).toEqual([
      'MPCompat_A',
      'MPCompat_U',
      'MPCompat_M',
    ]);
    expect(filterMpCompatFixes(sample, 'installed', '').map((f) => f.folderName)).toEqual([
      'MPCompat_A',
      'MPCompat_U',
      'MPCompat_L',
    ]);
    expect(filterMpCompatFixes(sample, 'updates', '').map((f) => f.folderName)).toEqual([
      'MPCompat_U',
    ]);
    expect(filterMpCompatFixes(sample, 'not_installed', '').map((f) => f.folderName)).toEqual([
      'MPCompat_Z',
      'MPCompat_M',
    ]);
    expect(filterMpCompatFixes(sample, 'all', '12345').map((f) => f.folderName)).toEqual([
      'MPCompat_M',
    ]);
    expect(filterMpCompatFixes(sample, 'all', 'community').map((f) => f.folderName)).toEqual([
      'MPCompat_M',
    ]);
    expect(filterMpCompatFixes(sample, 'all', '', 'community/mpcompat').map((f) => f.folderName)).toEqual([
      'MPCompat_M',
    ]);
  });

  it('computes accurate summary counts', () => {
    expect(summarizeMpCompatFixes(sample)).toEqual({
      total: 5,
      installed: 3,
      active: 1,
      forActiveMods: 3,
      recommended: 2,
      missingForActive: 1,
      updatesAvailable: 1,
      inactiveForActive: 1,
    });
  });

  it('filters active repository mods independently of compatibility targets', () => {
    const activeMod = makeFix({ name: 'Active mod', installStatus: 'installed', installedActive: true, targetPackageIds: [] });
    const inactiveMod = makeFix({ name: 'Inactive mod', installStatus: 'installed', targetPackageIds: [] });
    expect(filterMpCompatFixes([activeMod, inactiveMod], 'active', '')).toEqual([activeMod]);
  });
});
