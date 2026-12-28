import { runActivity } from '../../services/activity';
import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { CORE_ID, MAX_PACK_BYTES, type ModPack, type ModRecord, type PortableModPack } from '#shared';
import { downloadPack, listPortableSettings, readPortablePack } from '../../services/portablePacks';
import { formatBytes } from '../../utils/format';
import { normalizePackModIds } from '../../utils/modPacks';
import { ModalShell } from './ModalShell';
import { PortablePackPreview } from './PortablePackPreview';

interface PortablePackModalProps {
  mode: 'import' | 'export';
  pack?: ModPack;
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  gameVersion: string;
  onClose: () => void;
  onSavePack: (pack: PortableModPack) => Promise<void>;
  onSaveProfile: (pack: PortableModPack, settingsFiles: string[]) => Promise<void>;
  onToast: (kind: 'info' | 'success' | 'error', text: string) => void;
}

export function PortablePackModal({
  mode, pack, activeIds, catalogById, gameVersion, onClose, onSavePack, onSaveProfile, onToast,
}: PortablePackModalProps) {
  const exporting = mode === 'export';
  const modIds = normalizePackModIds(pack?.modIds ?? activeIds);
  const [name, setName] = useState(pack?.name ?? 'Current load order');
  const [description, setDescription] = useState(pack?.description ?? '');
  const [incoming, setIncoming] = useState<PortableModPack>();
  const [pasted, setPasted] = useState('');
  const [asProfile, setAsProfile] = useState(false);
  const [files, setFiles] = useState<string[]>();
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const hasCore = incoming?.mods.some(mod => mod.packageId.toLowerCase() === CORE_ID);
  const canConfirm = exporting ? !!name.trim() && modIds.length > 0 : !!incoming && (!asProfile || hasCore);

  async function run(label: string, operation: () => Promise<void>) {
    setError('');
    setBusy(label);
    try { await runActivity(label, operation); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not process this pack.'); }
    finally { setBusy(''); }
  }

  async function preview(file: Blob) {
    setIncoming(undefined);
    setAsProfile(false);
    setSelected([]);
    const data = await readPortablePack(file);
    setPasted('');
    setIncoming(data);
    setFiles(Object.keys(data.modSettings));
  }

  async function confirm() {
    if (exporting) {
      await downloadPack({ name: name.trim(), description, modIds, settingsFiles: selected });
      onToast('success', 'Pack download started. Review the JSON before sharing.');
    } else if (incoming && asProfile) {
      await onSaveProfile(incoming, selected);
      onToast('success', 'Saved “' + incoming.name + '”. Preview the switch in Playthrough profiles.');
    } else if (incoming) {
      await onSavePack(incoming);
      onToast('success', 'Saved “' + incoming.name + '” as a new reusable pack.');
    }
    onClose();
  }

  return (
    <ModalShell title={exporting ? 'Export portable modpack' : 'Import portable modpack'}
      onClose={() => { if (!busy) onClose(); }}
      footer={<div className="flex flex-wrap gap-2 justify-end">
        <button className="tool-button outlined" disabled={!!busy} onClick={onClose}>Back to packs</button>
        {(exporting || incoming) && (
          <button className="tool-button primary" disabled={!!busy || !canConfirm}
            onClick={() => run(exporting ? 'Preparing download…' : 'Saving…', confirm)}>
            {exporting ? <><Download size={14} /> Download JSON</> : asProfile ? 'Save new profile' : 'Save new pack'}
          </button>
        )}
      </div>}>
      <fieldset disabled={!!busy} className="space-y-3 text-xs leading-relaxed min-w-0">
        {exporting ? <>
          <p>Share the ordered package IDs, Workshop IDs, dependencies, supported versions and member rules.
            The JSON excludes mod files and personal tags and notes.</p>
          <label className="block font-medium">Pack name
            <input value={name} onChange={event => setName(event.target.value)} maxLength={100}
              className="block w-full mt-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1.5" />
          </label>
          <label className="block font-medium">Description
            <textarea value={description} onChange={event => setDescription(event.target.value)} rows={2} maxLength={10000}
              className="block w-full mt-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1.5" />
          </label>
          {modIds.length ? (
            <details className="rounded-md border border-[var(--border-subtle)] p-2">
              <summary className="cursor-pointer font-semibold">{pack ? 'Saved pack order' : 'Draft order'} ({modIds.length})</summary>
              <ol className="list-decimal pl-7 max-h-40 overflow-auto mt-2 break-words">
                {modIds.map(id => <li key={id}>{catalogById[id]?.name || id}
                  {!catalogById[id] && <span className="text-[var(--warning)]"> · Missing from catalog</span>}</li>)}
              </ol>
            </details>
          ) : <p role="alert">Add mods before exporting.</p>}
          <p className="text-[var(--warning)]">Settings may contain private information. Choose only the files you
            intend to share, then review the JSON before sending it. Maximum size {formatBytes(MAX_PACK_BYTES)}.</p>
          {!files && <button className="tool-button outlined"
            onClick={() => run('Listing settings…', async () => setFiles(await listPortableSettings()))}>
            Choose optional settings
          </button>}
        </> : <>
          <p>Choose a file or paste JSON from a trusted RimWebSort modpack up to {formatBytes(MAX_PACK_BYTES)}.
            Importing leaves your draft, installed mods and Steam subscriptions unchanged.</p>
          <input ref={fileInput} hidden type="file" accept=".json,application/json" onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void run('Checking pack…', () => preview(file));
          }} />
          <button className="tool-button outlined" onClick={() => fileInput.current?.click()}>
            <Upload size={14} /> {incoming ? 'Choose another file' : 'Choose JSON file'}
          </button>
          {!incoming && <details>
            <summary className="cursor-pointer font-medium">Paste JSON</summary>
            <textarea aria-label="Modpack JSON" rows={5} value={pasted} spellCheck={false}
              onChange={event => setPasted(event.target.value)}
              className="block my-2 w-full rounded border border-[var(--border-strong)] bg-transparent p-2 font-mono" />
            <button className="tool-button outlined" disabled={!pasted.trim()}
              onClick={() => run('Checking pack…', () => preview(new Blob([pasted])))}>
              Preview JSON
            </button>
          </details>}
          {incoming && <>
            <PortablePackPreview pack={incoming} activeIds={activeIds} catalogById={catalogById} gameVersion={gameVersion} />
            <fieldset className="space-y-2 rounded-md p-3 bg-[var(--bg-elevated)]">
              <legend className="font-semibold">Save as</legend>
              <label className="block">
                <input type="radio" name="destination" checked={!asProfile} className="mr-2"
                  onChange={() => { setAsProfile(false); setSelected([]); }} />
                <strong>Reusable pack</strong> · Keep the ordered members only.
              </label>
              <label className="block">
                <input type="radio" name="destination" checked={asProfile} className="mr-2"
                  onChange={() => setAsProfile(true)} disabled={!hasCore} />
                <strong>Playthrough profile</strong> · {hasCore
                  ? 'Keep the order and apply member rules and selected settings in a new profile.'
                  : 'Requires RimWorld Core in the pack.'}
              </label>
              {asProfile && <p className="text-[var(--text-secondary)]">
                Imported rules and selected files replace matching entries in the new profile. Other local settings
                and metadata are preserved. Preview the switch later in Playthrough profiles.
              </p>}
            </fieldset>
          </>}
        </>}
        {(exporting || asProfile) && files && (
          files.length ? <fieldset className="space-y-1">
            <legend className="font-semibold">Optional settings · {selected.length} of {files.length} selected</legend>
            <div className="max-h-40 overflow-auto rounded-md border border-[var(--border-subtle)]">
              {files.map(file => (
                <label key={file} className="flex items-center gap-2 px-2 py-1 cursor-pointer hover:bg-[var(--bg-hover)]">
                  <input type="checkbox" checked={selected.includes(file)}
                    onChange={() => setSelected(current => current.includes(file)
                      ? current.filter(item => item !== file) : [...current, file])} />
                  <span className="break-all">{file}</span>
                </label>
              ))}
            </div>
          </fieldset> : <p>No optional settings files available.</p>
        )}
        {busy && <p role="status">{busy}</p>}
        {error && <p role="alert" className="break-words text-[var(--danger)]">{error}</p>}
      </fieldset>
    </ModalShell>
  );
}
