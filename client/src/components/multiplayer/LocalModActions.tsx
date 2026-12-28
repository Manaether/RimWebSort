import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { GithubModScope, InstallReview, LocalRemovalPreview, LocalRemovalTarget, ModRecord, MpCompatInstallTarget } from '#shared';
import { api } from '../../api';
import { ModalShell } from '../modals/ModalShell';
import { InstallReviewDialog } from './InstallReviewDialog';

type Review = { removal: LocalRemovalPreview } | { rows: InstallReview[]; force: boolean };
type Approval = Review & { finish: (ok: boolean) => void };
type Result = {
  label: string;
  backupRoot?: string;
  results: { folderName: string; ok: boolean; backupName?: string; error?: string }[];
};

interface Options {
  visible: boolean;
  scope: GithubModScope;
  mods: ModRecord[];
  activeSet: Set<string>;
  onEnableMods: (ids: string[]) => void;
  onDisableMods: (ids: string[]) => void;
  onRefresh: () => Promise<void>;
  onReload: () => Promise<void>;
  clearSelection: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

function removedPackages(mods: ModRecord[], removed: LocalRemovalTarget[]) {
  const folders = new Set(removed.map(row => row.folderName));
  const remaining = new Set(mods.filter(m => m.source !== 'local' || !folders.has(m.folderName)).map(m => m.packageIdLower));
  return [...new Set(removed.map(row => row.packageIdLower))].filter(id => !remaining.has(id));
}

export function useLocalModActions(options: Options) {
  const { visible, scope, mods, activeSet, onEnableMods, onDisableMods, onRefresh, onReload, clearSelection, onToast } = options;
  const [approval, setApproval] = useState<Approval>();
  const [result, setResult] = useState<Result>();
  const [pending, setPending] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    if (visible) return () => controller.current?.abort();
  }, [visible]);

  async function run(operation: (confirm: (review: Review) => Promise<boolean>) => Promise<Result | undefined>) {
    if (controller.current) return;
    const task = new AbortController();
    controller.current = task;
    setPending(true);
    setResult(undefined);
    try {
      const completed = await operation(async review => {
        if (task.signal.aborted) return false;
        const ok = await new Promise<boolean>(finish => {
          task.signal.addEventListener('abort', () => finish(false), { once: true });
          setApproval({ ...review, finish });
        });
        setApproval(undefined);
        return ok && !task.signal.aborted;
      });
      if (!completed) return;
      setResult(completed);
      if (completed.results.some(row => row.ok)) {
        clearSelection();
        await onRefresh();
        await onReload();
      }
    } catch (error) {
      if (!task.signal.aborted) onToast('error', (error as Error).message);
    } finally {
      controller.current = null;
      setPending(false);
    }
  }

  const installItems = (items: MpCompatInstallTarget[], enableAfter: boolean, force = false) => run(async confirm => {
    if (items.length > 50) throw Error('Select up to 50 mods at a time.');
    const { reviews, reviewId } = await api.previewMpCompatFixes({ items, scope, forceRefresh: force });
    if (!await confirm({ rows: reviews, force })) return;
    const { results } = await api.installMpCompatFixes({ items, scope, reviewId });
    const ids = results.flatMap(row => row.ok && row.packageIdLower ? [row.packageIdLower] : []);
    if (enableAfter && ids.length) onEnableMods(ids);
    return { label: force ? 'Resynced' : 'Installed or updated', results };
  });

  const removeItems = (items: LocalRemovalTarget[]) => run(async confirm => {
    const removal = await api.previewLocalRemoval(items.map(({ folderName, packageIdLower }) => ({ folderName, packageIdLower })));
    if (!await confirm({ removal })) return;
    const response = await api.removeLocalMods(removal.reviewId);
    const ids = removedPackages(mods, response.results.filter(r => r.ok)).filter(id => activeSet.has(id));
    if (ids.length) onDisableMods(ids);
    return { label: 'Moved to backup', ...response };
  });

  const removal = approval && 'removal' in approval ? approval.removal : undefined;
  const disable = removal ? removedPackages(mods, removal.rows).filter(id => activeSet.has(id)) : [];
  const feedback = <>
    {approval && 'rows' in approval && <InstallReviewDialog {...approval}
      title={approval.force ? 'Review force resync' : scope === 'local' ? 'Review GitHub mods' : 'Review compatibility fixes'} />}
    {approval && removal && <ModalShell title="Delete local files?" onClose={() => approval.finish(false)}
      subtitle="Review the folders before removing them from RimWorld."
      maxWidth="max-w-2xl" footer={<>
        <button type="button" className="tool-button outlined" onClick={() => approval.finish(false)}>Cancel</button>
        <button type="button" className="tool-button" style={{ background: 'var(--danger)', color: 'var(--bg-canvas)' }}
          onClick={() => approval.finish(true)}>Move to backup ({removal.rows.length})</button>
      </>}>
      <div className="text-xs space-y-3">
        <p>Close RimWorld and the dedicated server first. Entire folders, including local edits, will move to the backup below. Workshop files and subscriptions stay untouched.</p>
        <code className="block break-all select-text text-[var(--text-secondary)]">{removal.backupRoot}</code>
        <ul className="space-y-1">
          {removal.rows.map(row => <li key={row.folderName} className="break-all py-1 border-b border-[var(--border-subtle)]">
            <strong>{row.folderName}</strong> · {row.packageIdLower}
            {activeSet.has(row.packageIdLower) && <span className="text-[var(--warning)]"> · Active</span>}
          </li>)}
        </ul>
        {!!disable.length && <p className="text-[var(--warning)]">
          {disable.length} active package(s) will lose their last copy. Unlocked entries will be disabled in the draft. Save the draft before launching.
        </p>}
        <p>To restore a mod, move its folder back into Local Mods and rescan.</p>
      </div>
    </ModalShell>}
    {result && <ActionResult result={result} onDismiss={() => setResult(undefined)} />}
  </>;
  return { pending, feedback, installItems, removeItems };
}

function ActionResult({ result, onDismiss }: { result: Result; onDismiss: () => void }) {
  const failures = result.results.filter(row => !row.ok);
  const backups = result.results.filter(row => row.backupName);
  return <div className="rounded-lg border border-[var(--border-strong)] p-3 text-xs space-y-1">
    <div className="flex items-center justify-between gap-2">
      <strong role="status">{result.label} · {result.results.length - failures.length} of {result.results.length}</strong>
      <button aria-label="Dismiss results" className="cursor-pointer" onClick={onDismiss}><X size={15}/></button>
    </div>
    {result.results.some(row => row.error) && <div role="alert" className="max-h-28 overflow-auto">
      {result.results.filter(row => row.error).map(row => <p key={row.folderName}
        className={row.ok ? 'text-[var(--warning)]' : 'text-[var(--danger)]'}>{row.folderName} · {row.error}</p>)}
    </div>}
    {!!backups.length && <details>
      <summary className="cursor-pointer">Backup locations ({backups.length})</summary>
      <p className="my-1">To restore, move the original folders back into Local Mods and rescan.</p>
      <code className="block break-all select-text">{result.backupRoot || 'RimWebSort data / mpcompat-backups'}</code>
      {backups.map(row => <div key={row.folderName} className="break-all select-text">{row.backupName}</div>)}
    </details>}
  </div>;
}
