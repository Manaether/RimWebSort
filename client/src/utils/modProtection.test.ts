import { describe, expect, it } from 'vitest';
import type { ModUserMeta } from '../types';
import {
  getModProtection,
  hasAnyProtection,
  isDeactivateLocked,
  isDeleteLocked,
  isMoveLocked,
  moveActiveBlockRespectingLocks,
  partitionByProtection,
  reorderActiveRespectingLocks,
} from './modProtection';

describe('modProtection helpers', () => {
  const modMeta: Record<string, ModUserMeta> = {
    pinned: { tags: [], protection: { lockMove: true } },
    keepactive: { tags: [], protection: { lockDeactivate: true } },
    protected: {
      tags: [],
      protection: { lockMove: true, lockDeactivate: true, lockDelete: true },
    },
    plain: { tags: ['ui'] },
  };

  it('reads all three lock flags and hasAnyProtection accurately', () => {
    expect(getModProtection(undefined)).toEqual({
      lockMove: false,
      lockDeactivate: false,
      lockDelete: false,
    });
    expect(hasAnyProtection(undefined)).toBe(false);
    expect(hasAnyProtection({})).toBe(false);
    expect(hasAnyProtection(modMeta.pinned.protection)).toBe(true);

    expect(isMoveLocked('pinned', modMeta)).toBe(true);
    expect(isDeactivateLocked('pinned', modMeta)).toBe(false);
    expect(isDeleteLocked('pinned', modMeta)).toBe(false);

    expect(isDeactivateLocked('keepactive', modMeta)).toBe(true);
    expect(isDeleteLocked('protected', modMeta)).toBe(true);
    expect(isMoveLocked('plain', modMeta)).toBe(false);
  });

  it('partitions IDs by move, deactivate, and delete locks', () => {
    const ids = ['pinned', 'keepactive', 'protected', 'plain'];
    expect(partitionByProtection(ids, modMeta, 'move')).toEqual({
      allowed: ['keepactive', 'plain'],
      blocked: ['pinned', 'protected'],
    });
    expect(partitionByProtection(ids, modMeta, 'deactivate')).toEqual({
      allowed: ['pinned', 'plain'],
      blocked: ['keepactive', 'protected'],
    });
    expect(partitionByProtection(ids, modMeta, 'delete')).toEqual({
      allowed: ['pinned', 'keepactive', 'plain'],
      blocked: ['protected'],
    });
  });

  it('keeps pinned mods at exact indices during up/down/top/bottom moves', () => {
    const active = ['u1', 'P', 'u2', 'u3'];
    const pinned = new Set(['P']);

    // Moving u2 up skips over pinned P while P stays at index 1
    expect(moveActiveBlockRespectingLocks(active, ['u2'], 'up', pinned)).toEqual({
      nextIds: ['u2', 'P', 'u1', 'u3'],
      blockedIds: [],
    });

    // Moving u1 down skips over pinned P while P stays at index 1
    expect(moveActiveBlockRespectingLocks(active, ['u1'], 'down', pinned)).toEqual({
      nextIds: ['u2', 'P', 'u1', 'u3'],
      blockedIds: [],
    });

    // Moving u2+u3 to top keeps P at index 1
    expect(
      moveActiveBlockRespectingLocks(active, ['u2', 'u3'], 'top', pinned)
    ).toEqual({
      nextIds: ['u2', 'P', 'u3', 'u1'],
      blockedIds: [],
    });

    // Moving u1+P to bottom leaves P at index 1 and reports P in blockedIds
    expect(
      moveActiveBlockRespectingLocks(active, ['u1', 'P'], 'bottom', pinned)
    ).toEqual({
      nextIds: ['u2', 'P', 'u3', 'u1'],
      blockedIds: ['P'],
    });

    // Selecting only pinned mod is a no-op returning exact reference
    const onlyPinned = moveActiveBlockRespectingLocks(active, ['P'], 'up', pinned);
    expect(onlyPinned.nextIds).toBe(active);
    expect(onlyPinned.blockedIds).toEqual(['P']);
  });

  it('reorders unlocked mods while pinning locked mods and supporting pinned targets', () => {
    const pinned = new Set(['P']);

    // Dragging only a pinned mod is rejected and returns exact reference
    const base = ['u1', 'P', 'u2'];
    const rejectPinned = reorderActiveRespectingLocks(base, ['P'], 'u2', pinned);
    expect(rejectPinned.nextIds).toBe(base);
    expect(rejectPinned.blockedIds).toEqual(['P']);

    // Mixed selection: P stays at index 1, u1 moves after u2
    expect(
      reorderActiveRespectingLocks(
        ['u1', 'P', 'u2', 'u3'],
        ['u1', 'P'],
        'u2',
        pinned
      )
    ).toEqual({
      nextIds: ['u2', 'P', 'u1', 'u3'],
      blockedIds: ['P'],
    });

    // Dragging unlocked mod onto pinned target P (from below -> before P)
    expect(
      reorderActiveRespectingLocks(
        ['u1', 'u2', 'P', 'u3'],
        ['u3'],
        'P',
        pinned
      )
    ).toEqual({
      nextIds: ['u1', 'u3', 'P', 'u2'],
      blockedIds: [],
    });

    // Dragging unlocked mod onto pinned target P (from above -> after P)
    expect(
      reorderActiveRespectingLocks(
        ['u1', 'P', 'u2', 'u3'],
        ['u1'],
        'P',
        pinned
      )
    ).toEqual({
      nextIds: ['u2', 'P', 'u1', 'u3'],
      blockedIds: [],
    });
  });
});
