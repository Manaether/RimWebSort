import { usePendingAction } from '../../hooks/usePendingAction';
import { addRule, RELATIVE_RULES, RULE_LABELS, type RelativeRule } from '../../utils/modRules';
import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { InspectorPaneProps } from '../InspectorPane';
import type { ModRecord } from '../../types';

type Props = Pick<InspectorPaneProps, 'inspectedId' | 'diagnostics' | 'userRules' | 'onUpdateUserRules' | 'onInspect'> & { mod: ModRecord };

export function ModRules({ mod, inspectedId, diagnostics, userRules, onUpdateUserRules, onInspect }: Props) {
  const { busy, error, run } = usePendingAction();
  const [ruleDirection, setRuleDirection] = useState<RelativeRule>('loadAfter');
  const [ruleTarget, setRuleTarget] = useState('');
  const issues = diagnostics?.issuesByMod[inspectedId] || [];
  const currentUserRule = userRules.rules[inspectedId] || {};

  const addCustomRule = async () => {
    const nextRules = addRule(userRules, inspectedId, ruleDirection, ruleTarget);
    if (!nextRules) return;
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

  const removeCustomTarget = async (field: RelativeRule, target: string) => {
    const list = (currentUserRule[field] || []).filter((x) => x !== target);
    await onUpdateUserRules({
      ...userRules,
      rules: {
        ...userRules.rules,
        [inspectedId]: { ...currentUserRule, [field]: list },
      },
    });
  };
  return (
    <div className="space-y-3 text-xs">
      {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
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
            disabled={busy} onClick={() => void run('Could not save rules.', () => toggleRulePin('loadTop'))}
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
            disabled={busy} onClick={() => void run('Could not save rules.', () => toggleRulePin('loadBottom'))}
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
            onChange={(e) => setRuleDirection(e.target.value as RelativeRule)}
            className="px-1.5 py-1 rounded text-[11px] border"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            {RELATIVE_RULES.map(key => <option key={key} value={key}>{RULE_LABELS[key]}</option>)}
          </select>
          <input
            value={ruleTarget}
            onChange={(e) => setRuleTarget(e.target.value)}
            placeholder="target.packageid"
            className="flex-1 min-w-0 px-2 py-1 rounded text-[11px] border outline-none"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          />
          <button
            disabled={busy} onClick={() => void run('Could not save rules.', addCustomRule)}
            className="px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            Add
          </button>
        </div>

        {RELATIVE_RULES.map((dir) => {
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
                    <button disabled={busy} onClick={() => void run('Could not save rules.', () => removeCustomTarget(dir, t))} className="cursor-pointer">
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
  );
}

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
