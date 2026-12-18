import React, { useState } from 'react';
import { AlertTriangle, Binary, Play, Save, ShieldAlert } from 'lucide-react';
import type { DiagnosticIssue, ModRecord } from '../../types';
import type { LaunchActionResult, LaunchValidationReport } from '../../utils/launchValidation';
import { ModalShell } from './ModalShell';
import type { LaunchCopyIssue } from '#shared';
import { InstalledCopies } from './FrozenModsModal';

interface LaunchValidationModalProps {
  copyIssues: LaunchCopyIssue[];
  copyError?: string;
  onReviewCopies: () => void;
  report: LaunchValidationReport;
  catalogById: Record<string, ModRecord>;
  onSaveAndLaunch: () => Promise<LaunchActionResult>;
  onLaunchSaved: () => Promise<LaunchActionResult>;
  onReviewIssues: () => void;
  onClose: () => void;
}

export const LaunchValidationModal: React.FC<LaunchValidationModalProps> = ({
  copyIssues, copyError, onReviewCopies,
  report,
  catalogById,
  onSaveAndLaunch,
  onLaunchSaved,
  onReviewIssues,
  onClose,
}) => {
  const [pendingChoice, setPendingChoice] = useState<'save_and_launch' | 'launch_saved' | null>(null);
  const [actionError, setActionError] = useState<{ stage: 'save' | 'launch'; error: string } | null>(null);

  const busy = pendingChoice !== null;
  const launchDisabled = busy || !!copyError;

  const handleAction = async (choice: 'save_and_launch' | 'launch_saved') => {
    if (launchDisabled) return;
    setActionError(null);
    setPendingChoice(choice);
    try {
      const result = choice === 'save_and_launch' ? await onSaveAndLaunch() : await onLaunchSaved();
      if (!result.ok) {
        setActionError({ stage: result.stage, error: result.error });
      }
    } finally {
      setPendingChoice(null);
    }
  };

  const issueGroups: Array<{ title: string; items: DiagnosticIssue[] }> = [
    { title: 'Missing Dependencies', items: report.missingDependencies },
    { title: 'Inactive Dependencies', items: report.inactiveDependencies },
    { title: 'Incompatibilities', items: report.incompatibilities },
    { title: 'Other Critical Errors', items: report.otherCriticalErrors },
  ].filter((g) => g.items.length > 0);

  const modName = (id: string) => catalogById[id]?.name || id;

  return (
    <ModalShell
      title="Pre-Launch Check"
      subtitle={
        report.hasUnsavedChanges && report.hasCriticalIssues
          ? 'You have unsaved load order changes and critical mod issues.'
          : report.hasUnsavedChanges
            ? 'Your draft load order differs from the saved ModsConfig.xml.'
            : report.hasCriticalIssues
              ? 'Critical mod issues were detected in your active load order.'
              : 'Review installed copies before launching RimWorld.'
      }
      maxWidth="max-w-2xl"
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 w-full">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer disabled:opacity-40"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Cancel
          </button>

          {report.hasCriticalIssues && (
            <button
              type="button"
              disabled={busy}
              onClick={onReviewIssues}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <ShieldAlert className="w-3.5 h-3.5" style={{ color: 'var(--danger)' }} />
              Review issues
            </button>
          )}

          {report.hasUnsavedChanges ? (
            <>
              <button
                type="button"
                disabled={launchDisabled}
                onClick={() => void handleAction('launch_saved')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <Play className="w-3.5 h-3.5" />
                {pendingChoice === 'launch_saved' ? 'Launching...' : 'Launch saved configuration'}
              </button>
              <button
                type="button"
                disabled={launchDisabled}
                onClick={() => void handleAction('save_and_launch')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              >
                <Save className="w-3.5 h-3.5" />
                {pendingChoice === 'save_and_launch' ? 'Saving & Launching...' : 'Save and launch'}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={launchDisabled}
              onClick={() => void handleAction('launch_saved')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
            >
              <Play className="w-3.5 h-3.5" />
              {pendingChoice === 'launch_saved' ? 'Launching...' : 'Launch anyway'}
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        {copyError && (
          <div role="alert" className="rounded-lg p-3 space-y-1 bg-[var(--danger-bg)] text-[var(--danger)]">
            <strong>Could not verify installed copies</strong>
            <p className="break-all">{copyError}</p>
            <p>Launch paused. Close this dialog and select Run to retry.</p>
          </div>
        )}
        {copyIssues.length > 0 && (
          <div className="rounded-lg p-3 space-y-2 bg-[var(--warning-bg)] text-[var(--warning)]">
            <strong>Installed copy warnings ({copyIssues.length})</strong>
            <ul className="max-h-60 overflow-auto space-y-2">
              {copyIssues.map(issue => (
                <li key={issue.packageId} className="border-t border-[var(--border-subtle)] pt-2 space-y-1">
                  <div className="flex flex-wrap justify-between gap-1 font-semibold">
                    <span className="break-all text-[var(--text-primary)]">{issue.name}</span>
                    <span>{issue.inDraft && issue.inSaved ? 'Draft and saved' : issue.inDraft ? 'Draft only' : 'Saved only'}</span>
                  </div>
                  {issue.packageId !== issue.name && <p className="break-all text-[var(--text-secondary)]">{issue.packageId}</p>}
                  <InstalledCopies check={issue} />
                </li>
              ))}
            </ul>
            {copyIssues.some(issue => issue.managed) && (
              <button disabled={busy} className="tool-button outlined" onClick={onReviewCopies}>Review frozen copies</button>
            )}
          </div>
        )}
        {actionError && (
          <div
            role="alert"
            className="rounded-lg border p-3 space-y-1"
            style={{ backgroundColor: 'var(--danger-bg)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
          >
            <div className="font-semibold">
              {actionError.stage === 'save'
                ? 'Failed to save ModsConfig.xml — launch cancelled'
                : 'Failed to launch RimWorld'}
            </div>
            <div className="font-mono text-[11px] break-all">{actionError.error}</div>
          </div>
        )}

        {report.bisectActive && (
          <div
            className="rounded-lg border p-3 flex items-start gap-2.5"
            style={{ backgroundColor: 'var(--warning-bg)', borderColor: 'transparent', color: 'var(--warning)' }}
          >
            <Binary className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-semibold">Binary Search (Bisect) Session Active</div>
              <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                You are currently bisecting a mod issue with a partial test batch. Use the Bisect modal to test and step batches, or save carefully before launching.
              </div>
            </div>
          </div>
        )}

        {report.hasUnsavedChanges && (
          <div
            className="rounded-lg border p-3 space-y-2.5"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Unsaved Draft Changes</span>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Not yet written to ModsConfig.xml
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
              <StatBox label="Added" value={report.draftDiff.added.length} color="var(--success)" />
              <StatBox label="Removed" value={report.draftDiff.removed.length} color="var(--danger)" />
              <StatBox label="Reordered" value={report.draftDiff.reordered.length} color="var(--info)" />
            </div>

            {(report.draftDiff.added.length > 0 ||
              report.draftDiff.removed.length > 0 ||
              report.draftDiff.reordered.length > 0) && (
              <div className="max-h-32 overflow-y-auto space-y-1">
                {report.draftDiff.added.map((id) => (
                  <div
                    key={`a:${id}`}
                    className="px-2 py-1 rounded truncate"
                    style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                  >
                    + {modName(id)}
                  </div>
                ))}
                {report.draftDiff.removed.map((id) => (
                  <div
                    key={`r:${id}`}
                    className="px-2 py-1 rounded truncate"
                    style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                  >
                    - {modName(id)}
                  </div>
                ))}
                {report.draftDiff.reordered.length > 0 && (
                  <div className="text-[11px] pt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    {report.draftDiff.reordered.length} active mod(s) changed load-order position.
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {issueGroups.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--danger)' }}>
              <AlertTriangle className="w-3.5 h-3.5" />
              Critical Issues
            </div>

            <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
              {issueGroups.map((group) => (
                <div
                  key={group.title}
                  className="rounded-lg border p-2.5 space-y-1.5"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold">
                    <span>{group.title}</span>
                    <span
                      className="px-1.5 py-0.2 rounded tabular-nums"
                      style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                    >
                      {group.items.length}
                    </span>
                  </div>
                  <ul className="space-y-1">
                    {group.items.map((issue) => (
                      <li
                        key={issue.id}
                        className="text-[11px] leading-snug"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <strong style={{ color: 'var(--text-primary)' }}>{issue.modName}</strong>
                        {issue.targetModName ? ` -> ${issue.targetModName}` : ''}: {issue.message}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}

        {report.warningsCount > 0 && (
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Note: {report.warningsCount} non-critical warning(s) also exist in diagnostics.
          </div>
        )}
      </div>
    </ModalShell>
  );
};

const StatBox: React.FC<{ label: string; value: number; color: string }> = ({
  label,
  value,
  color,
}) => (
  <div
    className="rounded border p-2"
    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
  >
    <div className="text-base font-bold" style={{ color }}>
      {value}
    </div>
    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
      {label}
    </div>
  </div>
);
