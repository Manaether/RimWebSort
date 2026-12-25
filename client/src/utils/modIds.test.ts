import { expect, it } from 'vitest';
import { createCollectionId, normalizeModIds } from './modIds';

it('keeps normalized package IDs in first seen order', () => {
  expect(normalizeModIds([' B.mod ', '', 'a.MOD', 'b.mod', '  ', 'C.mod'])).toEqual([
    'b.mod', 'a.mod', 'c.mod',
  ]);
  expect(normalizeModIds()).toEqual([]);
});

it('creates readable pack and group IDs using the first free suffix', () => {
  const existing = [{ id: 'my-pack' }, { id: 'my-pack-3' }];
  expect(createCollectionId(existing, '  My Pack!?', 'pack')).toBe('my-pack-2');
  expect(createCollectionId([], '!!!', 'group')).toBe('group');
  expect(createCollectionId([{ id: 'pack' }], '!!!', 'pack')).toBe('pack-2');
});
