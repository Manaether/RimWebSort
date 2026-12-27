import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { DownloadQueueProvider } from '../hooks/DownloadQueueProvider';
import { TopBar } from '../components/TopBar';

it('offers the Local Mods workspace independently of Multiplayer activation', () => {
  const action = vi.fn();
  const html = renderToStaticMarkup(
    <DownloadQueueProvider>
      <TopBar
        activeView="local"
        multiplayerActive={false}
        onSelectView={action}
        gameVersion="1.6"
        activeCount={4}
        totalModsCount={10}
        diagnostics={null}
        isDirty
        theme="dark"
        bisect={null}
        onOpenSave={action}
        onLaunchGame={action}
        onOpenIssues={action}
        onOpenModLists={action}
        onOpenProfiles={action}
        onOpenSnapshots={action}
        onOpenPacks={action}
        onOpenSaves={action}
        onOpenUpdates={action}
        onOpenCategorize={action}
        onOpenLogs={action}
        onOpenGraph={action}
        onOpenConflicts={action}
        onOpenMultiplayer={action}
        onOpenWorkshop={action}
        onOpenDashboard={action}
        onOpenTextures={action}
        onOpenFrozen={action}
        onOpenBisect={action}
        onOpenSettings={action}
        onOpenAppUpdate={action}
        onToggleTheme={action}
      />
    </DownloadQueueProvider>,
  );
  expect(html).toMatch(/id="workspace-tab-mods"[^>]*aria-selected="false"/);
  expect(html).toMatch(/id="workspace-tab-local"[^>]*aria-selected="true"[^>]*aria-controls="workspace-panel-local"[^>]*tabindex="0"[^>]*>.*?Local Mods<\/button>/);
  expect(html).toMatch(/id="workspace-tab-multiplayer"[^>]*aria-selected="false"/);
});
