import { expect, it, vi } from 'vitest';
import type { ModRecord, MpCompatFixEntry, CompatBaseline } from '#shared';
import { assessCompatibility, evidenceFor, readBaselines } from '../services/compatibility.js';

const files = [{ path: 'Assemblies/Test.dll', sha256: 'a'.repeat(64) }];
const ct = { packageId: 'rimworld.multiplayer', files };
const target = { packageId: 'example.target', files };
const baseline: CompatBaseline = {
  rimworld: '1.7', patchVersion: '1', patchFiles: files, targets: [target], colonyTogether: ct,
  multiplayerApi: 11, offline: 'pending', live: 'pending',
};

it('keeps old manifests, malformed records and evidence for another release unverified', () => {
  for (const record of [undefined, {}, { ...baseline, patchVersion: '2' }, { ...baseline, targets: [] },
    { ...baseline, targets: [{ ...target, files: [{ ...files[0], path: '../escape.dll' }] }] },
    { ...baseline, colonyTogether: target }, { ...baseline, multiplayerApi: undefined }]) {
    expect(readBaselines({ testedAgainst: record }, '1')).toEqual([]);
  }
  expect(readBaselines({ testedAgainst: baseline }, '1')).toEqual([baseline]);
});

it('can record an XML-only fix without ColonyTogether', () => {
  const xml = { ...baseline, colonyTogether: undefined, multiplayerApi: undefined,
    patchFiles: [{ ...files[0], path: 'Patches/Tag.xml' }] };
  expect(readBaselines({ testedAgainst: xml }, '1')).toHaveLength(1);
});

it('distinguishes a recorded build from a passed check and refuses to guess the loaded copy', async () => {
  const mod = (packageId: string) => ({ packageId, packageIdLower: packageId } as ModRecord);
  const catalog = { [target.packageId]: mod(target.packageId), [ct.packageId]: mod(ct.packageId) };
  const read = vi.fn(async () => ({ state: 'match' as const, differences: [] }));
  const assess = async (record: CompatBaseline) => {
    const fix = { installStatus: 'not_installed', packageIdLower: 'example.fix', modVersion: '1',
      compatibility: evidenceFor([record]) } as MpCompatFixEntry;
    await assessCompatibility([fix], catalog, '1.7.5041 rev1065', read);
    return fix.compatibility!;
  };
  expect((await assess(baseline)).status).toBe('unknown');
  const tested = { ...baseline, live: 'confirmed' as const };
  expect((await assess(tested)).status).toBe('verified');
  expect((await assess({ ...tested, targets: [target, { ...target, packageId: 'other.required' }] })).status).toBe('unknown');
  catalog[target.packageId].duplicatePaths = ['first', 'second'];
  expect((await assess(tested)).status).toBe('unknown');
});
