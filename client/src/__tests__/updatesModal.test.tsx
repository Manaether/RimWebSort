import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { UpdatesModal, type UpdatesView } from '../components/modals/UpdatesModal';

vi.mock('../hooks/useReport', () => ({
  useReport: () => ({
    report: {
      lastLaunchAt: '2026-01-01T10:00:00Z',
      sinceLastLaunch: [
        { name: 'UpdatedMod', kind: 'upstream_update' },
        { name: 'EditedMod', kind: 'local_edit' },
      ],
      sincePreviousScan: [{ name: 'RemovedMod', kind: 'removed' }],
      historyByPackageId: {},
    },
  }),
}));

function render(initialView?: UpdatesView) {
  return renderToStaticMarkup(
    <UpdatesModal initialView={initialView} activeSet={new Set()} catalogById={{}}
      onInspect={vi.fn()} onRefresh={vi.fn()} onClose={vi.fn()} />
  );
}

it('opens the previous scan independently of launch changes', () => {
  const html = render({ scope: 'sinceScan' });
  expect(html).toContain('RemovedMod');
  expect(html).not.toContain('UpdatedMod');
  expect(html).not.toContain('EditedMod');
});

it('limits launch changes to the chosen dashboard category', () => {
  const html = render({ scope: 'sinceLaunch', filter: 'local_edit' });
  expect(html).toContain('EditedMod');
  expect(html).not.toContain('UpdatedMod');
  expect(html).not.toContain('RemovedMod');
});

it('keeps the unfiltered launch view for direct opens', () => {
  const html = render();
  expect(html).toContain('UpdatedMod');
  expect(html).toContain('EditedMod');
  expect(html).not.toContain('RemovedMod');
});
