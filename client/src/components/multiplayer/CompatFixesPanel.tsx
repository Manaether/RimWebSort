import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
} from 'lucide-react';
import { api } from '../../api';
import type { ModRecord, MpCompatCatalogResponse, MpCompatFixEntry } from '../../types';
import {
  filterMpCompatFixes,
  isInstalledStatus,
  sortMpCompatFixes,
  summarizeMpCompatFixes,
  type MpCompatFilter,
} from '../../utils/mpCompatFixes';

interface CompatFixesPanelProps {
  visible: boolean;
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  repo?: string;
  branch?: string;
  onEnableMods: (ids: string[]) => void;
  onDisableMods: (ids: string[]) => void;
  onInspect: (idLower: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

const INSTALL_BADGE: Record<
  MpCompatFixEntry['installStatus'],
  { label: string; bg: string; color: string }
> = {
  installed: { label: 'Up to date', bg: 'var(--success-bg)', color: 'var(--success)' },
  update_available: { label: 'Update available', bg: 'var(--warning-bg)', color: 'var(--warning)' },
  installed_untracked: { label: 'Installed (local)', bg: 'var(--info-bg)', color: 'var(--info)' },
  not_installed: { label: 'Not installed', bg: 'var(--bg-surface)', color: 'var(--text-muted)' },
};

export const CompatFixesPanel: React.FC<CompatFixesPanelProps> = ({
  visible,
  activeIds,
  catalogById,
  repo,
  branch,
  onEnableMods,
  onDisableMods,
  onInspect,
  onRefresh,
  onToast,
}) => {
  const [catalog, setCatalog] = useState<MpCompatCatalogResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installingFolders, setInstallingFolders] = useState<Set<string>>(() => new Set());
  const [filter, setFilter] = useState<MpCompatFilter>('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const loadedKeyRef = useRef<string>('');
  const activeIdsRef = useRef<string[]>(activeIds);
  activeIdsRef.current = activeIds;

  const loadCatalog = useCallback(async (forceRefresh = false, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getMpCompatFixes(
        { activeIds: activeIdsRef.current, refresh: forceRefresh, repo, branch },
        signal
      );
      if (signal?.aborted) return;
      setCatalog(data);
      if (data.error) {
        setError(data.error);
      }
      loadedKeyRef.current = `${repo ?? ''}|${branch ?? ''}`;
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setError((err as Error).message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [repo, branch]);

  useEffect(() => {
    if (!visible) return;
    const key = `${repo ?? ''}|${branch ?? ''}`;
    if (catalog && loadedKeyRef.current === key) return;
    const controller = new AbortController();
    void loadCatalog(false, controller.signal);
    return () => controller.abort();
  }, [visible, repo, branch, catalog, loadCatalog]);

  const activeSet = useMemo(
    () => new Set(activeIds.map((id) => id.toLowerCase())),
    [activeIds]
  );

  // Re-evaluate active and target status from live draft/catalog props for instant toggle feedback.
  const liveFixes = useMemo(() => {
    if (!catalog) return [];
    const modsList = Object.values(catalogById);
    const enriched = catalog.fixes.map((fix) => {
      const targetMod =
        (fix.targetWorkshopId
          ? modsList.find((m) => m.workshopId === fix.targetWorkshopId)
          : undefined) ??
        fix.targetPackageIds.map((id) => catalogById[id]).find(Boolean);
      const localMod = catalogById[fix.packageIdLower];
      const installStatus =
        fix.installStatus === 'not_installed' && localMod
          ? 'installed_untracked'
          : fix.installStatus;
      return {
        ...fix,
        installStatus,
        installedActive: activeSet.has(fix.packageIdLower),
        targetInstalled: Boolean(targetMod),
        targetActive: Boolean(targetMod && activeSet.has(targetMod.packageIdLower)),
        targetModIdLower: targetMod?.packageIdLower,
      };
    });
    return sortMpCompatFixes(enriched);
  }, [catalog, catalogById, activeSet]);

  const summary = useMemo(() => summarizeMpCompatFixes(liveFixes), [liveFixes]);
  const filteredFixes = useMemo(
    () => filterMpCompatFixes(liveFixes, filter, search),
    [liveFixes, filter, search]
  );

  const installFixes = async (folders: string[], enableAfter: boolean) => {
    if (folders.length === 0) return;
    setInstallingFolders((prev) => {
      const next = new Set(prev);
      for (const f of folders) next.add(f);
      return next;
    });
    try {
      const res = await api.installMpCompatFixes({ folders, repo, branch });
      const succeeded = res.results.filter((r) => r.ok);
      const failed = res.results.filter((r) => !r.ok);

      if (succeeded.length > 0) {
        await onRefresh();
        if (enableAfter) {
          const ids = succeeded
            .map((r) => r.packageIdLower)
            .filter((id): id is string => Boolean(id));
          if (ids.length > 0) {
            onEnableMods(ids);
          }
        }
        await loadCatalog(false);
        const label = succeeded.length === 1 ? succeeded[0].folderName : `${succeeded.length} fixes`;
        onToast(
          'success',
          enableAfter ? `Installed/updated and enabled ${label}.` : `Installed/updated ${label}.`
        );
      }

      if (failed.length > 0) {
        const first = failed[0];
        onToast(
          'error',
          `Failed to install ${failed.length} fix(es): ${first.folderName} — ${first.error || 'unknown error'}`
        );
      }
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setInstallingFolders((prev) => {
        const next = new Set(prev);
        for (const f of folders) next.delete(f);
        return next;
      });
    }
  };

  const toggleExpand = (folderName: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(folderName)) next.delete(folderName);
      else next.add(folderName);
      return next;
    });
  };

  const missingForActiveFolders = liveFixes
    .filter((f) => f.targetActive && f.installStatus === 'not_installed')
    .map((f) => f.folderName);
  const updateFolders = liveFixes
    .filter((f) => f.installStatus === 'update_available')
    .map((f) => f.folderName);
  const inactiveForActiveIds = liveFixes
    .filter((f) => f.targetActive && isInstalledStatus(f.installStatus) && !f.installedActive)
    .map((f) => f.packageIdLower);
  const allActiveFixIds = liveFixes
    .filter((f) => f.installedActive)
    .map((f) => f.packageIdLower);

  const busy = installingFolders.size > 0;

  if (!visible) return null;

  const filterButtons: Array<[MpCompatFilter, string]> = [
    ['all', `All (${summary.total})`],
    ['for_active', `For Active Mods (${summary.forActiveMods})`],
    ['installed', `Installed (${summary.installed})`],
    ['updates', `Updates (${summary.updatesAvailable})`],
    ['not_installed', `Not Installed (${summary.total - summary.installed})`],
  ];

  return (
    <div className="space-y-3">
      {/* Repository header */}
      <div
        className="rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-xs">Compat Fixes Repository</span>
            {catalog && (
              <a
                href={`https://github.com/${catalog.repo}/tree/${encodeURIComponent(catalog.branch)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] hover:underline"
                style={{ color: 'var(--info)' }}
              >
                {catalog.repo}@{catalog.branch}
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {catalog?.commitSha && (
              <span
                className="px-1.5 py-0.5 rounded font-mono text-[10px]"
                style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-muted)' }}
              >
                {catalog.commitSha.slice(0, 7)}
              </span>
            )}
            {catalog?.fromCache && (
              <span
                className="px-1.5 py-0.5 rounded text-[10px]"
                style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info)' }}
              >
                Cached
              </span>
            )}
          </div>
          <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {summary.installed} installed · {summary.active} active · {summary.missingForActive} missing for active mods · {summary.updatesAvailable} update(s)
            {catalog?.fetchedAt && ` · checked ${new Date(catalog.fetchedAt).toLocaleTimeString()}`}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadCatalog(true)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs border cursor-pointer disabled:opacity-50 btn-transition"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh from GitHub
        </button>
      </div>

      {catalog && !catalog.localModsConfigured && (
        <div
          className="rounded-md border p-2.5 text-xs flex items-center gap-2"
          style={{ backgroundColor: 'var(--warning-bg)', borderColor: 'var(--warning)', color: 'var(--warning)' }}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Local Mods Folder is not configured in Settings. Downloads are disabled until a path is set.</span>
        </div>
      )}

      {catalog?.warnings.map((warning, idx) => (
        <div
          key={idx}
          className="rounded-md border p-2.5 text-xs flex items-center gap-2"
          style={{ backgroundColor: 'var(--warning-bg)', borderColor: 'var(--warning)', color: 'var(--warning)' }}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{warning}</span>
        </div>
      ))}

      {error && !catalog?.fixes.length && (
        <div
          className="rounded-md border p-3 text-xs"
          style={{ backgroundColor: 'var(--danger-bg)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
        >
          Failed to load compatibility fixes: {error}
        </div>
      )}

      {/* Bulk actions & filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {filterButtons.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className="px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer btn-transition"
              style={{
                backgroundColor: filter === id ? 'var(--bg-selected)' : 'var(--bg-elevated)',
                borderColor: filter === id ? 'var(--accent)' : 'var(--border-subtle)',
                color: filter === id ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {missingForActiveFolders.length > 0 && (
            <button
              type="button"
              disabled={busy || !catalog?.localModsConfigured}
              onClick={() => void installFixes(missingForActiveFolders, true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer disabled:opacity-50 btn-transition"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Download className="w-3.5 h-3.5" />
              Install & Enable for Active ({missingForActiveFolders.length})
            </button>
          )}
          {updateFolders.length > 0 && (
            <button
              type="button"
              disabled={busy || !catalog?.localModsConfigured}
              onClick={() => void installFixes(updateFolders, false)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer disabled:opacity-50 btn-transition"
              style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
            >
              <ArrowUpCircle className="w-3.5 h-3.5" />
              Update All ({updateFolders.length})
            </button>
          )}
          {inactiveForActiveIds.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                onEnableMods(inactiveForActiveIds);
                onToast('success', `Enabled ${inactiveForActiveIds.length} compat fix(es) for active mods.`);
              }}
              className="px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer disabled:opacity-50 btn-transition"
              style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
            >
              Enable for Active ({inactiveForActiveIds.length})
            </button>
          )}
          {allActiveFixIds.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                onDisableMods(allActiveFixIds);
                onToast('info', `Disabled ${allActiveFixIds.length} compat fix(es).`);
              }}
              className="px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer disabled:opacity-50 btn-transition"
              style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
            >
              Disable All ({allActiveFixIds.length})
            </button>
          )}
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search
          className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
          style={{ color: 'var(--text-muted)' }}
        />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search compat fixes by name, packageId, target mod, Workshop ID, or coverage..."
          className="w-full pl-8 pr-2.5 py-1.5 rounded-md border outline-none text-xs"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        />
      </div>

      {loading && !catalog && (
        <div className="p-8 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
          Loading compatibility fixes from GitHub...
        </div>
      )}

      {catalog && filteredFixes.length === 0 && (
        <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          No compatibility fixes match the current filter.
        </div>
      )}

      {/* Fix list */}
      <div className="space-y-2">
        {filteredFixes.map((fix) => {
          const isInstalled = isInstalledStatus(fix.installStatus);
          const isInstalling = installingFolders.has(fix.folderName);
          const badge = INSTALL_BADGE[fix.installStatus];
          const isExpanded = expanded.has(fix.folderName);

          return (
            <div
              key={fix.folderName}
              className="rounded-lg border p-3 space-y-2"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-xs">{fix.name}</span>
                    {fix.modVersion && (
                      <span
                        className="text-[10px] font-mono"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        v{fix.modVersion}
                      </span>
                    )}
                    <span
                      className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                      style={{ backgroundColor: badge.bg, color: badge.color }}
                    >
                      {badge.label}
                    </span>
                    {fix.status && fix.status !== 'unknown' && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] uppercase font-medium"
                        style={{
                          backgroundColor: fix.status === 'full' ? 'var(--success-bg)' : 'var(--bg-surface)',
                          color: fix.status === 'full' ? 'var(--success)' : 'var(--text-secondary)',
                        }}
                      >
                        {fix.status}
                      </span>
                    )}
                    {fix.targetActive ? (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                        style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                      >
                        Target active
                      </span>
                    ) : fix.targetInstalled ? (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px]"
                        style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info)' }}
                      >
                        Target installed
                      </span>
                    ) : (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px]"
                        style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-muted)' }}
                      >
                        Target missing
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    <span>
                      For:{' '}
                      {fix.targetModIdLower ? (
                        <button
                          type="button"
                          onClick={() => onInspect(fix.targetModIdLower!)}
                          className="hover:underline font-medium cursor-pointer"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {fix.targetModName}
                        </button>
                      ) : (
                        <span className="font-medium">{fix.targetModName}</span>
                      )}
                      {fix.targetWorkshopId && ` (${fix.targetWorkshopId})`}
                    </span>
                    <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {fix.packageIdLower}
                    </span>
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {fix.repoFileCount} runtime file(s)
                    </span>
                  </div>

                  {fix.covers && (
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {fix.covers}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {isInstalled && (
                    <button
                      type="button"
                      aria-pressed={fix.installedActive}
                      onClick={() =>
                        fix.installedActive
                          ? onDisableMods([fix.packageIdLower])
                          : onEnableMods([fix.packageIdLower])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer btn-transition"
                      style={{
                        backgroundColor: fix.installedActive ? 'var(--success-bg)' : 'var(--bg-surface)',
                        color: fix.installedActive ? 'var(--success)' : 'var(--text-primary)',
                        border: `1px solid ${fix.installedActive ? 'var(--success)' : 'var(--border-strong)'}`,
                      }}
                    >
                      {fix.installedActive && <CheckCircle2 className="w-3 h-3" />}
                      {fix.installedActive ? 'Active' : 'Enable'}
                    </button>
                  )}

                  {!isInstalled ? (
                    <>
                      <button
                        type="button"
                        disabled={isInstalling || !catalog?.localModsConfigured}
                        onClick={() => void installFixes([fix.folderName], true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer disabled:opacity-50 btn-transition"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                      >
                        <Download className="w-3 h-3" />
                        {isInstalling ? 'Installing…' : 'Download & Enable'}
                      </button>
                      <button
                        type="button"
                        disabled={isInstalling || !catalog?.localModsConfigured}
                        onClick={() => void installFixes([fix.folderName], false)}
                        className="px-2 py-1 rounded-md text-[11px] border cursor-pointer disabled:opacity-50 btn-transition"
                        style={{ borderColor: 'var(--border-strong)' }}
                      >
                        Download
                      </button>
                    </>
                  ) : (
                    (fix.installStatus === 'update_available' || fix.installStatus === 'installed_untracked') && (
                      <button
                        type="button"
                        disabled={isInstalling || !catalog?.localModsConfigured}
                        onClick={() => void installFixes([fix.folderName], false)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer disabled:opacity-50 btn-transition"
                        style={{
                          backgroundColor: fix.installStatus === 'update_available' ? 'var(--warning-bg)' : 'var(--bg-surface)',
                          color: fix.installStatus === 'update_available' ? 'var(--warning)' : 'var(--text-primary)',
                          border: `1px solid ${fix.installStatus === 'update_available' ? 'var(--warning)' : 'var(--border-strong)'}`,
                        }}
                      >
                        <ArrowUpCircle className="w-3 h-3" />
                        {isInstalling ? 'Updating…' : fix.installStatus === 'update_available' ? 'Update' : 'Sync'}
                      </button>
                    )
                  )}

                  {isInstalled && catalogById[fix.packageIdLower] && (
                    <button
                      type="button"
                      onClick={() => onInspect(fix.packageIdLower)}
                      className="px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer"
                      style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info)' }}
                    >
                      Inspect
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => toggleExpand(fix.folderName)}
                    className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-md text-[11px] border cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                    aria-label={isExpanded ? 'Hide details' : 'Show details'}
                  >
                    {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {isExpanded && (
                <div
                  className="rounded-md border p-2.5 space-y-1.5 text-[11px]"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  {fix.missing && (
                    <div>
                      <span className="font-semibold" style={{ color: 'var(--warning)' }}>Limitations: </span>
                      <span style={{ color: 'var(--text-secondary)' }}>{fix.missing}</span>
                    </div>
                  )}
                  {fix.supportedVersions.length > 0 && (
                    <div>
                      <span className="font-semibold">Supported versions: </span>
                      <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>
                        {fix.supportedVersions.join(', ')}
                      </span>
                    </div>
                  )}
                  {fix.loadAfter.length > 0 && (
                    <div>
                      <span className="font-semibold">Load after: </span>
                      <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>
                        {fix.loadAfter.join(', ')}
                      </span>
                    </div>
                  )}
                  <div>
                    <span className="font-semibold">Local folder: </span>
                    <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>
                      {fix.folderName}
                    </span>
                    {fix.installedAt && (
                      <span style={{ color: 'var(--text-muted)' }}>
                        {' '}· installed {new Date(fix.installedAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
