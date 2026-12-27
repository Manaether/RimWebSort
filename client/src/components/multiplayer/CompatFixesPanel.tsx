import { InstallReviewDialog } from './InstallReviewDialog';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_MPCOMPAT_REPOS,
  type GithubModScope,
  type MpCompatCatalogResponse,
  type MpCompatFixEntry,
  type MpCompatInstallTarget,
  type MpCompatRepoSource,
} from '#shared';
import {
  AlertTriangle,
  ArrowUpCircle,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FolderGit2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { api } from '../../api';
import type { AppSettings, ModRecord } from '../../types';
import {
  filterMpCompatFixes,
  isInstalledStatus,
  sortMpCompatFixes,
  summarizeMpCompatFixes,
  type MpCompatFilter,
} from '../../utils/mpCompatFixes';
import { CompatSourcesDrawer } from './CompatSourcesDrawer';
import { ToggleSwitch } from './HostSettingsPanel';

interface CompatFixesPanelProps {
  visible: boolean;
  scope?: GithubModScope;
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  settings: AppSettings;
  onSettingsSaved: (next: AppSettings) => void;
  onEnableMods: (ids: string[]) => void;
  onDisableMods: (ids: string[]) => void;
  onInspect: (idLower: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export const CompatFixesPanel: React.FC<CompatFixesPanelProps> = ({
  visible,
  scope = 'multiplayer',
  activeIds,
  catalogById,
  settings,
  onSettingsSaved,
  onEnableMods,
  onDisableMods,
  onInspect,
  onRefresh,
  onToast,
}) => {
  const isLocal = scope === 'local';
  const itemName = isLocal ? 'mod' : 'fix';
  const itemsName = isLocal ? 'mods' : 'fixes';
  const catalogName = isLocal ? 'GitHub mods' : 'compatibility fixes';
  const configuredRepos = useMemo<MpCompatRepoSource[]>(
    () => isLocal ? settings.localModRepos ?? [] : settings.mpCompatRepos ?? DEFAULT_MPCOMPAT_REPOS,
    [isLocal, settings.localModRepos, settings.mpCompatRepos]
  );

  const [review, setReview] = useState<{ rows: import('#shared').InstallReview[]; finish: (ok: boolean) => void }>();
  const [catalogResult, setCatalogResult] = useState<{ key: string; data: MpCompatCatalogResponse }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installingKeys, setInstallingKeys] = useState<Set<string>>(() => new Set());
  const [filter, setFilter] = useState<MpCompatFilter>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const catalogRequestId = useRef(0);
  const pendingReview = useRef<{ abandon: () => void } | null>(null);
  const activeIdsRef = useRef<string[]>(activeIds);
  activeIdsRef.current = activeIds;

  const reposKey = useMemo(
    () => JSON.stringify([scope, configuredRepos]),
    [scope, configuredRepos]
  );
  const catalog = catalogResult?.key === reposKey ? catalogResult.data : null;

  const loadCatalog = useCallback(
    async (
      forceRefresh = false,
      signal?: AbortSignal
    ) => {
      const requestId = ++catalogRequestId.current;
      const isCurrent = () => !signal?.aborted && requestId === catalogRequestId.current;
      setLoading(true);
      setError(null);
      try {
        const data = await api.getMpCompatFixes(
          { activeIds: activeIdsRef.current, refresh: forceRefresh, repos: configuredRepos, scope },
          signal
        );
        if (!isCurrent()) return;
        setCatalogResult({ key: reposKey, data });
        if (data.error) {
          setError(data.error);
        }
      } catch (err) {
        if (isCurrent()) setError((err as Error).message);
      } finally {
        if (isCurrent()) setLoading(false);
      }
    },
    [configuredRepos, reposKey, scope]
  );

  useEffect(() => {
    if (!visible) return;
    if (catalogResult?.key === reposKey) return;
    const controller = new AbortController();
    void loadCatalog(false, controller.signal);
    return () => controller.abort();
  }, [visible, reposKey, catalogResult?.key, loadCatalog]);

  useEffect(() => {
    if (!visible) return;
    return () => pendingReview.current?.abandon();
  }, [visible]);

  const activeSet = useMemo(
    () => new Set(activeIds.map((id) => id.toLowerCase())),
    [activeIds]
  );

  const enabledRepoCount = configuredRepos.filter((r) => r.enabled).length;
  const showSourceBadges = enabledRepoCount > 1;

  // Re-evaluate active and target status from live draft/catalog props for instant toggle feedback.
  const liveFixes = useMemo(() => {
    if (!catalog) return [];
    const modsList = Object.values(catalogById);
    const enriched = catalog.fixes.map((fix) => {
      const targetMod = isLocal ? undefined : (
        (fix.targetWorkshopId
          ? modsList.find((m) => m.workshopId === fix.targetWorkshopId)
          : undefined) ??
        fix.targetPackageIds.map((id) => catalogById[id]).find(Boolean)
      );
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
  }, [catalog, catalogById, activeSet, isLocal]);

  const summary = useMemo(() => summarizeMpCompatFixes(liveFixes), [liveFixes]);
  const filteredFixes = useMemo(
    () => filterMpCompatFixes(liveFixes, filter, search, showSourceBadges ? sourceFilter : 'all'),
    [liveFixes, filter, search, showSourceBadges, sourceFilter]
  );

  const installItems = async (items: MpCompatInstallTarget[], enableAfter: boolean) => {
    if (items.length === 0) return;
    const approval = new AbortController();
    pendingReview.current = { abandon: () => approval.abort() };
    const keys = items.map((item) => `${item.repo ?? ''}:${item.folderName}`);
    setInstallingKeys((prev) => {
      const next = new Set(prev);
      for (const k of keys) next.add(k);
      return next;
    });
    try {
      const { reviews, reviewId } = await api.previewMpCompatFixes({ items, scope });
      if (approval.signal.aborted) return;
      const confirmed = await new Promise<boolean>((finish) => {
        approval.signal.addEventListener('abort', () => finish(false), { once: true });
        setReview({ rows: reviews, finish });
      });
      setReview(undefined);
      pendingReview.current = null;
      if (!confirmed || approval.signal.aborted) return;
      const res = await api.installMpCompatFixes({ items, reviewId, scope });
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
        const label = succeeded.length === 1
          ? succeeded[0].folderName
          : `${succeeded.length} ${itemsName}`;
        onToast(
          'success',
          enableAfter ? `Installed & enabled ${label}.` : `Installed/updated ${label}.`
        );
      }

      if (failed.length > 0) {
        const first = failed[0];
        onToast(
          'error',
          `Failed to install ${failed.length} ${failed.length === 1 ? itemName : itemsName}: ${first.folderName} — ${first.error || 'unknown error'}`
        );
      }
    } catch (err) {
      if (!approval.signal.aborted) onToast('error', (err as Error).message);
    } finally {
      pendingReview.current = null;
      setInstallingKeys((prev) => {
        const next = new Set(prev);
        for (const k of keys) next.delete(k);
        return next;
      });
    }
  };

  const toggleExpand = (rowKey: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  const toTarget = (fix: MpCompatFixEntry): MpCompatInstallTarget => ({
    folderName: fix.folderName,
    repo: fix.sourceRepo,
    branch: fix.sourceBranch,
  });

  const missingForActive = liveFixes.filter((f) => f.targetActive && f.installStatus === 'not_installed');
  const updatesAvailable = liveFixes.filter((f) => f.installStatus === 'update_available');
  const inactiveForActiveIds = liveFixes
    .filter((f) => f.targetActive && isInstalledStatus(f.installStatus) && !f.installedActive)
    .map((f) => f.packageIdLower);
  const allActiveFixIds = liveFixes
    .filter((f) => f.installedActive)
    .map((f) => f.packageIdLower);

  const busy = installingKeys.size > 0;

  if (!visible) return null;

  const filterButtons: Array<[MpCompatFilter, string]> = [
    ['all', `All (${summary.total})`],
    isLocal ? ['active', `Active (${summary.active})`] : ['recommended', `Recommended (${summary.recommended})`],
    ['installed', `Installed (${summary.installed})`],
    ['updates', `Updates (${summary.updatesAvailable})`],
  ];

  const primaryBulk =
    missingForActive.length > 0
      ? {
          label: `Install ${missingForActive.length} recommended`,
          onClick: () => void installItems(missingForActive.map(toTarget), true),
          disabled: busy || !catalog?.localModsConfigured,
          bg: 'var(--accent)',
          color: 'var(--accent-fg)',
          icon: <Download className="w-3.5 h-3.5" />,
        }
      : updatesAvailable.length > 0
        ? {
            label: `Update ${updatesAvailable.length}`,
            onClick: () => void installItems(updatesAvailable.map(toTarget), false),
            disabled: busy || !catalog?.localModsConfigured,
            bg: 'var(--warning-bg)',
            color: 'var(--warning)',
            icon: <ArrowUpCircle className="w-3.5 h-3.5" />,
          }
        : inactiveForActiveIds.length > 0
          ? {
              label: `Enable ${inactiveForActiveIds.length} for active`,
              onClick: () => {
                onEnableMods(inactiveForActiveIds);
                onToast('success', `Enabled ${inactiveForActiveIds.length} compat fix(es) for active mods.`);
              },
              disabled: busy,
              bg: 'var(--success-bg)',
              color: 'var(--success)',
              icon: null,
            }
          : null;

  return (
    <div className="space-y-3">
      {review && <InstallReviewDialog {...review} title={`Review ${catalogName}`} />}
      {/* Compact single toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search
            className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={`Search ${catalogName}`}
            placeholder={isLocal ? 'Search mods by name, repository, or package ID...' : 'Search fixes by name, target mod, or packageId...'}
            className="w-full pl-8 pr-2.5 py-1.5 rounded-md border outline-none text-xs"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {filterButtons.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className="px-2.5 py-1.5 rounded-md text-[11px] font-medium border cursor-pointer btn-transition whitespace-nowrap"
              style={{
                backgroundColor: filter === id ? 'var(--bg-selected)' : 'var(--bg-surface)',
                borderColor: filter === id ? 'var(--accent)' : 'var(--border-subtle)',
                color: filter === id ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {showSourceBadges && (
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            aria-label="Filter by repository source"
            className="px-2 py-1.5 rounded-md text-[11px] border cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <option value="all">All sources</option>
            {configuredRepos.filter((r) => r.enabled).map((r) => (
              <option key={r.id} value={r.id}>{r.label || r.repo}</option>
            ))}
          </select>
        )}

        <div className="flex items-center gap-1.5 ml-auto">
          {primaryBulk && (
            <button
              type="button"
              disabled={primaryBulk.disabled}
              onClick={primaryBulk.onClick}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold cursor-pointer disabled:opacity-50 btn-transition whitespace-nowrap"
              style={{ backgroundColor: primaryBulk.bg, color: primaryBulk.color }}
            >
              {primaryBulk.icon}
              {primaryBulk.label}
            </button>
          )}
          <button
            type="button"
            aria-expanded={sourcesOpen}
            onClick={() => setSourcesOpen((open) => !open)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium border cursor-pointer btn-transition whitespace-nowrap"
            style={{
              backgroundColor: sourcesOpen ? 'var(--bg-selected)' : 'var(--bg-surface)',
              borderColor: sourcesOpen ? 'var(--accent)' : 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <FolderGit2 className="w-3.5 h-3.5" />
            Sources ({enabledRepoCount}/{configuredRepos.length})
          </button>
          <button
            type="button"
            onClick={() => void loadCatalog(true)}
            disabled={loading || enabledRepoCount === 0}
            aria-label="Refresh from GitHub"
            title="Refresh from GitHub"
            className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-[11px] border cursor-pointer disabled:opacity-50 btn-transition"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
            }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Inline multi-repo source drawer */}
      {sourcesOpen && (
        <CompatSourcesDrawer
          scope={scope}
          settings={settings}
          repos={configuredRepos}
          statuses={catalog?.repos ?? []}
          onSettingsSaved={onSettingsSaved}
          onReposChanged={() => setSourceFilter('all')}
          onToast={onToast}
        />
      )}

      {catalog && !catalog.localModsConfigured && (
        <div
          className="rounded-md border px-3 py-2 text-xs flex items-center gap-2"
          style={{ backgroundColor: 'var(--warning-bg)', borderColor: 'var(--warning)', color: 'var(--warning)' }}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Local Mods Folder is not configured in Settings. Downloads are disabled until a path is set.</span>
        </div>
      )}

      {catalog?.warnings.map((warning, idx) => (
        <div
          key={idx}
          className="rounded-md border px-3 py-2 text-xs flex items-center gap-2"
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
          Failed to load {catalogName}: {error}
        </div>
      )}

      {loading && !catalog && (
        <div className="p-8 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
          Loading {catalogName}{isLocal ? '...' : ' from GitHub...'}
        </div>
      )}

      {catalog && filteredFixes.length === 0 && (
        <div
          className="rounded-lg border p-6 text-center text-xs"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          {configuredRepos.length === 0 && isLocal ? (
            <button type="button" className="font-medium underline cursor-pointer" onClick={() => setSourcesOpen(true)}>
              Add a GitHub repository
            </button>
          ) : enabledRepoCount === 0
            ? 'All repositories are disabled. Open Sources to enable one.'
            : `No ${catalogName} match the current filter.`}
        </div>
      )}

      {/* Scannable divide-y row list */}
      {filteredFixes.length > 0 && (
        <div
          className="rounded-lg border divide-y overflow-hidden"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          {filteredFixes.map((fix) => {
            const rowKey = `${fix.sourceId}:${fix.folderName}`;
            const isInstalled = isInstalledStatus(fix.installStatus);
            const isInstalling = installingKeys.has(`${fix.sourceRepo}:${fix.folderName}`);
            const isExpanded = expanded.has(rowKey);
            const sourcePath = fix.repoRoot ? '' : `/${encodeURIComponent(fix.folderName)}`;
            const sourceUrl = `https://github.com/${fix.sourceRepo}/tree/${encodeURIComponent(fix.sourceBranch)}${sourcePath}`;
            const description = isLocal ? fix.description : fix.covers;

            return (
              <div key={rowKey} style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="px-3 py-2 flex items-center justify-between gap-3 hover:bg-[var(--bg-hover)] transition-colors">
                  {/* Left: identity & subtle contextual badges */}
                  <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold text-xs truncate">{fix.name}</span>
                    {!isLocal && (
                      <span className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                        for{' '}
                        {fix.targetModIdLower ? (
                          <button
                            type="button"
                            onClick={() => onInspect(fix.targetModIdLower!)}
                            className="hover:underline cursor-pointer"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {fix.targetModName}
                          </button>
                        ) : (
                          <span style={{ color: 'var(--text-secondary)' }}>{fix.targetModName}</span>
                        )}
                      </span>
                    )}

                    {fix.installStatus === 'update_available' && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                        style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                      >
                        Update
                      </span>
                    )}
                    {fix.installStatus === 'installed_untracked' && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                        style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info)' }}
                      >
                        {isLocal ? 'Installed · untracked' : 'Local'}
                      </span>
                    )}
                    {isLocal && fix.installStatus === 'installed' && (
                      <span className="px-1.5 py-0.5 rounded text-[10px]" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
                        Installed
                      </span>
                    )}
                    {!isLocal && !fix.targetInstalled && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px]"
                        style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                      >
                        Target missing
                      </span>
                    )}
                    {(showSourceBadges || isLocal) && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-mono"
                        style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                      >
                        {fix.sourceLabel || fix.sourceRepo}
                      </span>
                    )}
                  </div>

                  {/* Right: single primary action + expand chevron */}
                  <div className="flex items-center gap-2 shrink-0">
                    {!isInstalled ? (
                      <button
                        type="button"
                        disabled={busy || !catalog?.localModsConfigured}
                        onClick={() => void installItems([toTarget(fix)], !isLocal)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer disabled:opacity-50 btn-transition"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                      >
                        <Download className="w-3 h-3" />
                        {isInstalling ? 'Installing…' : 'Install'}
                      </button>
                    ) : (
                      <>
                        {fix.installStatus === 'update_available' && (
                          <button
                            type="button"
                            disabled={busy || !catalog?.localModsConfigured}
                            onClick={() => void installItems([toTarget(fix)], false)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer disabled:opacity-50 btn-transition"
                            style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                          >
                            <ArrowUpCircle className="w-3 h-3" />
                            {isInstalling ? 'Updating…' : 'Update'}
                          </button>
                        )}
                        <ToggleSwitch
                          checked={fix.installedActive}
                          label={`Toggle ${fix.name}`}
                          onChange={(next) =>
                            next
                              ? onEnableMods([fix.packageIdLower])
                              : onDisableMods([fix.packageIdLower])
                          }
                        />
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleExpand(rowKey)}
                      className="p-1 rounded cursor-pointer hover:bg-[var(--bg-elevated)]"
                      style={{ color: 'var(--text-muted)' }}
                      aria-label={isExpanded ? 'Hide details' : 'Show details'}
                    >
                      {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Expanded detail drawer */}
                {isExpanded && (
                  <div
                    className="px-3 py-2.5 border-t space-y-2 text-[11px]"
                    style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                  >
                    {description && (
                      <p className="leading-relaxed whitespace-pre-line" style={{ color: 'var(--text-primary)' }}>
                        {description}
                      </p>
                    )}
                    {!isLocal && fix.missing && (
                      <div>
                        <span className="font-semibold" style={{ color: 'var(--warning)' }}>Limitations: </span>
                        <span style={{ color: 'var(--text-secondary)' }}>{fix.missing}</span>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-x-4 gap-y-1" style={{ color: 'var(--text-muted)' }}>
                      <span>
                        ID: <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>{fix.packageIdLower}</span>
                      </span>
                      {fix.modVersion && (
                        <span>
                          Version: <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>v{fix.modVersion}</span>
                        </span>
                      )}
                      {fix.supportedVersions.length > 0 && (
                        <span>
                          RimWorld: <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>{fix.supportedVersions.join(', ')}</span>
                        </span>
                      )}
                      <span>{fix.repoFileCount} runtime file(s)</span>
                      {!isLocal && fix.status && fix.status !== 'unknown' && (
                        <span className="uppercase">{fix.status}</span>
                      )}
                      <a
                        href={sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono hover:underline"
                        style={{ color: 'var(--info)' }}
                      >
                        {fix.sourceRepo}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    {fix.loadAfter.length > 0 && (
                      <div style={{ color: 'var(--text-muted)' }}>
                        Load after: <span className="font-mono">{fix.loadAfter.join(', ')}</span>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {!isInstalled ? (
                        <button
                          type="button"
                          disabled={busy || !catalog?.localModsConfigured}
                          onClick={() => void installItems([toTarget(fix)], isLocal)}
                          className="px-2 py-1 rounded text-[11px] border cursor-pointer disabled:opacity-50"
                          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                        >
                          {isLocal ? 'Install & enable' : 'Download only'}
                        </button>
                      ) : (
                        fix.installStatus === 'installed_untracked' && (
                          <button
                            type="button"
                            disabled={busy || !catalog?.localModsConfigured}
                            onClick={() => void installItems([toTarget(fix)], false)}
                            className="px-2 py-1 rounded text-[11px] border cursor-pointer disabled:opacity-50"
                            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                          >
                            Sync from {fix.sourceLabel || fix.sourceRepo}
                          </button>
                        )
                      )}
                      {fix.alternateSources?.map((alt) => (
                        <button
                          key={`${alt.sourceId}:${alt.folderName}`}
                          type="button"
                          disabled={busy || !catalog?.localModsConfigured}
                          onClick={() =>
                            void installItems(
                              [{ folderName: alt.folderName, repo: alt.repo, branch: alt.branch }],
                              false
                            )
                          }
                          className="px-2 py-1 rounded text-[11px] border cursor-pointer disabled:opacity-50"
                          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
                        >
                          Install from {alt.sourceLabel || alt.repo}
                        </button>
                      ))}
                      {isInstalled && catalogById[fix.packageIdLower] && (
                        <button
                          type="button"
                          onClick={() => onInspect(fix.packageIdLower)}
                          className="px-2 py-1 rounded text-[11px] font-medium cursor-pointer"
                          style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info)' }}
                        >
                          Inspect
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Subtle footer metadata */}
      {catalog && filteredFixes.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <span className="tabular-nums">
            {summary.installed} installed · {summary.active} active
            {!isLocal && ` · ${summary.missingForActive} missing for active mods`}
          </span>
          <div className="flex items-center gap-3">
            {allActiveFixIds.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  onDisableMods(allActiveFixIds);
                  onToast('info', `Disabled ${allActiveFixIds.length} ${isLocal ? 'mod(s)' : 'compat fix(es)'}.`);
                }}
                className="hover:underline cursor-pointer disabled:opacity-50"
                style={{ color: 'var(--danger)' }}
              >
                Disable all active ({allActiveFixIds.length})
              </button>
            )}
            <span>Checked {new Date(catalog.fetchedAt).toLocaleTimeString()}</span>
          </div>
        </div>
      )}
    </div>
  );
};
