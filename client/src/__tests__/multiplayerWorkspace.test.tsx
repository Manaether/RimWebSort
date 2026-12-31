import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { MultiplayerWorkspace } from '../components/multiplayer/MultiplayerWorkspace';

it('offers the dedicated server launcher even with an empty multiplayer draft', () => {
  const action = vi.fn();
  const html = renderToStaticMarkup(
    <MultiplayerWorkspace
      activeIds={[]}
      mods={[]}
      catalogById={{}}
      settings={{
        rimWorldPath: '',
        workshopPath: '',
        localModsPath: '',
        configPath: '',
        savesPath: '',
        playerLogPath: '',
        rimSortDataPath: '',
        useRimSortDbs: false,
        launchMode: 'steam',
        launchArgs: '',
        tieBreaker: 'preserveOrder',
        mpCompatRepos: [],
      }}
      onSettingsSaved={action}
      onRefresh={vi.fn(async () => {})}
      onInspect={action}
      onEnableMods={action}
      onDisableMods={action}
      onApplyOrder={action}
      onToast={action}
    />,
  );
  const launcher = html.match(/<button[^>]*title="[^"]*dedicated server launcher[^"]*"[^>]*>.*?Launch server<\/button>/);
  expect(launcher).not.toBeNull();
  expect(launcher?.[0]).not.toMatch(/\sdisabled=""/);
});
