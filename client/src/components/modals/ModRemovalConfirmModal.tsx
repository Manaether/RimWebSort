import { DependentWarning } from '../DependentWarning';
import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { ModRemovalMode } from '#shared';
import { removeMod, type RemovalAction } from '../../services/modRemoval';
import { formatBytes } from '../../utils/format';
import type { ModRecord } from '../../types';
import type { InspectorPaneProps } from '../InspectorPane';
import { ModalShell } from './ModalShell';

type Props = Pick<InspectorPaneProps, 'catalogById' | 'onDisableMods' | 'onRefresh' | 'onToast'> & {
  mod: ModRecord;
  mode: ModRemovalMode;
  workshopWebUrl?: string;
  dependents: string[];
  isActive: boolean;
  onClose: () => void;
};

export function ModRemovalConfirmModal({
  mod, mode, workshopWebUrl, dependents, catalogById, isActive,
  onDisableMods, onRefresh, onToast, onClose,
}: Props) {
  const [deleting, setDeleting] = useState(false);
  const unsubscribe = mode === 'unsubscribe';
  const submit = async (action: RemovalAction) => {
    setDeleting(true);
    try {
      const result = await removeMod(mod, action);
      if (result.disable && isActive) onDisableMods([mod.packageIdLower]);
      onClose();
      onToast('success', result.detail + ': ' + mod.name);
      await onRefresh();
    } catch (error) {
      onToast('error', (error as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <ModalShell
      maxWidth="max-w-md"
      title={mod.source === 'local' ? 'Delete Local Mod Copy?' : unsubscribe ? 'Unsubscribe Workshop Mod?' : 'Delete Workshop Mod Folder?'}
      onClose={() => { if (!deleting) onClose(); }}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {mod.source === 'workshop' && workshopWebUrl && (
            <a
              href={workshopWebUrl}
              target="_blank"
              rel="noreferrer"
              className="mr-auto inline-flex items-center gap-1 text-xs underline"
              style={{ color: 'var(--info)' }}
            >
              <ExternalLink className="w-3 h-3" />
              Browser Page
            </a>
          )}
          <button
            disabled={deleting}
            onClick={onClose}
            className="px-3 py-1.5 rounded text-xs border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Cancel
          </button>
          {mod.source === 'workshop' && (
            <button
              disabled={deleting}
              onClick={() => void submit('both')}
              className="px-3 py-1.5 rounded text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
            >
              Unsubscribe &amp; Delete Folder
            </button>
          )}
          <button
            disabled={deleting}
            onClick={() => void submit(mode)}
            className="px-3 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-50"
            style={unsubscribe
              ? { backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }
              : { backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
          >
            {deleting ? 'Working...' : unsubscribe ? 'Unsubscribe in Steam' : 'Delete Folder'}
          </button>
        </div>
      }
    >
      <div className="text-xs space-y-1.5" style={{ color: 'var(--text-secondary)' }}>
        <div>
          <strong style={{ color: 'var(--text-primary)' }}>{mod.name}</strong> ·{' '}
          {formatBytes(mod.sizeBytes)}
        </div>
        <div className="font-mono text-[11px] break-all" style={{ color: 'var(--text-muted)' }}>
          {mod.path}
        </div>
        {mod.source === 'workshop' && (
          <p>
            {unsubscribe ? (
              <>
                <strong>Unsubscribe in Steam</strong> sends an unsubscribe request directly to
                your running Steam client (just like RimSort/RimPy), or you can delete the
                local folder immediately too.
              </>
            ) : (
              <>
                <strong>Delete Folder</strong> removes the local Workshop folder from disk
                without unsubscribing (Steam may re-download it unless you also unsubscribe).
              </>
            )}
          </p>
        )}
      </div>

      <DependentWarning dependents={dependents} catalogById={catalogById} />
    </ModalShell>
  );
}
