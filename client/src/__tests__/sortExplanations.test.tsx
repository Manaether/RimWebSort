import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { LocalSortRule, SortPreviewResult } from '#shared';
import { ruleDescription, SortCycles, SortExplanations } from '../components/modals/SortExplanations';

const selector: LocalSortRule = { modId: 'b', field: 'loadAfter', target: 'a' };
const result: SortPreviewResult = {
  tieBreaker: 'preserveOrder', ruleCount: 3, sortedIds: ['a', 'b', 'c'],
  moved: [{ name: 'Bravo', packageIdLower: 'b', fromIndex: 0, toIndex: 1, explanation: 'Requires Alpha' }],
  cycles: [['a', 'b', 'a']],
  constraints: [
    { before: 'a', after: 'b', source: 'aboutXml', reason: 'Declared dependency' },
    { before: 'a', after: 'b', source: 'local', reason: 'Explicit local order', editable: selector },
    { before: 'b', after: 'a', source: 'community', reason: 'Community override' },
    { before: 'b', after: 'c', source: 'rimSortUser', reason: 'Unrelated rule' },
  ],
};

describe('sort explanations', () => {
  it('displays the exact loop and keeps each origin for an overlapping constraint', () => {
    const html = renderToStaticMarkup(<SortCycles preview={result} onDisable={vi.fn()} onOpenGraph={vi.fn()} />);
    expect(html).toContain('a → b → a');
    for (const label of ['About.xml', 'Local rule', 'Community rules', 'Locate mods in graph']) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain('Unrelated rule');
    expect(html.match(/Preview without rule/g)).toHaveLength(1);
    expect(html).toContain('Preview disabling b · Load After · a');
  });

  it('provides no disable action for a read-only source even if the payload includes an edit hint', () => {
    const preview: SortPreviewResult = {
      ...result,
      constraints: [{ before: 'a', after: 'b', source: 'rimSortUser', reason: 'Rule', editable: selector }],
    };
    const html = renderToStaticMarkup(<SortCycles preview={preview} onDisable={vi.fn()} />);
    expect(html).not.toContain('Preview without rule');
    expect(html).not.toContain('Locate mods in graph');
    expect(html).toContain('Source unavailable');
  });

  it('opens focused on exactly the chosen mod, in both directions', () => {
    const html = renderToStaticMarkup(
      <SortExplanations preview={result} initialFocusId="A" onDisable={vi.fn()} />
    );
    expect(html).toContain('Declared dependency');
    expect(html).toContain('Community override');
    expect(html).not.toContain('Unrelated rule');
    expect(html).toContain('Clear focus');
  });

  it('shows one-based move positions alongside their explanations', () => {
    const html = renderToStaticMarkup(<SortExplanations preview={result} onDisable={vi.fn()} />);
    expect(html).toContain('Requires Alpha');
    expect(html).toContain('#1');
    expect(html).toContain('#2');
    expect(html).toContain('Rules involving Bravo');
  });

  it('limits the number of rendered constraints on dense orders and keeps the rest accessible', () => {
    const constraints = Array.from({ length: 600 }, (_, i) => ({
      before: 'a', after: 'mod' + i, source: 'builtin' as const, reason: 'Load after Core',
    }));
    const html = renderToStaticMarkup(
      <SortExplanations preview={{ ...result, constraints }} initialFocusId="a" onDisable={vi.fn()} />
    );
    expect(html.match(/Load after Core/g)).toHaveLength(60);
    expect(html).toContain('540 remaining');
  });

  it('labels relative and tier changes with the actual local rule', () => {
    expect(ruleDescription(selector)).toBe('b · Load After · a');
    expect(ruleDescription({ modId: 'c', field: 'loadBottom' })).toBe('c · Pin to Bottom');
  });
});
