import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { BrokenFolders } from '../components/modals/BrokenFolders';
import { ModListsModal } from '../components/modals/ModListsModal';
import { SortPreviewModal } from '../components/modals/SortPreviewModal';

it('renders actions for eligible broken folders only', () => {
  const folder = { folderName: 'Test', reason: 'Missing About.xml' };
  const html = renderToStaticMarkup(
    <BrokenFolders onToast={vi.fn()} brokenFolders={[
      { ...folder, source: 'official', path: 'Data/Test' },
      { ...folder, source: 'local', path: 'Mods/Test' },
    ]} />
  );
  expect(html.match(/Delete Folder/g)).toHaveLength(1);
});

it('renders the list editor and every export option', () => {
  const html = renderToStaticMarkup(
    <ModListsModal activeIds={['a']} catalogById={{}} modLists={[]}
      onLoadList={vi.fn()} onSynced={vi.fn(async () => {})}
      onToast={vi.fn()} onUpdateLists={vi.fn()} onClose={vi.fn()} />
  );
  for (const label of ['Import XML', 'Markdown + Steam Links', 'ModsConfig XML', 'Workshop IDs', 'Plain Text']) {
    expect(html).toContain(label);
  }
});

it('renders sort options with the saved preference selected', () => {
  const html = renderToStaticMarkup(
    <SortPreviewModal activeIds={[]} initialTieBreaker="alphabetical" onApply={vi.fn()} onClose={vi.fn()} />
  );
  expect(html).toContain('value="preserveOrder"');
  expect(html).toMatch(/value="alphabetical" selected/);
});
