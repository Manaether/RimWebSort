import React, { useEffect, useState } from 'react';
import { ExternalLink, Layers } from 'lucide-react';
import { api } from '../../api';
import type { ModRecord, SaveFileSummary } from '../../types';
import { ModalShell } from './ModalShell';

interface SavesModalProps {
  catalogById: Record<string, ModRecord>;
  onLoadSaveMods: (modIds: string[], saveName: string) => void;
  onClose: () => void;
}

export const SavesModal: React.FC<SavesModalProps> = ({
  catalogById,
  onLoadSaveMods,
  onClose,
}) => {
  const [saves, setSaves] = useState<SaveFileSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSave, setSelectedSave] = useState<SaveFileSummary | null>(null);

  useEffect(() => {
    api
      .listSaves()
      .then((list) => {
        setSaves(list);
        if (list.length > 0) setSelectedSave(list[0]);
      })
      .finally(() => setLoading(false));
  }, []);

  const missingInSelected = selectedSave
    ? selectedSave.modIds
        .map((id, idx) => ({ id, name: selectedSave.modNames[idx] || id }))
        .filter((item) => !catalogById[item.id])
    : [];

  return (
    <ModalShell
      title="Import Mod List from Save (.rws)"
      subtitle="Reads <meta> directly from your RimWorld Saves folder."
      maxWidth="max-w-4xl"
      onClose={onClose}
      footer={
        <>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Close
          </button>
          {selectedSave && (
            <button
              onClick={() => {
                onLoadSaveMods(selectedSave.modIds, selectedSave.name);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <Layers className="w-3.5 h-3.5" />
              Load Save&apos;s {selectedSave.modIds.length} Mods
            </button>
          )}
        </>
      }
    >
      {loading ? (
        <div className="p-6 text-center text-xs">Scanning Saves folder...</div>
      ) : saves.length === 0 ? (
        <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          No .rws save files found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-[280px_1fr] gap-3 text-xs">
          <div className="space-y-1 max-h-[55vh] overflow-y-auto pr-1">
            {saves.map((s) => {
              const active = selectedSave?.filename === s.filename;
              return (
                <button
                  key={s.filename}
                  onClick={() => setSelectedSave(s)}
                  className="w-full text-left rounded-md border p-2 cursor-pointer btn-transition"
                  style={{
                    backgroundColor: active ? 'var(--bg-selected)' : 'var(--bg-elevated)',
                    borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                  }}
                >
                  <div className="font-semibold truncate">{s.name}</div>
                  <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {s.modIds.length} mods · {s.gameVersion || 'unknown ver'}
                  </div>
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {new Date(s.mtimeMs).toLocaleString()}
                  </div>
                </button>
              );
            })}
          </div>

          {selectedSave && (
            <div className="space-y-3 min-w-0">
              <div
                className="rounded-md border p-2.5 flex items-center justify-between"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <div>
                  <div className="font-semibold text-sm">{selectedSave.name}</div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    RimWorld {selectedSave.gameVersion} · {selectedSave.modIds.length} mods ·{' '}
                    <span
                      style={{
                        color: missingInSelected.length > 0 ? 'var(--danger)' : 'var(--success)',
                      }}
                    >
                      {missingInSelected.length} missing locally
                    </span>
                  </div>
                </div>
              </div>

              {missingInSelected.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-semibold" style={{ color: 'var(--danger)' }}>
                    Missing Mods ({missingInSelected.length})
                  </div>
                  <div className="space-y-1 max-h-44 overflow-y-auto">
                    {missingInSelected.map((m) => (
                      <div
                        key={m.id}
                        className="rounded border px-2.5 py-1.5 flex items-center justify-between gap-2"
                        style={{ backgroundColor: 'var(--danger-bg)', borderColor: 'transparent' }}
                      >
                        <div className="min-w-0">
                          <div className="font-medium truncate">{m.name}</div>
                          <div className="font-mono text-[10px] truncate">{m.id}</div>
                        </div>
                        <a
                          href={`https://steamcommunity.com/workshop/browse/?appid=294100&searchtext=${encodeURIComponent(m.name)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold shrink-0"
                          style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--info)' }}
                        >
                          <ExternalLink className="w-3 h-3" />
                          Search
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <div className="font-semibold">Save Mod List Preview</div>
                <div
                  className="max-h-60 overflow-y-auto rounded border p-2 space-y-0.5"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  {selectedSave.modIds.map((id, i) => (
                    <div key={`${id}-${i}`} className="flex items-center gap-2">
                      <span className="w-6 text-right tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {i + 1}
                      </span>
                      <span
                        className="truncate"
                        style={{ color: catalogById[id] ? 'var(--text-primary)' : 'var(--danger)' }}
                      >
                        {catalogById[id]?.name || selectedSave.modNames[i] || id}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
};
