import {
  AlertTriangle, ArrowDownToLine, Binary, Bookmark, Boxes, Files, FileText, HardDrive, History, Images,
  Library, ListChecks, Moon, Network, Package, Play, Save, Settings, ShieldAlert,
  Snowflake, Sparkles, Stethoscope, Sun, Tags, Users, Archive, UserRound, Gauge,
} from 'lucide-react';
import type { KeyboardEvent } from 'react';
import type { BisectSession, DiagnosticsResult } from '../types';
import { Action, ActionMenu } from './ActionMenu';
import { WorkshopShortcut, type WorkshopTab } from './WorkshopNavigation';

const workspaceTabs = [
  { view: 'mods', label: 'Mod List', Icon: Boxes },
  { view: 'local', label: 'Local Mods', Icon: HardDrive },
  { view: 'multiplayer', label: 'Multiplayer', Icon: Users },
] as const;

export type WorkspaceView = (typeof workspaceTabs)[number]['view'];

function moveWorkspaceTab(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const index = tabs.findIndex((tab) => tab === event.target);
  if (index < 0) return;

  let nextIndex: number;
  switch (event.key) {
    case 'ArrowLeft': nextIndex = (index + tabs.length - 1) % tabs.length; break;
    case 'ArrowRight': nextIndex = (index + 1) % tabs.length; break;
    case 'Home': nextIndex = 0; break;
    case 'End': nextIndex = tabs.length - 1; break;
    default: return;
  }
  event.preventDefault();
  tabs[nextIndex].focus();
}

interface TopBarProps {
  activeView: WorkspaceView;
  multiplayerActive: boolean;
  onSelectView: (view: WorkspaceView) => void;
  gameVersion: string;
  activeCount: number;
  totalModsCount: number;
  diagnostics: DiagnosticsResult | null;
  isDirty: boolean;
  theme: 'dark' | 'light';
  bisect: BisectSession | null;
  onOpenSave: () => void;
  onLaunchGame: () => void;
  onOpenIssues: (filterCategory?: string) => void;
  onOpenModLists: () => void;
  onOpenProfiles: () => void;
  onOpenSnapshots: () => void;
  onOpenPacks: () => void;
  onOpenSaves: () => void;
  onOpenUpdates: () => void;
  onOpenCategorize: () => void;
  onOpenLogs: () => void;
  onOpenGraph: () => void;
  onOpenConflicts: () => void;
  onOpenMultiplayer: () => void;
  onOpenWorkshop: (tab: WorkshopTab) => void;
  onOpenDashboard: () => void;
  onOpenTextures: () => void;
  onOpenFrozen: () => void;
  onOpenBisect: () => void;
  onOpenSettings: () => void;
  onOpenAppUpdate: () => void;
  onToggleTheme: () => void;
}

export function TopBar(props: TopBarProps) {
  const { diagnostics, isDirty, bisect, onOpenIssues } = props;
  const counts = diagnostics?.counts;
  return (
    <header className="app-header flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] select-none">
      <div className="flex items-center gap-2.5">
        <div className="size-8 rounded-lg hidden min-[480px]:grid place-items-center bg-[var(--accent)] text-[var(--accent-fg)]">
          <Boxes size={22} />
        </div>
        <div>
          <h1 className="text-sm font-bold tracking-tight">
            RimWebSort <span className="hidden min-[440px]:inline text-[11px] font-normal text-[var(--text-secondary)]">v{props.gameVersion}</span>
          </h1>
          <div className="text-[11px] tabular-nums text-[var(--text-secondary)]">
            {props.activeCount} active · {props.totalModsCount} installed
          </div>
        </div>
      </div>

      <div
        className="flex items-center gap-1 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
        role="tablist"
        aria-label="Workspace view"
        onKeyDown={moveWorkspaceTab}
      >
        {workspaceTabs.map(({ view, label, Icon }) => {
          const selected = props.activeView === view;
          return (
            <button
              key={view}
              id={`workspace-tab-${view}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`workspace-panel-${view}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => props.onSelectView(view)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer btn-transition"
              style={{
                backgroundColor: selected ? 'var(--bg-surface)' : 'transparent',
                color: selected ? 'var(--text-primary)' : 'var(--text-secondary)',
                boxShadow: selected ? '0 1px 2px rgba(0,0,0,0.2)' : 'none',
              }}
            >
              <Icon size={13} aria-hidden="true" />
              {label}
              {view === 'multiplayer' && props.multiplayerActive && (
                <span
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--success)' }}
                  title="RimWorld Multiplayer is active"
                />
              )}
            </button>
          );
        })}
      </div>

      <nav aria-label="Mod management" className="flex flex-wrap items-center gap-1 max-[960px]:order-last max-[960px]:w-full min-[960px]:border-l min-[960px]:pl-3 border-[var(--border-subtle)]">
        <ActionMenu icon={Library} label="Library">
          <Action icon={Gauge} onClick={props.onOpenDashboard}>Dashboard</Action>
          <Action icon={History} onClick={props.onOpenUpdates}>Mod updates</Action>
          <Action icon={Snowflake} onClick={props.onOpenFrozen}>Frozen copies</Action>
          <Action icon={Tags} onClick={props.onOpenCategorize}>Auto-tag mods</Action>
          <Action icon={Images} onClick={props.onOpenTextures}>Optimize textures</Action>
        </ActionMenu>
        <WorkshopShortcut onSelect={props.onOpenWorkshop} />
        <ActionMenu icon={Bookmark} label="Lists & saves">
          <Action icon={UserRound} onClick={props.onOpenProfiles}>Playthrough profiles</Action>
          <Action icon={Archive} onClick={props.onOpenSnapshots}>Snapshots & rollback</Action>
          <Action icon={Bookmark} onClick={props.onOpenModLists}>Mod lists</Action>
          <Action icon={Package} onClick={props.onOpenPacks}>Mod packs</Action>
          <Action icon={HardDrive} onClick={props.onOpenSaves}>Game saves</Action>
        </ActionMenu>
        <ActionMenu icon={Stethoscope} label="Diagnostics">
          {counts && <>
            <Action icon={ListChecks} onClick={() => onOpenIssues()}>All issues</Action>
            {counts.outdated > 0 && <Action icon={AlertTriangle} onClick={() => onOpenIssues('outdated_version')}>
              Outdated mods ({counts.outdated})
            </Action>}
            {counts.replacements > 0 && <Action icon={Sparkles} onClick={() => onOpenIssues('replacement')}>
              Suggested upgrades ({counts.replacements})
            </Action>}
            <hr />
          </>}
          <Action icon={Network} onClick={props.onOpenGraph}>Dependency graph</Action>
          <Action icon={Files} onClick={props.onOpenConflicts}>Conflict analyzer</Action>
          <Action icon={FileText} onClick={props.onOpenLogs}>Game logs</Action>
          <Action icon={Users} onClick={props.onOpenMultiplayer}>Multiplayer analysis</Action>
          <Action icon={Binary} onClick={props.onOpenBisect}>Bisect load order</Action>
        </ActionMenu>
        {counts && <>
          <button className="tool-button" title="View errors" aria-label={`${counts.errors} errors`}
            style={counts.errors ? { color: 'var(--danger)', background: 'var(--danger-bg)' } : undefined}
            onClick={() => onOpenIssues('errors')}>
            <ShieldAlert size={14} />{counts.errors}<span className="hidden xl:inline">Errors</span>
          </button>
          <button className="tool-button" title="View warnings" aria-label={`${counts.warnings} warnings`}
            style={counts.warnings ? { color: 'var(--warning)', background: 'var(--warning-bg)' } : undefined}
            onClick={() => onOpenIssues('warnings')}>
            <AlertTriangle size={14} />{counts.warnings}<span className="hidden xl:inline">Warnings</span>
          </button>
        </>}
        {bisect?.active && (
          <button className="tool-button" onClick={props.onOpenBisect}
            style={{ color: 'var(--danger)', background: 'var(--danger-bg)' }}>
            <Binary size={14} /> Bisect round {bisect.round}
          </button>
        )}
      </nav>

      <div className="ml-auto flex items-center gap-1.5">
        <button className="tool-button" title="Toggle dark/light theme" aria-label="Toggle theme" onClick={props.onToggleTheme}>
          {props.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <button className="tool-button" title="Update RimWebSort from GitHub" aria-label="Update RimWebSort" onClick={props.onOpenAppUpdate}>
          <ArrowDownToLine size={16} />
          <span className="hidden xl:inline">Update</span>
        </button>
        <button className="tool-button" title="Settings & paths" aria-label="Settings & paths" onClick={props.onOpenSettings}>
          <Settings size={16} />
        </button>
        <div className="h-5 w-px mx-1 bg-[var(--border-subtle)]" />
        {isDirty && <span className="max-lg:sr-only text-xs font-medium text-[var(--warning)] mr-1">Unsaved changes</span>}
        <button className="tool-button outlined" title="Save ModsConfig.xml (Ctrl+S)" onClick={props.onOpenSave}>
          <Save size={14} /> Save
          {isDirty && <span className="lg:hidden size-2 rounded-full bg-[var(--accent)]" title="Unsaved changes" />}
        </button>
        <button className="tool-button primary" title="Launch RimWorld" onClick={props.onLaunchGame}>
          <Play size={14} className="fill-current" /> Run
        </button>
      </div>
    </header>
  );
}
