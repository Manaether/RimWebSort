import { describe, expect, it, vi } from 'vitest';
import { classifyCopyIssues, type FrozenCopyCheck } from '#shared';
import { runLaunchAction } from '../utils/launchValidation';

function copy(packageId: string, available: FrozenCopyCheck['available']): FrozenCopyCheck {
  return { packageId, name: packageId, available, paths: [], candidates: [] };
}

describe('copy warnings and launch choices', () => {
  it('labels conflicts by order case-insensitively and omits unrelated or unique copies', () => {
    const checks = [
      copy('draft', 'ambiguous'), copy('saved', 'missing'), copy('both', 'other'),
      copy('unrelated', 'ambiguous'), copy('single', 'local'), copy('game', 'official'),
      copy('managed', 'frozen'), copy('online', 'workshop'),
    ];
    const issues = classifyCopyIssues(checks, ['Draft', 'both', 'single', 'managed'], ['SAVED', 'Both', 'game', 'online']);
    expect(issues).toHaveLength(3);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ packageId: 'draft', inDraft: true, inSaved: false }),
      expect.objectContaining({ packageId: 'saved', inDraft: false, inSaved: true }),
      expect.objectContaining({ packageId: 'both', inDraft: true, inSaved: true }),
    ]));
  });

  it('does not launch if writing the reviewed draft fails', async () => {
    const launch = vi.fn();
    const save = vi.fn().mockRejectedValue(new Error('Cannot save'));
    expect(await runLaunchAction('save_and_launch', { save, launch })).toMatchObject({ ok: false, stage: 'save' });
    expect(launch).not.toHaveBeenCalled();
  });

  it('surfaces stale saved-copy checks without saving or retrying launch', async () => {
    const launch = vi.fn().mockRejectedValue(new Error('Copies changed'));
    const save = vi.fn();
    expect(await runLaunchAction('launch_saved', { save, launch })).toEqual({
      ok: false, stage: 'launch', error: 'Copies changed',
    });
    expect(save).not.toHaveBeenCalled();
    expect(launch).toHaveBeenCalledTimes(1);
  });
});
