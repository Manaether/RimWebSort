import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { DiagnosticsResult } from '../types';
import { IssuesDrawer } from '../components/modals/IssuesDrawer';

function fixtureDiagnostics(): DiagnosticsResult {
  return {
    issues: [],
    counts: {
      errors: 0, warnings: 0, info: 0, missingDeps: 0, inactiveDeps: 0,
      outdated: 0, incompatibilities: 0, loadOrder: 0, duplicates: 0, replacements: 0,
    },
    issuesByMod: {},
    versionStatusByMod: {},
    missingDeps: [],
    inactiveDeps: [],
    transitiveInactiveDeps: [],
    dependentsByMod: {},
    replacementsByMod: {},
  };
}

const brokenFolders = [{ folderName: 'BadMod', reason: 'Missing About.xml', source: 'official' as const, path: 'Data/BadMod' }];

function render(props: Partial<React.ComponentProps<typeof IssuesDrawer>>) {
  return renderToStaticMarkup(
    <IssuesDrawer
      diagnostics={fixtureDiagnostics()}
      brokenFolders={[]}
      onEnableMods={vi.fn()}
      onDisableMods={vi.fn()}
      onInspect={vi.fn()}
      onClose={vi.fn()}
      onToast={vi.fn()}
      {...props}
    />
  );
}

it('opens on the broken folders tab for the broken entry token', () => {
  const html = render({ initialFilter: 'broken', brokenFolders });
  expect(html).toContain('BadMod');
  expect(html).not.toContain('No issues in this category.');
});

it('treats broken as a tab token rather than an issue category', () => {
  const diagnostics = fixtureDiagnostics();
  diagnostics.issues.push({
    id: 'a', modId: 'a', modName: 'A', category: 'unknown_active', severity: 'error', message: 'A is missing',
  });
  const html = render({ initialFilter: 'broken', diagnostics });
  expect(html).toContain('A is missing');
});

it('reflects the active duplicate filter in the selector', () => {
  expect(render({ initialFilter: 'duplicate' })).toMatch(/<option[^>]*value="duplicate"[^>]*selected/);
});

it('opens on the issues tab by default', () => {
  expect(render({})).toContain('No issues in this category.');
});
