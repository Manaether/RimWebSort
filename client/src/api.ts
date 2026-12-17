import type {
  AppSettings,
  BackupEntry,
  BisectSession,
  BootstrapResponse,
  DiagnosticsResult,
  ModListEntry,
  ModsConfigData,
  ModUserMeta,
  ParsedLogResult,
  SaveFileSummary,
  SortPreviewResult,
  UserRulesFile,
} from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // ignore parse failure
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const api = {
  bootstrap: () => request<BootstrapResponse>('/api/bootstrap'),
  refresh: () => request<BootstrapResponse>('/api/refresh', { method: 'POST' }),
  previewUrl: (modKey: string) => `/api/preview/${encodeURIComponent(modKey)}`,

  diagnostics: (activeIds: string[]) =>
    request<DiagnosticsResult>('/api/diagnostics', {
      method: 'POST',
      body: JSON.stringify({ activeIds }),
    }),

  sortPreview: (activeIds: string[], tieBreaker?: 'preserveOrder' | 'alphabetical') =>
    request<SortPreviewResult>('/api/sort/preview', {
      method: 'POST',
      body: JSON.stringify({ activeIds, tieBreaker }),
    }),

  saveModsConfig: (activeMods: string[], knownExpansions?: string[]) =>
    request<{ ok: boolean; modsConfig: ModsConfigData; backupFilename: string | null }>(
      '/api/mods-config/save',
      { method: 'POST', body: JSON.stringify({ activeMods, knownExpansions }) }
    ),

  listBackups: () => request<BackupEntry[]>('/api/backups'),
  restoreBackup: (filename: string) =>
    request<{ ok: boolean; modsConfig: ModsConfigData }>(
      `/api/backups/${encodeURIComponent(filename)}/restore`,
      { method: 'POST' }
    ),

  listModLists: () => request<ModListEntry[]>('/api/modlists'),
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
  exportModList: (format: 'xml' | 'markdown' | 'text' | 'workshopIds', activeMods: string[], name?: string) =>
    request<{ content: string; mime: string }>('/api/modlists/export', {
      method: 'POST',
      body: JSON.stringify({ format, activeMods, name }),
    }),

  listSaves: () => request<SaveFileSummary[]>('/api/saves'),
  getSave: (filename: string) =>
    request<SaveFileSummary>(`/api/saves/${encodeURIComponent(filename)}`),

  saveUserRules: (rules: UserRulesFile) =>
    request<UserRulesFile>('/api/user-rules', { method: 'PUT', body: JSON.stringify(rules) }),
  saveModMeta: (meta: Record<string, ModUserMeta>) =>
    request<Record<string, ModUserMeta>>('/api/mod-meta', {
      method: 'PUT',
      body: JSON.stringify(meta),
    }),

  openFolder: (kind: 'mod' | 'config' | 'saves' | 'localMods' | 'workshop', modKey?: string) =>
    request<{ ok: boolean }>('/api/actions/open-folder', {
      method: 'POST',
      body: JSON.stringify({ kind, modKey }),
    }),
  openAbout: (modKey: string) =>
    request<{ ok: boolean }>('/api/actions/open-about', {
      method: 'POST',
      body: JSON.stringify({ modKey }),
    }),
  freezeMod: (modKey: string) =>
    request<{ ok: boolean; destPath: string }>('/api/actions/freeze-mod', {
      method: 'POST',
      body: JSON.stringify({ modKey }),
    }),
  deleteLocalMod: (folderName: string) =>
    request<{ ok: boolean }>(`/api/actions/local-mod/${encodeURIComponent(folderName)}`, {
      method: 'DELETE',
    }),
  deleteMod: (payload: {
    source: 'local' | 'workshop';
    folderName: string;
    openSteamPage?: boolean;
    skipRescan?: boolean;
  }) =>
    request<{ ok: boolean; deletedPath: string; openedSteam: boolean }>('/api/actions/delete-mod', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  steamUgc: (payload: {
    action: 'unsubscribe' | 'subscribe';
    workshopIds: string[];
    deleteLocalFolder?: boolean;
    skipRescan?: boolean;
  }) =>
    request<{
      ok: boolean;
      action: 'unsubscribe' | 'subscribe';
      results: Array<{ workshopId: string; ok: boolean; failed: boolean; timedOut: boolean }>;
      deletedFolders: string[];
    }>('/api/actions/steam-ugc', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  launchGame: () => request<{ ok: boolean; mode: string }>('/api/actions/launch-game', { method: 'POST' }),

  getPlayerLog: () => request<ParsedLogResult>('/api/logs/player'),

  getBisect: () => request<BisectSession | null>('/api/bisect'),
  startBisect: (activeIds: string[], pinnedIds: string[]) =>
    request<BisectSession>('/api/bisect/start', {
      method: 'POST',
      body: JSON.stringify({ activeIds, pinnedIds }),
    }),
  stepBisect: (outcome: 'broken' | 'works') =>
    request<BisectSession>('/api/bisect/step', {
      method: 'POST',
      body: JSON.stringify({ outcome }),
    }),
  finishBisect: () =>
    request<{ ok: boolean; restoredActiveIds: string[] }>('/api/bisect/finish', { method: 'POST' }),
  cancelBisect: () =>
    request<{ ok: boolean; restoredActiveIds: string[] }>('/api/bisect/cancel', { method: 'POST' }),

  saveSettings: (settings: AppSettings) =>
    request<AppSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(settings) }),
};
