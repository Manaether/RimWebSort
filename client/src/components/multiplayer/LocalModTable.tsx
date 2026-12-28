import { Fragment, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Download, ExternalLink, RefreshCw, Trash2 } from 'lucide-react';
import type { MpCompatFixEntry, MpCompatInstallTarget } from '#shared';
import { rowId, selectedActions, toTarget } from '../../utils/localModRows';
import { isInstalledStatus } from '../../utils/mpCompatFixes';
import { compatStatusLabels } from '../../utils/compatRevalidation';
import { CompatAssessmentDetails, CompatStatus } from './CompatAssessmentDetails';
import { ToggleSwitch } from './HostSettingsPanel';

type Row = MpCompatFixEntry;
interface Props {
  rows: Row[];
  local: boolean;
  busy: boolean;
  configured: boolean;
  selected: Set<string>;
  onSelect: (ids: Set<string>) => void;
  onInstall: (items: MpCompatInstallTarget[], enableAfter: boolean, forceRefresh?: boolean) => void;
  onRemove: (items: Row[]) => void;
  onToggle: (active: boolean, ids: string[]) => void;
  onInspect: (id: string) => void;
}

const button = 'tool-button outlined disabled:opacity-40';
const column = 'px-3 py-2 text-left font-medium whitespace-nowrap';
const cell = 'px-3 py-2.5';
const statusLabels = {
  installed: 'Installed', installed_untracked: 'Untracked', update_available: 'Update available', not_installed: 'Available',
};
const sortValue = {
  name: (row: Row) => row.name,
  source: (row: Row) => row.sourceLabel || row.sourceRepo || 'Local folder',
  status: (row: Row) => statusLabels[row.installStatus],
  compatibility: (row: Row) => compatStatusLabels[row.compatibility?.status ?? 'unknown'],
  active: (row: Row) => row.installedActive ? '1' : '0',
};

export function LocalModTable({ rows, local, busy, configured, selected, onSelect, onInstall, onRemove, onToggle, onInspect }: Props) {
  const [sort, setSort] = useState<{ key: keyof typeof sortValue; ascending: boolean }>();
  const [expanded, setExpanded] = useState(new Set<string>());
  const sorted = sort ? [...rows].sort((a, b) => {
    const value = sortValue[sort.key];
    return value(a).localeCompare(value(b), undefined, { numeric: true }) * (sort.ascending ? 1 : -1);
  }) : rows;
  const { visible, installed, resync, install } = selectedActions(rows, selected);
  const enableIds = [...new Set(installed.filter(row => !row.installedActive).map(row => row.packageIdLower))];
  const disableIds = [...new Set(installed.filter(row => row.installedActive).map(row => row.packageIdLower))];
  const all = rows.length > 0 && visible.length === rows.length;
  const disabled = busy || !configured;

  function heading(key: keyof typeof sortValue, label: string) {
    const current = sort?.key === key;
    return <th scope="col" className={column} aria-sort={current ? (sort.ascending ? 'ascending' : 'descending') : undefined}>
      <button type="button" className="flex items-center gap-1 cursor-pointer hover:text-[var(--text-primary)]"
        onClick={() => setSort({ key, ascending: !current || !sort.ascending })}>
        {label}{current && (sort.ascending ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
      </button>
    </th>;
  }

  return <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden text-xs">
    <div className="flex items-center flex-wrap gap-2 min-h-12 px-3 py-2 border-b border-[var(--border-subtle)]">
      <span className="font-semibold tabular-nums" aria-live="polite">
        {visible.length ? visible.length + ' selected' : rows.length + (local
          ? rows.length === 1 ? ' mod' : ' mods'
          : rows.length === 1 ? ' fix' : ' fixes')}
      </span>
      {visible.length === 0 ? <span className="text-[var(--text-secondary)]">Select rows to install, resync or delete local files.</span> : <>
        <button type="button" className="cursor-pointer underline text-[var(--text-secondary)]" disabled={busy}
          onClick={() => onSelect(new Set())}>Clear</button>
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          {!!enableIds.length && <button className={button} disabled={busy} onClick={() => onToggle(true, enableIds)}>
            Enable ({enableIds.length})
          </button>}
          {!!disableIds.length && <button className={button} disabled={busy} onClick={() => onToggle(false, disableIds)}>
            Disable ({disableIds.length})
          </button>}
          {install.length > 0 && <button className={button} disabled={disabled || install.length > 50}
            onClick={() => onInstall(install.map(toTarget), false)}><Download size={13} /> Install ({install.length})</button>}
          {installed.length > 0 && <>
            <button type="button" className={button} disabled={disabled || !resync.length || resync.length > 50}
              title="Fetch the latest GitHub files, including mods already marked installed"
              onClick={() => onInstall(resync.map(toTarget), false, true)}>
              <RefreshCw size={13} /> Force resync ({resync.length})
            </button>
            <button type="button" className={button} disabled={disabled || installed.length > 50}
              style={{ color: 'var(--danger)' }} onClick={() => onRemove(installed)}>
              <Trash2 size={13} /> Delete local files ({installed.length})
            </button>
          </>}
        </div>
        {installed.length > resync.length && <p className="w-full text-[var(--text-secondary)]">
          Only mods linked to a GitHub source here can resync.
          {local && installed.some(row => !row.sourceRepo && row.folderName.startsWith('MPCompat_')) &&
            ' For MPCompat, use Multiplayer → Compat Fixes.'}
        </p>}
        {Math.max(install.length, installed.length) > 50 &&
          <p className="w-full text-[var(--warning)]">Limit each action to 50 mods. Narrow your selection or search.</p>}
      </>}
    </div>
    <div className="overflow-auto max-h-[60vh]">
      <table className={`w-full ${local ? 'min-w-[690px]' : 'min-w-[770px]'} border-separate border-spacing-0`} aria-label={local ? 'Local mods' : 'Compatibility fixes'}>
        <thead className="sticky top-0 z-10 bg-[var(--bg-elevated)] text-[11px] text-[var(--text-secondary)]">
          <tr>
            <th className="w-10 pl-3 pr-1 text-left" scope="col">
              <input type="checkbox" className="size-4 align-middle cursor-pointer accent-[var(--accent)]"
                aria-label="Select all visible mods" checked={all} disabled={busy}
                ref={el => { if (el) el.indeterminate = visible.length > 0 && !all; }}
                onChange={() => onSelect(new Set(all ? [] : rows.map(rowId)))} />
            </th>
            {heading('name', local ? 'Mod' : 'Compatibility fix')}
            {heading('source', 'Source')}
            {heading('status', local ? 'Status' : 'Install status')}
            {!local && heading('compatibility', 'Build status')}
            {heading('active', 'Active')}
            <th scope="col" className={column}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map(row => {
            const id = rowId(row);
            const checked = selected.has(id);
            const open = expanded.has(id);
            const present = isInstalledStatus(row.installStatus);
            const update = row.installStatus === 'update_available';
            const name = row.name || row.folderName;
            const sourceUrl = 'https://github.com/' + row.sourceRepo + '/tree/' + encodeURIComponent(row.sourceBranch)
              + (row.repoRoot ? '' : '/' + encodeURIComponent(row.folderName));
            return <Fragment key={id}>
              <tr className="group hover:bg-[var(--bg-hover)] [&>td]:border-b [&>td]:border-[var(--border-subtle)]"
                style={checked ? { background: 'var(--bg-selected)' } : undefined}>
                <td className="pl-3 pr-1">
                  <input type="checkbox" checked={checked} disabled={busy} aria-label={'Select ' + name}
                    className="size-4 align-middle cursor-pointer accent-[var(--accent)]"
                    onChange={() => {
                      const next = new Set(selected);
                      if (checked) next.delete(id); else next.add(id);
                      onSelect(next);
                    }} />
                </td>
                <td className={cell + ' w-[42%] max-w-0'}>
                  <button type="button" aria-expanded={open} className="flex items-center gap-1.5 text-left max-w-full cursor-pointer"
                    title={name} onClick={() => {
                      const next = new Set(expanded);
                      if (open) next.delete(id); else next.add(id);
                      setExpanded(next);
                    }}>
                    {open ? <ChevronDown size={14} className="shrink-0"/> : <ChevronRight size={14} className="shrink-0"/>}
                    <span className="font-semibold truncate">{name}</span>
                  </button>
                  <div className="ml-5 mt-0.5 truncate text-[11px] text-[var(--text-secondary)]" title={row.folderName}>
                    {local ? row.folderName : row.targetModName + (!row.targetInstalled ? ' · Target missing' : '')}
                  </div>
                </td>
                <td className={cell + ' max-w-0 w-[24%]'}>
                  {row.sourceRepo ? <a href={sourceUrl} target="_blank" rel="noreferrer" title={row.sourceRepo + '@' + row.sourceBranch}
                    className="inline-flex max-w-full gap-1 items-center text-[var(--info)] hover:underline">
                    <span className="truncate">{row.sourceLabel || row.sourceRepo}</span><ExternalLink size={11} className="shrink-0" />
                  </a> : <span className="text-[var(--text-secondary)]">Local folder</span>}
                </td>
                <td className={cell + ' whitespace-nowrap'}>
                  <span className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: update ? 'var(--warning)' :
                    row.installStatus === 'installed' ? 'var(--success)' : 'var(--text-secondary)' }}>
                    <span className="size-1.5 rounded-full bg-current"/>{row.sourceRepo ? statusLabels[row.installStatus] : 'Local copy'}
                  </span>
                </td>
                {!local && <td className={cell + ' whitespace-nowrap'}><CompatStatus verdict={row.compatibility?.status} /></td>}
                <td className={cell}>
                  {present ? <ToggleSwitch label={'Toggle ' + name} disabled={busy} checked={row.installedActive}
                    onChange={next => onToggle(next, [row.packageIdLower])} /> : '—'}
                </td>
                <td className={cell}>
                  {!present || update ? <button className={button} disabled={disabled}
                    onClick={() => onInstall([toTarget(row)], !present && !local)}>
                    {update ? 'Update' : 'Install'}
                  </button> : <button className={button} onClick={() => onInspect(row.packageIdLower)}>Inspect</button>}
                </td>
              </tr>
              {open && <tr><td colSpan={local ? 6 : 7} className="px-5 py-3 bg-[var(--bg-elevated)] space-y-2 break-words">
                <p className="whitespace-pre-line">{local ? row.description : row.covers}</p>
                {!local && row.missing && <p className="text-[var(--warning)]">Limitations · {row.missing}</p>}
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[var(--text-secondary)]">
                  <code>{row.packageIdLower}</code><span>{row.folderName}</span>
                  {row.modVersion && <span>v{row.modVersion}</span>}
                  {!!row.supportedVersions.length && <span>RimWorld {row.supportedVersions.join(', ')}</span>}
                  {!!row.sourceRepo && <span>{row.sourceBranch} · {row.repoFileCount} runtime files</span>}
                  {!local && row.status !== 'unknown' && <span>{row.status}</span>}
                </div>
                {!!row.loadAfter.length && <p>Load after · {row.loadAfter.join(', ')}</p>}
                {!local && <CompatAssessmentDetails row={row} />}
                <div className="flex flex-wrap gap-2">
                  {row.targetModIdLower && <button className={button} onClick={() => onInspect(row.targetModIdLower!)}>Inspect target</button>}
                  {!present && <button className={button} disabled={disabled} onClick={() => onInstall([toTarget(row)], local)}>
                    {local ? 'Install & enable' : 'Download only'}
                  </button>}
                  {present && row.sourceRepo && <button className={button} disabled={disabled}
                    onClick={() => onInstall([toTarget(row)], false, true)}>Force resync</button>}
                  {row.alternateSources?.map(alt => <button key={alt.sourceId} className={button} disabled={disabled}
                    onClick={() => onInstall([{ folderName: alt.folderName, repo: alt.repo, branch: alt.branch }], false)}>
                    Install from {alt.sourceLabel || alt.repo}
                  </button>)}
                  {present && <button className={button} disabled={disabled} onClick={() => onRemove([row])}>Delete local files</button>}
                </div>
              </td></tr>}
            </Fragment>;
          })}
        </tbody>
      </table>
    </div>
  </div>;
}
