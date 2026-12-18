import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { ModUserMeta } from '../types';

type Metadata = Record<string, ModUserMeta>;

// The API replaces the whole file. Only send the latest snapshot after an in-flight write.
export function createMetadataWriter(save: (data: Metadata) => Promise<unknown>, onError: (message: string) => void) {
  let pending: Metadata | undefined;
  let writing = false;
  async function flush() {
    if (writing) return;
    writing = true;
    try {
      while (pending) {
        const snapshot = pending;
        pending = undefined;
        try {
          await save(snapshot);
        } catch (error) {
          onError((error as Error).message);
        }
      }
    } finally {
      writing = false;
    }
  }
  return (data: Metadata) => {
    pending = data;
    void flush();
  };
}

function isModMetaEmpty(patch: ModUserMeta): boolean {
  return (
    !patch.tags.length &&
    !patch.notes &&
    !patch.color &&
    !patch.favorite &&
    !patch.protection?.lockMove &&
    !patch.protection?.lockDeactivate &&
    !patch.protection?.lockDelete
  );
}

export function useModMeta(showToast: (kind: 'error', text: string) => void) {
  const [modMeta, setModMeta] = useState<Metadata>({});
  const current = useRef<Metadata>({});
  const [write] = useState(() => createMetadataWriter(api.saveModMeta, (message) => {
    showToast('error', 'Could not save notes and tags: ' + message);
  }));
  const timer = useRef<number | undefined>(undefined);

  const resetMeta = useCallback((data: Metadata) => {
    current.current = data;
    setModMeta(data);
  }, []);

  const flush = useCallback(() => {
    if (timer.current === undefined) return;
    window.clearTimeout(timer.current);
    timer.current = undefined;
    write(current.current);
  }, [write]);

  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  const scheduleFlush = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 250);
  }, [flush]);

  const updateModMeta = useCallback((id: string, patch: ModUserMeta) => {
    const next = { ...current.current, [id]: patch };
    if (isModMetaEmpty(patch)) delete next[id];
    resetMeta(next);
    scheduleFlush();
  }, [resetMeta, scheduleFlush]);

  const batchUpdateModMeta = useCallback((patches: Record<string, ModUserMeta>) => {
    const next = { ...current.current };
    for (const [id, patch] of Object.entries(patches)) {
      if (isModMetaEmpty(patch)) {
        delete next[id];
      } else {
        next[id] = patch;
      }
    }
    resetMeta(next);
    scheduleFlush();
  }, [resetMeta, scheduleFlush]);

  return { modMeta, resetMeta, updateModMeta, batchUpdateModMeta };
}
