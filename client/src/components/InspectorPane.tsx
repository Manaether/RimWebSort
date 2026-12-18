import { getModProtection } from '../utils/modProtection';
import { activeDependents } from '../utils/dependents';
import { makeSteamClientUrl, makeSteamSearchUrl, makeSteamWebUrl, type ModRemovalMode } from '#shared';
import { formatBytes } from '../utils/format';
import { Action, ActionMenu } from './ActionMenu';
import { ModOverview } from './inspector/ModOverview';
import { ModDependencies } from './inspector/ModDependencies';
import { ModRules } from './inspector/ModRules';
import { ModContents } from './inspector/ModContents';
import { ModRemovalConfirmModal } from './modals/ModRemovalConfirmModal';
import React, { useState } from 'react';
import {
  Check,
  CloudOff,
  Copy,
  Ellipsis,
  ExternalLink,
  Snowflake,
  FileCode2,
  FolderOpen,
  Lock,
  Pin,
  Shield,
  Star,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type {
  DiagnosticsResult,
  ModRecord,
  ModUserMeta,
  UserRulesFile,
} from '../types';

export interface InspectorPaneProps {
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
  onUpdateModMeta: (idLower: string, meta: ModUserMeta) => void;
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

type InspectorTab = 'overview' | 'deps' | 'rules' | 'contents';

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
  const [confirmActionMode, setConfirmActionMode] = useState<ModRemovalMode | null>(null);

  const mod = catalogById[inspectedId];
  const issues = diagnostics?.issuesByMod[inspectedId] || [];
  const versionStatus = diagnostics?.versionStatusByMod[inspectedId];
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
          href={makeSteamSearchUrl(inspectedId)}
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

  const handleFreeze = async () => {
    try {
      const res = await api.freezeMod(mod.modKey);
      onToast('success', `Frozen local copy created at ${res.destPath}`);
      await onRefresh();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const workshopWebUrl = mod.workshopId ? makeSteamWebUrl(mod.workshopId) : mod.url;
  const currentMeta = modMeta[inspectedId] ?? { tags: [] };
  const isFavorite = Boolean(currentMeta.favorite);
  const protection = getModProtection(currentMeta);

  const handleToggleFavorite = () => {
    onUpdateModMeta(inspectedId, {
      ...currentMeta,
      tags: currentMeta.tags || [],
      favorite: !isFavorite,
    });
  };

  const handleToggleProtection = (
    key: 'lockMove' | 'lockDeactivate' | 'lockDelete'
  ) => {
    onUpdateModMeta(inspectedId, {
      ...currentMeta,
      tags: currentMeta.tags || [],
      protection: {
        ...protection,
        [key]: !protection[key],
      },
    });
  };

  return (
    <aside
      className="flex flex-col min-w-0 min-h-0 rounded-lg border overflow-y-auto"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div
        className="relative shrink-0 flex items-center justify-between overflow-hidden border-b"
        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
      >
        {mod.hasPreview ? (
          <img
            src={api.previewUrl(mod.modKey)}
            alt={mod.name}
            className="w-full h-32 object-cover mod-preview-img"
          />
        ) : (
          <div className="px-3 text-xs font-semibold text-[var(--text-secondary)]">
            Mod details
          </div>
        )}
        <div className={`flex items-center gap-1 ${mod.hasPreview ? 'absolute top-2 right-2' : 'p-2'}`}>
          <button
            type="button"
            onClick={handleToggleFavorite}
            aria-pressed={isFavorite}
            aria-label={isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
            title={isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
            className="p-1 rounded shadow cursor-pointer btn-transition border"
            style={{
              backgroundColor: isFavorite
                ? 'var(--bg-selected)'
                : 'var(--bg-surface)',
              borderColor: isFavorite ? 'var(--accent)' : 'var(--border-strong)',
              color: isFavorite ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            <Star
              className="w-3.5 h-3.5"
              fill={isFavorite ? 'currentColor' : 'none'}
            />
          </button>
          <button
            type="button"
            disabled={isActive && protection.lockDeactivate}
            onClick={() =>
              isActive ? onDisableMods([inspectedId]) : onEnableMods([inspectedId])
            }
            title={
              isActive && protection.lockDeactivate
                ? 'Deactivation is locked for this mod (unlock "Lock Active" below to deactivate)'
                : isActive
                  ? 'Deactivate mod'
                  : 'Activate mod'
            }
            className="px-2 py-1 rounded text-[11px] font-semibold shadow cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed btn-transition"
            style={{
              backgroundColor: isActive ? 'var(--success)' : 'var(--accent)',
              color: isActive ? '#062016' : 'var(--accent-fg)',
            }}
          >
            {isActive
              ? protection.lockDeactivate
                ? 'Active (Locked)'
                : 'Deactivate'
              : 'Activate'}
          </button>
        </div>
      </div>

      <div className="p-3 border-b space-y-2 shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="flex items-start justify-between gap-2 [&>.tool-button]:-my-1 [&>.tool-button]:-mr-1">
          <h3 className="flex-1 text-sm font-semibold leading-snug [overflow-wrap:anywhere] min-w-0">{mod.name}</h3>
          <span
            className="text-[11px] font-medium px-1.5 py-0.5 rounded max-w-[45%] text-right"
            style={{
              backgroundColor:
                versionStatus === 'outdated' ? 'var(--warning-bg)' : 'var(--success-bg)',
              color: versionStatus === 'outdated' ? 'var(--warning)' : 'var(--success)',
            }}
          >
            {mod.supportedVersions.join(', ') || 'No Version'}
          </span>
          {mod.source !== 'official' && (
            <ActionMenu icon={Ellipsis} label="More mod actions" compact>
              {mod.source === 'workshop' && <>
                <Action icon={Snowflake} onClick={handleFreeze}
                  title="Create a local copy protected from Workshop updates">Freeze local copy</Action>
                <hr />
                <Action icon={CloudOff} disabled={protection.lockDelete}
                  title={protection.lockDelete ? 'Deletion and unsubscription are locked' : undefined}
                  onClick={() => setConfirmActionMode('unsubscribe')}>Unsubscribe</Action>
              </>}
              <Action icon={Trash2} danger disabled={protection.lockDelete}
                title={protection.lockDelete ? 'Deletion is locked' : undefined}
                onClick={() => setConfirmActionMode('delete')}>Delete local folder</Action>
            </ActionMenu>
          )}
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

        <div className="flex flex-wrap items-center gap-1 pt-0.5 [&>*]:px-1.5">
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
              href={makeSteamClientUrl(mod.workshopId)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border hover:brightness-110"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              Steam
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
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5 pt-1 border-t text-[11px]"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span className="sr-only">Mod protection</span>
          {(
            [
              {
                key: 'lockMove',
                label: 'Pin Position',
                title:
                  'Keep this mod at its exact active load-order index during drag, move, and Auto-Sort',
                icon: <Pin className="w-3 h-3" />,
              },
              {
                key: 'lockDeactivate',
                label: 'Lock Active',
                title:
                  'Prevent accidental deactivation or Clear-to-Official removal while active',
                icon: <Lock className="w-3 h-3" />,
              },
              {
                key: 'lockDelete',
                label: 'Lock Delete',
                title:
                  'Block folder deletion and Steam unsubscription in row/bulk/inspector actions',
                icon: <Shield className="w-3 h-3" />,
              },
            ] as const
          ).map((item) => {
            const active = protection[item.key];
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                title={item.title}
                onClick={() => handleToggleProtection(item.key)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border cursor-pointer btn-transition"
                style={{
                  backgroundColor: active
                    ? 'var(--bg-selected)'
                    : 'var(--bg-elevated)',
                  borderColor: active
                    ? 'var(--accent)'
                    : 'var(--border-subtle)',
                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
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

      <div className="flex-1 overflow-y-auto p-3 space-y-3 min-h-40">
        {tab === 'overview' && (
          <ModOverview
            key={mod.modKey}
            mod={mod}
            inspectedId={inspectedId}
            diagnostics={diagnostics}
            modMeta={modMeta}
            userRules={userRules}
            onUpdateUserRules={onUpdateUserRules}
            onUpdateModMeta={onUpdateModMeta}
            gameMajorMinor={gameMajorMinor}
          />
        )}

        {tab === 'deps' && (
          <ModDependencies
            key={mod.modKey}
            mod={mod}
            inspectedId={inspectedId}
            activeSet={activeSet}
            diagnostics={diagnostics}
            catalogById={catalogById}
            onToast={onToast}
            onInspect={onInspect}
            onEnableMods={onEnableMods}
            onRefresh={onRefresh}
          />
        )}

        {tab === 'rules' && (
          <ModRules
            key={mod.modKey}
            mod={mod}
            inspectedId={inspectedId}
            diagnostics={diagnostics}
            userRules={userRules}
            onUpdateUserRules={onUpdateUserRules}
            onInspect={onInspect}
          />
        )}

        {tab === 'contents' && (
          <ModContents mod={mod} />
        )}
      </div>

      {confirmActionMode && mod.source !== 'official' && (
        <ModRemovalConfirmModal
          mod={mod}
          mode={confirmActionMode}
          workshopWebUrl={workshopWebUrl}
          dependents={activeDependents(new Set([inspectedId]), activeSet, diagnostics?.dependentsByMod)}
          catalogById={catalogById}
          isActive={isActive}
          onDisableMods={onForceDisable || onDisableMods}
          onRefresh={onRefresh}
          onToast={onToast}
          onClose={() => setConfirmActionMode(null)}
        />
      )}
    </aside>
  );
};
