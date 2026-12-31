import { checkLaunch } from './services/frozenMods';
import { localMetrics, type ToolId } from './services/localMetrics';
import { COLONY_TOGETHER_WORKSHOP_ID, MULTIPLAYER_PACKAGE_ID, type LaunchCheck } from '#shared';
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { useModManager } from './hooks/useModManager';
import { TopBar, type WorkspaceView } from './components/TopBar';
import { DiagnosticsFooter } from './components/DiagnosticsFooter';
import { ModListFileDrop } from './components/ModListFileDrop';
import { readModListXml, type XmlListDraft } from './services/modListXml';
import { FilterBar } from './components/FilterBar';
import { DualModWorkspace } from './components/DualModWorkspace';
import { ActivityCard, ActivityPopup } from './components/ActivityPopup';
import { DownloadQueueProvider } from './hooks/DownloadQueueProvider';
import { isWorkshopTab } from './components/WorkshopNavigation';
import type { GraphEvidence } from './components/modals/DependencyGraphModal';
import {
  AppUpdateModal, AutoCategorizeModal, BisectModal, ConflictAnalyzerModal, DashboardModal, DependencyGraphModal, FrozenModsModal,
  IssuesDrawer, LaunchValidationModal, LocalModsCatalog, LogViewerModal, ModalBoundary, ModListsModal, ModPacksModal,
  MultiplayerWorkspace, ProfilesModal, RulesModal, SaveConfigModal, SavesModal, SettingsModal,
  SnapshotsModal, SortPreviewModal, TexturesModal, UpdatesModal, WorkshopModal,
  type MultiplayerTab, type UpdatesView,
} from './components/modals/lazyModals';
import { evaluateLaunchValidation, runLaunchAction } from './utils/launchValidation';
import { DEFAULT_PROFILE_ID } from './utils/modGroups';

type ActiveModal =
  | null
  | { kind: 'issues'; filter?: string }
  | { kind: 'frozen'; modKey?: string }
  | { kind: 'launch'; check?: LaunchCheck; copyError?: string }
  | { kind: 'waiting'; message: string }
  | { kind: 'updates'; view?: UpdatesView }
  | { kind: 'sort' | 'conflicts'; focusId?: string }
  | { kind: 'graph'; evidence?: GraphEvidence }
  | { kind: 'textures'; storage?: boolean }
  | { kind: 'modlists'; initialXml?: XmlListDraft }
  | { kind: Exclude<ToolId, 'issues' | 'frozen' | 'launch' | 'updates' | 'sort' | 'conflicts' | 'graph' | 'textures' | 'multiplayer' | 'modlists'> };

export const App: React.FC = () => (
  <DownloadQueueProvider>
    <Workspace />
  </DownloadQueueProvider>
);

const Workspace: React.FC = () => {
  const mgr = useModManager();
  const [modal, setModal] = useState<ActiveModal>(null);
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('mods');
  const [mpInitialTab, setMpInitialTab] = useState<MultiplayerTab>('compat');
  const [dismissedConflicts, setDismissedConflicts] = useState(() => new Set<string>());
  const tool = modal?.kind;
  useEffect(() => {
    if (tool && tool !== 'waiting') localMetrics.record(tool);
  }, [tool]);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    return (localStorage.getItem('rimwebsort-theme') as 'dark' | 'light') || 'dark';
  });
  const searchRef = useRef<HTMLInputElement>(null);

  // Hooks must run unconditionally: keep this above the loading/error early returns.
  const installedWorkshopIds = useMemo(
    () => new Set(mgr.mods.map(m => m.workshopId).filter((id): id is string => !!id)),
    [mgr.mods],
  );
  const multiplayerActive = useMemo(() => {
    if (mgr.activeSet.has(MULTIPLAYER_PACKAGE_ID)) return true;
    return mgr.mods.some(
      (m) => m.workshopId === COLONY_TOGETHER_WORKSHOP_ID && mgr.activeSet.has(m.packageIdLower)
    );
  }, [mgr.mods, mgr.activeSet]);

  const openMultiplayerView = (initialTab: MultiplayerTab) => {
    setMpInitialTab(initialTab);
    setModal(null);
    if (workspaceView !== 'multiplayer') localMetrics.record('multiplayer');
    setWorkspaceView('multiplayer');
  };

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
      if (modal) return;
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && searchRef.current) {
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
  }, [mgr, modal]);

  if (mgr.loading) {
    return (
      <div className="h-full flex items-center justify-center text-sm" style={{ color: 'var(--text-secondary)' }}>
        <ActivityCard label="Scanning RimWorld, Workshop mods and RimSort databases…" />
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

  const validateLaunch = (savedActiveIds = mgr.savedConfig.activeMods, activeIds = mgr.activeIds) => evaluateLaunchValidation({
    activeIds,
    savedActiveIds,
    diagnostics: mgr.diagnostics,
    bisectActive: Boolean(mgr.bisect?.active),
  });
  const launchReport = modal?.kind === 'launch' ? validateLaunch(modal.check?.savedIds) : null;

  async function openLibraryDialog(kind: 'profiles' | 'snapshots' | 'packs') {
    setModal({ kind: 'waiting', message: 'Saving pending edits…' });
    try {
      await mgr.flushEditor();
      setModal({ kind });
    } catch (error) {
      setModal(null);
      mgr.showToast('error', 'Could not save pending edits. ' + (error as Error).message);
    }
  }

  async function checkAndLaunch(ids = mgr.activeIds) {
    localMetrics.record('run');
    setModal({ kind: 'waiting', message: 'Checking installed copies…' });
    let check: LaunchCheck;
    try {
      check = await checkLaunch(ids);
      if (check.issues.length || validateLaunch(check.savedIds, ids).shouldPrompt) {
        setModal({ kind: 'launch', check });
        return;
      }
    } catch (error) {
      setModal({ kind: 'launch', copyError: (error as Error).message });
      return;
    }
    try {
      setModal({ kind: 'waiting', message: 'Launching RimWorld…' });
      await api.launchGame(check.savedToken);
      mgr.showToast('success', 'Launched RimWorld');
    } catch (error) {
      mgr.showToast('error', (error as Error).message);
    } finally {
      setModal(null);
    }
  }

  async function launchReviewed(choice: 'save_and_launch' | 'launch_saved') {
    const check = modal?.kind === 'launch' ? modal.check : undefined;
    if (!check) return { ok: false, stage: 'launch', error: 'Run the copy check again.' } as const;
    const result = await runLaunchAction(choice, {
      save: () => mgr.saveModsConfigNow(mgr.activeIds, check),
      launch: () => api.launchGame(choice === 'save_and_launch' ? check.draftToken : check.savedToken),
    });
    if (result.ok) {
      setModal(null);
      mgr.showToast('success', 'Launched RimWorld');
    }
    return result;
  }

  const restoreProps = {
    activeIds: mgr.activeIds,
    groups: mgr.activeProfileGroups,
    catalogById: mgr.catalogById,
    onToast: mgr.showToast,
    onClose: () => setModal(null),
    onApplied: async () => {
      setModal(null);
      await mgr.reloadBootstrap();
      mgr.showToast('success', 'Configuration applied. Previous draft saved in Snapshots.');
    },
  };

  const catalogWorkspaceProps = {
    mods: mgr.mods,
    activeIds: mgr.activeIds,
    catalogById: mgr.catalogById,
    onSettingsSaved: mgr.setSettings,
    onRefresh: mgr.refreshAll,
    onInspect: (id: string) => {
      mgr.setInspectedId(id);
      setWorkspaceView('mods');
    },
    onEnableMods: mgr.enableMods,
    onDisableMods: mgr.disableMods,
    onToast: mgr.showToast,
  };

  const openIssues = (filter?: string) => setModal({ kind: 'issues', filter });
  const workspace = (
    <div className="relative flex-1 min-h-0 flex flex-col overflow-y-auto">
      {!modal && (
        <ModListFileDrop onFiles={async files => {
          try {
            const initialXml = await readModListXml(files);
            setModal(current => current ?? { kind: 'modlists', initialXml });
          } catch (error) {
            mgr.showToast('error', (error as Error).message);
          }
        }} />
      )}
      <TopBar
        activeView={workspaceView}
        multiplayerActive={multiplayerActive}
        onSelectView={(view) => {
          if (view === 'multiplayer') openMultiplayerView('compat');
          else setWorkspaceView(view);
        }}
        gameVersion={mgr.gameVersion.full}
        activeCount={mgr.activeIds.length}
        totalModsCount={Object.keys(mgr.catalogById).length}
        diagnostics={mgr.diagnostics}
        isDirty={mgr.isDirty}
        theme={theme}
        bisect={mgr.bisect}
        onOpenSave={() => setModal({ kind: 'save' })}
        onLaunchGame={() => checkAndLaunch()}
        onOpenProfiles={() => openLibraryDialog('profiles')}
        onOpenSnapshots={() => openLibraryDialog('snapshots')}
        onOpenIssues={openIssues}
        onOpenModLists={() => setModal({ kind: 'modlists' })}
        onOpenPacks={() => openLibraryDialog('packs')}
        onOpenSaves={() => setModal({ kind: 'saves' })}
        onOpenUpdates={() => setModal({ kind: 'updates' })}
        onOpenCategorize={() => setModal({ kind: 'categorize' })}
        onOpenLogs={() => setModal({ kind: 'logs' })}
        onOpenGraph={() => setModal({ kind: 'graph' })}
        onOpenConflicts={() => setModal({ kind: 'conflicts' })}
        onOpenMultiplayer={() => openMultiplayerView('audit')}
        onOpenWorkshop={kind => setModal({ kind })}
        onOpenDashboard={() => setModal({ kind: 'dashboard' })}
        onOpenTextures={() => setModal({ kind: 'textures' })}
        onOpenFrozen={() => setModal({ kind: 'frozen' })}
        onOpenBisect={() => setModal({ kind: 'bisect' })}
        onOpenSettings={() => setModal({ kind: 'settings' })}
        onOpenAppUpdate={() => setModal({ kind: 'appUpdate' })}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />

      <div
        id="workspace-panel-local"
        role="tabpanel"
        aria-labelledby="workspace-tab-local"
        hidden={workspaceView !== 'local'}
        tabIndex={0}
        className="flex-1 min-h-0 overflow-y-auto"
      >
        {workspaceView === 'local' && mgr.settings && (
          <main className="max-w-7xl mx-auto space-y-3 p-4 text-xs">
            <h2 className="text-sm font-bold">Local Mods</h2>
            <Suspense fallback={<div role="status">Loading Local Mods…</div>}>
              <LocalModsCatalog
                {...catalogWorkspaceProps}
                settings={mgr.settings}
                scope="local"
                visible
              />
            </Suspense>
          </main>
        )}
      </div>

      <div
        id="workspace-panel-multiplayer"
        role="tabpanel"
        aria-labelledby="workspace-tab-multiplayer"
        hidden={workspaceView !== 'multiplayer'}
        tabIndex={0}
        className={workspaceView === 'multiplayer' ? 'flex flex-col flex-1 min-h-0' : undefined}
      >
        {workspaceView === 'multiplayer' && mgr.settings && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                Loading Multiplayer workspace...
              </div>
            }
          >
            <MultiplayerWorkspace
              {...catalogWorkspaceProps}
              initialTab={mpInitialTab}
              settings={mgr.settings}
              onApplyOrder={mgr.commitActiveIds}
            />
          </Suspense>
        )}
      </div>

      <div
        id="workspace-panel-mods"
        role="tabpanel"
        aria-labelledby="workspace-tab-mods"
        hidden={workspaceView !== 'mods'}
        tabIndex={0}
        className={workspaceView === 'mods' ? 'flex flex-col flex-1 min-h-0' : undefined}
      >
        {workspaceView === 'mods' && (
          <>
            <FilterBar
              onRefresh={mgr.refreshAll}
              filters={mgr.filters}
              onChange={mgr.setFilters}
              allTags={mgr.allUserTags}
              searchInputRef={searchRef}
              parsedSearch={mgr.parsedSearch}
              unknownSources={mgr.unknownSearchSources}
            />

            <DualModWorkspace
              onFreeze={mod => setModal({ kind: 'frozen', modKey: mod.modKey })}
              inactiveSort={mgr.filters.inactiveSort}
              onInactiveSortChange={(inactiveSort) => mgr.setFilters({ ...mgr.filters, inactiveSort })}
              canUndo={mgr.canUndo}
              canRedo={mgr.canRedo}
              onUndo={mgr.undo}
              onRedo={mgr.redo}
              onOpenSort={() => setModal({ kind: 'sort' })}
              onOpenRules={() => setModal({ kind: 'rules' })}
              activeIds={mgr.activeIds}
              filteredActiveIds={mgr.filteredActiveIds}
              inactiveIds={mgr.inactiveIds}
              catalogById={mgr.catalogById}
              diagnostics={mgr.diagnostics}
              userRules={mgr.userRules}
              modMeta={mgr.modMeta}
              allTags={mgr.allUserTags}
              hasActiveFilter={mgr.hasActiveFilter}
              selectedInactive={mgr.selectedInactive}
              selectedActive={mgr.selectedActive}
              manuallyEnabledIds={mgr.manuallyEnabledIds}
              inspectedId={mgr.inspectedId}
              gameMajorMinor={mgr.gameVersion.majorMinor}
              onSelectInactive={(id, e) => mgr.handleRowSelect('inactive', id, mgr.inactiveIds, e)}
              onSelectActive={(id, e) => mgr.handleRowSelect('active', id, mgr.filteredActiveIds, e)}
              onInspect={mgr.setInspectedId}
              onEnableMods={mgr.enableMods}
              onDisableMods={mgr.disableMods}
              onApplySmartActivation={mgr.applySmartActivation}
              onApplySmartDeactivation={mgr.applySmartDeactivation}
              onMoveBlock={mgr.moveActiveBlock}
              onReorderActive={mgr.reorderActive}
              onClearToOfficial={mgr.clearToOfficial}
              onRevert={mgr.revertToSaved}
              onUpdateUserRules={mgr.updateUserRules}
              onUpdateModMeta={mgr.updateModMeta}
              onBatchUpdateModMeta={mgr.batchUpdateModMeta}
              onToggleFavorite={mgr.toggleFavorite}
              onUpdateProtection={mgr.updateModProtection}
              activeGroups={mgr.activeProfileGroups}
              onCreateGroup={mgr.createGroup}
              onRenameGroup={mgr.renameGroup}
              onDeleteGroup={mgr.deleteGroup}
              onToggleGroupCollapsed={mgr.toggleGroupCollapsed}
              onSetAllGroupsCollapsed={mgr.setAllGroupsCollapsed}
              onAssignModsToGroup={mgr.assignModsToGroup}
              onRemoveModsFromGroups={mgr.removeModsFromGroups}
              onRefresh={mgr.refreshAll}
              onToast={mgr.showToast}
            />
          </>
        )}
      </div>

      <ModalBoundary key={isWorkshopTab(tool) ? 'workshop' : tool} onClose={() => setModal(null)}>
        {modal?.kind === 'issues' && mgr.diagnostics && (
          <IssuesDrawer
            // Remount when the entry filter changes: initialFilter only seeds state.
            key={`issues-${modal.filter || 'all'}`}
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
            pinnedIds={[...mgr.pinnedIds]}
            catalogById={mgr.catalogById}
            initialFocusId={modal.focusId}
            onApply={mgr.applySort}
            onUndoRuleChange={mgr.undoSortRules}
            onOpenGraph={ids => setModal({ kind: 'graph', evidence: { type: 'cycle', ids } })}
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

        {modal?.kind === 'waiting' && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/65">
            <ActivityCard label={modal.message} />
          </div>
        )}
        {modal?.kind === 'profiles' && <ProfilesModal {...restoreProps} profileId={mgr.playthroughId} />}
        {modal?.kind === 'snapshots' && <SnapshotsModal {...restoreProps} gameVersion={mgr.gameVersion.full} />}

        {modal?.kind === 'modlists' && (
          <ModListsModal
            initialXml={modal.initialXml}
            modLists={mgr.modLists}
            activeIds={mgr.activeIds}
            catalogById={mgr.catalogById}
            savedConfig={mgr.savedConfig}
            currentGameVersion={mgr.gameVersion.full}
            diagnostics={mgr.diagnostics}
            onUpdateLists={mgr.setModLists}
            onRefresh={mgr.refreshAll}
            onSynced={mgr.loadSyncedDraft}
            onLoadList={(ids, name) => {
              const matched = mgr.modLists.find(
                (l) => l.name === name && l.activeMods.length === ids.length
              );
              if (mgr.playthroughId === DEFAULT_PROFILE_ID) mgr.setActiveProfileId(matched?.id || DEFAULT_PROFILE_ID);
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
            activeIds={mgr.activeIds}
            currentGameVersion={mgr.gameVersion.full}
            diagnostics={mgr.diagnostics}
            onLoadSaveMods={(ids, name) => {
              mgr.commitActiveIds(ids);
              mgr.showToast('info', `Loaded save "${name}" (${ids.length} mods)`);
            }}
            onToast={mgr.showToast}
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

        {modal?.kind === 'conflicts' && (
          <ConflictAnalyzerModal
            activeIds={mgr.activeIds}
            catalogById={mgr.catalogById}
            initialFocusId={modal.focusId}
            dismissed={dismissedConflicts}
            onToggleDismissed={id => setDismissedConflicts(prev => {
              const next = new Set(prev);
              if (!next.delete(id)) next.add(id);
              return next;
            })}
            onOpenGraph={(ids, key) => setModal({ kind: 'graph', evidence: { type: 'conflict', ids, key } })}
            onInspect={id => { mgr.setInspectedId(id); setModal(null); }}
            onClose={() => setModal(null)}
          />
        )}

        {modal?.kind === 'graph' && (
          <DependencyGraphModal
            activeIds={mgr.activeIds}
            focusIds={modal.evidence?.ids ?? [...mgr.selectedActive, ...mgr.selectedInactive]}
            evidence={modal.evidence}
            onExplain={focusId => setModal({ kind: 'sort', focusId })}
            onAnalyze={focusId => setModal({ kind: 'conflicts', focusId })}
            onInspect={mgr.setInspectedId}
            onClose={() => setModal(null)}
          />
        )}

        {modal?.kind === 'frozen' && (
          <FrozenModsModal
            mods={mgr.mods}
            activeIds={mgr.activeIds}
            initialModKey={modal.modKey}
            onRefresh={mgr.refreshAll}
            onClose={() => setModal(null)}
            onToast={mgr.showToast}
          />
        )}

        {modal?.kind === 'textures' && (
          <TexturesModal
            initialStorage={modal.storage}
            mods={mgr.mods}
            activeIds={mgr.activeIds}
            catalog={mgr.catalogById}
            onRefresh={mgr.refreshAll}
            onClose={() => setModal(null)}
          />
        )}

        {modal?.kind === 'dashboard' && (
          <DashboardModal
            catalogById={mgr.catalogById}
            activeIds={mgr.activeIds}
            brokenFolderCount={mgr.brokenFolders.length}
            diagnostics={mgr.diagnostics}
            onClose={() => setModal(null)}
            onOpenIssues={openIssues}
            onOpenGraph={() => setModal({ kind: 'graph' })}
            onOpenConflicts={() => setModal({ kind: 'conflicts' })}
            onOpenSort={() => setModal({ kind: 'sort' })}
            onOpenUpdates={(view) => setModal({ kind: 'updates', view })}
            onOpenStorage={() => setModal({ kind: 'textures', storage: true })}
          />
        )}

        {modal?.kind === 'bisect' && (
          <BisectModal
            bisect={mgr.bisect}
            activeIds={mgr.activeIds}
            catalogById={mgr.catalogById}
            onUpdateBisect={mgr.setBisect}
            onApplyBatch={async (ids, launch) => {
              mgr.commitActiveIds(ids);
              if (launch) await checkAndLaunch(ids);
            }}
            onClose={() => setModal(null)}
          />
        )}

        {modal?.kind === 'updates' && (
          <UpdatesModal
            initialView={modal.view}
            activeSet={mgr.activeSet}
            catalogById={mgr.catalogById}
            onInspect={mgr.setInspectedId}
            onRefresh={mgr.refreshAll}
            onClose={() => setModal(null)}
          />
        )}

        {modal?.kind === 'packs' && (
          <ModPacksModal
            packs={mgr.modPacks}
            groups={mgr.activeProfileGroups}
            gameVersion={mgr.gameVersion.full}
            activeIds={mgr.activeIds}
            selectedIds={[...mgr.selectedActive, ...mgr.selectedInactive]}
            catalogById={mgr.catalogById}
            modMeta={mgr.modMeta}
            onSavePacks={mgr.saveModPacks}
            onApplyActiveIds={(ids, toastText) => {
              mgr.commitActiveIds(ids);
              mgr.showToast('success', toastText);
            }}
            onClose={() => setModal(null)}
            onToast={mgr.showToast}
          />
        )}

        {modal?.kind === 'categorize' && (
          <AutoCategorizeModal
            mods={mgr.mods}
            activeSet={mgr.activeSet}
            selectedIds={[...mgr.selectedActive, ...mgr.selectedInactive]}
            modMeta={mgr.modMeta}
            onBatchUpdateModMeta={mgr.batchUpdateModMeta}
            onToast={mgr.showToast}
            onClose={() => setModal(null)}
          />
        )}

        {modal?.kind === 'launch' && launchReport && (
          <LaunchValidationModal
            copyIssues={modal.check?.issues ?? []}
            copyError={modal.copyError}
            onReviewCopies={() => setModal({ kind: 'frozen' })}
            report={launchReport}
            catalogById={mgr.catalogById}
            onSaveAndLaunch={() => launchReviewed('save_and_launch')}
            onLaunchSaved={() => launchReviewed('launch_saved')}
            onReviewIssues={() => setModal({ kind: 'issues', filter: 'errors' })}
            onClose={() => setModal(null)}
          />
        )}

        {isWorkshopTab(tool) && (
          <WorkshopModal
            active={tool}
            onSelect={kind => setModal({ kind })}
            installedWorkshopIds={installedWorkshopIds}
            onClose={() => setModal(null)}
            onToast={mgr.showToast}
          />
        )}

        {modal?.kind === 'settings' && mgr.settings && (
          <SettingsModal
            settings={mgr.settings}
            gitCheckout={mgr.gitCheckout}
            onSaved={async (next) => {
              mgr.setSettings(next);
              await mgr.refreshAll();
            }}
            onOpenAppUpdate={() => setModal({ kind: 'appUpdate' })}
            onClose={() => setModal(null)}
          />
        )}

        {modal?.kind === 'appUpdate' && (
          <AppUpdateModal
            isDirty={mgr.isDirty}
            onToast={mgr.showToast}
            onClose={() => setModal(null)}
          />
        )}
      </ModalBoundary>

      {modal?.kind !== 'waiting' && <ActivityPopup />}
      {mgr.toast && (
        <div
          role={mgr.toast.kind === 'error' ? 'alert' : 'status'}
          className="fixed bottom-12 right-4 z-50 max-w-[calc(100vw-2rem)] px-3.5 py-2 rounded-lg border text-xs font-medium shadow-xl"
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

  return (
    <div className="h-full flex flex-col">
      {workspace}
      {mgr.diagnostics && <DiagnosticsFooter counts={mgr.diagnostics.counts} onOpenIssues={openIssues} />}
    </div>
  );
};
