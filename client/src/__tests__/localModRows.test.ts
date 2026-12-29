import { expect, it } from 'vitest';
import type { ModRecord, MpCompatFixEntry } from '#shared';
import { localModRows, rowId, selectedActions } from '../utils/localModRows';

const linked = {
  sourceRepo: 'Example/Mods', sourceBranch: 'main', folderName: 'Linked',
  packageIdLower: 'sample.one', installStatus: 'installed', name: 'Linked',
} as MpCompatFixEntry;

function mod(folderName: string, packageIdLower: string, source: ModRecord['source'] = 'local') {
  return { folderName, packageIdLower, name: folderName, source } as ModRecord;
}

it('only enables removal and force resync for the exact local copy', () => {
  const rows = localModRows([linked], [
    mod('1234', linked.packageIdLower, 'workshop'), mod('Elsewhere', linked.packageIdLower),
    mod('Linked', 'sample.other'), mod('Core', 'ludeon.rimworld', 'official'),
  ], new Set([linked.packageIdLower]), true);
  const actions = selectedActions(rows, new Set(rows.map(rowId)));
  expect(actions.install.map(row => row.folderName)).toEqual(['Linked']);
  expect(actions.resync).toEqual([]);
  expect(actions.installed.map(row => row.packageIdLower)).toEqual(['sample.one', 'sample.other']);
  expect(actions.installed.map(row => row.installedActive)).toEqual([true, false]);
});

it('limits selected actions to visible rows and the selected repository branch', () => {
  const rows = localModRows([linked], [mod('Linked', linked.packageIdLower), mod('Extra', 'other')], new Set(), true);
  const selected = new Set(rows.map(rowId));
  const actions = selectedActions(rows.slice(0, 1), selected);
  expect(actions.installed).toHaveLength(1);
  expect(actions.resync).toEqual([rows[0]]);
  expect(selectedActions([{ ...linked, sourceBranch: 'dev' }], selected).visible).toEqual([]);
});

it('keeps unrelated local folders out of multiplayer and allows a matching untracked copy to sync', () => {
  const rows = localModRows([{ ...linked, installStatus: 'not_installed' }], [
    mod('Linked', linked.packageIdLower), mod('Unrelated', 'sample.extra'),
  ], new Set(), false);
  expect(rows).toHaveLength(1);
  expect(rows[0].installStatus).toBe('installed_untracked');
  expect(selectedActions(rows, new Set(rows.map(rowId))).resync).toEqual(rows);
});

it('keeps multiplayer fixes out of local search, counts and bulk actions', () => {
  const mods = [
    mod('mpCOMPAT_Animals', 'sample.animals'), mod('Renamed', 'mpcompat.research'),
    mod('Custom', 'sample.bridge'), mod('Multiplayer tools', 'sample.tools'),
  ];
  const fix = { ...linked, folderName: 'Custom', packageIdLower: 'sample.bridge' };
  const active = new Set(mods.map(m => m.packageIdLower));
  for (const entries of [[], [fix]]) {
    const local = localModRows(entries, mods, active, true, ['sample.bridge']);
    expect(local.map(row => row.packageIdLower)).toEqual(['sample.tools']);
    expect(selectedActions(local, new Set(local.map(rowId))).installed).toEqual(local);
  }
  expect(localModRows([fix], mods, active, false)).toMatchObject([
    { folderName: 'Custom', installedActive: true, installStatus: 'installed' },
  ]);
});
