import { LocalModTable } from './LocalModTable';
import { useLocalModActions } from './LocalModActions';
import { localModRows, rowId, toTarget } from '../../utils/localModRows';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_MPCOMPAT_REPOS,
  type GithubModScope,
  type MpCompatCatalogResponse,
  type MpCompatRepoSource,
} from '#shared';
import {
  AlertTriangle,
  ArrowUpCircle,
  Download,
  FolderGit2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { api } from '../../api';
import { downloadJson } from '../../services/downloadJson';
import type { AppSettings, ModRecord } from '../../types';
import { compatRevalidationReport, needsCompatReview } from '../../utils/compatRevalidation';
import {
  filterMpCompatFixes,
  isInstalledStatus,
  sortMpCompatFixes,
  summarizeMpCompatFixes,
  type MpCompatFilter,
} from '../../utils/mpCompatFixes';
import { CompatSourcesDrawer } from './CompatSourcesDrawer';

type CatalogResult = { key: string; scannedMods?: ModRecord[]; checkedAt: number; data: MpCompatCatalogResponse };

interface CompatFixesPanelProps {
  visible: boolean;
  mods: ModRecord[];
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
  mods,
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
  const catalogName = isLocal ? 'GitHub mods' : 'compatibility fixes';
  const configuredRepos = useMemo<MpCompatRepoSource[]>(
    () => isLocal ? settings.localModRepos ?? [] : settings.mpCompatRepos ?? DEFAULT_MPCOMPAT_REPOS,
    [isLocal, settings.localModRepos, settings.mpCompatRepos]
  );

  const [catalogResult, setCatalogResult] = useState<CatalogResult>();
  const loadedCatalog = useRef<CatalogResult | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(new Set<string>());
  const [filter, setFilter] = useState<MpCompatFilter | 'review'>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const catalogRequestId = useRef(0);
  const activeIdsRef = useRef<string[]>(activeIds);
  activeIdsRef.current = activeIds;

  const reposKey = useMemo(
    () => JSON.stringify([scope, configuredRepos]),
    [scope, configuredRepos]
  );
  const scannedMods = isLocal ? undefined : mods;
  const currentInput = useRef({ reposKey, scannedMods, visible });
  currentInput.current = { reposKey, scannedMods, visible };
  const currentCatalog = catalogResult?.key === reposKey && catalogResult.scannedMods === scannedMods
    ? catalogResult : null;
  const catalog = currentCatalog?.data;

  const loadCatalog = useCallback(
    async (
      forceRefresh = false,
      signal?: AbortSignal
    ) => {
      const input = currentInput.current;
      if (!input.visible || input.reposKey !== reposKey) return;
      const requestId = ++catalogRequestId.current;
      const isCurrent = () => !signal?.aborted && requestId === catalogRequestId.current
        && currentInput.current.visible && currentInput.current.reposKey === input.reposKey
        && currentInput.current.scannedMods === input.scannedMods;
      setLoading(true);
      setError(null);
      try {
        const data = await api.getMpCompatFixes(
          { activeIds: activeIdsRef.current, refresh: forceRefresh, repos: configuredRepos, scope },
          signal
        );
        if (!isCurrent()) return;
        const result = { key: reposKey, scannedMods: input.scannedMods, checkedAt: Date.now(), data };
        loadedCatalog.current = result;
        setCatalogResult(result);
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
    if (!visible) {
      ++catalogRequestId.current;
      setLoading(false);
      return;
    }
    if (loadedCatalog.current?.key === reposKey && loadedCatalog.current.scannedMods === scannedMods) return;
    const controller = new AbortController();
    void loadCatalog(false, controller.signal);
    return () => controller.abort();
  }, [visible, reposKey, scannedMods, loadCatalog]);

  useEffect(() => { setSelected(new Set()); }, [reposKey, filter, search, sourceFilter, visible]);

  const activeSet = useMemo(
    () => new Set(activeIds.map((id) => id.toLowerCase())),
    [activeIds]
  );

  const enabledRepoCount = configuredRepos.filter((r) => r.enabled).length;
  const showSourceBadges = enabledRepoCount > 1 || (isLocal && enabledRepoCount > 0);

  // Re-evaluate active and target status from live draft/catalog props for instant toggle feedback.
  const liveFixes = useMemo(() => {
    // Wait for the exclusion list before making installed copies selectable.
    if (isLocal && !catalog && !error) return [];
    const modsList = Object.values(catalogById);
    const enriched = localModRows(catalog?.fixes ?? [], mods, activeSet, isLocal, catalog?.multiplayerPackageIds).map((fix) => {
      const targetMod = isLocal ? undefined : (
        (fix.targetWorkshopId
          ? modsList.find((m) => m.workshopId === fix.targetWorkshopId)
          : undefined) ??
        fix.targetPackageIds.map((id) => catalogById[id]).find(Boolean)
      );
      return {
        ...fix,
        targetInstalled: Boolean(targetMod),
        targetActive: Boolean(targetMod && activeSet.has(targetMod.packageIdLower)),
        targetModIdLower: targetMod?.packageIdLower,
      };
    });
    return sortMpCompatFixes(enriched);
  }, [catalog, mods, catalogById, activeSet, isLocal, error]);

  const summary = useMemo(() => summarizeMpCompatFixes(liveFixes), [liveFixes]);
  const reviewFixes = useMemo(() => isLocal ? [] : liveFixes.filter(needsCompatReview), [isLocal, liveFixes]);
  const filteredFixes = useMemo(
    () => filterMpCompatFixes(filter === 'review' && !isLocal ? reviewFixes : liveFixes,
      filter === 'review' ? 'all' : filter, search, showSourceBadges ? sourceFilter : 'all'),
    [liveFixes, reviewFixes, filter, isLocal, search, showSourceBadges, sourceFilter]
  );

  // A refresh can remove rows even if the filters did not change.
  useEffect(() => {
    const visibleIds = new Set(filteredFixes.map(rowId));
    setSelected(prev => [...prev].every(id => visibleIds.has(id)) ? prev : new Set([...prev].filter(id => visibleIds.has(id))));
  }, [filteredFixes]);

  const { pending, feedback, installItems, removeItems } = useLocalModActions({
    scope, visible, mods, activeSet, onEnableMods, onDisableMods, onToast, onRefresh,
    onReload: loadCatalog, clearSelection: () => setSelected(new Set()),
  });

  const missingForActive = liveFixes.filter((f) => f.targetActive && f.installStatus === 'not_installed');
  const updatesAvailable = liveFixes.filter((f) => f.installStatus === 'update_available');
  const inactiveForActiveIds = liveFixes
    .filter((f) => f.targetActive && isInstalledStatus(f.installStatus) && !f.installedActive)
    .map((f) => f.packageIdLower);
  const allActiveFixIds = liveFixes
    .filter((f) => f.installedActive)
    .map((f) => f.packageIdLower);

  const busy = pending || loading;

  if (!visible) return null;

  const filterButtons: Array<[MpCompatFilter | 'review', string]> = [
    ['all', `All (${summary.total})`],
    isLocal ? ['active', `Active (${summary.active})`] : ['recommended', `Recommended (${summary.recommended})`],
    ['installed', `Installed (${summary.installed})`],
    ['updates', `Updates (${summary.updatesAvailable})`],
  ];
  if (!isLocal) filterButtons.push(['review', `Needs review (${reviewFixes.length})`]);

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
      {feedback}
      {/* Compact single toolbar */}
      <fieldset disabled={pending} className="flex flex-wrap items-center gap-2 min-w-0">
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
          {!isLocal && <button
            type="button"
            className="tool-button outlined disabled:opacity-50"
            disabled={busy || reviewFixes.length === 0}
            title="Download all fixes needing build review"
            onClick={() => downloadJson('mpcompat-revalidation', compatRevalidationReport(reviewFixes), true)}
          >
            <Download className="w-3.5 h-3.5" /> Revalidation report
          </button>}
          {primaryBulk && !selected.size && (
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
            disabled={pending}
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
            disabled={busy || enabledRepoCount === 0}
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
      </fieldset>

      {/* Inline multi-repo source drawer */}
      {sourcesOpen && (
        <fieldset disabled={pending} className="min-w-0">
          <CompatSourcesDrawer
            scope={scope}
            settings={settings}
            repos={configuredRepos}
            statuses={catalog?.repos ?? []}
            onSettingsSaved={onSettingsSaved}
            onReposChanged={() => setSourceFilter('all')}
            onToast={onToast}
          />
        </fieldset>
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

      {error && (!isLocal || !catalog?.fixes.length) && (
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

      {isLocal && !configuredRepos.length && !sourcesOpen && (
        <button type="button" className="tool-button outlined" onClick={() => setSourcesOpen(true)}>
          <FolderGit2 size={14} /> Add a GitHub repository
        </button>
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
          {isLocal && !configuredRepos.length ? 'No matching local mods.' : enabledRepoCount === 0
            ? 'All repositories are disabled. Open Sources to enable one.'
            : filter === 'review' ? 'No fixes need build review in this view.'
            : `No ${catalogName} match the current filter.`}
        </div>
      )}

      {filteredFixes.length > 0 && <LocalModTable
        rows={filteredFixes} local={isLocal} busy={busy} configured={Boolean(settings.localModsPath)}
        selected={selected} onSelect={setSelected} onInstall={installItems} onRemove={removeItems}
        onToggle={(active, ids) => active ? onEnableMods(ids) : onDisableMods(ids)} onInspect={onInspect}
      />}

      {/* Subtle footer metadata */}
      {catalog && filteredFixes.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <span className="tabular-nums">
            {summary.installed} installed · {summary.active} active
            {!isLocal && ` · ${summary.missingForActive} missing for active mods`}
          </span>
          <div className="flex items-center gap-3">
            {!isLocal && allActiveFixIds.length > 0 && (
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
            <span>Checked {new Date(isLocal ? catalog.fetchedAt : currentCatalog.checkedAt).toLocaleTimeString()}</span>
          </div>
        </div>
      )}
    </div>
  );
};
