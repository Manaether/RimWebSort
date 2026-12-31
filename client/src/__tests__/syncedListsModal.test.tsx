import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { SyncListReview } from '#shared';
import { ModListsModal } from '../components/modals/ModListsModal';
import { SyncReview, SyncProgress } from '../components/modals/SyncReview';

const listCommit = 'a'.repeat(40);
const review: SyncListReview = {
  name: 'Campaign',
  commit: listCommit,
  mods: [
    { packageId: 'ludeon.rimworld', name: 'Core', source: 'official' },
    { packageId: 'workshop.mod', name: 'Workshop Example', source: 'workshop', workshopId: '123' },
    {
      packageId: 'local.mod', name: 'Local Example', source: 'local',
      repo: 'author/mods', branch: 'main', folderName: 'LocalMod', commit: 'b'.repeat(40),
    },
  ],
  subscribe: ['123'],
  download: ['123'],
  sources: [{ source: 'local', repo: 'author/mods', branch: 'main', change: 'add' }],
  installs: [{
    folderName: 'LocalMod', repo: 'author/mods', branch: 'main', commit: 'b'.repeat(40),
    replacing: true, trust: 'unverified', destination: 'Mods/LocalMod',
    files: [{ name: 'Assemblies/A.dll', sha256: 'c'.repeat(64), size: 1024, kind: 'managed' }],
  }],
  warnings: ['Recording unavailable'],
};

it('makes synced lists available from the mod list dialog', () => {
  const action = vi.fn();
  const html = renderToStaticMarkup(
    <ModListsModal modLists={[]} activeIds={[]} catalogById={{}}
      onUpdateLists={action} onLoadList={action} onSynced={vi.fn(async () => {})}
      onClose={action} onToast={action} />,
  );
  expect(html).toMatch(/<button[^>]*aria-label="Synced lists"/);
});

it('shows the reviewed order, draft extras, source trust and assembly details', () => {
  const html = renderToStaticMarkup(
    <SyncReview review={review} activeIds={['Ludeon.RimWorld', 'retired.mod']} catalogById={{}} />,
  );
  expect(html).toContain(listCommit);
  expect(html).toMatch(/Core.*Workshop Example.*Local Example/);
  expect(html).toContain('retired.mod');
  expect(html).toContain('author/mods');
  expect(html).toContain('Unverified');
  expect(html).toContain('Assemblies/A.dll');
  expect(html).toContain('Recording unavailable');
});

it('reports determinate counts only when the current phase has a known total', () => {
  const job = { id: 'one', state: 'running', phase: 'download', done: 0, total: 0, detail: 'Steam is getting ready' } as const;
  const unknown = renderToStaticMarkup(<SyncProgress job={job} />);
  expect(unknown).toContain('Steam is getting ready');
  expect(unknown).toMatch(/<progress[^>]*>/);
  expect(unknown).not.toMatch(/<progress[^>]*value=/);
  const known = renderToStaticMarkup(<SyncProgress job={{ ...job, done: 2, total: 4 }} />);
  expect(known).toContain('2 of 4');
  expect(known).toMatch(/<progress[^>]*value="2"/);
});
