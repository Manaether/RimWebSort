import { useState } from 'react';
import { useWorkshopQueue } from '../../hooks/DownloadQueueProvider';
import { WorkshopNavigation, type WorkshopTab } from '../WorkshopNavigation';
import { DownloadManagerModal } from './DownloadManagerModal';
import { ModalShell } from './ModalShell';
import { SubscriptionSyncModal } from './SubscriptionSyncModal';
import { WorkshopBrowserModal } from './WorkshopBrowserModal';

interface WorkshopModalProps {
  active: WorkshopTab;
  onSelect: (tab: WorkshopTab) => void;
  installedWorkshopIds: Set<string>;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
  onClose: () => void;
}

export function WorkshopModal({ active, onSelect, installedWorkshopIds, onToast, onClose }: WorkshopModalProps) {
  const queue = useWorkshopQueue();
  // Preserve the search, page and scroll position across tabs. Opening the
  // queue directly must never fetch Workshop search results or subscriptions.
  const [visitedBrowse, setVisitedBrowse] = useState(active === 'workshop');
  const select = (tab: WorkshopTab) => {
    if (tab === 'workshop') setVisitedBrowse(true);
    onSelect(tab);
  };
  const panelClass = 'min-h-0 flex-1 overflow-y-auto';
  return (
    <ModalShell title="Steam Workshop" maxWidth="max-w-5xl" fluid resizable onClose={onClose}>
      <WorkshopNavigation active={active} onSelect={select} />
      {visitedBrowse && (
        <section className={panelClass} hidden={active !== 'workshop'} aria-label="Browse Workshop">
          <WorkshopBrowserModal installedWorkshopIds={installedWorkshopIds} onToast={onToast}
            queue={queue} onOpenDownloads={() => select('downloads')} />
        </section>
      )}
      {active === 'sync' && (
        <section className={panelClass} aria-label="Subscription sync">
          <SubscriptionSyncModal queue={queue} onToast={onToast} />
        </section>
      )}
      <section className={panelClass} hidden={active !== 'downloads'} aria-label="Download manager">
        <DownloadManagerModal queue={queue} />
      </section>
    </ModalShell>
  );
}
