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
    makeFix({ folderName: 'MPCompat_M', name: 'M Fix', installStatus: 'not_installed', targetActive: true, targetWorkshopId: '12345' }),
    makeFix({ folderName: 'MPCompat_L', name: 'L Fix', installStatus: 'installed_untracked', installedActive: false, targetActive: false }),
  ];

  it('sorts target-active and update-available fixes first', () => {
    expect(sortMpCompatFixes(sample).map((f) => f.folderName)).toEqual([
      'MPCompat_U',
      'MPCompat_A',
      'MPCompat_M',
      'MPCompat_L',
      'MPCompat_Z',
    ]);
  });

  it('filters by category and free-text search', () => {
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
  });

  it('computes accurate summary counts', () => {
    expect(summarizeMpCompatFixes(sample)).toEqual({
      total: 5,
      installed: 3,
      active: 1,
      forActiveMods: 3,
      missingForActive: 1,
      updatesAvailable: 1,
      inactiveForActive: 1,
    });
  });
});
