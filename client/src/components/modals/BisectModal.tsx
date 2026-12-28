import { usePendingAction } from '../../hooks/usePendingAction';
import React from 'react';
import { Binary, CheckCircle2, Play, RotateCcw, XCircle } from 'lucide-react';
import { api } from '../../api';
import type { BisectOutcome, BisectSession, ModRecord } from '../../types';
import { ModalShell } from './ModalShell';

interface BisectModalProps {
  bisect: BisectSession | null;
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  onUpdateBisect: (session: BisectSession | null) => void;
  onApplyBatch: (ids: string[], launch?: boolean) => Promise<void>;
  onClose: () => void;
}

export const BisectModal: React.FC<BisectModalProps> = ({
  bisect,
  activeIds,
  catalogById,
  onUpdateBisect,
  onApplyBatch,
  onClose,
}) => {
  const { busy, error, run, isPending } = usePendingAction();

  const requestClose = () => {
    if (!isPending()) onClose();
  };

  const handleStart = () => run('Could not start the binary search.', async () => {
    const session = await api.startBisect(activeIds, []);
    onUpdateBisect(session);
    await onApplyBatch(session.currentBatchIds, false);
  });

  const handleStep = (outcome: BisectOutcome) => run('Could not apply the next test batch.', async () => {
    const next = await api.stepBisect(outcome);
    onUpdateBisect(next);
    await onApplyBatch(next.currentBatchIds, false);
  });

  const handleFinish = () => run('Could not finish the binary search.', async () => {
    const res = await api.finishBisect();
    onUpdateBisect(null);
    if (res.restoredActiveIds.length > 0) {
      await onApplyBatch(res.restoredActiveIds, false);
    }
    onClose();
  });

  return (
    <ModalShell
      title="Binary Search Mod Troubleshooter (Bisect)"
      subtitle="Narrows down a mod bug by testing half your non-core mods per step while keeping dependencies."
      maxWidth="max-w-2xl"
      onClose={requestClose}
      footer={
        <button
          disabled={busy}
          onClick={requestClose}
          className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
          style={{ borderColor: 'var(--border-strong)' }}
        >
          Close
        </button>
      }
    >
      {error && <p role="alert" className="mb-3 text-xs text-[var(--danger)]">{error}</p>}
      <fieldset disabled={busy} className="space-y-4 text-xs">
        {!bisect ? (
          <div className="space-y-3">
            <p style={{ color: 'var(--text-secondary)' }}>
              Ready to bisect your current <strong>{activeIds.length}</strong> active mods. Core,
              DLCs, Harmony/Prepatcher, and required dependencies are automatically preserved in each
              test batch.
            </p>
            <button
              onClick={() => void handleStart()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Binary className="w-4 h-4" />
              Start Binary Search (Round 1)
            </button>
          </div>
        ) : bisect.culpritId && !bisect.active ? (
          <div className="space-y-3">
            <div
              className="rounded-lg border p-4 space-y-1.5"
              style={{ backgroundColor: 'var(--danger-bg)', borderColor: 'transparent' }}
            >
              <div className="text-sm font-bold" style={{ color: 'var(--danger)' }}>
                Suspected Culprit Identified
              </div>
              <div className="text-base font-semibold">
                {catalogById[bisect.culpritId]?.name || bisect.culpritId}
              </div>
              <div className="font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {bisect.culpritId}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => void handleFinish()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Original Mod List & Finish
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
              <Box label="Round" value={bisect.round} />
              <Box label="Remaining Suspects" value={bisect.suspects.length} />
              <Box label="Mods In Test Batch" value={bisect.currentBatchIds.length} />
            </div>

            <div
              className="rounded-lg border p-3 space-y-2"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="font-semibold">Step {bisect.round} Instructions</div>
              <ol className="list-decimal list-inside space-y-1" style={{ color: 'var(--text-secondary)' }}>
                <li>
                  Click <strong>Save Batch & Launch</strong> (or Save ModsConfig manually) to test
                  these {bisect.currentBatchIds.length} mods.
                </li>
                <li>Reproduce the issue in RimWorld, then report the outcome below.</li>
              </ol>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  onClick={() =>
                    void run('Could not launch the test batch.', () => onApplyBatch(bisect.currentBatchIds, true))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                >
                  <Play className="w-3.5 h-3.5" />
                  Save Batch & Launch RimWorld
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => void handleStep('broken')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
              >
                <XCircle className="w-4 h-4" />
                Still Broken (Bug Present)
              </button>
              <button
                onClick={() => void handleStep('works')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
              >
                <CheckCircle2 className="w-4 h-4" />
                Works Fine (No Bug)
              </button>
              <button
                onClick={() => void handleFinish()}
                className="ml-auto inline-flex items-center gap-1 px-3 py-2 rounded border cursor-pointer"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Cancel & Restore
              </button>
            </div>
          </div>
        )}
      </fieldset>
    </ModalShell>
  );
};

const Box: React.FC<{ label: string; value: number }> = ({ label, value }) => (
  <div className="rounded border p-2" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
    <div className="text-base font-bold">{value}</div>
    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
      {label}
    </div>
  </div>
);
