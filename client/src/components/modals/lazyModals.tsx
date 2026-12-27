import { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { ModalShell } from './ModalShell';

// Keep saving available if a deployment changes the on-demand chunks while
// the app is open. Reloading the page would otherwise lose the current draft.
export { SaveConfigModal } from './SaveConfigModal';
export type { UpdatesView } from './UpdatesModal';
export type { MultiplayerTab } from '../multiplayer/MultiplayerWorkspace';

function defer<P extends object>(load: () => Promise<ComponentType<P>>) {
  return lazy(async () => ({ default: await load() }));
}

export const AppUpdateModal = defer(() => import('./AppUpdateModal').then(m => m.AppUpdateModal));
export const AutoCategorizeModal = defer(() => import('./AutoCategorizeModal').then(m => m.AutoCategorizeModal));
export const BisectModal = defer(() => import('./BisectModal').then(m => m.BisectModal));
export const BulkDeleteModal = defer(() => import('./BulkDeleteModal').then(m => m.BulkDeleteModal));
export const BulkOperationsModal = defer(() => import('./BulkOperationsModal').then(m => m.BulkOperationsModal));
export const DashboardModal = defer(() => import('./DashboardModal').then(m => m.DashboardModal));
export const ConflictAnalyzerModal = defer(() => import('./ConflictAnalyzerModal').then(m => m.ConflictAnalyzerModal));
export const LocalModsCatalog = defer(() => import('../multiplayer/CompatFixesPanel').then(m => m.CompatFixesPanel));
export const DependencyGraphModal = defer(() => import('./DependencyGraphModal').then(m => m.DependencyGraphModal));
export const FrozenModsModal = defer(() => import('./FrozenModsModal').then(m => m.FrozenModsModal));
export const IssuesDrawer = defer(() => import('./IssuesDrawer').then(m => m.IssuesDrawer));
export const LaunchValidationModal = defer(() => import('./LaunchValidationModal').then(m => m.LaunchValidationModal));
export const LogViewerModal = defer(() => import('./LogViewerModal').then(m => m.LogViewerModal));
export const ModListsModal = defer(() => import('./ModListsModal').then(m => m.ModListsModal));
export const ModPacksModal = defer(() => import('./ModPacksModal').then(m => m.ModPacksModal));
export const MultiplayerWorkspace = defer(() => import('../multiplayer/MultiplayerWorkspace').then(m => m.MultiplayerWorkspace));
export const ProfilesModal = defer(() => import('./ProfilesModal').then(m => m.ProfilesModal));
export const RulesModal = defer(() => import('./RulesModal').then(m => m.RulesModal));
export const SavesModal = defer(() => import('./SavesModal').then(m => m.SavesModal));
export const SettingsModal = defer(() => import('./SettingsModal').then(m => m.SettingsModal));
export const SnapshotsModal = defer(() => import('./SnapshotsModal').then(m => m.SnapshotsModal));
export const SortPreviewModal = defer(() => import('./SortPreviewModal').then(m => m.SortPreviewModal));
export const TexturesModal = defer(() => import('./TexturesModal').then(m => m.TexturesModal));
export const UpdatesModal = defer(() => import('./UpdatesModal').then(m => m.UpdatesModal));
export const WorkshopModal = defer(() => import('./WorkshopModal').then(m => m.WorkshopModal));

interface BoundaryProps {
  onClose: () => void;
  children: ReactNode;
}

/** Mount per dialog so a failed import never takes down the workspace. */
export class ModalBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { children, onClose } = this.props;
    if (this.state.failed) {
      return (
        <ModalShell title="Could not open this tool" maxWidth="max-w-md" onClose={onClose}>
          <p role="alert" className="text-sm">
            Close this dialog and save any unsaved changes before refreshing the page.
          </p>
        </ModalShell>
      );
    }

    return (
      <Suspense fallback={
        <ModalShell title="Opening tool" maxWidth="max-w-md" onClose={onClose}>
          <p role="status" className="text-sm">Loading…</p>
        </ModalShell>
      }>
        {children}
      </Suspense>
    );
  }
}
