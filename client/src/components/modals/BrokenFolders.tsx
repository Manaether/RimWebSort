import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api } from '../../api';
import type { IssuesDrawerProps } from './IssuesDrawer';

type Props = Pick<IssuesDrawerProps, 'brokenFolders' | 'onToast' | 'onRefresh'>;

export function BrokenFolders({ brokenFolders, onToast, onRefresh }: Props) {
  const [confirmBrokenPath, setConfirmBrokenPath] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  return (
    <div className="space-y-1.5">
      {brokenFolders.map((b) => (
        <div
          key={b.path}
          className="rounded border p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="min-w-0 flex-1">
            <div className="font-semibold">
              {b.folderName} ({b.source})
            </div>
            <div style={{ color: 'var(--danger)' }}>{b.reason}</div>
            <div className="font-mono text-[11px] break-all" style={{ color: 'var(--text-muted)' }}>
              {b.path}
            </div>
          </div>
          {(b.source === 'local' || (b.source === 'workshop' && /^\d+$/.test(b.folderName))) && (
            <fieldset disabled={deleting} className="shrink-0 flex items-center gap-1.5">
              {confirmBrokenPath === b.path ? (
                <>
                  <button
                    onClick={() => setConfirmBrokenPath(null)}
                    className="px-2 py-1 rounded text-[11px] border cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={async () => {
                      if (b.source === 'official') return;
                      setDeleting(true);
                      try {
                        await api.deleteMod({
                          source: b.source,
                          folderName: b.folderName,
                        });
                        setConfirmBrokenPath(null);
                        onToast('success', `Deleted broken folder ${b.folderName}`);
                        if (onRefresh) await onRefresh();
                      } catch (err) {
                        onToast('error', (err as Error).message);
                      } finally {
                        setDeleting(false);
                      }
                    }}
                    className="px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                    style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                  >
                    Confirm Delete
                  </button>
                </>
              ) : (
                <button
                  onClick={() => setConfirmBrokenPath(b.path)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer"
                  style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                >
                  <Trash2 className="w-3 h-3" />
                  Delete Folder
                </button>
              )}
            </fieldset>
          )}
        </div>
      ))}
    </div>
  );
}
