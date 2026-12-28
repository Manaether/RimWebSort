import { usePendingAction } from '../../hooks/usePendingAction';
import React, { useMemo, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { api } from '../../api';
import type { BackupEntry, ModRecord, ModsConfigData } from '../../types';
import { ModalShell } from './ModalShell';

interface SaveConfigModalProps {
  activeIds: string[];
  savedConfig: ModsConfigData;
  catalogById: Record<string, ModRecord>;
  onConfirmSave: () => Promise<void>;
  onRestored: (config: ModsConfigData) => void;
  onClose: () => void;
}

export const SaveConfigModal: React.FC<SaveConfigModalProps> = ({
  activeIds,
  savedConfig,
  catalogById,
  onConfirmSave,
  onRestored,
  onClose,
}) => {
  const [tab, setTab] = useState<'diff' | 'backups'>('diff');
  const [backups, setBackups] = useState<BackupEntry[] | null>(null);
  const { busy, error, run, isPending, clearError } = usePendingAction();

  const diff = useMemo(() => {
    const oldSet = new Set(savedConfig.activeMods);
    const newSet = new Set(activeIds);
    const added = activeIds.filter((id) => !oldSet.has(id));
    const removed = savedConfig.activeMods.filter((id) => !newSet.has(id));
    const reordered = activeIds.filter((id, idx) => {
      const oldIdx = savedConfig.activeMods.indexOf(id);
      return oldIdx !== -1 && oldIdx !== idx;
    });
    return { added, removed, reordered };
  }, [activeIds, savedConfig.activeMods]);

  const requestClose = () => {
    if (!isPending()) onClose();
  };

  const showBackups = () => run('Could not load backups.', async () => {
    setTab('backups');
    setBackups(null);
    setBackups(await api.listBackups());
  });

  const handleSave = () => run('Could not write ModsConfig.xml.', async () => {
    await onConfirmSave();
    onClose();
  });

  const handleRestore = (filename: string) => run('Could not restore the backup.', async () => {
    const res = await api.restoreBackup(filename);
    onRestored(res.modsConfig);
    onClose();
  });

  return (
    <ModalShell
      title="Save ModsConfig.xml & Backups"
      subtitle="Automatic timestamped backup is created before every write."
      onClose={requestClose}
      footer={
        <>
          <button
            disabled={busy}
            onClick={requestClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Cancel
          </button>
          {tab === 'diff' && (
            <button
              disabled={busy}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Save className="w-3.5 h-3.5" />
              {busy ? 'Saving...' : `Write ModsConfig.xml (${activeIds.length} mods)`}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-3 text-xs">
        {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
        <div
          className="inline-flex rounded-md border p-0.5 gap-0.5"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <button
            disabled={busy}
            onClick={() => {
              if (isPending()) return;
              setTab('diff');
              clearError();
            }}
            className="px-2.5 py-1 rounded font-medium cursor-pointer"
            style={{
              backgroundColor: tab === 'diff' ? 'var(--bg-selected)' : 'transparent',
              color: tab === 'diff' ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            Pending Changes
          </button>
          <button
            disabled={busy}
            onClick={() => void showBackups()}
            className="px-2.5 py-1 rounded font-medium cursor-pointer"
            style={{
              backgroundColor: tab === 'backups' ? 'var(--bg-selected)' : 'transparent',
              color: tab === 'backups' ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            Backups & Rollback
          </button>
        </div>

        {tab === 'diff' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
              <StatBox label="Added" value={diff.added.length} color="var(--success)" />
              <StatBox label="Removed" value={diff.removed.length} color="var(--danger)" />
              <StatBox label="Reordered" value={diff.reordered.length} color="var(--info)" />
            </div>

            {diff.added.length === 0 && diff.removed.length === 0 && diff.reordered.length === 0 ? (
              <div className="p-4 text-center" style={{ color: 'var(--text-muted)' }}>
                No changes compared to ModsConfig.xml on disk.
              </div>
            ) : (
              <div className="space-y-2">
                {diff.added.map((id) => (
                  <div
                    key={`a:${id}`}
                    className="px-2 py-1 rounded"
                    style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                  >
                    + {catalogById[id]?.name || id}
                  </div>
                ))}
                {diff.removed.map((id) => (
                  <div
                    key={`r:${id}`}
                    className="px-2 py-1 rounded"
                    style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                  >
                    - {catalogById[id]?.name || id}
                  </div>
                ))}
                {diff.reordered.length > 0 && (
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {diff.reordered.length} active mod(s) changed load-order position.
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'backups' && backups && (
          <div className="space-y-1.5">
            {backups.length === 0 ? (
              <div className="p-6 text-center" style={{ color: 'var(--text-muted)' }}>
                No backups created yet. Backups are recorded automatically whenever you save.
              </div>
            ) : (
              backups.map((b) => (
                <div
                  key={b.filename}
                  className="rounded border p-2.5 flex items-center justify-between gap-2"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div>
                    <div className="font-medium font-mono">{b.filename}</div>
                    <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {new Date(b.createdAt).toLocaleString()} · {b.activeCount} active mods
                    </div>
                  </div>
                  <button
                    disabled={busy}
                    onClick={() => void handleRestore(b.filename)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded font-semibold cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                  >
                    <RotateCcw className="w-3 h-3" />
                    Restore
                  </button>
                </div>
              ))
            )}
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
  <div className="rounded border p-2" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
    <div className="text-base font-bold" style={{ color }}>
      {value}
    </div>
    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
      {label}
    </div>
  </div>
);
