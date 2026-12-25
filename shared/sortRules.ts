import type { LocalSortRule, UserRulesFile } from './types.js';

export function localSortRuleKey(rule: LocalSortRule): string {
  return JSON.stringify([rule.modId, rule.field, 'target' in rule ? rule.target : null]);
}

/** A dry run and its eventual save must remove exactly the same local rules. */
export function withoutLocalSortRules(original: UserRulesFile, disabled: LocalSortRule[]): UserRulesFile {
  if (!disabled.length) return original;
  const rules = { ...original.rules };
  const seen = new Set<string>();
  for (const selector of disabled) {
    const key = localSortRuleKey(selector);
    if (seen.has(key)) continue;
    seen.add(key);
    const { modId, field } = selector;
    const stale = 'This local rule has changed. Reopen Sort to review the current rules.';
    if (!Object.hasOwn(rules, modId)) throw new Error(stale);
    const entry = { ...rules[modId] };
    if ('target' in selector) {
      const current = entry[selector.field];
      if (!current?.includes(selector.target)) throw new Error(stale);
      const remaining = current.filter(id => id !== selector.target);
      if (remaining.length) entry[selector.field] = remaining;
      else delete entry[selector.field];
    } else {
      if (!entry[field]) throw new Error(stale);
      delete entry[field];
    }
    if (Object.keys(entry).length) rules[modId] = entry;
    else delete rules[modId];
  }
  return { ...original, rules };
}
