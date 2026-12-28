import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { CompatAssessment, CompatBaseline, MpCompatFixEntry } from '#shared';
import { CompatAssessmentDetails } from '../components/multiplayer/CompatAssessmentDetails';
import { LocalModTable } from '../components/multiplayer/LocalModTable';
import { compatRevalidationReport } from '../utils/compatRevalidation';

const baseline: CompatBaseline = {
  patchVersion: '1.2.0',
  rimworld: '1.6',
  targets: [{ packageId: 'target.mod', version: '2.0', files: [{ path: 'Assemblies/Target.dll', sha256: 'abc' }] }],
  offline: 'passed',
  live: 'pending',
};

const assessment: CompatAssessment = {
  status: 'untested_update',
  reasons: ['Target assembly differs from the tested build.'],
  baseline,
  history: [baseline],
  installedVersion: '1.2.0',
  checkedVersion: '1.2.0',
  gameVersion: '1.6',
  current: [{ packageId: 'target.mod', version: '2.1', installed: true }],
};

const row: MpCompatFixEntry = {
  compatibility: assessment,
  folderName: 'MPCompat_Target',
  packageId: 'example.fix',
  packageIdLower: 'example.fix',
  name: 'Target fix',
  description: '',
  supportedVersions: ['1.6'],
  loadAfter: [],
  targetModName: 'Target',
  targetWorkshopId: '1234',
  targetPackageIds: ['target.mod'],
  status: '',
  covers: '',
  missing: '',
  repoTreeSha: 'abc',
  repoFileCount: 1,
  sourceId: 'example',
  sourceRepo: 'Example/Compat',
  sourceBranch: 'main',
  installStatus: 'installed',
  installedActive: true,
  targetInstalled: true,
  targetActive: true,
};

it('shows build verification independently from installation and only in Compat Fixes', () => {
  const render = (local: boolean) => renderToStaticMarkup(<LocalModTable
    rows={[row]} local={local} busy={false} configured selected={new Set()}
    onSelect={vi.fn()} onInstall={vi.fn()} onRemove={vi.fn()} onToggle={vi.fn()} onInspect={vi.fn()}
  />);
  const compat = render(false);
  expect(compat).toContain('Build status');
  expect(compat).toContain('Install status');
  expect(compat).toContain('Installed');
  expect(compat).toContain('Untested update');
  expect(render(true)).not.toContain('Build status');
  expect(render(true)).not.toContain('Untested update');
});

it('shows installed and tested versions, review reasons, target IDs and independent evidence', () => {
  const html = renderToStaticMarkup(<CompatAssessmentDetails row={row} />);
  expect(html).toContain('Installed and tested builds');
  expect(html).toContain('Target assembly differs from the tested build.');
  expect(html).toContain('target.mod');
  expect(html).toContain('2.1');
  expect(html).toContain('2.0');
  expect(html).toContain('Offline checks · Passed');
  expect(html).toContain('Live multiplayer · Pending');
  expect(html).toContain('Test history (1)');
});

it('exports mismatches and missing assessments while excluding build file paths', () => {
  const report = compatRevalidationReport([
    row,
    { ...row, packageIdLower: 'example.unknown', compatibility: undefined },
    { ...row, packageIdLower: 'example.verified', compatibility: { ...assessment, status: 'verified' } },
  ]);
  expect(report.fixes.map(fix => [fix.packageId, fix.status])).toEqual([
    ['example.fix', 'untested_update'], ['example.unknown', 'unknown'],
  ]);
  expect(report.fixes[0].tested).toMatchObject({ targets: [{ packageId: 'target.mod', version: '2.0' }], live: 'pending' });
  expect(JSON.stringify(report)).not.toContain('Assemblies/Target.dll');
});
