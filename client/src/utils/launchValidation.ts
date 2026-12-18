import type { DiagnosticIssue, DiagnosticsResult } from '#shared';

export interface LaunchDraftDiff {
  added: string[];
  removed: string[];
  reordered: string[];
}

export interface LaunchValidationReport {
  hasUnsavedChanges: boolean;
  draftDiff: LaunchDraftDiff;
  missingDependencies: DiagnosticIssue[];
  inactiveDependencies: DiagnosticIssue[];
  incompatibilities: DiagnosticIssue[];
  otherCriticalErrors: DiagnosticIssue[];
  warningsCount: number;
  hasCriticalIssues: boolean;
  shouldPrompt: boolean;
  bisectActive: boolean;
}

export type LaunchActionChoice = 'save_and_launch' | 'launch_saved';

export type LaunchActionResult =
  | { ok: true }
  | { ok: false; stage: 'save' | 'launch'; error: string };

export interface EvaluateLaunchValidationInput {
  activeIds: string[];
  savedActiveIds: string[];
  diagnostics: DiagnosticsResult | null;
  bisectActive?: boolean;
}

export function evaluateLaunchValidation({
  activeIds,
  savedActiveIds,
  diagnostics,
  bisectActive = false,
}: EvaluateLaunchValidationInput): LaunchValidationReport {
  const hasUnsavedChanges =
    activeIds.length !== savedActiveIds.length ||
    activeIds.some((id, idx) => id !== savedActiveIds[idx]);

  const savedSet = new Set(savedActiveIds);
  const activeSet = new Set(activeIds);
  const added = activeIds.filter((id) => !savedSet.has(id));
  const removed = savedActiveIds.filter((id) => !activeSet.has(id));
  const reordered = activeIds.filter((id, idx) => {
    const oldIdx = savedActiveIds.indexOf(id);
    return oldIdx !== -1 && oldIdx !== idx;
  });

  const missingDependencies: DiagnosticIssue[] = [];
  const inactiveDependencies: DiagnosticIssue[] = [];
  const incompatibilities: DiagnosticIssue[] = [];
  const otherCriticalErrors: DiagnosticIssue[] = [];

  for (const issue of diagnostics?.issues || []) {
    if (issue.category === 'missing_dependency') {
      missingDependencies.push(issue);
    } else if (issue.category === 'inactive_dependency') {
      inactiveDependencies.push(issue);
    } else if (issue.category === 'incompatibility') {
      incompatibilities.push(issue);
    } else if (issue.severity === 'error') {
      otherCriticalErrors.push(issue);
    }
  }

  const warningsCount = diagnostics?.counts.warnings ?? 0;
  const hasCriticalIssues =
    missingDependencies.length +
      inactiveDependencies.length +
      incompatibilities.length +
      otherCriticalErrors.length >
    0;

  return {
    hasUnsavedChanges,
    draftDiff: { added, removed, reordered },
    missingDependencies,
    inactiveDependencies,
    incompatibilities,
    otherCriticalErrors,
    warningsCount,
    hasCriticalIssues,
    shouldPrompt: hasUnsavedChanges || hasCriticalIssues,
    bisectActive: Boolean(bisectActive),
  };
}

function toErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err) || 'Unknown error';
  } catch {
    return String(err);
  }
}

export async function runLaunchAction(
  choice: LaunchActionChoice,
  deps: {
    save: () => Promise<unknown>;
    launch: () => Promise<unknown>;
  }
): Promise<LaunchActionResult> {
  if (choice === 'save_and_launch') {
    try {
      await deps.save();
    } catch (err) {
      return { ok: false, stage: 'save', error: toErrorMessage(err) };
    }
  }

  try {
    await deps.launch();
    return { ok: true };
  } catch (err) {
    return { ok: false, stage: 'launch', error: toErrorMessage(err) };
  }
}
