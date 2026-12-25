import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Network } from 'lucide-react';
import type { LocalSortRule, ModRecord, SortConstraint, SortConstraintSource, SortPreviewResult } from '#shared';
import { RULE_LABELS } from '../../utils/modRules';

const sourceLabels: Record<SortConstraintSource, string> = {
  builtin: 'Built-in',
  aboutXml: 'About.xml',
  rimSortDb: 'RimSort database',
  community: 'Community rules',
  rimSortUser: 'RimSort user rules',
  local: 'Local rule',
};
const PAGE_SIZE = 60;
const inputClass = 'min-w-0 px-2 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)]';

export function ruleDescription(rule: LocalSortRule) {
  return [rule.modId, RULE_LABELS[rule.field], 'target' in rule && rule.target].filter(Boolean).join(' · ');
}

type ExplainProps = {
  preview: SortPreviewResult | null;
  catalogById?: Record<string, ModRecord>;
  onDisable: (rule: LocalSortRule) => void;
  onOpenGraph?: (ids: string[]) => void;
  initialFocusId?: string;
};

function Reason({ constraint, onDisable }: Pick<ExplainProps, 'onDisable'> & { constraint: SortConstraint }) {
  const { source, editable, reason } = constraint;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
      <span className="rounded px-1.5 py-0.5 bg-[var(--bg-selected)] font-medium text-[var(--text-primary)]">
        {sourceLabels[source]}
      </span>
      <span className="text-[var(--text-secondary)]">{reason}</span>
      {source === 'local' && editable && (
        <button type="button" className="tool-button outlined ml-auto"
          title={ruleDescription(editable)} aria-label={`Preview disabling ${ruleDescription(editable)}`}
          onClick={() => onDisable(editable)}>
          Preview without rule
        </button>
      )}
    </div>
  );
}

function cycleIndex(constraints: SortConstraint[]) {
  // A local rule and read-only metadata can impose the exact same edge.
  const index = new Map<string, SortConstraint[]>();
  for (const constraint of constraints) {
    const key = constraint.before + '\0' + constraint.after;
    const evidence = index.get(key);
    if (evidence) evidence.push(constraint);
    else index.set(key, [constraint]);
  }
  return index;
}

export function SortCycles({ preview, onDisable, onOpenGraph }: Pick<ExplainProps, 'preview' | 'onDisable' | 'onOpenGraph'>) {
  const index = useMemo(() => preview?.cycles.length ? cycleIndex(preview.constraints ?? []) : null, [preview]);
  if (!preview || !index) return null;
  return (
    <section className="rounded-md bg-[var(--warning-bg)] p-3 space-y-2">
      <h3 className="flex items-center gap-1.5 font-semibold text-[var(--warning)]">
        <AlertTriangle size={15} /> Ordering cycles ({preview.cycles.length})
      </h3>
      <p>Each arrow means “must load before”. Only local rules can be disabled. Other sources may still require the same order.</p>
      <div className="max-h-64 overflow-y-auto space-y-2">
        {preview.cycles.map((cycle, i) => (
          <details key={cycle.join('\0')} open={i === 0} className="rounded bg-[var(--bg-surface)] p-2">
            <summary className="cursor-pointer break-words font-mono">{cycle.join(' → ')}</summary>
            <ol className="divide-y divide-[var(--border-subtle)]">
              {cycle.slice(1).map((after, j) => {
                const before = cycle[j];
                const evidence = index.get(before + '\0' + after);
                return (
                  <li key={j} className="py-2 space-y-1 break-words">
                    <div className="font-medium">{before} → {after}</div>
                    {evidence?.map((constraint, k) => (
                      <Reason key={k} constraint={constraint} onDisable={onDisable} />
                    )) ?? <p>Source unavailable</p>}
                  </li>
                );
              })}
            </ol>
            {onOpenGraph && (
              <button type="button" className="tool-button outlined" onClick={() => onOpenGraph([...new Set(cycle)])}>
                <Network size={14} /> Locate mods in graph
              </button>
            )}
          </details>
        ))}
      </div>
    </section>
  );
}

export function SortExplanations({ preview, catalogById, onDisable, initialFocusId }: ExplainProps) {
  const [focus, setFocus] = useState(initialFocusId?.toLowerCase());
  const [showRules, setShowRules] = useState(!!initialFocusId);
  const [source, setSource] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const q = query.trim().toLowerCase();
  const matches = (id: string, name = catalogById?.[id]?.name) =>
    !q || id.includes(q) || !!name?.toLowerCase().includes(q);
  const label = (id: string) => catalogById?.[id]?.name || id;
  if (!preview) return null;
  const constraints = preview.constraints ?? [];
  const rules = showRules ? constraints.filter(rule =>
    (!source || rule.source === source) &&
    (!focus || rule.before === focus || rule.after === focus) &&
    (matches(rule.before) || matches(rule.after) || rule.reason.toLowerCase().includes(q))
  ) : [];
  const moves = showRules ? [] : preview.moved.filter(m => matches(m.packageIdLower, m.name));
  const remaining = (showRules ? rules.length : moves.length) - limit;

  function switchView(rules: boolean, id?: string) {
    setShowRules(rules);
    setFocus(id);
    setQuery('');
    setSource('');
    setLimit(PAGE_SIZE);
  }

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" aria-pressed={!showRules} className={`tool-button ${showRules ? '' : 'outlined'}`}
          onClick={() => switchView(false)}>Moves ({preview.moved.length})</button>
        <button type="button" aria-pressed={showRules} className={`tool-button ${showRules ? 'outlined' : ''}`}
          onClick={() => switchView(true)}>Rule sources ({constraints.length})</button>
        <input type="search" aria-label="Filter sort explanations" placeholder="Find a mod or package ID"
          className={`${inputClass} flex-1`} value={query} onChange={e => { setQuery(e.target.value); setLimit(PAGE_SIZE); }} />
        {showRules && (
          <select className={inputClass} value={source} aria-label="Rule source"
            onChange={e => { setSource(e.target.value); setLimit(PAGE_SIZE); }}>
            <option value="">All sources</option>
            {Object.entries(sourceLabels).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
          </select>
        )}
      </div>
      {focus && (
        <div className="flex items-center gap-2 break-all">
          <span>Rules involving <strong>{label(focus)}</strong></span>
          <button type="button" className="tool-button" onClick={() => switchView(true)}>Clear focus</button>
        </div>
      )}
      <div className="max-h-[42vh] overflow-y-auto space-y-1">
        {moves.slice(0, limit).map(m => (
          <div key={m.packageIdLower} className="flex gap-2 items-start rounded bg-[var(--bg-elevated)] px-3 py-2">
            <div className="min-w-0 flex-1 break-words">
              <strong>{m.name}</strong> <span className="text-[11px] font-mono text-[var(--text-secondary)]">{m.packageIdLower}</span>
              <p className="mt-1 text-[var(--text-secondary)]">{m.explanation || 'Move explanation unavailable'}</p>
            </div>
            <div className="flex items-center gap-1 tabular-nums shrink-0 pt-1.5">
              #{m.fromIndex + 1} <ArrowRight size={13} aria-label="to" />
              <strong className="text-[var(--accent)]">#{m.toIndex + 1}</strong>
            </div>
            <button type="button" className="tool-button outlined" aria-label={`Rules involving ${m.name}`}
              onClick={() => switchView(true, m.packageIdLower)}>Rules</button>
          </div>
        ))}
        {rules.slice(0, limit).map((rule, i) => (
          <div key={i} className="rounded bg-[var(--bg-elevated)] px-3 py-2 space-y-1 break-words">
            <div className="font-medium">{label(rule.before)} <span className="text-[var(--text-secondary)]">before</span> {label(rule.after)}</div>
            <div className="font-mono text-[11px] text-[var(--text-secondary)]">{rule.before} → {rule.after}</div>
            <Reason constraint={rule} onDisable={onDisable} />
          </div>
        ))}
        {showRules && !rules.length && <p>No matching load-order rules.</p>}
        {!showRules && preview.moved.length > 0 && !moves.length && <p>No matching moves.</p>}
        {remaining > 0 && (
          <button type="button" className="tool-button outlined w-full" onClick={() => setLimit(limit + PAGE_SIZE)}>
            Show {Math.min(remaining, PAGE_SIZE)} more ({remaining} remaining)
          </button>
        )}
      </div>
    </section>
  );
}
