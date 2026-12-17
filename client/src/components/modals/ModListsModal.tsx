import React, { useMemo, useState } from 'react';
import {
  Copy,
  Download,
  FilePlus,
  GitCompare,
  Layers,
  Pencil,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../../api';
import type { ModListEntry, ModRecord } from '../../types';
import { ModalShell } from './ModalShell';

interface ModListsModalProps {
  modLists: ModListEntry[];
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  onUpdateLists: (lists: ModListEntry[]) => void;
  onLoadList: (activeMods: string[], name: string) => void;
  onClose: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export const ModListsModal: React.FC<ModListsModalProps> = ({
  modLists,
  activeIds,
  catalogById,
  onUpdateLists,
  onLoadList,
  onClose,
  onToast,
}) => {
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [compareListId, setCompareListId] = useState<string | null>(null);
  const [importXmlText, setImportXmlText] = useState('');
  const [importXmlName, setImportXmlName] = useState('');
  const [showImportXml, setShowImportXml] = useState(false);
  const [exportOutput, setExportOutput] = useState<string | null>(null);

  const handleSaveCurrent = async () => {
    if (!newName.trim()) return;
    const created = await api.createModList({
      name: newName.trim(),
      description: newDesc.trim(),
      tags: [],
      activeMods: activeIds,
    });
    onUpdateLists([created, ...modLists]);
    setNewName('');
    setNewDesc('');
    onToast('success', `Saved mod list "${created.name}"`);
  };

  const handleOverwrite = async (list: ModListEntry) => {
    const updated = await api.updateModList(list.id, { activeMods: activeIds });
    onUpdateLists(modLists.map((l) => (l.id === list.id ? updated : l)));
    onToast('success', `Overwrote "${list.name}" with current ${activeIds.length} active mods`);
  };

  const handleDuplicate = async (list: ModListEntry) => {
    const created = await api.createModList({
      name: `${list.name} (Copy)`,
      description: list.description,
      tags: list.tags,
      activeMods: list.activeMods,
    });
    onUpdateLists([created, ...modLists]);
  };

  const handleRename = async (id: string) => {
    if (!editName.trim()) return;
    const updated = await api.updateModList(id, { name: editName.trim() });
    onUpdateLists(modLists.map((l) => (l.id === id ? updated : l)));
    setEditingId(null);
  };

  const handleDelete = async (id: string) => {
    await api.deleteModList(id);
    onUpdateLists(modLists.filter((l) => l.id !== id));
    if (compareListId === id) setCompareListId(null);
  };

  const handleImportRimSort = async () => {
    const res = await api.importRimSortLists();
    onUpdateLists(res.lists);
    onToast('success', `Imported ${res.importedCount} RimSort mod list(s) (${res.addedCount} new)`);
  };

  const handleImportXml = async () => {
    if (!importXmlName.trim() || !importXmlText.trim()) return;
    try {
      const created = await api.importXmlList(importXmlName.trim(), importXmlText);
      onUpdateLists([created, ...modLists]);
      setShowImportXml(false);
      setImportXmlName('');
      setImportXmlText('');
      onToast('success', `Imported XML list "${created.name}" (${created.activeMods.length} mods)`);
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const handleExport = async (
    format: 'xml' | 'markdown' | 'text' | 'workshopIds',
    ids: string[],
    name: string
  ) => {
    const res = await api.exportModList(format, ids, name);
    setExportOutput(res.content);
  };

  const comparedList = modLists.find((l) => l.id === compareListId);
  const diff = useMemo(() => {
    if (!comparedList) return null;
    const currSet = new Set(activeIds);
    const targetSet = new Set(comparedList.activeMods);
    return {
      onlyInTarget: comparedList.activeMods.filter((id) => !currSet.has(id)),
      onlyInCurrent: activeIds.filter((id) => !targetSet.has(id)),
    };
  }, [activeIds, comparedList]);

  return (
    <ModalShell
      title="Mod Lists & Profiles"
      subtitle="Save, load, compare, import from RimSort, or export shareable lists."
      maxWidth="max-w-4xl"
      onClose={onClose}
      footer={
        <button
          onClick={onClose}
          className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
          style={{ borderColor: 'var(--border-strong)' }}
        >
          Close
        </button>
      }
    >
      <div className="space-y-4 text-xs">
        <div
          className="rounded-lg border p-3 space-y-2"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="font-semibold flex items-center justify-between gap-2">
            <span>Save Current Active List ({activeIds.length} mods)</span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => void handleImportRimSort()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer hover:brightness-110"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <Download className="w-3 h-3" />
                Import RimSort Lists
              </button>
              <button
                onClick={() => setShowImportXml((s) => !s)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer hover:brightness-110"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <Upload className="w-3 h-3" />
                Import XML
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Profile name (e.g. Colony 1.7 + Multiplayer)..."
              className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded border outline-none"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            />
            <input
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Optional description..."
              className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded border outline-none"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            />
            <button
              onClick={() => void handleSaveCurrent()}
              disabled={!newName.trim()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded font-semibold cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <FilePlus className="w-3.5 h-3.5" />
              Save List
            </button>
          </div>
        </div>

        {showImportXml && (
          <div
            className="rounded-lg border p-3 space-y-2"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)' }}
          >
            <div className="font-semibold">Paste ModsConfig.xml / RimSort XML</div>
            <input
              value={importXmlName}
              onChange={(e) => setImportXmlName(e.target.value)}
              placeholder="Name for imported list"
              className="w-full px-2.5 py-1.5 rounded border outline-none"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            />
            <textarea
              rows={4}
              value={importXmlText}
              onChange={(e) => setImportXmlText(e.target.value)}
              placeholder="<ModsConfigData>...</ModsConfigData>"
              className="w-full px-2.5 py-1.5 rounded border font-mono text-[11px] outline-none"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowImportXml(false)}
                className="px-2.5 py-1 rounded border cursor-pointer"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                Cancel
              </button>
              <button
                onClick={() => void handleImportXml()}
                className="px-2.5 py-1 rounded font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              >
                Import
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <span style={{ color: 'var(--text-muted)' }}>Export current active list as:</span>
          {(
            [
              ['markdown', 'Markdown + Steam Links'],
              ['xml', 'ModsConfig XML'],
              ['workshopIds', 'Workshop IDs'],
              ['text', 'Plain Text'],
            ] as const
          ).map(([fmt, label]) => (
            <button
              key={fmt}
              onClick={() => void handleExport(fmt, activeIds, 'Current Active Mods')}
              className="px-2 py-1 rounded border cursor-pointer hover:brightness-110"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              {label}
            </button>
          ))}
        </div>

        {exportOutput !== null && (
          <div
            className="rounded-lg border p-3 space-y-2"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)' }}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold">Exported Output</span>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    void navigator.clipboard.writeText(exportOutput);
                    onToast('success', 'Copied export to clipboard');
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                >
                  <Copy className="w-3 h-3" />
                  Copy
                </button>
                <button
                  onClick={() => setExportOutput(null)}
                  className="px-2 py-1 rounded border cursor-pointer"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  Hide
                </button>
              </div>
            </div>
            <textarea
              readOnly
              rows={7}
              value={exportOutput}
              className="w-full rounded border p-2 font-mono text-[11px]"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            />
          </div>
        )}

        <div className="space-y-2">
          {modLists.length === 0 ? (
            <div className="p-6 text-center" style={{ color: 'var(--text-muted)' }}>
              No saved mod lists yet. Save your current list above or click &ldquo;Import RimSort Lists&rdquo;.
            </div>
          ) : (
            modLists.map((list) => {
              const missingInList = list.activeMods.filter((id) => !catalogById[id]).length;
              return (
                <div
                  key={list.id}
                  className="rounded-lg border p-3 space-y-2"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {editingId === list.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && void handleRename(list.id)}
                            className="px-2 py-1 rounded border text-xs"
                            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
                          />
                          <button
                            onClick={() => void handleRename(list.id)}
                            className="px-2 py-1 rounded font-semibold cursor-pointer"
                            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm">{list.name}</span>
                          {list.source && list.source !== 'local' && (
                            <span
                              className="text-[10px] px-1.5 py-0.5 rounded uppercase"
                              style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info)' }}
                            >
                              {list.source}
                            </span>
                          )}
                          <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            {list.activeMods.length} mods
                            {missingInList > 0 ? ` · ${missingInList} missing` : ''}
                          </span>
                        </div>
                      )}
                      {list.description && (
                        <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {list.description}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        onClick={() => {
                          onLoadList(list.activeMods, list.name);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                      >
                        <Layers className="w-3 h-3" />
                        Load
                      </button>
                      <button
                        onClick={() => void handleOverwrite(list)}
                        className="px-2 py-1 rounded border cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)' }}
                        title="Overwrite this list with current active mods"
                      >
                        Overwrite
                      </button>
                      <button
                        onClick={() =>
                          setCompareListId(compareListId === list.id ? null : list.id)
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border cursor-pointer"
                        style={{
                          borderColor:
                            compareListId === list.id ? 'var(--accent)' : 'var(--border-subtle)',
                          color: compareListId === list.id ? 'var(--accent)' : 'var(--text-secondary)',
                        }}
                      >
                        <GitCompare className="w-3 h-3" />
                        Diff
                      </button>
                      <button
                        onClick={() => void handleDuplicate(list)}
                        className="p-1.5 rounded border cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)' }}
                        title="Duplicate"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => {
                          setEditingId(list.id);
                          setEditName(list.name);
                        }}
                        className="p-1.5 rounded border cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)' }}
                        title="Rename"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => void handleDelete(list.id)}
                        className="p-1.5 rounded border cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--danger)' }}
                        title="Delete"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {compareListId === list.id && diff && (
                    <div
                      className="rounded border p-2.5 space-y-2"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">
                          Diff vs Current Active ({diff.onlyInTarget.length} to add,{' '}
                          {diff.onlyInCurrent.length} only in current)
                        </span>
                        {diff.onlyInTarget.length > 0 && (
                          <button
                            onClick={() => {
                              onLoadList([...activeIds, ...diff.onlyInTarget], `${list.name} (merged)`);
                              onToast('success', `Merged ${diff.onlyInTarget.length} mod(s) into active list`);
                            }}
                            className="px-2 py-1 rounded font-semibold cursor-pointer"
                            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                          >
                            Merge +{diff.onlyInTarget.length} Missing From Current
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                        <div>
                          <div className="font-semibold mb-1" style={{ color: 'var(--success)' }}>
                            In &ldquo;{list.name}&rdquo; only ({diff.onlyInTarget.length})
                          </div>
                          {diff.onlyInTarget.map((id) => (
                            <div key={id} className="truncate">
                              + {catalogById[id]?.name || id}
                            </div>
                          ))}
                        </div>
                        <div>
                          <div className="font-semibold mb-1" style={{ color: 'var(--danger)' }}>
                            In Current only ({diff.onlyInCurrent.length})
                          </div>
                          {diff.onlyInCurrent.map((id) => (
                            <div key={id} className="truncate">
                              - {catalogById[id]?.name || id}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </ModalShell>
  );
};
