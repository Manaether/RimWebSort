import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { ModGroup, ModGroupsByProfile } from '../types';
import {
  assignModsToGroup as assignModsToGroupList,
  createGroup as createGroupInList,
  DEFAULT_PROFILE_ID,
  deleteGroup as deleteGroupInList,
  getProfileGroups,
  removeModsFromGroups as removeModsFromGroupList,
  renameGroup as renameGroupInList,
  setAllGroupsCollapsed as setAllGroupsCollapsedInList,
  setGroupColor as setGroupColorInList,
  setProfileGroups,
  toggleGroupCollapsed as toggleGroupCollapsedInList,
} from '../utils/modGroups';

// The API replaces the whole file. Only send the latest snapshot after an in-flight write.
export function createGroupsWriter(
  save: (data: ModGroupsByProfile) => Promise<unknown>,
  onError: (message: string) => void
) {
  let pending: ModGroupsByProfile | undefined;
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
  return (data: ModGroupsByProfile) => {
    pending = data;
    void flush();
  };
}

export function useModGroups(showToast: (kind: 'error', text: string) => void) {
  const [modGroups, setModGroups] = useState<ModGroupsByProfile>({});
  const [activeProfileId, setActiveProfileId] = useState<string>(DEFAULT_PROFILE_ID);
  const currentRef = useRef<ModGroupsByProfile>({});
  const activeProfileRef = useRef<string>(DEFAULT_PROFILE_ID);
  activeProfileRef.current = activeProfileId;

  const [write] = useState(() =>
    createGroupsWriter(api.saveModGroups, (message) => {
      showToast('error', 'Could not save mod groups: ' + message);
    })
  );
  const timer = useRef<number | undefined>(undefined);

  const resetGroups = useCallback((data: ModGroupsByProfile) => {
    currentRef.current = data;
    setModGroups(data);
  }, []);

  const flush = useCallback(() => {
    if (timer.current === undefined) return;
    window.clearTimeout(timer.current);
    timer.current = undefined;
    write(currentRef.current);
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

  const commitActiveProfile = useCallback(
    (updater: (prev: ModGroup[]) => ModGroup[]) => {
      const profileId = activeProfileRef.current;
      const prev = getProfileGroups(currentRef.current, profileId);
      const nextGroups = updater(prev);
      if (nextGroups === prev) return;
      const nextAll = setProfileGroups(currentRef.current, profileId, nextGroups);
      resetGroups(nextAll);
      scheduleFlush();
    },
    [resetGroups, scheduleFlush]
  );

  const activeGroups = useMemo(
    () => getProfileGroups(modGroups, activeProfileId),
    [modGroups, activeProfileId]
  );

  const createGroup = useCallback(
    (name: string, modIds?: string[], color?: string) => {
      commitActiveProfile((prev) => createGroupInList(prev, name, modIds, color));
    },
    [commitActiveProfile]
  );

  const renameGroup = useCallback(
    (groupId: string, name: string) => {
      commitActiveProfile((prev) => renameGroupInList(prev, groupId, name));
    },
    [commitActiveProfile]
  );

  const deleteGroup = useCallback(
    (groupId: string) => {
      commitActiveProfile((prev) => deleteGroupInList(prev, groupId));
    },
    [commitActiveProfile]
  );

  const setGroupColor = useCallback(
    (groupId: string, color?: string) => {
      commitActiveProfile((prev) => setGroupColorInList(prev, groupId, color));
    },
    [commitActiveProfile]
  );

  const toggleGroupCollapsed = useCallback(
    (groupId: string) => {
      commitActiveProfile((prev) => toggleGroupCollapsedInList(prev, groupId));
    },
    [commitActiveProfile]
  );

  const setAllGroupsCollapsed = useCallback(
    (collapsed: boolean) => {
      commitActiveProfile((prev) => setAllGroupsCollapsedInList(prev, collapsed));
    },
    [commitActiveProfile]
  );

  const assignModsToGroup = useCallback(
    (groupId: string, modIds: string[]) => {
      commitActiveProfile((prev) => assignModsToGroupList(prev, groupId, modIds));
    },
    [commitActiveProfile]
  );

  const removeModsFromGroups = useCallback(
    (modIds: string[]) => {
      commitActiveProfile((prev) => removeModsFromGroupList(prev, modIds));
    },
    [commitActiveProfile]
  );

  return {
    modGroups,
    activeProfileId,
    setActiveProfileId,
    activeGroups,
    resetGroups,
    createGroup,
    renameGroup,
    deleteGroup,
    setGroupColor,
    toggleGroupCollapsed,
    setAllGroupsCollapsed,
    assignModsToGroup,
    removeModsFromGroups,
  };
}
