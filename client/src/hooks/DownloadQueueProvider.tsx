import { createContext, useContext, type ReactNode } from 'react';
import { useDownloadQueue, type DownloadQueue } from './useDownloadQueue';

const QueueContext = createContext<DownloadQueue | null>(null);

// Keep polling alive between dialogs without re-rendering the mod lists on every tick.
export function DownloadQueueProvider({ children }: { children: ReactNode }) {
  const queue = useDownloadQueue();
  return <QueueContext.Provider value={queue}>{children}</QueueContext.Provider>;
}

export function useWorkshopQueue() {
  const queue = useContext(QueueContext);
  if (!queue) throw new Error('Workshop requires DownloadQueueProvider');
  return queue;
}
