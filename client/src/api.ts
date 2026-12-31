import { runActivity } from './services/activity';
import type { SyncListLocation, SyncListSubscription, SyncListJob, SyncListManifest } from '#shared';
import type { LocalRemovalTarget, LocalRemovalPreview, LocalRemovalResponse } from '#shared';
import { LibraryStream, localFetch } from './services/session';
import type {
  LaunchCheck,
  AppSettings,
  AppUpdateApplyResponse,
  AppUpdateStatus,
  TextureOverview,
  TextureOptions,
  StorageReport,
  TextureAction,
  TextureProgress,
  FolderKind,
  FrozenRevision,
  BisectOutcome,
  BackupEntry,
  BisectSession,
  BootstrapResponse,
  ColonyTogetherHostSettingsResponse,
  ColonyTogetherReport,
  MpCompatCatalogResponse,
  MpCompatInstallRequest,
  MpCompatInstallResponse,
  MpCompatRepoSource,
  MultiplayerManifest,
  RefreshResponse,
  SteamUgcRequest,
  SteamUgcResponse,
  SteamUgcItemResult,
  DeleteModRequest,
  SortOption,
  ExportFormat,
  DependencyGraphResponse,
  DiagnosticsResult,
  ModGroupsByProfile,
  ModListEntry,
  ModListWorkshopPlan,
  ModPack,
  ModUpdateReport,
  ModsConfigData,
  ModUserMeta,
  ParsedLogResult,
  SaveFileSummary,
  SortPreviewResult,
  ContentConflictReport,
  LocalSortRule,
  UserRulesFile,
  WorkshopBrowseResponse,
  WorkshopDownloadResponse,
  WorkshopItemStateResponse,
  WorkshopSubscribedResponse,
  WorkshopSyncResponse,
} from './types';

import { localMetrics } from './services/localMetrics';

export class ApiError extends Error {
  constructor(message: string, readonly results: SteamUgcItemResult[] = []) {
    super(message);
  }
}

export function request<T>(url: string, init?: RequestInit): Promise<T> {
  return localMetrics.measure(url, () => requestJson<T>(url, init), init?.method);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await localFetch(url, init);
  if (!res.ok) {
    let results: SteamUgcItemResult[] = [];
    let msg = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string; results?: SteamUgcItemResult[] };
      if (Array.isArray(data.results)) results = data.results;
      if (data.error) msg = data.error;
    } catch {
      // ignore parse failure
    }
    throw new ApiError(msg, results);
  }
  return (await res.json()) as T;
}

export function foreground<T>(label: string | undefined, url: string, init?: RequestInit): Promise<T> {
  const send = () => request<T>(url, init);
  return label ? runActivity(label, send, { signal: init?.signal }) : send();
}

export const api = {
  storage: (signal: AbortSignal) => request<StorageReport>('/api/storage', { signal }),
  scanTextures: (modKeys: string[], signal: AbortSignal, options?: TextureOptions) =>
    request<TextureOverview>('/api/textures/scan', {
      method: 'POST', body: JSON.stringify({ modKeys, options }), signal,
    }),
  processTextures: (action: TextureAction, modKeys: string[], options?: TextureOptions) =>
    foreground<TextureProgress>('Starting texture job…', '/api/textures/job', {
      method: 'POST', body: JSON.stringify({ action, modKeys, options }),
    }),
  textureProgress: () => request<TextureProgress | null>('/api/textures/job'),
  cancelTextures: () => foreground<TextureProgress | null>('Cancelling texture job…', '/api/textures/cancel', { method: 'POST' }),

  bootstrap: () => request<BootstrapResponse>('/api/bootstrap'),
  refresh: (fromWatcher = false) =>
    request<RefreshResponse>(fromWatcher ? '/api/refresh?auto=1' : '/api/refresh', { method: 'POST' }),
  libraryEvents: () => new LibraryStream(),
  previewUrl: (modKey: string) => `/api/preview/${encodeURIComponent(modKey)}`,

  diagnostics: (activeIds: string[]) =>
    request<DiagnosticsResult>('/api/diagnostics', {
      method: 'POST',
      body: JSON.stringify({ activeIds }),
    }),

  dependencyGraph: (activeIds: string[], signal?: AbortSignal) =>
    request<DependencyGraphResponse>('/api/dependency-graph', {
      method: 'POST', signal,
      body: JSON.stringify({ activeIds }),
    }),

  contentConflicts: (activeIds: string[], signal?: AbortSignal) =>
    request<ContentConflictReport>('/api/content-conflicts', {
      method: 'POST', signal, body: JSON.stringify({ activeIds }),
    }),

  sortPreview: (activeIds: string[], tieBreaker?: SortOption, pinnedIds?: string[],
                disabledRules?: LocalSortRule[], signal?: AbortSignal) =>
    request<SortPreviewResult>('/api/sort/preview', {
      method: 'POST', signal,
      body: JSON.stringify({ activeIds, tieBreaker, pinnedIds, disabledRules }),
    }),

  saveModsConfig: (activeMods: string[], knownExpansions?: string[], check?: LaunchCheck) =>
    foreground<{ ok: boolean; modsConfig: ModsConfigData; backupFilename: string | null }>('Saving ModsConfig.xml…',
      '/api/mods-config/save',
      { method: 'POST', body: JSON.stringify({ activeMods, knownExpansions,
        launchReview: check && { draftToken: check.draftToken, savedIds: check.savedIds },
      }) }
    ),

  listBackups: () => foreground<BackupEntry[]>('Loading backups…', '/api/backups'),
  restoreBackup: (filename: string) =>
    foreground<{ ok: boolean; modsConfig: ModsConfigData }>('Restoring backup…',
      `/api/backups/${encodeURIComponent(filename)}/restore`,
      { method: 'POST' }
    ),

  listModLists: () => request<ModListEntry[]>('/api/modlists'),
  listSyncSubscriptions: () => request<SyncListSubscription[]>('/api/synced-lists'),
  saveSyncSubscription: (input: SyncListLocation & { id?: string }) =>
    request<SyncListSubscription>('/api/synced-lists', { method: 'POST', body: JSON.stringify(input) }),
  forgetSyncSubscription: (id: string) =>
    request<{ ok: boolean }>('/api/synced-lists/' + encodeURIComponent(id), { method: 'DELETE' }),
  exportSyncList: (name: string, activeIds: string[]) =>
    request<SyncListManifest>('/api/synced-lists/export', { method: 'POST', body: JSON.stringify({ name, activeIds }) }),
  previewSyncList: (id: string) =>
    request<SyncListJob>('/api/synced-lists/preview', { method: 'POST', body: JSON.stringify({ id }) }),
  applySyncList: (id: string) =>
    request<SyncListJob>('/api/synced-lists/apply', { method: 'POST', body: JSON.stringify({ id }) }),
  getSyncJob: (id: string) => request<SyncListJob>('/api/synced-lists/jobs/' + encodeURIComponent(id)),
  cancelSyncJob: (id: string) =>
    request<SyncListJob>('/api/synced-lists/cancel', { method: 'POST', body: JSON.stringify({ id }) }),
  listWorkshopPlan: (id: string) =>
    foreground<ModListWorkshopPlan>('Finding missing Workshop mods…', `/api/modlists/${encodeURIComponent(id)}/workshop`),
  createModList: (payload: {
    name: string;
    description: string;
    tags: string[];
    activeMods: string[];
  }) => foreground<ModListEntry>('Saving mod list…', '/api/modlists', { method: 'POST', body: JSON.stringify(payload) }),
  updateModList: (id: string, payload: Partial<ModListEntry>) =>
    foreground<ModListEntry>('Updating mod list…', `/api/modlists/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteModList: (id: string) =>
    foreground<{ ok: boolean }>('Deleting mod list…', `/api/modlists/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  importRimSortLists: () =>
    foreground<{ importedCount: number; addedCount: number; lists: ModListEntry[] }>('Importing RimSort lists…',
      '/api/modlists/import-rimsort',
      { method: 'POST' }
    ),
  importXmlList: (name: string, xml: string) =>
    foreground<ModListEntry>('Importing mod list…', '/api/modlists/import-xml', {
      method: 'POST',
      body: JSON.stringify({ name, xml }),
    }),
  exportModList: (format: ExportFormat, activeMods: string[], name?: string) =>
    foreground<{ content: string; mime: string }>('Exporting mod list…', '/api/modlists/export', {
      method: 'POST',
      body: JSON.stringify({ format, activeMods, name }),
    }),

  listSaves: (signal?: AbortSignal) => request<SaveFileSummary[]>('/api/saves', { signal }),
  getSave: (filename: string) =>
    request<SaveFileSummary>(`/api/saves/${encodeURIComponent(filename)}`),

  saveUserRules: (rules: UserRulesFile, expected?: UserRulesFile) =>
    foreground<UserRulesFile>('Saving rules…', '/api/user-rules', { method: 'PUT', body: JSON.stringify({ ...rules, expected }) }),
  saveModMeta: (meta: Record<string, ModUserMeta>) => {
    const body = JSON.stringify(meta);
    return request<Record<string, ModUserMeta>>('/api/mod-meta', {
      method: 'PUT',
      body,
      keepalive: new Blob([body]).size < 64 * 1024,
    });
  },
  saveModGroups: (groups: ModGroupsByProfile) => {
    const body = JSON.stringify(groups);
    return request<ModGroupsByProfile>('/api/mod-groups', {
      method: 'PUT',
      body,
      keepalive: new Blob([body]).size < 64 * 1024,
    });
  },
  saveModPacks: (packs: ModPack[]) => {
    const body = JSON.stringify(packs);
    return foreground<ModPack[]>('Saving mod packs…', '/api/mod-packs', {
      method: 'PUT',
      body,
      keepalive: new Blob([body]).size < 64 * 1024,
    });
  },

  openFolder: (kind: FolderKind, modKey?: string) =>
    foreground<{ ok: boolean }>('Opening folder…', '/api/actions/open-folder', {
      method: 'POST',
      body: JSON.stringify({ kind, modKey }),
    }),
  openAbout: (modKey: string) =>
    foreground<{ ok: boolean }>('Opening mod details…', '/api/actions/open-about', {
      method: 'POST',
      body: JSON.stringify({ modKey }),
    }),
  frozenHistory: (signal?: AbortSignal) => request<FrozenRevision[]>('/api/actions/frozen-history', { signal }),
  freezeMod: (modKey: string, batchId?: string) =>
    foreground<{ ok: boolean; destPath: string }>('Copying mod files…', '/api/actions/freeze-mod', {
      method: 'POST',
      body: JSON.stringify({ modKey, batchId }),
    }),
  deleteMod: (payload: DeleteModRequest) =>
    foreground<{ ok: boolean; deletedPath: string }>('Removing mod files…', '/api/actions/delete-mod', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  steamUgc: (payload: SteamUgcRequest) =>
    foreground<SteamUgcResponse>('Updating Workshop subscriptions…', '/api/actions/steam-ugc', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  workshopBrowse: (search: string, page: number, signal?: AbortSignal) =>
    foreground<WorkshopBrowseResponse>('Searching Steam Workshop…',
      `/api/workshop/browse?search=${encodeURIComponent(search)}&page=${page}`,
      { signal },
    ),
  workshopSubscribed: (signal?: AbortSignal) =>
    foreground<WorkshopSubscribedResponse>(signal ? undefined : 'Checking Workshop subscriptions…', '/api/workshop/subscribed', { signal }),
  workshopItemState: (workshopIds: string[]) =>
    request<WorkshopItemStateResponse>('/api/workshop/item-state', {
      method: 'POST',
      body: JSON.stringify({ workshopIds }),
    }),
  workshopDownload: (workshopIds: string[], highPriority?: boolean) =>
    foreground<WorkshopDownloadResponse>('Requesting Workshop downloads…', '/api/workshop/download', {
      method: 'POST',
      body: JSON.stringify({ workshopIds, ...(highPriority !== undefined && { highPriority }) }),
    }),
  workshopSync: (signal?: AbortSignal) =>
    request<WorkshopSyncResponse>('/api/workshop/sync', { signal }),
  launchDedicatedServer: () => foreground<{ ok: boolean }>('Opening dedicated server launcher…', '/api/actions/launch-dedicated-server', {
    method: 'POST', body: JSON.stringify({}),
  }),
  launchGame: (token: string) => foreground<{ ok: boolean; mode: string }>('Launching RimWorld…', '/api/actions/launch-game', {
    method: 'POST', body: JSON.stringify({ token }),
  }),

  getModUpdates: (signal?: AbortSignal) => request<ModUpdateReport>('/api/updates', { signal }),
  getPlayerLog: (signal?: AbortSignal) => request<ParsedLogResult>('/api/logs/player', { signal }),
  getColonyTogetherReport: (activeIds: string[], signal?: AbortSignal) =>
    request<ColonyTogetherReport>('/api/multiplayer/colony-together', {
      signal,
      method: 'POST',
      body: JSON.stringify({ activeIds }),
    }),
  getMultiplayerManifest: (signal?: AbortSignal) =>
    request<MultiplayerManifest>('/api/multiplayer/manifest', { signal }),
  getMpCompatFixes: (
    params: {
      activeIds: string[];
      refresh?: boolean;
      repo?: string;
      branch?: string;
      repos?: MpCompatRepoSource[];
      scope?: MpCompatInstallRequest['scope'];
    },
    signal?: AbortSignal
  ) =>
    foreground<MpCompatCatalogResponse>(params.refresh ? 'Refreshing GitHub sources…' : undefined, '/api/multiplayer/compat-fixes', {
      signal,
      method: 'POST',
      body: JSON.stringify(params),
    }),
  previewMpCompatFixes: (payload: MpCompatInstallRequest) =>
    foreground<{ reviews: import('#shared').InstallReview[]; reviewId: string }>('Checking GitHub files…', '/api/multiplayer/compat-fixes/preview', {
      method: 'POST', body: JSON.stringify(payload),
    }),
  previewLocalRemoval: (items: LocalRemovalTarget[]) =>
    foreground<LocalRemovalPreview>('Checking local mod folders…', '/api/multiplayer/compat-fixes/remove-preview', {
      method: 'POST', body: JSON.stringify({ items }),
    }),
  removeLocalMods: (reviewId: string) =>
    foreground<LocalRemovalResponse>('Moving local mods to backup…', '/api/multiplayer/compat-fixes/remove', {
      method: 'POST', body: JSON.stringify({ reviewId }),
    }),
  installMpCompatFixes: (payload: MpCompatInstallRequest & { reviewId: string }) =>
    foreground<MpCompatInstallResponse>('Installing mods from GitHub…', '/api/multiplayer/compat-fixes/install', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getHostSettings: (signal?: AbortSignal) =>
    foreground<ColonyTogetherHostSettingsResponse>(signal ? undefined : 'Loading host settings…', '/api/multiplayer/host-settings', { signal }),
  saveHostSettings: (patch: Record<string, unknown>) =>
    foreground<ColonyTogetherHostSettingsResponse>('Saving host settings…', '/api/multiplayer/host-settings', {
      method: 'PUT',
      body: JSON.stringify({ patch }),
    }),

  getBisect: () => request<BisectSession | null>('/api/bisect'),
  startBisect: (activeIds: string[], pinnedIds: string[]) =>
    foreground<BisectSession>('Starting bisect…', '/api/bisect/start', {
      method: 'POST',
      body: JSON.stringify({ activeIds, pinnedIds }),
    }),
  stepBisect: (outcome: BisectOutcome) =>
    foreground<BisectSession>('Preparing next bisect step…', '/api/bisect/step', {
      method: 'POST',
      body: JSON.stringify({ outcome }),
    }),
  finishBisect: () =>
    foreground<{ ok: boolean; restoredActiveIds: string[] }>('Finishing bisect…', '/api/bisect/finish', { method: 'POST' }),
  cancelBisect: () =>
    foreground<{ ok: boolean; restoredActiveIds: string[] }>('Cancelling bisect…', '/api/bisect/cancel', { method: 'POST' }),

  getAppUpdateStatus: (signal?: AbortSignal) =>
    request<AppUpdateStatus>('/api/app-update/status', { signal }),
  checkAppUpdate: (signal?: AbortSignal) =>
    foreground<AppUpdateStatus>('Checking for RimWebSort updates…', '/api/app-update/check', { method: 'POST', signal }),
  applyAppUpdate: (expectedSha: string) =>
    foreground<AppUpdateApplyResponse>('Updating RimWebSort…', '/api/app-update/apply', { method: 'POST', body: JSON.stringify({ expectedSha }) }),

  saveSettings: (settings: AppSettings) =>
    foreground<AppSettings>('Saving settings…', '/api/settings', { method: 'PUT', body: JSON.stringify(settings) }),
};
