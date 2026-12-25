import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { ContentConflict } from '#shared';
import { conflictKey, filterConflicts, type ConflictFilter } from '../utils/contentConflicts';
import { ConflictAnalyzerModal } from '../components/modals/ConflictAnalyzerModal';

const texture: ContentConflict = {
  key: 'items/test', kind: 'texture', severity: 'info', reason: 'Shared texture', likelyWinner: 'two',
  participants: [{ id: 'one', files: ['Textures/Items/Test.png'] }, { id: 'two', files: ['Textures/Items/Test.dds'] }],
};
const assembly: ContentConflict = {
  key: 'shared.dll', kind: 'assembly', severity: 'warning', reason: 'Shared filename',
  participants: [{ id: 'one', files: ['Assemblies/Shared.dll'] }, { id: 'three', files: ['Assemblies/Shared.dll'] }],
};
const catalog = { one: { name: 'Miniature Worlds' }, two: { name: 'Tiny Textures' } };
const conflicts = [texture, assembly];
const initial: ConflictFilter = { query: '', kind: 'all', showDismissed: false };

vi.mock('../hooks/useReport', () => ({
  useReport: () => ({
    report: { conflicts, warnings: ['Skipped one file'], scannedMods: 3, scannedFiles: 4, truncated: true },
    loading: false, error: null, reload: vi.fn(),
  }),
}));

it('ranks warnings first and filters evidence by participant, name, file or key', () => {
  function query(filter: Partial<ConflictFilter>) {
    return filterConflicts(conflicts, catalog, new Set(), { ...initial, ...filter }).rows.map(row => row.match);
  }
  expect(query({})).toEqual([assembly, texture]);
  expect(query({ focusId: 'two' })).toEqual([texture]);
  expect(query({ query: 'miniature', kind: 'texture' })).toEqual([texture]);
  expect(query({ query: 'TEST.dds' })).toEqual([texture]);
  expect(query({ query: 'shared.dll' })).toEqual([assembly]);
  expect(query({ query: 'three' })).toEqual([assembly]);
});

it('dismisses only the reviewed evidence and makes a changed order visible again', () => {
  const hidden = new Set([conflictKey(texture)]);
  const open = filterConflicts(conflicts, catalog, hidden, initial);
  expect(open.hidden).toBe(1);
  expect(open.rows.map(row => row.match)).toEqual([assembly]);
  const dismissed = filterConflicts(conflicts, catalog, hidden, { ...initial, showDismissed: true });
  expect(dismissed.rows.map(row => row.match)).toEqual([texture]);
  const reordered = { ...texture, participants: [...texture.participants].reverse(), likelyWinner: 'one' };
  expect(filterConflicts([reordered], catalog, hidden, initial).total).toBe(1);
});

it('shows partial scan and winner uncertainty, active positions and relative paths', () => {
  const render = (initialFocusId?: string) => renderToStaticMarkup(
    <ConflictAnalyzerModal activeIds={['one', 'two', 'three']} catalogById={catalog} dismissed={new Set()}
      initialFocusId={initialFocusId} onToggleDismissed={vi.fn()} onInspect={vi.fn()} onClose={vi.fn()} onOpenGraph={vi.fn()} />
  );
  expect(render()).toContain('cannot establish a winner');
  const html = render('two');
  for (const text of ['Partial results', 'Likely override', 'Tiny Textures', '#2', 'Textures/Items/Test.png', 'Show in graph']) {
    expect(html).toContain(text);
  }
});
