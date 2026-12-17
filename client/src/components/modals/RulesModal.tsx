import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { ModRecord, RimSortDbStatus, UserRulesFile } from '../../types';
import { ModalShell } from './ModalShell';

interface RulesModalProps {
  userRules: UserRulesFile;
  rimSortDbStatus: RimSortDbStatus | null;
  catalogById: Record<string, ModRecord>;
  onSaveUserRules: (rules: UserRulesFile) => Promise<void>;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({
  userRules,
  rimSortDbStatus,
  catalogById,
  onSaveUserRules,
  onClose,
}) => {
  const [sourceMod, setSourceMod] = useState('');
  const [direction, setDirection] = useState<'loadAfter' | 'loadBefore' | 'loadTop' | 'loadBottom'>(
    'loadAfter'
  );
  const [targetMod, setTargetMod] = useState('');

  const addRule = async () => {
    const src = sourceMod.trim().toLowerCase();
    if (!src) return;
    const prev = userRules.rules[src] || {};
    const nextEntry = { ...prev };

    if (direction === 'loadTop') nextEntry.loadTop = true;
    else if (direction === 'loadBottom') nextEntry.loadBottom = true;
    else {
      const tgt = targetMod.trim().toLowerCase();
      if (!tgt || tgt === src) return;
      const list = prev[direction] || [];
      if (!list.includes(tgt)) nextEntry[direction] = [...list, tgt];
    }

    await onSaveUserRules({
      ...userRules,
      rules: { ...userRules.rules, [src]: nextEntry },
    });
    setTargetMod('');
  };

  const deleteModRule = async (modId: string) => {
    const next = { ...userRules.rules };
    delete next[modId];
    await onSaveUserRules({ ...userRules, rules: next });
  };

  const entries = Object.entries(userRules.rules);

  return (
    <ModalShell
      title="Sorting Rules & RimSort Databases"
      subtitle="Manage local custom sorting overrides alongside read-only RimSort databases."
      maxWidth="max-w-3xl"
      onClose={onClose}
      footer={
        <button
          onClick={onClose}
          className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
          style={{ borderColor: 'var(--border-strong)' }}
        >
          Close
        </button>
      }
    >
      <div className="space-y-4 text-xs">
        {rimSortDbStatus && (
          <div
            className="rounded-lg border p-3 space-y-2"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="font-semibold flex items-center justify-between">
              <span>RimSort Read-Only Database Integration</span>
              <span
                className="px-1.5 py-0.5 rounded text-[11px]"
                style={{
                  backgroundColor: rimSortDbStatus.enabled ? 'var(--success-bg)' : 'var(--warning-bg)',
                  color: rimSortDbStatus.enabled ? 'var(--success)' : 'var(--warning)',
                }}
              >
                {rimSortDbStatus.enabled ? 'Active' : 'Disabled'}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 tabular-nums">
              <DbStat label="Community Rules" value={rimSortDbStatus.communityRulesCount} />
              <DbStat label="SteamDB Mods" value={rimSortDbStatus.steamDbCount} />
              <DbStat label="NoVersionWarning" value={rimSortDbStatus.noVersionWarningCount} />
              <DbStat label="UseThisInstead" value={rimSortDbStatus.useThisInsteadCount} />
              <DbStat label="RimSort User Rules" value={rimSortDbStatus.rimSortUserRulesCount} />
              <DbStat label="RimSort Modlists" value={rimSortDbStatus.rimSortModlistsCount} />
            </div>
          </div>
        )}

        <div
          className="rounded-lg border p-3 space-y-2"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="font-semibold">Add Custom Sorting Rule</div>
          <div className="flex flex-wrap gap-2">
            <input
              value={sourceMod}
              onChange={(e) => setSourceMod(e.target.value)}
              placeholder="mod.packageid"
              className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded border outline-none"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            />
            <select
              value={direction}
              onChange={(e) =>
                setDirection(
                  e.target.value as 'loadAfter' | 'loadBefore' | 'loadTop' | 'loadBottom'
                )
              }
              className="px-2 py-1.5 rounded border"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <option value="loadAfter">Load After</option>
              <option value="loadBefore">Load Before</option>
              <option value="loadTop">Pin to Top (Pre-Core)</option>
              <option value="loadBottom">Pin to Bottom</option>
            </select>
            {(direction === 'loadAfter' || direction === 'loadBefore') && (
              <input
                value={targetMod}
                onChange={(e) => setTargetMod(e.target.value)}
                placeholder="target.packageid"
                className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded border outline-none"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              />
            )}
            <button
              onClick={() => void addRule()}
              className="px-3 py-1.5 rounded font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              Add Rule
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="font-semibold">Custom User Rules ({entries.length})</div>
          {entries.length === 0 ? (
            <div className="p-4 text-center" style={{ color: 'var(--text-muted)' }}>
              No custom local rules configured yet.
            </div>
          ) : (
            entries.map(([id, r]) => (
              <div
                key={id}
                className="rounded border p-2.5 flex items-center justify-between gap-2"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold">
                    {catalogById[id]?.name || id}{' '}
                    <span className="font-mono font-normal text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      ({id})
                    </span>
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {r.loadTop && 'LoadTop · '}
                    {r.loadBottom && 'LoadBottom · '}
                    {r.loadAfter?.length ? `After: ${r.loadAfter.join(', ')} · ` : ''}
                    {r.loadBefore?.length ? `Before: ${r.loadBefore.join(', ')}` : ''}
                  </div>
                </div>
                <button
                  onClick={() => void deleteModRule(id)}
                  className="p-1.5 rounded border cursor-pointer"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--danger)' }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </ModalShell>
  );
};

const DbStat: React.FC<{ label: string; value: number }> = ({ label, value }) => (
  <div className="rounded border px-2.5 py-1.5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
    <div className="font-bold text-sm">{value.toLocaleString()}</div>
    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
      {label}
    </div>
  </div>
);
