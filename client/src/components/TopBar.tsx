import React from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Binary,
  Bookmark,
  FileText,
  FolderGit2,
  HardDrive,
  Images,
  Moon,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Settings,
  ShieldAlert,
  Sparkles,
  Sun,
} from 'lucide-react';
import type { BisectSession, DiagnosticsResult } from '../types';

interface TopBarProps {
  gameVersion: string;
  activeCount: number;
  totalModsCount: number;
  diagnostics: DiagnosticsResult | null;
  isDirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  theme: 'dark' | 'light';
  bisect: BisectSession | null;
  onUndo: () => void;
  onRedo: () => void;
  onOpenSort: () => void;
  onOpenSave: () => void;
  onLaunchGame: () => void;
  onOpenIssues: (filterCategory?: string) => void;
  onOpenModLists: () => void;
  onOpenSaves: () => void;
  onOpenRules: () => void;
  onOpenLogs: () => void;
  onOpenTextures: () => void;
  onOpenBisect: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onRefresh: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  gameVersion,
  activeCount,
  totalModsCount,
  diagnostics,
  isDirty,
  canUndo,
  canRedo,
  theme,
  bisect,
  onUndo,
  onRedo,
  onOpenSort,
  onOpenSave,
  onLaunchGame,
  onOpenIssues,
  onOpenModLists,
  onOpenSaves,
  onOpenRules,
  onOpenLogs,
  onOpenTextures,
  onOpenBisect,
  onOpenSettings,
  onToggleTheme,
  onRefresh,
}) => {
  const counts = diagnostics?.counts;

  return (
    <header
      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b select-none"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2">
          <div
            className="w-7 h-7 rounded-md flex items-center justify-center font-bold text-sm tracking-tight"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            RW
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm tracking-tight">RimWebSort</span>
              <span
                className="text-[11px] font-medium px-1.5 py-0.5 rounded tabular-nums"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-secondary)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                v{gameVersion}
              </span>
              {isDirty && (
                <span
                  className="text-[11px] font-medium px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: 'var(--warning-bg)',
                    color: 'var(--warning)',
                  }}
                >
                  Unsaved
                </span>
              )}
              {bisect?.active && (
                <button
                  onClick={onOpenBisect}
                  className="text-[11px] font-semibold px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer btn-transition"
                  style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                >
                  <Binary className="w-3 h-3" />
                  Bisect Rd {bisect.round}
                </button>
              )}
            </div>
            <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {activeCount} active / {totalModsCount} installed
            </div>
          </div>
        </div>

        {counts && (
          <div
            className="flex flex-wrap items-center gap-1.5 pl-2 border-l"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <button
              onClick={() => onOpenIssues('errors')}
              className="flex items-center gap-1 px-2 py-1 rounded text-xs font-medium tabular-nums cursor-pointer btn-transition"
              style={{
                backgroundColor: counts.errors > 0 ? 'var(--danger-bg)' : 'var(--bg-elevated)',
                color: counts.errors > 0 ? 'var(--danger)' : 'var(--text-muted)',
              }}
              title="View errors (missing deps, incompatibilities)"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              {counts.errors} Errors
            </button>
            <button
              onClick={() => onOpenIssues('warnings')}
              className="flex items-center gap-1 px-2 py-1 rounded text-xs font-medium tabular-nums cursor-pointer btn-transition"
              style={{
                backgroundColor: counts.warnings > 0 ? 'var(--warning-bg)' : 'var(--bg-elevated)',
                color: counts.warnings > 0 ? 'var(--warning)' : 'var(--text-muted)',
              }}
              title="View warnings (outdated versions, load order)"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              {counts.warnings} Warnings
            </button>
            {counts.outdated > 0 && (
              <button
                onClick={() => onOpenIssues('outdated_version')}
                className="flex items-center gap-1 px-2 py-1 rounded text-xs font-medium tabular-nums cursor-pointer btn-transition"
                style={{
                  backgroundColor: 'var(--warning-bg)',
                  color: 'var(--warning)',
                }}
              >
                {counts.outdated} Outdated
              </button>
            )}
            {counts.replacements > 0 && (
              <button
                onClick={() => onOpenIssues('replacement')}
                className="flex items-center gap-1 px-2 py-1 rounded text-xs font-medium tabular-nums cursor-pointer btn-transition"
                style={{
                  backgroundColor: 'var(--info-bg)',
                  color: 'var(--info)',
                }}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {counts.replacements} Upgrades
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div
          className="flex items-center rounded-md border overflow-hidden"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
        >
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="p-1.5 hover:bg-white/5 disabled:opacity-35 cursor-pointer disabled:cursor-default btn-transition"
            title="Undo (Ctrl+Z)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="p-1.5 border-l hover:bg-white/5 disabled:opacity-35 cursor-pointer disabled:cursor-default btn-transition"
            style={{ borderColor: 'var(--border-subtle)' }}
            title="Redo (Ctrl+Y)"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <NavBtn icon={<Bookmark className="w-3.5 h-3.5" />} label="Lists" onClick={onOpenModLists} />
        <NavBtn icon={<HardDrive className="w-3.5 h-3.5" />} label="Saves" onClick={onOpenSaves} />
        <NavBtn icon={<FolderGit2 className="w-3.5 h-3.5" />} label="Rules" onClick={onOpenRules} />
        <NavBtn icon={<FileText className="w-3.5 h-3.5" />} label="Logs" onClick={onOpenLogs} />
        <NavBtn icon={<Images className="w-3.5 h-3.5" />} label="Textures" onClick={onOpenTextures} />
        <NavBtn icon={<Binary className="w-3.5 h-3.5" />} label="Bisect" onClick={onOpenBisect} />

        <div className="h-5 w-px mx-0.5" style={{ backgroundColor: 'var(--border-subtle)' }} />

        <button
          onClick={onOpenSort}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border cursor-pointer btn-transition"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
          title="Auto-sort load order with diff preview"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
          Sort
        </button>

        <button
          onClick={onOpenSave}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer btn-transition"
          style={{
            backgroundColor: isDirty ? 'var(--accent)' : 'var(--bg-elevated)',
            color: isDirty ? 'var(--accent-fg)' : 'var(--text-primary)',
            border: isDirty ? '1px solid transparent' : '1px solid var(--border-strong)',
          }}
          title="Save ModsConfig.xml (Ctrl+S)"
        >
          <Save className="w-3.5 h-3.5" />
          Save
        </button>

        <button
          onClick={onLaunchGame}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer btn-transition"
          style={{
            backgroundColor: 'var(--success-bg)',
            color: 'var(--success)',
            border: '1px solid rgba(52, 211, 153, 0.3)',
          }}
          title="Launch RimWorld"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          Run
        </button>

        <button
          onClick={onRefresh}
          className="p-1.5 rounded-md border cursor-pointer btn-transition"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
          title="Rescan mods & databases"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={onToggleTheme}
          className="p-1.5 rounded-md border cursor-pointer btn-transition"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
          title="Toggle dark/light theme"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>

        <button
          onClick={onOpenSettings}
          className="p-1.5 rounded-md border cursor-pointer btn-transition"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
          title="Settings & Paths"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
};

const NavBtn: React.FC<{ icon: React.ReactNode; label: string; onClick: () => void }> = ({
  icon,
  label,
  onClick,
}) => (
  <button
    onClick={onClick}
    className="flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium border cursor-pointer btn-transition hover:brightness-110"
    style={{
      backgroundColor: 'var(--bg-elevated)',
      borderColor: 'var(--border-subtle)',
      color: 'var(--text-secondary)',
    }}
  >
    {icon}
    <span className="hidden sm:inline">{label}</span>
  </button>
);
