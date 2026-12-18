import { useCallback, useReducer } from 'react';
import { reorderMods } from '../utils/modDrop';

interface History {
  past: string[][];
  activeIds: string[];
  future: string[][];
}

type Action =
  | { type: 'reset' | 'commit' | 'disable'; ids: string[] }
  | { type: 'reorder'; ids: string[]; targetId: string; anchorId?: string; after?: boolean }
  | { type: 'undo' | 'redo' };

export const emptyHistory: History = { past: [], activeIds: [], future: [] };

export function reduceLoadOrder(state: History, action: Action): History {
  const { past, activeIds, future } = state;
  switch (action.type) {
    case 'reset':
      return { ...emptyHistory, activeIds: action.ids };
    case 'undo':
      if (!past.length) return state;
      return { past: past.slice(0, -1), activeIds: past[past.length - 1], future: [...future, activeIds] };
    case 'redo':
      if (!future.length) return state;
      return { past: [...past, activeIds], activeIds: future[future.length - 1], future: future.slice(0, -1) };
    case 'reorder': {
      const next = reorderMods(activeIds, action.ids, action.targetId, {
        anchorId: action.anchorId,
        after: action.after,
      });
      if (next === activeIds) return state;
      return { past: [...past.slice(-39), activeIds], activeIds: next, future: [] };
    }
    default: {
      const ids = action.ids.map((id) => id.toLowerCase());
      const remove = new Set(ids);
      const next = action.type === 'disable' ? activeIds.filter((id) => !remove.has(id)) : ids;
      if (next.length === activeIds.length && next.every((id, i) => id === activeIds[i])) return state;
      return { past: [...past.slice(-39), activeIds], activeIds: next, future: [] };
    }
  }
}

export function useLoadOrder() {
  const [history, dispatch] = useReducer(reduceLoadOrder, emptyHistory);
  return {
    activeIds: history.activeIds,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    reset: useCallback((ids: string[]) => dispatch({ type: 'reset', ids }), []),
    commitActiveIds: useCallback((ids: string[]) => dispatch({ type: 'commit', ids }), []),
    disableMods: useCallback((ids: string[]) => dispatch({ type: 'disable', ids }), []),
    reorderActive: useCallback(
      (ids: string[], targetId: string, anchorId?: string, after?: boolean) =>
        dispatch({ type: 'reorder', ids, targetId, anchorId, after }),
      []
    ),
    undo: useCallback(() => dispatch({ type: 'undo' }), []),
    redo: useCallback(() => dispatch({ type: 'redo' }), []),
  };
}
