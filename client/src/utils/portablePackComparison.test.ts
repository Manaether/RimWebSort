import { describe, expect, it } from 'vitest';
import { PORTABLE_PACK_FORMAT, type ModRecord, type PortableModPack, type PortablePackMod } from '#shared';
import { comparePortablePack } from './portablePackComparison';

function pack(...mods: PortablePackMod[]): PortableModPack {
  return {
    format: PORTABLE_PACK_FORMAT, name: 'Colony', description: '', gameVersion: '1.6',
    mods, rules: {}, modSettings: {},
  };
}

function member(packageId: string, extra: Partial<PortablePackMod> = {}): PortablePackMod {
  return { packageId, name: packageId, supportedVersions: [], dependencies: [], ...extra };
}

function installed(packageId: string, extra: Partial<ModRecord> = {}): ModRecord {
  return {
    packageId, packageIdLower: packageId.toLowerCase(), name: packageId, source: 'workshop',
    supportedVersions: ['1.6'], dependencies: [], ...extra,
  } as ModRecord;
}

describe('portable mod pack comparison', () => {
  it('distinguishes missing local copies and compares the complete order without inferring builds', () => {
    const local = member('My.Local', { source: 'local' });
    const workshop = member('Missing', { source: 'workshop', workshopId: '123' });
    const draft = ['old', 'existing', 'my.local'];
    const result = comparePortablePack(
      pack(local, workshop, member('Existing')), draft, { existing: installed('existing') }, '1.7'
    );
    expect(result.gameVersionMismatch).toBe(true);
    expect(result.missingLocal).toEqual([local]);
    expect(result.missing).toEqual([workshop]);
    expect(result.counts).toMatchObject({ added: 1, removed: 1, reordered: 2, confirmedVersionMatchCount: 0 });
    expect(draft).toEqual(['old', 'existing', 'my.local']);
  });

  it('retains exported dependencies for missing members and walks installed dependencies through cycles', () => {
    const incoming = pack(
      member('absent', { dependencies: [
        { packageId: 'Library' }, { packageId: 'required', name: 'Required' },
        { packageId: 'REQUIRED', workshopId: '123' }, { packageId: 'Member' },
      ] }),
      member('member', { dependencies: [{ packageId: 'absent' }] })
    );
    const library = installed('Library', {
      workshopId: '456',
      dependencies: [{ packageId: 'base', packageIdLower: 'base' }],
    });
    const base = installed('base', {
      dependencies: [
        { packageId: 'library', packageIdLower: 'library' },
        { packageId: 'deep', packageIdLower: 'deep', steamWorkshopUrl: 'https://example.org/?id=789' },
      ],
    });
    const result = comparePortablePack(incoming, ['library'], { library, base }, '1.6');
    expect(result.outsideDependencies).toEqual([
      { packageId: 'library', name: 'Library', workshopId: '456' },
      { packageId: 'base', name: 'base' },
    ]);
    expect(result.missingDependencies).toEqual([
      { packageId: 'required', name: 'Required', workshopId: '123' },
      { packageId: 'deep', name: 'deep', workshopId: '789' },
    ]);
  });

  it('combines local and exported hints and surfaces source, Workshop, duplicate and version differences', () => {
    const incoming = pack(member('first', {
      source: 'local', workshopId: '111', supportedVersions: ['1.6'],
      dependencies: [{ packageId: 'extra', name: 'Extra' }],
    }));
    const first = installed('first', {
      workshopId: '222', supportedVersions: ['1.5'], duplicatePaths: ['one', 'two'],
      dependencies: [{ packageId: 'extra', packageIdLower: 'extra', workshopId: '333' }],
    });
    const result = comparePortablePack(incoming, [], { first }, '1.6');
    expect(result.missingDependencies).toEqual([{ packageId: 'extra', name: 'Extra', workshopId: '333' }]);
    expect(result.mismatches).toHaveLength(1);
    for (const hint of ['local', 'workshop', '111', '222', 'multiple', '1.5', '1.6']) {
      expect(result.mismatches[0]).toContain(hint);
    }
  });

  it('treats unknown metadata and equivalent game branches as inconclusive', () => {
    const incoming = pack(member('first', { supportedVersions: ['1.6.1', 'v1.5'] }), member('other'));
    const first = installed('first', { supportedVersions: ['1.5', '1.6'] });
    const result = comparePortablePack(incoming, [], { first, other: installed('other') }, '');
    expect(result.gameVersionMismatch).toBe(false);
    expect(result.mismatches).toEqual([]);
    expect(comparePortablePack(incoming, [], { first }, '1.7').mismatches[0]).toContain('1.7');
  });
});
