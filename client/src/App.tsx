import { TexturesModal } from './components/modals/TexturesModal';
import React, { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { useModManager } from './hooks/useModManager';
import { TopBar } from './components/TopBar';
import { FilterBar } from './components/FilterBar';
import { DualModWorkspace } from './components/DualModWorkspace';
import { IssuesDrawer } from './components/modals/IssuesDrawer';
import { SortPreviewModal } from './components/modals/SortPreviewModal';
import { SaveConfigModal } from './components/modals/SaveConfigModal';
import { ModListsModal } from './components/modals/ModListsModal';
import { SavesModal } from './components/modals/SavesModal';
import { RulesModal } from './components/modals/RulesModal';
import { LogViewerModal } from './components/modals/LogViewerModal';
import { BisectModal } from './components/modals/BisectModal';
import { SettingsModal } from './components/modals/SettingsModal';

type ActiveModal =
  | null
  | { kind: 'issues'; filter?: string }
  | { kind: 'textures' }
  | { kind: 'sort' }
  | { kind: 'save' }
  | { kind: 'modlists' }
  | { kind: 'saves' }
  | { kind: 'rules' }
  | { kind: 'logs' }
  | { kind: 'bisect' }
  | { kind: 'settings' };

export const App: React.FC = () => {
  const mgr = useModManager();
  const [modal, setModal] = useState<ActiveModal>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    return (localStorage.getItem('rimwebsort-theme') as 'dark' | 'light') || 'dark';
  });
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    root.setAttribute('data-theme', theme);
    void root.offsetHeight;
    root.classList.remove('theme-switching');
    localStorage.setItem('rimwebsort-theme', theme);
  }, [theme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setModal({ kind: 'save' });
        return;
      }
      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        mgr.undo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        mgr.redo();
      } else if (e.altKey && e.key === 'ArrowUp' && mgr.selectedActive.size > 0) {
        e.preventDefault();
        mgr.moveActiveBlock([...mgr.selectedActive], 'up');
      } else if (e.altKey && e.key === 'ArrowDown' && mgr.selectedActive.size > 0) {
        e.preventDefault();
        mgr.moveActiveBlock([...mgr.selectedActive], 'down');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mgr]);

  if (mgr.loading) {
    return (
      <div className="h-full flex items-center justify-center text-sm" style={{ color: 'var(--text-secondary)' }}>
        Scanning RimWorld installation, Workshop mods, and RimSort databases...
      </div>
    );
  }

  if (mgr.error) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="text-base font-semibold" style={{ color: 'var(--danger)' }}>
          Failed to initialize RimWebSort
        </div>
        <div className="text-xs font-mono max-w-lg" style={{ color: 'var(--text-secondary)' }}>
          {mgr.error}
        </div>
        <button
          onClick={() => void mgr.reloadBootstrap()}
          className="px-4 py-2 rounded-md text-xs font-semibold cursor-pointer"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <TopBar
        gameVersion={mgr.gameVersion.full}
        activeCount={mgr.activeIds.length}
        totalModsCount={Object.keys(mgr.catalogById).length}
        diagnostics={mgr.diagnostics}
        isDirty={mgr.isDirty}
        canUndo={mgr.canUndo}
        canRedo={mgr.canRedo}
        theme={theme}
        bisect={mgr.bisect}
        onUndo={mgr.undo}
        onRedo={mgr.redo}
        onOpenSort={() => setModal({ kind: 'sort' })}
        onOpenSave={() => setModal({ kind: 'save' })}
        onLaunchGame={() =>
          void api
            .launchGame()
            .then(() => mgr.showToast('success', 'Launched RimWorld'))
            .catch((e) => mgr.showToast('error', (e as Error).message))
        }
        onOpenIssues={(filter) => setModal({ kind: 'issues', filter })}
        onOpenModLists={() => setModal({ kind: 'modlists' })}
        onOpenSaves={() => setModal({ kind: 'saves' })}
        onOpenRules={() => setModal({ kind: 'rules' })}
        onOpenLogs={() => setModal({ kind: 'logs' })}
        onOpenTextures={() => setModal({ kind: 'textures' })}
        onOpenBisect={() => setModal({ kind: 'bisect' })}
        onOpenSettings={() => setModal({ kind: 'settings' })}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onRefresh={() => void mgr.refreshAll()}
      />

      <FilterBar
        filters={mgr.filters}
        onChange={mgr.setFilters}
        allTags={mgr.allUserTags}
        searchInputRef={searchRef}
      />

      <DualModWorkspace
        activeIds={mgr.activeIds}
        filteredActiveIds={mgr.filteredActiveIds}
        inactiveIds={mgr.inactiveIds}
        catalogById={mgr.catalogById}
        diagnostics={mgr.diagnostics}
        userRules={mgr.userRules}
        modMeta={mgr.modMeta}
        selectedInactive={mgr.selectedInactive}
        selectedActive={mgr.selectedActive}
        inspectedId={mgr.inspectedId}
        gameMajorMinor={mgr.gameVersion.majorMinor}
        onSelectInactive={(id, e) => mgr.handleRowSelect('inactive', id, mgr.inactiveIds, e)}
        onSelectActive={(id, e) => mgr.handleRowSelect('active', id, mgr.filteredActiveIds, e)}
        onInspect={mgr.setInspectedId}
        onEnableMods={mgr.enableMods}
        onDisableMods={mgr.disableMods}
        onMoveBlock={mgr.moveActiveBlock}
        onReorderSingle={mgr.reorderActiveSingle}
        onClearToOfficial={mgr.clearToOfficial}
        onRevert={mgr.revertToSaved}
        onUpdateUserRules={mgr.updateUserRules}
        onUpdateModMeta={mgr.updateModMeta}
        onRefresh={mgr.refreshAll}
        onToast={mgr.showToast}
      />

      {modal?.kind === 'issues' && mgr.diagnostics && (
        <IssuesDrawer
          diagnostics={mgr.diagnostics}
          brokenFolders={mgr.brokenFolders}
          initialFilter={modal.filter || 'all'}
          onEnableMods={mgr.enableMods}
          onDisableMods={mgr.disableMods}
          onDismissReplacement={(modId) => {
            const prev = mgr.userRules.ignoredReplacements || [];
            if (!prev.includes(modId)) {
              void mgr.updateUserRules({
                ...mgr.userRules,
                ignoredReplacements: [...prev, modId],
              });
            }
          }}
          onInspect={mgr.setInspectedId}
          onRefresh={mgr.refreshAll}
          onClose={() => setModal(null)}
          onToast={mgr.showToast}
        />
      )}

      {modal?.kind === 'sort' && mgr.settings && (
        <SortPreviewModal
          activeIds={mgr.activeIds}
          initialTieBreaker={mgr.settings.tieBreaker}
          onApply={(sortedIds) => {
            mgr.commitActiveIds(sortedIds);
            mgr.showToast('success', 'Applied topological load order');
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'save' && (
        <SaveConfigModal
          activeIds={mgr.activeIds}
          savedConfig={mgr.savedConfig}
          catalogById={mgr.catalogById}
          onConfirmSave={async () => {
            await mgr.saveModsConfigNow();
          }}
          onRestored={(cfg) => {
            mgr.setSavedConfig(cfg);
            mgr.commitActiveIds(cfg.activeMods);
            mgr.showToast('success', 'Restored backup to ModsConfig.xml');
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'modlists' && (
        <ModListsModal
          modLists={mgr.modLists}
          activeIds={mgr.activeIds}
          catalogById={mgr.catalogById}
          onUpdateLists={mgr.setModLists}
          onLoadList={(ids, name) => {
            mgr.commitActiveIds(ids);
            mgr.showToast('info', `Loaded "${name}" (${ids.length} mods)`);
          }}
          onClose={() => setModal(null)}
          onToast={mgr.showToast}
        />
      )}

      {modal?.kind === 'saves' && (
        <SavesModal
          catalogById={mgr.catalogById}
          onLoadSaveMods={(ids, name) => {
            mgr.commitActiveIds(ids);
            mgr.showToast('info', `Loaded save "${name}" (${ids.length} mods)`);
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'rules' && (
        <RulesModal
          userRules={mgr.userRules}
          rimSortDbStatus={mgr.rimSortDbStatus}
          catalogById={mgr.catalogById}
          onSaveUserRules={mgr.updateUserRules}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'logs' && (
        <LogViewerModal
          onInspectMod={mgr.setInspectedId}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'textures' && (
        <TexturesModal
          mods={mgr.mods}
          activeIds={mgr.activeIds}
          catalog={mgr.catalogById}
          onRefresh={mgr.refreshAll}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'bisect' && (
        <BisectModal
          bisect={mgr.bisect}
          activeIds={mgr.activeIds}
          catalogById={mgr.catalogById}
          onUpdateBisect={mgr.setBisect}
          onApplyBatch={async (ids, saveNow) => {
            mgr.commitActiveIds(ids);
            if (saveNow) await mgr.saveModsConfigNow(ids);
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'settings' && mgr.settings && (
        <SettingsModal
          settings={mgr.settings}
          onSaved={async (next) => {
            mgr.setSettings(next);
            await mgr.refreshAll();
          }}
          onClose={() => setModal(null)}
        />
      )}

      {mgr.toast && (
        <div
          className="fixed bottom-4 right-4 z-50 px-3.5 py-2 rounded-lg border text-xs font-medium shadow-xl"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor:
              mgr.toast.kind === 'error'
                ? 'var(--danger)'
                : mgr.toast.kind === 'success'
                  ? 'var(--success)'
                  : 'var(--accent)',
            color: 'var(--text-primary)',
          }}
        >
          {mgr.toast.text}
        </div>
      )}
    </div>
  );
};
