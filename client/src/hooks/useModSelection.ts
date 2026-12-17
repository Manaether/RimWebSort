import { useCallback, useEffect, useRef, useState } from 'react';

export function visibleSelection(selected: Set<string>, visible: string[]): Set<string> {
  if (!selected.size) return selected;
  const allowed = new Set(visible);
  const next = new Set([...selected].filter((id) => allowed.has(id)));
  return selected.size === next.size ? selected : next;
}

function usePanelSelection(visible: string[]) {
  const [selection, setSelection] = useState(new Set<string>());
  const selected = visibleSelection(selection, visible);
  useEffect(() => {
    if (selection !== selected) setSelection(selected);
  }, [selection, selected]);
  return [selected, setSelection] as const;
}

export function useModSelection(filteredActiveIds: string[], inactiveIds: string[], setInspectedId: (id: string) => void) {
  const [selectedInactive, setSelectedInactive] = usePanelSelection(inactiveIds);
  const [selectedActive, setSelectedActive] = usePanelSelection(filteredActiveIds);
  const lastAnchorRef = useRef<{ list: 'active' | 'inactive'; id: string } | null>(null);

  const handleRowSelect = useCallback(
    (
      listType: 'active' | 'inactive',
      idLower: string,
      visibleIds: string[],
      evt: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }
    ) => {
      setInspectedId(idLower);
      const setSelection = listType === 'active' ? setSelectedActive : setSelectedInactive;

      if (evt.shiftKey && lastAnchorRef.current?.list === listType) {
        const aIdx = visibleIds.indexOf(lastAnchorRef.current.id);
        const bIdx = visibleIds.indexOf(idLower);
        if (aIdx !== -1 && bIdx !== -1) {
          const [start, end] = aIdx < bIdx ? [aIdx, bIdx] : [bIdx, aIdx];
          setSelection(new Set(visibleIds.slice(start, end + 1)));
          return;
        }
      }

      if (evt.ctrlKey || evt.metaKey) {
        setSelection((prev) => {
          const next = new Set(prev);
          if (next.has(idLower)) next.delete(idLower);
          else next.add(idLower);
          return next;
        });
        lastAnchorRef.current = { list: listType, id: idLower };
        return;
      }

      setSelection(new Set([idLower]));
      lastAnchorRef.current = { list: listType, id: idLower };
    },
    [setInspectedId, setSelectedActive, setSelectedInactive]
  );

  return { selectedActive, selectedInactive, handleRowSelect };
}
