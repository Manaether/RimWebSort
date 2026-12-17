import React, { useMemo, useState } from 'react';
import { Copy, ExternalLink, Wand2 } from 'lucide-react';
import type { BrokenModFolder, DiagnosticsResult } from '../../types';
import { ModalShell } from './ModalShell';

interface IssuesDrawerProps {
  diagnostics: DiagnosticsResult;
  brokenFolders: BrokenModFolder[];
  initialFilter?: string;
  onEnableMods: (ids: string[]) => void;
  onDisableMods: (ids: string[]) => void;
  onDismissReplacement?: (modId: string) => void;
  onInspect: (id: string) => void;
  onClose: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export const IssuesDrawer: React.FC<IssuesDrawerProps> = ({
  diagnostics,
  brokenFolders,
  initialFilter = 'all',
  onEnableMods,
  onDisableMods,
  onDismissReplacement,
  onInspect,
  onClose,
  onToast,
}) => {
  const [filter, setFilter] = useState(initialFilter);
  const [tab, setTab] = useState<'issues' | 'missingSheet' | 'broken'>('issues');

  const filteredIssues = useMemo(() => {
    return diagnostics.issues.filter((i) => {
      if (filter === 'all') return true;
      if (filter === 'errors') return i.severity === 'error';
      if (filter === 'warnings') return i.severity === 'warning';
      return i.category === filter;
    });
  }, [diagnostics.issues, filter]);

  const copyAllWorkshopUrls = async () => {
    const urls = diagnostics.missingDeps
      .map((m) => m.steamWebUrl || m.searchUrl)
      .filter(Boolean);
    await navigator.clipboard.writeText(urls.join('\n'));
    onToast('success', `Copied ${urls.length} Steam Workshop links`);
  };

  return (
    <ModalShell
      title="Diagnostics & Missing Mods"
      subtitle={`${diagnostics.counts.errors} errors · ${diagnostics.counts.warnings} warnings · ${diagnostics.missingDeps.length} missing dependencies`}
      maxWidth="max-w-4xl"
      onClose={onClose}
      footer={
        <>
          {diagnostics.transitiveInactiveDeps.length > 0 && (
            <button
              onClick={() => onEnableMods(diagnostics.transitiveInactiveDeps)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer btn-transition"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Wand2 className="w-3.5 h-3.5" />
              Enable All Inactive Deps ({diagnostics.transitiveInactiveDeps.length})
            </button>
          )}
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Close
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="inline-flex rounded-md border p-0.5 gap-0.5"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            <button
              onClick={() => setTab('issues')}
              className="px-2.5 py-1 rounded text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: tab === 'issues' ? 'var(--bg-selected)' : 'transparent',
                color: tab === 'issues' ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              All Diagnostics ({diagnostics.issues.length})
            </button>
            <button
              onClick={() => setTab('missingSheet')}
              className="px-2.5 py-1 rounded text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: tab === 'missingSheet' ? 'var(--bg-selected)' : 'transparent',
                color: tab === 'missingSheet' ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              Missing Mods Sheet ({diagnostics.missingDeps.length})
            </button>
            {brokenFolders.length > 0 && (
              <button
                onClick={() => setTab('broken')}
                className="px-2.5 py-1 rounded text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: tab === 'broken' ? 'var(--bg-selected)' : 'transparent',
                  color: tab === 'broken' ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                Broken Folders ({brokenFolders.length})
              </button>
            )}
          </div>

          {tab === 'issues' && (
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="px-2.5 py-1 rounded-md text-xs border"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <option value="all">All ({diagnostics.issues.length})</option>
              <option value="errors">Errors Only ({diagnostics.counts.errors})</option>
              <option value="warnings">Warnings Only ({diagnostics.counts.warnings})</option>
              <option value="missing_dependency">Missing Dependencies</option>
              <option value="inactive_dependency">Inactive Dependencies</option>
              <option value="outdated_version">Outdated Versions</option>
              <option value="load_order">Load Order Violations</option>
              <option value="incompatibility">Incompatibilities</option>
              <option value="replacement">Available Upgrades</option>
            </select>
          )}
        </div>

        {tab === 'issues' && (
          <div className="space-y-1.5">
            {filteredIssues.length === 0 ? (
              <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                No issues in this category.
              </div>
            ) : (
              filteredIssues.map((issue) => (
                <div
                  key={issue.id}
                  className="rounded-md border p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase"
                        style={{
                          backgroundColor:
                            issue.severity === 'error'
                              ? 'var(--danger-bg)'
                              : issue.severity === 'warning'
                                ? 'var(--warning-bg)'
                                : 'var(--info-bg)',
                          color:
                            issue.severity === 'error'
                              ? 'var(--danger)'
                              : issue.severity === 'warning'
                                ? 'var(--warning)'
                                : 'var(--info)',
                        }}
                      >
                        {issue.category.replace(/_/g, ' ')}
                      </span>
                      <button
                        onClick={() => {
                          onInspect(issue.modId);
                          onClose();
                        }}
                        className="font-semibold hover:underline cursor-pointer truncate"
                      >
                        {issue.modName}
                      </button>
                    </div>
                    <p style={{ color: 'var(--text-secondary)' }}>{issue.message}</p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {issue.category === 'inactive_dependency' && issue.targetModId && (
                      <button
                        onClick={() => onEnableMods([issue.targetModId!])}
                        className="px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                      >
                        Enable {issue.targetModName || 'Dep'}
                      </button>
                    )}
                    {issue.category === 'incompatibility' && issue.targetModId && (
                      <button
                        onClick={() => onDisableMods([issue.targetModId!])}
                        className="px-2 py-1 rounded text-[11px] font-medium cursor-pointer"
                        style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                      >
                        Disable {issue.targetModName}
                      </button>
                    )}
                    {issue.category === 'replacement' && onDismissReplacement && (
                      <button
                        onClick={() => onDismissReplacement(issue.modId)}
                        className="px-2 py-1 rounded text-[11px] border cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                      >
                        Dismiss
                      </button>
                    )}
                    {(issue.steamWebUrl || issue.searchUrl) && (
                      <a
                        href={issue.steamWebUrl || issue.searchUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border"
                        style={{ borderColor: 'var(--border-strong)', color: 'var(--info)' }}
                      >
                        <ExternalLink className="w-3 h-3" />
                        {issue.steamWebUrl ? 'Workshop' : 'Search Steam'}
                      </a>
                    )}
                    {issue.steamClientUrl && (
                      <a
                        href={issue.steamClientUrl}
                        className="px-2 py-1 rounded text-[11px] border"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                      >
                        Steam App
                      </a>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'missingSheet' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Required mods missing from your disk, with resolved Steam Workshop links.
              </p>
              {diagnostics.missingDeps.length > 0 && (
                <button
                  onClick={() => void copyAllWorkshopUrls()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border cursor-pointer"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy All URLs
                </button>
              )}
            </div>

            {diagnostics.missingDeps.length === 0 ? (
              <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                All required dependencies are installed locally!
              </div>
            ) : (
              <div className="space-y-1.5">
                {diagnostics.missingDeps.map((dep) => (
                  <div
                    key={dep.packageIdLower}
                    className="rounded-md border p-2.5 flex items-center justify-between gap-2 text-xs"
                    style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold">{dep.displayName}</div>
                      <div className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                        {dep.packageId} · Required by {dep.requiredBy.length} active mod(s)
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={dep.steamWebUrl || dep.searchUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                      >
                        <ExternalLink className="w-3 h-3" />
                        {dep.steamWebUrl ? 'Open Workshop' : 'Search Workshop'}
                      </a>
                      {dep.steamClientUrl && (
                        <a
                          href={dep.steamClientUrl}
                          className="px-2 py-1 rounded text-[11px] border"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          Steam App
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'broken' && (
          <div className="space-y-1.5">
            {brokenFolders.map((b) => (
              <div
                key={b.path}
                className="rounded border p-2.5 text-xs"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="font-semibold">{b.folderName} ({b.source})</div>
                <div style={{ color: 'var(--danger)' }}>{b.reason}</div>
                <div className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {b.path}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
};
