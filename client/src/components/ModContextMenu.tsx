import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CloudOff,
  Copy,
  ExternalLink,
  Eye,
  FileCode2,
  FolderOpen,
  FolderTree,
  Lock,
  Pin,
  Plus,
  Power,
  PowerOff,
  Search,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { ModGroup, ModProtection, ModRecord, ModRemovalMode, ModUserMeta } from '#shared';
import {
  addTagToMeta,
  buildModContextMenuItems,
  clampMenuPosition,
  dispatchModContextMenuAction,
  getNextMenuIndex,
  toggleTagInMeta,
  type ModContextMenuActionId,
  type ModContextMenuItem,
} from '../utils/modContextMenu';
import { findModGroup } from '../utils/modGroups';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const DEFAULT_MENU_SIZE = { width: 236, height: 320 };

export interface ModContextMenuProps {
  idLower: string;
  mod?: ModRecord;
  isActive: boolean;
  anchor: { x: number; y: number };
  triggerEl?: HTMLElement | null;
  meta?: ModUserMeta;
  allTags?: string[];
  onActivate?: (idLower: string) => void;
  onDeactivate?: (idLower: string) => void;
  onInspect?: (idLower: string) => void;
  onUpdateModMeta?: (idLower: string, meta: ModUserMeta) => void;
  onOpenFolder?: (mod: ModRecord) => void;
  onOpenAbout?: (mod: ModRecord) => void;
  onCopyPackageId?: (packageId: string) => void;
  onFreeze?: (mod: ModRecord) => void;
  onRequestRemoval?: (mode: ModRemovalMode, mod: ModRecord) => void;
  onToggleFavorite?: (idLower: string) => void;
  onToggleProtection?: (idLower: string, key: keyof ModProtection) => void;
  groups?: ModGroup[];
  onAssignToGroup?: (groupId: string, modId: string) => void;
  onRemoveFromGroup?: (modId: string) => void;
  onClose: () => void;
}

const ACTION_ICONS: Record<ModContextMenuActionId, React.ReactNode> = {
  activate: <Power className="w-3.5 h-3.5 shrink-0" />,
  deactivate: <PowerOff className="w-3.5 h-3.5 shrink-0" />,
  inspect: <Eye className="w-3.5 h-3.5 shrink-0" />,
  favorite: <Star className="w-3.5 h-3.5 shrink-0" />,
  tag: <Tag className="w-3.5 h-3.5 shrink-0" />,
  'open-folder': <FolderOpen className="w-3.5 h-3.5 shrink-0" />,
  'open-about': <FileCode2 className="w-3.5 h-3.5 shrink-0" />,
  'copy-id': <Copy className="w-3.5 h-3.5 shrink-0" />,
  freeze: <Lock className="w-3.5 h-3.5 shrink-0" />,
  'steam-web': <ExternalLink className="w-3.5 h-3.5 shrink-0" />,
  'steam-client': <ExternalLink className="w-3.5 h-3.5 shrink-0" />,
  'steam-search': <Search className="w-3.5 h-3.5 shrink-0" />,
  unsubscribe: <CloudOff className="w-3.5 h-3.5 shrink-0" />,
  delete: <Trash2 className="w-3.5 h-3.5 shrink-0" />,
};

export const ModContextMenu: React.FC<ModContextMenuProps> = ({
  idLower,
  mod,
  isActive,
  anchor,
  triggerEl,
  meta,
  allTags,
  onActivate,
  onDeactivate,
  onInspect,
  onUpdateModMeta,
  onOpenFolder,
  onOpenAbout,
  onCopyPackageId,
  onFreeze,
  onRequestRemoval,
  onToggleFavorite,
  onToggleProtection,
  groups,
  onAssignToGroup,
  onRemoveFromGroup,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const tagInputRef = useRef<HTMLInputElement | null>(null);

  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [showTagEditor, setShowTagEditor] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [position, setPosition] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return anchor;
    return clampMenuPosition(anchor, DEFAULT_MENU_SIZE, {
      width: window.innerWidth,
      height: window.innerHeight,
    });
  });

  const entries = useMemo(
    () => buildModContextMenuItems({ idLower, mod, isActive, meta }),
    [idLower, mod, isActive, meta]
  );

  const closeAndRestoreFocus = useCallback(() => {
    onClose();
    if (triggerEl && triggerEl.isConnected) {
      requestAnimationFrame(() => {
        if (triggerEl.isConnected) {
          triggerEl.focus({ preventScroll: true });
        }
      });
    }
  }, [onClose, triggerEl]);

  useIsomorphicLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    const rect = menuRef.current?.getBoundingClientRect();
    const menuSize = rect && rect.width > 0 && rect.height > 0
      ? { width: rect.width, height: rect.height }
      : DEFAULT_MENU_SIZE;
    setPosition(
      clampMenuPosition(anchor, menuSize, {
        width: window.innerWidth,
        height: window.innerHeight,
      })
    );
  }, [anchor, entries.length, showTagEditor]);

  useEffect(() => {
    if (showTagEditor) {
      tagInputRef.current?.focus({ preventScroll: true });
    } else {
      menuRef.current?.focus({ preventScroll: true });
    }
  }, [showTagEditor]);

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeAndRestoreFocus();
      }
    };

    const handleResize = () => {
      onClose();
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [onClose, closeAndRestoreFocus]);

  const activateItem = useCallback(
    (item: ModContextMenuItem, index: number) => {
      if (item.href) {
        const anchorEl = itemRefs.current[index] as HTMLAnchorElement | null;
        if (anchorEl) {
          anchorEl.click();
          return;
        }
      }

      const result = dispatchModContextMenuAction(
        item,
        { idLower, mod },
        {
          onActivate,
          onDeactivate,
          onInspect,
          onToggleFavorite,
          onOpenTagEditor: () => setShowTagEditor(true),
          onOpenFolder,
          onOpenAbout,
          onCopyPackageId,
          onFreeze,
          onRequestRemoval,
          onClose:
            item.id === 'unsubscribe' || item.id === 'delete'
              ? onClose
              : closeAndRestoreFocus,
        }
      );

      if (result.openTagEditor) {
        setShowTagEditor(true);
      }
    },
    [
      idLower,
      mod,
      onActivate,
      onDeactivate,
      onInspect,
      onOpenFolder,
      onOpenAbout,
      onCopyPackageId,
      onFreeze,
      onRequestRemoval,
      onToggleFavorite,
      onClose,
      closeAndRestoreFocus,
    ]
  );

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (showTagEditor) return;

    if (
      e.key === 'ArrowDown' ||
      e.key === 'ArrowUp' ||
      e.key === 'Home' ||
      e.key === 'End'
    ) {
      e.preventDefault();
      const next = getNextMenuIndex(entries, focusedIndex, e.key);
      if (next !== -1) {
        setFocusedIndex(next);
        itemRefs.current[next]?.focus({ preventScroll: true });
      }
      return;
    }

    if (e.key === 'Enter' || e.key === ' ') {
      if (focusedIndex >= 0) {
        const entry = entries[focusedIndex];
        if (entry?.type === 'item' && !entry.disabled) {
          e.preventDefault();
          activateItem(entry, focusedIndex);
        }
      }
      return;
    }

    if (e.key === 'Tab') {
      onClose();
    }
  };

  const currentTags = meta?.tags || [];
  const suggestedTags = useMemo(() => {
    const activeSet = new Set(currentTags);
    const unique = new Set<string>(allTags || []);
    return [...unique].filter((t) => !activeSet.has(t)).sort((a, b) => a.localeCompare(b));
  }, [allTags, currentTags]);

  const handleAddTag = () => {
    const nextMeta = addTagToMeta(meta, tagInput);
    if (!nextMeta) return;
    onUpdateModMeta?.(idLower, nextMeta);
    setTagInput('');
  };

  const handleToggleTag = (tag: string) => {
    const nextMeta = toggleTagInMeta(meta, tag);
    onUpdateModMeta?.(idLower, nextMeta);
  };

  const itemToneStyle = (item: ModContextMenuItem, focused: boolean): React.CSSProperties => {
    if (item.tone === 'danger') {
      return {
        color: 'var(--danger)',
        backgroundColor: focused ? 'var(--danger-bg)' : 'transparent',
      };
    }
    if (item.tone === 'warning') {
      return {
        color: 'var(--warning)',
        backgroundColor: focused ? 'var(--warning-bg)' : 'transparent',
      };
    }
    return {
      color: 'var(--text-primary)',
      backgroundColor: focused ? 'var(--bg-hover)' : 'transparent',
    };
  };

  return (
    <div
      ref={menuRef}
      role={showTagEditor ? 'dialog' : 'menu'}
      aria-label={mod ? `Actions for ${mod.name}` : `Actions for ${idLower}`}
      tabIndex={-1}
      onKeyDown={handleMenuKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 min-w-[232px] max-w-[288px] rounded-lg border py-1 shadow-2xl outline-none text-xs"
      style={{
        left: position.x,
        top: position.y,
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
        color: 'var(--text-primary)',
      }}
    >
      <div
        className="px-2.5 py-1.5 border-b flex items-center justify-between gap-2"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        {showTagEditor ? (
          <button
            type="button"
            onClick={() => setShowTagEditor(false)}
            className="inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer hover:underline"
            style={{ color: 'var(--text-secondary)' }}
          >
            <ArrowLeft className="w-3 h-3" />
            Back
          </button>
        ) : (
          <span className="text-[11px] font-semibold truncate" style={{ color: 'var(--text-secondary)' }}>
            {mod ? mod.name : idLower}
          </span>
        )}
        {showTagEditor && (
          <span className="text-[11px] font-semibold truncate" style={{ color: 'var(--text-muted)' }}>
            Quick Tag
          </span>
        )}
      </div>

      {showTagEditor ? (
        <div className="p-2.5 space-y-2">
          <div className="flex items-center gap-1">
            <input
              ref={tagInputRef}
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  handleAddTag();
                } else if (e.key !== 'Escape') {
                  e.stopPropagation();
                }
              }}
              placeholder="Add tag..."
              className="flex-1 min-w-0 px-2 py-1 rounded text-xs border outline-none"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <button
              type="button"
              onClick={handleAddTag}
              className="px-2 py-1 rounded text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              aria-label="Add tag"
            >
              <Plus className="w-3 h-3" />
              Add
            </button>
          </div>

          {currentTags.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Applied
              </div>
              <div className="flex flex-wrap gap-1">
                {currentTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleToggleTag(tag)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] border cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-selected)',
                      borderColor: 'var(--accent)',
                      color: 'var(--text-primary)',
                    }}
                    title={`Remove tag #${tag}`}
                  >
                    <Check className="w-2.5 h-2.5" style={{ color: 'var(--accent)' }} />
                    #{tag}
                    <X className="w-2.5 h-2.5 opacity-75" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {suggestedTags.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Suggestions
              </div>
              <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                {suggestedTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleToggleTag(tag)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] border cursor-pointer hover:brightness-110"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                    title={`Add tag #${tag}`}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            </div>
          )}

          {currentTags.length === 0 && suggestedTags.length === 0 && (
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              No tags yet. Type a name and press Enter.
            </div>
          )}

          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={closeAndRestoreFocus}
              className="px-2.5 py-1 rounded text-[11px] font-medium border cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="py-0.5">
          {entries.map((entry, idx) => {
            if (entry.type === 'divider') {
              return (
                <div
                  key={entry.id}
                  role="separator"
                  className="my-1 border-t"
                  style={{ borderColor: 'var(--border-subtle)' }}
                />
              );
            }

            const isFocused = focusedIndex === idx;
            const icon =
              entry.id === 'favorite' && meta?.favorite ? (
                <Star className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} fill="currentColor" />
              ) : (
                ACTION_ICONS[entry.id]
              );

            if (entry.href) {
              return (
                <a
                  key={entry.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  role="menuitem"
                  tabIndex={-1}
                  href={entry.href}
                  target={entry.external ? '_blank' : undefined}
                  rel={entry.external ? 'noreferrer' : undefined}
                  onMouseEnter={() => setFocusedIndex(idx)}
                  onFocus={() => setFocusedIndex(idx)}
                  onClick={() => closeAndRestoreFocus()}
                  className="w-full px-2.5 py-1.5 flex items-center gap-2 text-left outline-none cursor-pointer transition-colors"
                  style={itemToneStyle(entry, isFocused)}
                >
                  {icon}
                  <span className="truncate flex-1">{entry.label}</span>
                </a>
              );
            }

            return (
              <button
                key={entry.id}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitem"
                tabIndex={-1}
                disabled={entry.disabled}
                onMouseEnter={() => setFocusedIndex(idx)}
                onFocus={() => setFocusedIndex(idx)}
                onClick={() => activateItem(entry, idx)}
                className="w-full px-2.5 py-1.5 flex items-center gap-2 text-left outline-none cursor-pointer disabled:opacity-40 disabled:cursor-default transition-colors"
                style={itemToneStyle(entry, isFocused)}
              >
                {icon}
                <span className="truncate flex-1">{entry.label}</span>
              </button>
            );
          })}

          {mod && onToggleProtection && (
            <div
              className="mt-1 pt-1.5 px-2.5 pb-1 border-t space-y-1"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div
                className="text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                Protection
              </div>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ['lockMove', 'Pin', <Pin key="pin" className="w-2.5 h-2.5" />],
                    ['lockDeactivate', 'Keep Active', <Lock key="act" className="w-2.5 h-2.5" />],
                    ['lockDelete', 'Protect Delete', <Lock key="del" className="w-2.5 h-2.5" />],
                  ] as Array<[keyof ModProtection, string, React.ReactNode]>
                ).map(([key, label, icon]) => {
                  const active = Boolean(meta?.protection?.[key]);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onToggleProtection(idLower, key)}
                      aria-pressed={active}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--bg-selected)' : 'var(--bg-elevated)',
                        borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                        color: active ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {icon}
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {mod && groups && groups.length > 0 && onAssignToGroup && (() => {
            const currentGroup = findModGroup(groups, idLower);
            return (
              <div
                className="mt-1 pt-1.5 px-2.5 pb-1 border-t space-y-1"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div
                  className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <FolderTree className="w-3 h-3" />
                  Group
                </div>
                <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                  {groups.map((group) => {
                    const isCurrent = currentGroup?.id === group.id;
                    return (
                      <button
                        key={group.id}
                        type="button"
                        onClick={() => {
                          if (isCurrent && onRemoveFromGroup) {
                            onRemoveFromGroup(idLower);
                          } else {
                            onAssignToGroup(group.id, idLower);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border cursor-pointer"
                        style={{
                          backgroundColor: isCurrent ? 'var(--bg-selected)' : 'var(--bg-elevated)',
                          borderColor: isCurrent ? 'var(--accent)' : 'var(--border-subtle)',
                          color: isCurrent ? 'var(--accent)' : 'var(--text-secondary)',
                        }}
                      >
                        {group.color && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: group.color }}
                          />
                        )}
                        <span className="truncate max-w-[110px]">{group.name}</span>
                      </button>
                    );
                  })}
                  {currentGroup && onRemoveFromGroup && (
                    <button
                      type="button"
                      onClick={() => onRemoveFromGroup(idLower)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      Ungroup
                    </button>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
};
