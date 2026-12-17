import type { UserRulesFile } from '../types';

export const RELATIVE_RULES = ['loadAfter', 'loadBefore'] as const;
export const RULE_OPTIONS = [...RELATIVE_RULES, 'loadTop', 'loadBottom'] as const;
export type RelativeRule = typeof RELATIVE_RULES[number];
export type RuleOption = typeof RULE_OPTIONS[number];

export const RULE_LABELS: Record<RuleOption, string> = {
  loadAfter: 'Load After',
  loadBefore: 'Load Before',
  loadTop: 'Pin to Top (Pre-Core)',
  loadBottom: 'Pin to Bottom',
};

export function addRule(
  file: UserRulesFile, source: string, direction: RuleOption, target: string
): UserRulesFile | undefined {
  const id = source.trim().toLowerCase();
  if (!id) return;
  const entry = { ...file.rules[id] };
  if (direction === 'loadTop' || direction === 'loadBottom') {
    entry[direction] = true;
  } else {
    const other = target.trim().toLowerCase();
    const existing = entry[direction] || [];
    if (!other || id === other || existing.includes(other)) return;
    entry[direction] = [...existing, other];
  }
  return { ...file, rules: { ...file.rules, [id]: entry } };
}
