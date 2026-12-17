import React, { useState } from 'react';
import {
  Check,
  CloudOff,
  Copy,
  ExternalLink,
  FileCode2,
  FolderOpen,
  Lock,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  DiagnosticsResult,
  ModRecord,
  ModUserMeta,
  UserRulesFile,
} from '../types';
import { renderUnityRichText } from '../utils/unityRichText';

interface InspectorPaneProps {
  inspectedId: string;
  catalogById: Record<string, ModRecord>;
  activeSet: Set<string>;
  diagnostics: DiagnosticsResult | null;
  userRules: UserRulesFile;
  modMeta: Record<string, ModUserMeta>;
  gameMajorMinor: string;
  onInspect: (id: string) => void;
  onEnableMods: (ids: string[]) => void;
  onDisableMods: (ids: string[]) => void;
  onForceDisable?: (ids: string[]) => void;
  onUpdateUserRules: (rules: UserRulesFile) => Promise<void>;
  onUpdateModMeta: (idLower: string, meta: ModUserMeta) => Promise<void>;
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

type InspectorTab = 'overview' | 'deps' | 'rules' | 'contents';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const InspectorPane: React.FC<InspectorPaneProps> = ({
  inspectedId,
  catalogById,
  activeSet,
  diagnostics,
  userRules,
  modMeta,
  gameMajorMinor,
  onInspect,
  onEnableMods,
  onDisableMods,
  onForceDisable,
  onUpdateUserRules,
  onUpdateModMeta,
  onRefresh,
  onToast,
}) => {
  const [tab, setTab] = useState<InspectorTab>('overview');
  const [copiedId, setCopiedId] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [ruleDirection, setRuleDirection] = useState<'loadAfter' | 'loadBefore'>('loadAfter');
  const [ruleTarget, setRuleTarget] = useState('');
  const [confirmActionMode, setConfirmActionMode] = useState<null | 'unsubscribe' | 'delete'>(null);
  const [deleting, setDeleting] = useState(false);

  const mod = catalogById[inspectedId];
  const issues = diagnostics?.issuesByMod[inspectedId] || [];
  const versionStatus = diagnostics?.versionStatusByMod[inspectedId];
  const replacement = diagnostics?.replacementsByMod[inspectedId];
  const dependents = diagnostics?.dependentsByMod[inspectedId] || [];
  const meta = modMeta[inspectedId] || { tags: [], notes: '' };
  const isActive = activeSet.has(inspectedId);

  if (!mod) {
    return (
      <aside
        className="rounded-lg border p-4 flex flex-col gap-3 min-h-0 overflow-y-auto"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="text-sm font-semibold" style={{ color: 'var(--danger)' }}>
          Missing / Uninstalled Mod
        </div>
        <div className="text-xs font-mono break-all" style={{ color: 'var(--text-secondary)' }}>
          {inspectedId}
        </div>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          This packageId is active in your list, but no matching mod folder was found on disk.
        </p>
        <a
          href={`https://steamcommunity.com/workshop/browse/?appid=294100&searchtext=${encodeURIComponent(inspectedId)}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium w-fit"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
        >
          <ExternalLink className="w-3.5 h-3.5" />
          Search Steam Workshop
        </a>
      </aside>
    );
  }

  const copyPackageId = async () => {
    await navigator.clipboard.writeText(mod.packageId);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1500);
  };

  const addTag = async () => {
    const clean = tagInput.trim();
    if (!clean || meta.tags.includes(clean)) return;
    await onUpdateModMeta(inspectedId, { ...meta, tags: [...meta.tags, clean] });
    setTagInput('');
  };

  const removeTag = async (t: string) => {
    await onUpdateModMeta(inspectedId, { ...meta, tags: meta.tags.filter((x) => x !== t) });
  };

  const currentUserRule = userRules.rules[inspectedId] || {};

  const addCustomRule = async () => {
    const target = ruleTarget.trim().toLowerCase();
    if (!target || target === inspectedId) return;
    const existing = currentUserRule[ruleDirection] || [];
    if (existing.includes(target)) return;
    const nextRules = {
      ...userRules,
      rules: {
        ...userRules.rules,
        [inspectedId]: {
          ...currentUserRule,
          [ruleDirection]: [...existing, target],
        },
      },
    };
    await onUpdateUserRules(nextRules);
    setRuleTarget('');
  };

  const toggleRulePin = async (field: 'loadTop' | 'loadBottom') => {
    const nextEntry = { ...currentUserRule, [field]: !currentUserRule[field] };
    await onUpdateUserRules({
      ...userRules,
      rules: { ...userRules.rules, [inspectedId]: nextEntry },
    });
  };

  const removeCustomTarget = async (field: 'loadAfter' | 'loadBefore', target: string) => {
    const list = (currentUserRule[field] || []).filter((x) => x !== target);
    await onUpdateUserRules({
      ...userRules,
      rules: {
        ...userRules.rules,
        [inspectedId]: { ...currentUserRule, [field]: list },
      },
    });
  };

  const handleFreeze = async () => {
    try {
      const res = await api.freezeMod(mod.modKey);
      onToast('success', `Frozen local copy created at ${res.destPath}`);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleUnsubscribeDirect = async (deleteLocalFolder: boolean) => {
    if (mod.source !== 'workshop') return;
    setDeleting(true);
    try {
      const res = await api.steamUgc({
        action: 'unsubscribe',
        workshopIds: [mod.folderName],
        deleteLocalFolder,
      });
      setConfirmActionMode(null);
      if (
        deleteLocalFolder &&
        isActive &&
        (!mod.duplicatePaths || mod.duplicatePaths.length <= 1)
      ) {
        (onForceDisable || onDisableMods)([inspectedId]);
      }
      onToast(
        'success',
        `Unsubscribed from ${mod.name} via Steam (${res.deletedFolders.length ? 'folder removed' : 'Steam synced'})`
      );
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteMod = async (openSteamPage: boolean) => {
    if (mod.source === 'official') return;
    setDeleting(true);
    try {
      const res = await api.deleteMod({
        source: mod.source,
        folderName: mod.folderName,
        openSteamPage,
      });
      setConfirmActionMode(null);
      if (isActive && (!mod.duplicatePaths || mod.duplicatePaths.length <= 1)) {
        (onForceDisable || onDisableMods)([inspectedId]);
      }
      onToast(
        'success',
        res.openedSteam
          ? `Deleted folder and opened Steam page for ${mod.name} (click Unsubscribe in Steam)`
          : `Deleted ${mod.source} mod folder ${mod.folderName}`
      );
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  const workshopWebUrl = mod.workshopId
    ? `https://steamcommunity.com/sharedfiles/filedetails/?id=${mod.workshopId}`
    : mod.url;

  return (
    <aside
      className="flex flex-col min-w-0 min-h-0 rounded-lg border overflow-hidden"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div
        className="relative h-36 shrink-0 flex items-center justify-center overflow-hidden border-b"
        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
      >
        {mod.hasPreview ? (
          <img
            src={api.previewUrl(mod.modKey)}
            alt={mod.name}
            className="w-full h-full object-cover mod-preview-img"
          />
        ) : (
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            No Preview.png
          </div>
        )}
        <div className="absolute top-2 right-2 flex items-center gap-1">
          <button
            onClick={() => (isActive ? onDisableMods([inspectedId]) : onEnableMods([inspectedId]))}
            className="px-2 py-1 rounded text-[11px] font-semibold shadow cursor-pointer btn-transition"
            style={{
              backgroundColor: isActive ? 'var(--success)' : 'var(--accent)',
              color: isActive ? '#062016' : 'var(--accent-fg)',
            }}
          >
            {isActive ? 'Active' : 'Activate'}
          </button>
        </div>
      </div>

      <div className="p-3 border-b space-y-2 shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-semibold leading-snug">{mod.name}</h3>
          <span
            className="text-[11px] font-medium px-1.5 py-0.5 rounded shrink-0"
            style={{
              backgroundColor:
                versionStatus === 'outdated' ? 'var(--warning-bg)' : 'var(--success-bg)',
              color: versionStatus === 'outdated' ? 'var(--warning)' : 'var(--success)',
            }}
          >
            {mod.supportedVersions.join(', ') || 'No Version'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          <span className="truncate">
            by {mod.authors.join(', ') || 'Unknown'} · {formatBytes(mod.sizeBytes)}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <code
            className="text-[11px] px-1.5 py-0.5 rounded truncate flex-1"
            style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
          >
            {mod.packageId}
          </code>
          <button
            onClick={copyPackageId}
            className="p-1 rounded border cursor-pointer btn-transition"
            style={{ borderColor: 'var(--border-subtle)' }}
            title="Copy packageId"
          >
            {copiedId ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          </button>
        </div>

        <div className="flex flex-wrap gap-1 pt-0.5">
          {workshopWebUrl && (
            <a
              href={workshopWebUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border hover:brightness-110"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--info)',
              }}
            >
              <ExternalLink className="w-3 h-3" />
              Workshop
            </a>
          )}
          {mod.workshopId && (
            <a
              href={`steam://url/CommunityFilePage/${mod.workshopId}`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border hover:brightness-110"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              Steam Client
            </a>
          )}
          <button
            onClick={() => void api.openFolder('mod', mod.modKey)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border cursor-pointer hover:brightness-110"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <FolderOpen className="w-3 h-3" />
            Folder
          </button>
          <button
            onClick={() => void api.openAbout(mod.modKey)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border cursor-pointer hover:brightness-110"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <FileCode2 className="w-3 h-3" />
            About.xml
          </button>
          {mod.source === 'workshop' && (
            <button
              onClick={handleFreeze}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border cursor-pointer hover:brightness-110"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--accent)',
              }}
              title="Clone into local Mods/ folder to freeze against Steam auto-updates"
            >
              <Lock className="w-3 h-3" />
              Freeze
            </button>
          )}
          {mod.source === 'workshop' && (
            <button
              onClick={() => setConfirmActionMode('unsubscribe')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border cursor-pointer hover:brightness-110"
              style={{
                backgroundColor: 'var(--warning-bg)',
                borderColor: 'transparent',
                color: 'var(--warning)',
              }}
              title="Unsubscribe from this mod via Steam"
            >
              <CloudOff className="w-3 h-3" />
              Unsubscribe
            </button>
          )}
          {(mod.source === 'local' || mod.source === 'workshop') && (
            <button
              onClick={() => setConfirmActionMode('delete')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border cursor-pointer hover:brightness-110"
              style={{
                backgroundColor: 'var(--danger-bg)',
                borderColor: 'transparent',
                color: 'var(--danger)',
              }}
              title={
                mod.source === 'workshop'
                  ? 'Delete local Workshop folder from disk'
                  : 'Delete local mod folder'
              }
            >
              <Trash2 className="w-3 h-3" />
              Delete
            </button>
          )}
        </div>
      </div>

      <div
        className="grid grid-cols-4 border-b text-[11px] font-medium shrink-0"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        {(
          [
            ['overview', 'Overview'],
            ['deps', `Deps (${mod.dependencies.length})`],
            ['rules', `Rules (${issues.length})`],
            ['contents', 'Contents'],
          ] as Array<[InspectorTab, string]>
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className="py-2 text-center border-b-2 cursor-pointer btn-transition"
            style={{
              borderColor: tab === k ? 'var(--accent)' : 'transparent',
              color: tab === k ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3 min-h-0">
        {tab === 'overview' && (
          <>
            {replacement && (
              <div
                className="rounded-md border p-2.5 text-xs space-y-1.5"
                style={{ backgroundColor: 'var(--info-bg)', borderColor: 'rgba(56, 189, 248, 0.35)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--info)' }}>
                    <Sparkles className="w-3.5 h-3.5" />
                    Recommended Upgrade: {replacement.newName}
                  </div>
                  <button
                    onClick={() => {
                      const prev = userRules.ignoredReplacements || [];
                      if (!prev.includes(inspectedId)) {
                        void onUpdateUserRules({
                          ...userRules,
                          ignoredReplacements: [...prev, inspectedId],
                        });
                      }
                    }}
                    className="px-1.5 py-0.5 rounded text-[10px] border cursor-pointer hover:brightness-110"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                    title="Dismiss this upgrade suggestion"
                  >
                    Dismiss
                  </button>
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  Maintained by {replacement.newAuthor || 'community'} (versions:{' '}
                  {replacement.newVersions.join(', ') || gameMajorMinor})
                </div>
                <div className="flex gap-2">
                  <a
                    href={replacement.steamWebUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="underline font-medium"
                    style={{ color: 'var(--info)' }}
                  >
                    Open Replacement on Steam
                  </a>
                  <a
                    href={replacement.steamClientUrl}
                    className="underline font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Steam Client
                  </a>
                </div>
              </div>
            )}

            <div
              className="rounded-md border p-2.5 space-y-2"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <div
                className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                <Tag className="w-3 h-3" />
                Personal Tags & Notes
              </div>
              <div className="flex flex-wrap gap-1">
                {meta.tags.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px]"
                    style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
                  >
                    #{t}
                    <button onClick={() => void removeTag(t)} className="cursor-pointer opacity-70 hover:opacity-100">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                ))}
                <div className="flex items-center gap-1">
                  <input
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void addTag()}
                    placeholder="Add tag..."
                    className="w-24 px-1.5 py-0.5 rounded text-[11px] border outline-none"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                  />
                  <button
                    onClick={() => void addTag()}
                    className="p-0.5 rounded border cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <textarea
                rows={2}
                value={meta.notes || ''}
                onChange={(e) =>
                  void onUpdateModMeta(inspectedId, { ...meta, notes: e.target.value })
                }
                placeholder="Notes about this mod (load quirks, MP safety, settings)..."
                className="w-full rounded border px-2 py-1 text-xs outline-none resize-y"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              />
            </div>

            <div style={{ color: 'var(--text-secondary)' }}>
              {mod.description ? (
                renderUnityRichText(mod.description)
              ) : (
                <p className="text-xs italic" style={{ color: 'var(--text-muted)' }}>
                  No description provided in About.xml.
                </p>
              )}
            </div>
          </>
        )}

        {tab === 'deps' && (
          <div className="space-y-3 text-xs">
            <div>
              <h4 className="font-semibold mb-1.5">Required Mods ({mod.dependencies.length})</h4>
              {mod.dependencies.length === 0 ? (
                <p style={{ color: 'var(--text-muted)' }}>No required dependencies declared.</p>
              ) : (
                <div className="space-y-1.5">
                  {mod.dependencies.map((dep) => {
                    const installed = catalogById[dep.packageIdLower];
                    const depActive = activeSet.has(dep.packageIdLower);
                    const missingInfo = diagnostics?.missingDeps.find(
                      (m) => m.packageIdLower === dep.packageIdLower
                    );
                    const wsUrl =
                      dep.steamWorkshopUrl ||
                      missingInfo?.steamWebUrl ||
                      (installed?.workshopId
                        ? `https://steamcommunity.com/sharedfiles/filedetails/?id=${installed.workshopId}`
                        : undefined);
                    const searchUrl =
                      missingInfo?.searchUrl ||
                      `https://steamcommunity.com/workshop/browse/?appid=294100&searchtext=${encodeURIComponent(dep.displayName || dep.packageId)}`;

                    return (
                      <div
                        key={dep.packageIdLower}
                        className="rounded border p-2 flex items-center justify-between gap-2"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="min-w-0">
                          <button
                            onClick={() => onInspect(dep.packageIdLower)}
                            className="font-medium hover:underline text-left truncate block cursor-pointer"
                          >
                            {installed?.name || dep.displayName || dep.packageId}
                          </button>
                          <div className="text-[11px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
                            {dep.packageId}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {depActive ? (
                            <span
                              className="px-1.5 py-0.5 rounded text-[11px] font-medium"
                              style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                            >
                              Active
                            </span>
                          ) : installed ? (
                            <button
                              onClick={() => onEnableMods([dep.packageIdLower])}
                              className="px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                            >
                              Enable
                            </button>
                          ) : (
                            <div className="flex items-center gap-1">
                              {(dep.workshopId || missingInfo?.workshopId) && (
                                <button
                                  onClick={async () => {
                                    const wsId = (dep.workshopId || missingInfo?.workshopId)!;
                                    try {
                                      await api.steamUgc({ action: 'subscribe', workshopIds: [wsId] });
                                      onToast('success', `Subscribed to ${dep.displayName || dep.packageId} in Steam`);
                                      await onRefresh();
                                    } catch (err) {
                                      onToast('error', (err as Error).message);
                                    }
                                  }}
                                  className="px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                                  title="Subscribe directly in Steam client"
                                >
                                  Subscribe
                                </button>
                              )}
                              <a
                                href={wsUrl || searchUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold"
                                style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                              >
                                <ExternalLink className="w-3 h-3" />
                                {wsUrl ? 'Workshop' : 'Search'}
                              </a>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-semibold mb-1.5">Required By ({dependents.length})</h4>
              {dependents.length === 0 ? (
                <p style={{ color: 'var(--text-muted)' }}>No active mods depend on this mod.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {dependents.map((dId) => (
                    <button
                      key={dId}
                      onClick={() => onInspect(dId)}
                      className="px-2 py-1 rounded text-[11px] border cursor-pointer hover:brightness-110"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      {catalogById[dId]?.name || dId}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'rules' && (
          <div className="space-y-3 text-xs">
            {issues.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="font-semibold">Diagnostics ({issues.length})</h4>
                {issues.map((issue) => (
                  <div
                    key={issue.id}
                    className="rounded border p-2 text-[11px]"
                    style={{
                      backgroundColor:
                        issue.severity === 'error'
                          ? 'var(--danger-bg)'
                          : issue.severity === 'warning'
                            ? 'var(--warning-bg)'
                            : 'var(--info-bg)',
                      borderColor: 'transparent',
                    }}
                  >
                    {issue.message}
                  </div>
                ))}
              </div>
            )}

            <div
              className="rounded border p-2.5 space-y-2"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="font-semibold">Custom Rules for {mod.name}</div>
              <div className="flex gap-2">
                <button
                  onClick={() => void toggleRulePin('loadTop')}
                  className="px-2 py-1 rounded text-[11px] border cursor-pointer"
                  style={{
                    backgroundColor: currentUserRule.loadTop ? 'var(--bg-selected)' : 'var(--bg-surface)',
                    borderColor: currentUserRule.loadTop ? 'var(--accent)' : 'var(--border-subtle)',
                    color: currentUserRule.loadTop ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  Load Top (Pre-Core)
                </button>
                <button
                  onClick={() => void toggleRulePin('loadBottom')}
                  className="px-2 py-1 rounded text-[11px] border cursor-pointer"
                  style={{
                    backgroundColor: currentUserRule.loadBottom ? 'var(--bg-selected)' : 'var(--bg-surface)',
                    borderColor: currentUserRule.loadBottom ? 'var(--accent)' : 'var(--border-subtle)',
                    color: currentUserRule.loadBottom ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  Load Bottom
                </button>
              </div>

              <div className="flex gap-1.5">
                <select
                  value={ruleDirection}
                  onChange={(e) => setRuleDirection(e.target.value as 'loadAfter' | 'loadBefore')}
                  className="px-1.5 py-1 rounded text-[11px] border"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  <option value="loadAfter">Load After</option>
                  <option value="loadBefore">Load Before</option>
                </select>
                <input
                  value={ruleTarget}
                  onChange={(e) => setRuleTarget(e.target.value)}
                  placeholder="target.packageid"
                  className="flex-1 min-w-0 px-2 py-1 rounded text-[11px] border outline-none"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                />
                <button
                  onClick={() => void addCustomRule()}
                  className="px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                >
                  Add
                </button>
              </div>

              {(['loadAfter', 'loadBefore'] as const).map((dir) => {
                const list = currentUserRule[dir] || [];
                if (list.length === 0) return null;
                return (
                  <div key={dir} className="space-y-1">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Custom {dir}:
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {list.map((t) => (
                        <span
                          key={t}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono"
                          style={{ backgroundColor: 'var(--bg-surface)' }}
                        >
                          {t}
                          <button onClick={() => void removeCustomTarget(dir, t)} className="cursor-pointer">
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <RuleList title="About.xml loadAfter" items={mod.loadAfter} onInspect={onInspect} />
            <RuleList title="About.xml loadBefore" items={mod.loadBefore} onInspect={onInspect} />
            <RuleList title="Incompatible With" items={mod.incompatibleWith} onInspect={onInspect} />
          </div>
        )}

        {tab === 'contents' && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-1.5">
              <FootprintPill active={mod.contentFootprint.hasAssemblies} label={`DLLs (${mod.contentFootprint.assemblyCount})`} />
              <FootprintPill active={mod.contentFootprint.hasPatches} label="Patches" />
              <FootprintPill active={mod.contentFootprint.hasDefs} label="Defs" />
              <FootprintPill active={mod.contentFootprint.hasLanguages} label="Languages" />
            </div>
            {mod.contentFootprint.assemblyNames.length > 0 && (
              <div>
                <div className="font-semibold mb-1">Assemblies</div>
                <div className="font-mono text-[11px] space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {mod.contentFootprint.assemblyNames.map((a) => (
                    <div key={a}>{a}</div>
                  ))}
                </div>
              </div>
            )}
            <div>
              <div className="font-semibold mb-1">Version Subfolders</div>
              <div style={{ color: 'var(--text-secondary)' }}>
                {mod.versionFolders.length > 0 ? mod.versionFolders.join(', ') : 'Root folder only'}
              </div>
            </div>
            <div>
              <div className="font-semibold mb-1">Last Modified</div>
              <div style={{ color: 'var(--text-secondary)' }}>
                {new Date(mod.mtimeMs).toLocaleString()}
              </div>
            </div>
            <div>
              <div className="font-semibold mb-1">Disk Path</div>
              <div className="font-mono text-[11px] break-all" style={{ color: 'var(--text-muted)' }}>
                {mod.path}
              </div>
            </div>
            {mod.duplicatePaths && mod.duplicatePaths.length > 1 && (
              <div>
                <div className="font-semibold mb-1" style={{ color: 'var(--warning)' }}>
                  Duplicate Locations
                </div>
                <div className="font-mono text-[11px] space-y-1 break-all" style={{ color: 'var(--text-secondary)' }}>
                  {mod.duplicatePaths.map((p) => (
                    <div key={p}>{p}</div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {confirmActionMode && mod.source !== 'official' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div
            className="w-full max-w-md rounded-lg border p-4 space-y-3 shadow-2xl"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
          >
            <h4 className="text-sm font-semibold">
              {mod.source === 'local'
                ? 'Delete Local Mod Copy?'
                : confirmActionMode === 'unsubscribe'
                  ? 'Unsubscribe Workshop Mod?'
                  : 'Delete Workshop Mod Folder?'}
            </h4>

            <div className="text-xs space-y-1.5" style={{ color: 'var(--text-secondary)' }}>
              <div>
                <strong style={{ color: 'var(--text-primary)' }}>{mod.name}</strong> ·{' '}
                {formatBytes(mod.sizeBytes)}
              </div>
              <div className="font-mono text-[11px] break-all" style={{ color: 'var(--text-muted)' }}>
                {mod.path}
              </div>
              {mod.source === 'workshop' && (
                <p>
                  {confirmActionMode === 'unsubscribe' ? (
                    <>
                      <strong>Unsubscribe in Steam</strong> sends an unsubscribe request directly to
                      your running Steam client (just like RimSort/RimPy), or you can delete the
                      local folder immediately too.
                    </>
                  ) : (
                    <>
                      <strong>Delete Folder</strong> removes the local Workshop folder from disk
                      without unsubscribing (Steam may re-download it unless you also unsubscribe).
                    </>
                  )}
                </p>
              )}
            </div>

            {dependents.length > 0 && (
              <div
                className="rounded border p-2 text-[11px]"
                style={{ backgroundColor: 'var(--warning-bg)', borderColor: 'transparent', color: 'var(--warning)' }}
              >
                Warning: {dependents.length} active mod(s) depend on this mod:{' '}
                {dependents
                  .slice(0, 4)
                  .map((id) => catalogById[id]?.name || id)
                  .join(', ')}
                {dependents.length > 4 ? ` (+${dependents.length - 4} more)` : ''}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {mod.source === 'workshop' && workshopWebUrl && (
                <a
                  href={workshopWebUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mr-auto inline-flex items-center gap-1 text-xs underline"
                  style={{ color: 'var(--info)' }}
                >
                  <ExternalLink className="w-3 h-3" />
                  Browser Page
                </a>
              )}
              <button
                disabled={deleting}
                onClick={() => setConfirmActionMode(null)}
                className="px-3 py-1.5 rounded text-xs border cursor-pointer"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                Cancel
              </button>
              {mod.source === 'workshop' ? (
                confirmActionMode === 'unsubscribe' ? (
                  <>
                    <button
                      disabled={deleting}
                      onClick={() => void handleUnsubscribeDirect(true)}
                      className="px-3 py-1.5 rounded text-xs font-medium cursor-pointer disabled:opacity-50"
                      style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                    >
                      Unsubscribe &amp; Delete Folder
                    </button>
                    <button
                      disabled={deleting}
                      onClick={() => void handleUnsubscribeDirect(false)}
                      className="px-3 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-50"
                      style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                    >
                      {deleting ? 'Unsubscribing...' : 'Unsubscribe in Steam'}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      disabled={deleting}
                      onClick={() => void handleUnsubscribeDirect(true)}
                      className="px-3 py-1.5 rounded text-xs font-medium cursor-pointer disabled:opacity-50"
                      style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                    >
                      Unsubscribe &amp; Delete Folder
                    </button>
                    <button
                      disabled={deleting}
                      onClick={() => void handleDeleteMod(false)}
                      className="px-3 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-50"
                      style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                    >
                      {deleting ? 'Deleting...' : 'Delete Folder'}
                    </button>
                  </>
                )
              ) : (
                <button
                  disabled={deleting}
                  onClick={() => void handleDeleteMod(false)}
                  className="px-3 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                >
                  {deleting ? 'Deleting...' : 'Delete Folder'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};

const RuleList: React.FC<{ title: string; items: string[]; onInspect: (id: string) => void }> = ({
  title,
  items,
  onInspect,
}) => {
  if (items.length === 0) return null;
  return (
    <div>
      <div className="font-semibold mb-1">{title}</div>
      <div className="flex flex-wrap gap-1">
        {items.map((id) => (
          <button
            key={id}
            onClick={() => onInspect(id)}
            className="px-1.5 py-0.5 rounded text-[11px] font-mono border cursor-pointer hover:underline"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            {id}
          </button>
        ))}
      </div>
    </div>
  );
};

const FootprintPill: React.FC<{ active: boolean; label: string }> = ({ active, label }) => (
  <span
    className="px-2 py-0.5 rounded text-[11px] font-medium border"
    style={{
      backgroundColor: active ? 'var(--success-bg)' : 'var(--bg-elevated)',
      borderColor: 'var(--border-subtle)',
      color: active ? 'var(--success)' : 'var(--text-muted)',
    }}
  >
    {label}
  </span>
);
