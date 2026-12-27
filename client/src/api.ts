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

export const api = {
  storage: (signal: AbortSignal) => request<StorageReport>('/api/storage', { signal }),
  scanTextures: (modKeys: string[], signal: AbortSignal, options?: TextureOptions) =>
    request<TextureOverview>('/api/textures/scan', {
      method: 'POST', body: JSON.stringify({ modKeys, options }), signal,
    }),
  processTextures: (action: TextureAction, modKeys: string[], options?: TextureOptions) =>
    request<TextureProgress>('/api/textures/job', {
      method: 'POST', body: JSON.stringify({ action, modKeys, options }),
    }),
  textureProgress: () => request<TextureProgress | null>('/api/textures/job'),
  cancelTextures: () => request<TextureProgress | null>('/api/textures/cancel', { method: 'POST' }),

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

  dependencyGraph: (activeIds: string[]) =>
    request<DependencyGraphResponse>('/api/dependency-graph', {
      method: 'POST',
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
    request<{ ok: boolean; modsConfig: ModsConfigData; backupFilename: string | null }>(
      '/api/mods-config/save',
      { method: 'POST', body: JSON.stringify({ activeMods, knownExpansions,
        launchReview: check && { draftToken: check.draftToken, savedIds: check.savedIds },
      }) }
    ),

  listBackups: () => request<BackupEntry[]>('/api/backups'),
  restoreBackup: (filename: string) =>
    request<{ ok: boolean; modsConfig: ModsConfigData }>(
      `/api/backups/${encodeURIComponent(filename)}/restore`,
      { method: 'POST' }
    ),

  listModLists: () => request<ModListEntry[]>('/api/modlists'),
  listWorkshopPlan: (id: string) =>
    request<ModListWorkshopPlan>(`/api/modlists/${encodeURIComponent(id)}/workshop`),
  createModList: (payload: {
    name: string;
    description: string;
    tags: string[];
    activeMods: string[];
  }) => request<ModListEntry>('/api/modlists', { method: 'POST', body: JSON.stringify(payload) }),
  updateModList: (id: string, payload: Partial<ModListEntry>) =>
    request<ModListEntry>(`/api/modlists/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteModList: (id: string) =>
    request<{ ok: boolean }>(`/api/modlists/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  importRimSortLists: () =>
    request<{ importedCount: number; addedCount: number; lists: ModListEntry[] }>(
      '/api/modlists/import-rimsort',
      { method: 'POST' }
    ),
  importXmlList: (name: string, xml: string) =>
    request<ModListEntry>('/api/modlists/import-xml', {
      method: 'POST',
      body: JSON.stringify({ name, xml }),
    }),
  exportModList: (format: ExportFormat, activeMods: string[], name?: string) =>
    request<{ content: string; mime: string }>('/api/modlists/export', {
      method: 'POST',
      body: JSON.stringify({ format, activeMods, name }),
    }),

  listSaves: () => request<SaveFileSummary[]>('/api/saves'),
  getSave: (filename: string) =>
    request<SaveFileSummary>(`/api/saves/${encodeURIComponent(filename)}`),

  saveUserRules: (rules: UserRulesFile, expected?: UserRulesFile) =>
    request<UserRulesFile>('/api/user-rules', { method: 'PUT', body: JSON.stringify({ ...rules, expected }) }),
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
    return request<ModPack[]>('/api/mod-packs', {
      method: 'PUT',
      body,
      keepalive: new Blob([body]).size < 64 * 1024,
    });
  },

  openFolder: (kind: FolderKind, modKey?: string) =>
    request<{ ok: boolean }>('/api/actions/open-folder', {
      method: 'POST',
      body: JSON.stringify({ kind, modKey }),
    }),
  openAbout: (modKey: string) =>
    request<{ ok: boolean }>('/api/actions/open-about', {
      method: 'POST',
      body: JSON.stringify({ modKey }),
    }),
  frozenHistory: () => request<FrozenRevision[]>('/api/actions/frozen-history'),
  freezeMod: (modKey: string, batchId?: string) =>
    request<{ ok: boolean; destPath: string }>('/api/actions/freeze-mod', {
      method: 'POST',
      body: JSON.stringify({ modKey, batchId }),
    }),
  deleteMod: (payload: DeleteModRequest) =>
    request<{ ok: boolean; deletedPath: string }>('/api/actions/delete-mod', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  steamUgc: (payload: SteamUgcRequest) =>
    request<SteamUgcResponse>('/api/actions/steam-ugc', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  workshopBrowse: (search: string, page: number, signal?: AbortSignal) =>
    request<WorkshopBrowseResponse>(
      `/api/workshop/browse?search=${encodeURIComponent(search)}&page=${page}`,
      { signal },
    ),
  workshopSubscribed: (signal?: AbortSignal) =>
    request<WorkshopSubscribedResponse>('/api/workshop/subscribed', { signal }),
  workshopItemState: (workshopIds: string[]) =>
    request<WorkshopItemStateResponse>('/api/workshop/item-state', {
      method: 'POST',
      body: JSON.stringify({ workshopIds }),
    }),
  workshopDownload: (workshopIds: string[], highPriority?: boolean) =>
    request<WorkshopDownloadResponse>('/api/workshop/download', {
      method: 'POST',
      body: JSON.stringify({ workshopIds, ...(highPriority !== undefined && { highPriority }) }),
    }),
  workshopSync: (signal?: AbortSignal) =>
    request<WorkshopSyncResponse>('/api/workshop/sync', { signal }),
  launchGame: (token: string) => request<{ ok: boolean; mode: string }>('/api/actions/launch-game', {
    method: 'POST', body: JSON.stringify({ token }),
  }),

  getModUpdates: (signal?: AbortSignal) => request<ModUpdateReport>('/api/updates', { signal }),
  getPlayerLog: () => request<ParsedLogResult>('/api/logs/player'),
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
    request<MpCompatCatalogResponse>('/api/multiplayer/compat-fixes', {
      signal,
      method: 'POST',
      body: JSON.stringify(params),
    }),
  previewMpCompatFixes: (payload: MpCompatInstallRequest) =>
    request<{ reviews: import('#shared').InstallReview[]; reviewId: string }>('/api/multiplayer/compat-fixes/preview', {
      method: 'POST', body: JSON.stringify(payload),
    }),
  installMpCompatFixes: (payload: MpCompatInstallRequest & { reviewId: string }) =>
    request<MpCompatInstallResponse>('/api/multiplayer/compat-fixes/install', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getHostSettings: (signal?: AbortSignal) =>
    request<ColonyTogetherHostSettingsResponse>('/api/multiplayer/host-settings', { signal }),
  saveHostSettings: (patch: Record<string, unknown>) =>
    request<ColonyTogetherHostSettingsResponse>('/api/multiplayer/host-settings', {
      method: 'PUT',
      body: JSON.stringify({ patch }),
    }),

  getBisect: () => request<BisectSession | null>('/api/bisect'),
  startBisect: (activeIds: string[], pinnedIds: string[]) =>
    request<BisectSession>('/api/bisect/start', {
      method: 'POST',
      body: JSON.stringify({ activeIds, pinnedIds }),
    }),
  stepBisect: (outcome: BisectOutcome) =>
    request<BisectSession>('/api/bisect/step', {
      method: 'POST',
      body: JSON.stringify({ outcome }),
    }),
  finishBisect: () =>
    request<{ ok: boolean; restoredActiveIds: string[] }>('/api/bisect/finish', { method: 'POST' }),
  cancelBisect: () =>
    request<{ ok: boolean; restoredActiveIds: string[] }>('/api/bisect/cancel', { method: 'POST' }),

  getAppUpdateStatus: (signal?: AbortSignal) =>
    request<AppUpdateStatus>('/api/app-update/status', { signal }),
  checkAppUpdate: (signal?: AbortSignal) =>
    request<AppUpdateStatus>('/api/app-update/check', { method: 'POST', signal }),
  applyAppUpdate: (expectedSha: string) =>
    request<AppUpdateApplyResponse>('/api/app-update/apply', { method: 'POST', body: JSON.stringify({ expectedSha }) }),

  saveSettings: (settings: AppSettings) =>
    request<AppSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(settings) }),
};
