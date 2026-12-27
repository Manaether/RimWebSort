import React, { useState } from 'react';
import {
  DEFAULT_MPCOMPAT_BRANCH,
  DEFAULT_MPCOMPAT_REPOS,
  parseGitHubRepoSlug,
  type GithubModScope,
  type MpCompatRepoSource,
  type MpCompatRepoStatus,
} from '#shared';
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { api } from '../../api';
import type { AppSettings } from '../../types';
import { ToggleSwitch } from './HostSettingsPanel';

interface CompatSourcesDrawerProps {
  scope?: GithubModScope;
  settings: AppSettings;
  repos: MpCompatRepoSource[];
  statuses: MpCompatRepoStatus[];
  onSettingsSaved: (next: AppSettings) => void;
  onReposChanged: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export const CompatSourcesDrawer: React.FC<CompatSourcesDrawerProps> = ({
  scope = 'multiplayer',
  settings,
  repos,
  statuses,
  onSettingsSaved,
  onReposChanged,
  onToast,
}) => {
  const isLocal = scope === 'local';
  const [repoInput, setRepoInput] = useState('');
  const [branchInput, setBranchInput] = useState(DEFAULT_MPCOMPAT_BRANCH);
  const [labelInput, setLabelInput] = useState('');
  const [saving, setSaving] = useState(false);

  const statusById = new Map(statuses.map((s) => [s.id, s]));

  const persistRepos = async (next: MpCompatRepoSource[], message?: string) => {
    setSaving(true);
    try {
      const saved = await api.saveSettings({
        ...settings,
        [isLocal ? 'localModRepos' : 'mpCompatRepos']: next,
      });
      onSettingsSaved(saved);
      onReposChanged();
      if (message) onToast('success', message);
      return true;
    } catch (err) {
      onToast('error', (err as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseGitHubRepoSlug(repoInput);
    if (!parsed) {
      onToast('error', 'Enter a valid GitHub repo (owner/repo or https://github.com/owner/repo).');
      return;
    }
    const branch = branchInput.trim() || DEFAULT_MPCOMPAT_BRANCH;
    const key = `${parsed.slug.toLowerCase()}@${branch}`;
    if (repos.some((r) => `${r.repo.toLowerCase()}@${r.branch}` === key)) {
      onToast('info', `${parsed.slug}@${branch} is already in your sources.`);
      return;
    }
    const label = labelInput.trim() || (isLocal ? parsed.slug : parsed.owner);
    const next: MpCompatRepoSource[] = [
      ...repos,
      { id: key, label, repo: parsed.slug, branch, enabled: true },
    ];
    if (!await persistRepos(next, `Added ${parsed.slug}@${branch}`)) return;
    setRepoInput('');
    setBranchInput(DEFAULT_MPCOMPAT_BRANCH);
    setLabelInput('');
  };

  const handleToggle = (id: string, enabled: boolean) => {
    const next = repos.map((r) => (r.id === id ? { ...r, enabled } : r));
    void persistRepos(next);
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= repos.length) return;
    const next = [...repos];
    [next[index], next[target]] = [next[target], next[index]];
    void persistRepos(next);
  };

  const handleRemove = (id: string) => {
    const removed = repos.find((r) => r.id === id);
    const next = repos.filter((r) => r.id !== id);
    void persistRepos(next, removed ? `Removed ${removed.repo}` : undefined);
  };

  const handleReset = () => {
    void persistRepos(
      DEFAULT_MPCOMPAT_REPOS.map((r) => ({ ...r })),
      'Reset compat sources to default.'
    );
  };

  return (
    <section
      className="rounded-lg border p-3 space-y-3"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold">
          {isLocal ? 'GitHub Repositories' : 'Compat Repositories'}
          <span className="ml-2 font-normal text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Higher rows take priority when two repos provide the same packageId.
          </span>
        </div>
        {!isLocal && <button
          type="button"
          disabled={saving}
          onClick={handleReset}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border cursor-pointer disabled:opacity-50"
          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
        >
          <RotateCcw className="w-3 h-3" />
          Reset defaults
        </button>}
      </div>

      {repos.length === 0 ? (
        <div className="text-xs py-2" style={{ color: 'var(--text-muted)' }}>
          {isLocal ? 'Add a repository with an About/About.xml file at its root or in a mod folder.' : 'No repositories configured. Add one below or reset defaults.'}
        </div>
      ) : (
        <div
          className="rounded-md border divide-y"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
        >
          {repos.map((source, idx) => {
            const st = statusById.get(source.id);
            return (
              <div
                key={source.id}
                className="px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <ToggleSwitch
                    checked={source.enabled}
                    label={`Enable ${source.repo}`}
                    disabled={saving}
                    onChange={(enabled) => handleToggle(source.id, enabled)}
                  />
                  <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                    {source.label && (
                      <span className="font-semibold">{source.label}</span>
                    )}
                    <a
                      href={`https://github.com/${source.repo}/tree/${encodeURIComponent(source.branch)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[11px] hover:underline truncate"
                      style={{ color: 'var(--info)' }}
                    >
                      {source.repo}@{source.branch}
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                    {st?.commitSha && (
                      <span
                        className="px-1.5 py-0.5 rounded font-mono text-[10px]"
                        style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-muted)' }}
                      >
                        {st.commitSha.slice(0, 7)}
                      </span>
                    )}
                    {st && source.enabled && !st.error && (
                      <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {st.fixCount} {isLocal
                          ? (st.fixCount === 1 ? 'mod' : 'mods')
                          : (st.fixCount === 1 ? 'fix' : 'fixes')}
                        {st.fromCache ? ' · cached' : ''}
                      </span>
                    )}
                    {st?.error && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px]"
                        style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                      >
                        {st.error}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label="Move up"
                    disabled={saving || idx === 0}
                    onClick={() => handleMove(idx, -1)}
                    className="p-1 rounded border cursor-pointer disabled:opacity-30"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Move down"
                    disabled={saving || idx === repos.length - 1}
                    onClick={() => handleMove(idx, 1)}
                    className="p-1 rounded border cursor-pointer disabled:opacity-30"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${source.repo}`}
                    disabled={saving}
                    onClick={() => handleRemove(source.id)}
                    className="p-1 rounded border cursor-pointer disabled:opacity-30"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--danger)' }}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <form onSubmit={(e) => void handleAdd(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
        <input
          type="text"
          aria-label="GitHub repository"
          value={repoInput}
          onChange={(e) => setRepoInput(e.target.value)}
          placeholder="owner/repo or https://github.com/owner/repo"
          className="sm:col-span-6 px-2.5 py-1.5 rounded-md border outline-none font-mono text-xs"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        />
        <input
          type="text"
          aria-label="Git branch"
          value={branchInput}
          onChange={(e) => setBranchInput(e.target.value)}
          placeholder="main"
          className="sm:col-span-2 px-2.5 py-1.5 rounded-md border outline-none font-mono text-xs"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        />
        <input
          type="text"
          aria-label="Repository label"
          value={labelInput}
          onChange={(e) => setLabelInput(e.target.value)}
          placeholder="Label (optional)"
          className="sm:col-span-2 px-2.5 py-1.5 rounded-md border outline-none text-xs"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        />
        <button
          type="submit"
          disabled={saving || !repoInput.trim()}
          className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50 btn-transition"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
        >
          <Plus className="w-3.5 h-3.5" />
          Add
        </button>
      </form>
      <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
        Private repositories require GitHub CLI and an entry like <code>owner/repo@main</code> in
        {' '}<code>data/github-cli-sources.json</code>. Keep access tokens out of this form.
      </p>
    </section>
  );
};
