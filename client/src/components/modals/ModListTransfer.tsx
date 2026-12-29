import { useEffect, useRef, useState } from 'react';
import { Copy, Download, FilePlus, FolderOpen, Upload } from 'lucide-react';
import { EXPORT_FORMATS, type ExportFormat } from '#shared';
import { api } from '../../api';
import { readModListXml } from '../../services/modListXml';
import { ModListFileDrop } from '../ModListFileDrop';
import type { ModListsModalProps } from './ModListsModal';

const labels: Record<ExportFormat, string> = {
  markdown: 'Markdown + Steam Links',
  xml: 'ModsConfig XML',
  workshopIds: 'Workshop IDs',
  text: 'Plain Text',
};

type Props = Pick<ModListsModalProps, 'activeIds' | 'modLists' | 'onUpdateLists' | 'onToast' | 'initialXml'> & {
  busy: boolean;
  runWrite: (operation: () => Promise<void>) => Promise<void>;
};

export function ModListTransfer({ activeIds, modLists, onUpdateLists, onToast, busy, runWrite, initialXml }: Props) {
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [importXmlText, setImportXmlText] = useState(initialXml?.xml ?? '');
  const [importXmlName, setImportXmlName] = useState(initialXml?.name ?? '');
  const [showImportXml, setShowImportXml] = useState(!!initialXml);
  const [xmlFile, setXmlFile] = useState(initialXml);
  const fileInput = useRef<HTMLInputElement>(null);
  const importPanel = useRef<HTMLFieldSetElement>(null);
  const [exportOutput, setExportOutput] = useState<string | null>(null);

  useEffect(() => {
    if (showImportXml) importPanel.current?.scrollIntoView({ block: 'nearest' });
  }, [showImportXml, xmlFile]);

  const prepareImport = (files: FileList) => runWrite(async () => {
    const draft = await readModListXml(files);
    if (!importXmlName.trim() || importXmlName === xmlFile?.name) setImportXmlName(draft.name);
    setXmlFile(draft);
    setImportXmlText(draft.xml);
    setShowImportXml(true);
  });

  const handleSaveCurrent = () => runWrite(async () => {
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
  });

  const handleImportRimSort = () => runWrite(async () => {
    const res = await api.importRimSortLists();
    onUpdateLists(res.lists);
    onToast('success', `Imported ${res.importedCount} RimSort mod list(s) (${res.addedCount} new)`);
  });

  const handleImportXml = () => runWrite(async () => {
    if (!importXmlName.trim() || !importXmlText.trim()) return;
    const created = await api.importXmlList(importXmlName.trim(), importXmlText);
    onUpdateLists([created, ...modLists]);
    setShowImportXml(false);
    setXmlFile(undefined);
    setImportXmlName('');
    setImportXmlText('');
    onToast('success', `Imported XML list "${created.name}" (${created.activeMods.length} mods)`);
  });

  const handleExport = (format: ExportFormat) => runWrite(async () => {
    const res = await api.exportModList(format, activeIds, 'Current Active Mods');
    setExportOutput(res.content);
  });

  return (
    <>
      <ModListFileDrop disabled={busy} onFiles={prepareImport} />
      <fieldset
        disabled={busy}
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
              aria-expanded={showImportXml}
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
      </fieldset>

      {showImportXml && (
        <fieldset
          ref={importPanel}
          disabled={busy}
          className="rounded-lg border p-3 space-y-2"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              hidden
              ref={fileInput}
              type="file"
              accept=".xml"
              onChange={event => {
                const input = event.currentTarget;
                if (input.files?.length) void prepareImport(input.files);
                input.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 font-semibold cursor-pointer hover:brightness-110"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
            >
              <FolderOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
              Import file
            </button>
            <span className="text-[var(--text-secondary)]">Drop a file anywhere or paste ModsConfig.xml / RimSort XML below.</span>
          </div>
          <input
            aria-label="Name for imported list"
            value={importXmlName}
            onChange={(e) => setImportXmlName(e.target.value)}
            placeholder="Name for imported list"
            className="w-full px-2.5 py-1.5 rounded border outline-none"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          />
          <textarea
            aria-label="Mod list XML"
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
              disabled={!importXmlName.trim() || !importXmlText.trim()}
              className="px-2.5 py-1 rounded font-semibold cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              Import
            </button>
          </div>
        </fieldset>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <span style={{ color: 'var(--text-muted)' }}>Export current active list as:</span>
        {EXPORT_FORMATS.map(fmt => (
          <button
            key={fmt}
            disabled={busy}
            onClick={() => void handleExport(fmt)}
            className="px-2 py-1 rounded border cursor-pointer hover:brightness-110"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            {labels[fmt]}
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
    </>
  );
}
