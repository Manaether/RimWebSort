import { useState, useSyncExternalStore } from 'react';
import { createDownloadQueue } from '../services/downloadQueue';

export function useDownloadQueue() {
  const [queue] = useState(createDownloadQueue);
  const state = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot);
  return {
    ...state,
    addIds: queue.addIds,
    removeId: queue.removeId,
    startDownloads: queue.startDownloads,
  };
}

export type DownloadQueue = ReturnType<typeof useDownloadQueue>;
