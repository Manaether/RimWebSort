import { describe, expect, it, vi } from 'vitest';
import type { DiagnosticIssue, DiagnosticsResult } from '#shared';
import { evaluateLaunchValidation, runLaunchAction } from './launchValidation';

function makeDiagnostics(
  issues: DiagnosticIssue[] = [],
  warnings = 0,
  errors = 0
): DiagnosticsResult {
  return {
    issues,
    counts: {
      errors,
      warnings,
      info: 0,
      missingDeps: issues.filter((i) => i.category === 'missing_dependency').length,
      inactiveDeps: issues.filter((i) => i.category === 'inactive_dependency').length,
      outdated: 0,
      incompatibilities: issues.filter((i) => i.category === 'incompatibility').length,
      loadOrder: 0,
      duplicates: 0,
      replacements: 0,
    },
    issuesByMod: {},
    versionStatusByMod: {},
    missingDeps: [],
    inactiveDeps: [],
    transitiveInactiveDeps: [],
    dependentsByMod: {},
    replacementsByMod: {},
  };
}

function makeIssue(
  id: string,
  category: DiagnosticIssue['category'],
  severity: DiagnosticIssue['severity'] = 'error'
): DiagnosticIssue {
  return {
    id,
    category,
    severity,
    modId: 'mod.a',
    modName: 'Mod A',
    message: `${category} issue`,
  };
}

describe('evaluateLaunchValidation', () => {
  it('returns shouldPrompt: false for a clean saved list with no diagnostics or warnings only', () => {
    const clean = evaluateLaunchValidation({
      activeIds: ['ludeon.rimworld', 'mod.a'],
      savedActiveIds: ['ludeon.rimworld', 'mod.a'],
      diagnostics: makeDiagnostics([], 0, 0),
    });

    expect(clean.hasUnsavedChanges).toBe(false);
    expect(clean.hasCriticalIssues).toBe(false);
    expect(clean.shouldPrompt).toBe(false);
    expect(clean.draftDiff).toEqual({ added: [], removed: [], reordered: [] });

    const warningsOnly = evaluateLaunchValidation({
      activeIds: ['ludeon.rimworld', 'mod.a'],
      savedActiveIds: ['ludeon.rimworld', 'mod.a'],
      diagnostics: makeDiagnostics(
        [
          makeIssue('w1', 'outdated_version', 'warning'),
          makeIssue('w2', 'load_order', 'warning'),
          makeIssue('i1', 'replacement', 'info'),
        ],
        2,
        0
      ),
    });

    expect(warningsOnly.hasUnsavedChanges).toBe(false);
    expect(warningsOnly.hasCriticalIssues).toBe(false);
    expect(warningsOnly.warningsCount).toBe(2);
    expect(warningsOnly.shouldPrompt).toBe(false);
  });

  it('detects unsaved draft edits and computes accurate added, removed, and reordered lists', () => {
    const report = evaluateLaunchValidation({
      activeIds: ['ludeon.rimworld', 'mod.b', 'mod.a', 'mod.c'],
      savedActiveIds: ['ludeon.rimworld', 'mod.a', 'mod.b', 'mod.removed'],
      diagnostics: makeDiagnostics([], 0, 0),
    });

    expect(report.hasUnsavedChanges).toBe(true);
    expect(report.hasCriticalIssues).toBe(false);
    expect(report.shouldPrompt).toBe(true);
    expect(report.draftDiff).toEqual({
      added: ['mod.c'],
      removed: ['mod.removed'],
      reordered: ['mod.b', 'mod.a'],
    });
  });

  it('categorizes missing dependencies, inactive dependencies, incompatibilities, and other critical errors', () => {
    const missingDep = makeIssue('m1', 'missing_dependency', 'error');
    const inactiveDep = makeIssue('i1', 'inactive_dependency', 'error');
    const incompatibility = makeIssue('c1', 'incompatibility', 'error');
    const unknownActive = makeIssue('u1', 'unknown_active', 'error');
    const cycleError = makeIssue('cy1', 'cycle', 'error');
    const loadOrderWarning = makeIssue('lo1', 'load_order', 'warning');

    const report = evaluateLaunchValidation({
      activeIds: ['ludeon.rimworld', 'mod.a'],
      savedActiveIds: ['ludeon.rimworld', 'mod.a'],
      diagnostics: makeDiagnostics(
        [missingDep, inactiveDep, incompatibility, unknownActive, cycleError, loadOrderWarning],
        1,
        5
      ),
    });

    expect(report.hasUnsavedChanges).toBe(false);
    expect(report.hasCriticalIssues).toBe(true);
    expect(report.shouldPrompt).toBe(true);
    expect(report.missingDependencies).toEqual([missingDep]);
    expect(report.inactiveDependencies).toEqual([inactiveDep]);
    expect(report.incompatibilities).toEqual([incompatibility]);
    expect(report.otherCriticalErrors).toEqual([unknownActive, cycleError]);
    expect(report.warningsCount).toBe(1);
  });

  it('reflects bisectActive in the report', () => {
    const activeBisect = evaluateLaunchValidation({
      activeIds: ['ludeon.rimworld'],
      savedActiveIds: ['ludeon.rimworld'],
      diagnostics: null,
      bisectActive: true,
    });
    expect(activeBisect.bisectActive).toBe(true);
    expect(activeBisect.shouldPrompt).toBe(false);

    const inactiveBisect = evaluateLaunchValidation({
      activeIds: ['ludeon.rimworld'],
      savedActiveIds: ['ludeon.rimworld'],
      diagnostics: null,
      bisectActive: false,
    });
    expect(inactiveBisect.bisectActive).toBe(false);
  });
});

describe('runLaunchAction', () => {
  it('save_and_launch calls save before launch and resolves ok: true on success', async () => {
    const calls: string[] = [];
    const save = vi.fn(async () => {
      calls.push('save');
    });
    const launch = vi.fn(async () => {
      calls.push('launch');
    });

    const result = await runLaunchAction('save_and_launch', { save, launch });

    expect(result).toEqual({ ok: true });
    expect(calls).toEqual(['save', 'launch']);
  });

  it('save_and_launch stops and never calls launch when save fails', async () => {
    const save = vi.fn(async () => {
      throw new Error('Disk is read-only');
    });
    const launch = vi.fn(async () => {});

    const result = await runLaunchAction('save_and_launch', { save, launch });

    expect(result).toEqual({
      ok: false,
      stage: 'save',
      error: 'Disk is read-only',
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(launch).not.toHaveBeenCalled();
  });

  it('save_and_launch reports launch stage errors if save succeeds but launch fails', async () => {
    const save = vi.fn(async () => {});
    const launch = vi.fn(async () => {
      throw 'RimWorld executable not found';
    });

    const result = await runLaunchAction('save_and_launch', { save, launch });

    expect(result).toEqual({
      ok: false,
      stage: 'launch',
      error: 'RimWorld executable not found',
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(launch).toHaveBeenCalledTimes(1);
  });

  it('launch_saved calls launch without calling save', async () => {
    const save = vi.fn(async () => {});
    const launch = vi.fn(async () => {});

    const result = await runLaunchAction('launch_saved', { save, launch });

    expect(result).toEqual({ ok: true });
    expect(save).not.toHaveBeenCalled();
    expect(launch).toHaveBeenCalledTimes(1);
  });
});
