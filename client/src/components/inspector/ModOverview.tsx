import { useState } from 'react';
import { Tag, Plus, X, Sparkles } from 'lucide-react';
import { renderUnityRichText } from '../../utils/unityRichText';
import type { InspectorPaneProps } from '../InspectorPane';
import type { ModRecord } from '../../types';

type Props = Pick<InspectorPaneProps, 'inspectedId' | 'diagnostics' | 'modMeta' | 'userRules' | 'onUpdateUserRules' | 'onUpdateModMeta' | 'gameMajorMinor'> & { mod: ModRecord };

export function ModOverview({ mod, inspectedId, diagnostics, modMeta, userRules, onUpdateUserRules, onUpdateModMeta, gameMajorMinor }: Props) {
  const [tagInput, setTagInput] = useState('');
  const replacement = diagnostics?.replacementsByMod[inspectedId];
  const meta = modMeta[inspectedId] || { tags: [], notes: '' };
  const addTag = () => {
    const clean = tagInput.trim();
    if (!clean || meta.tags.includes(clean)) return;
    onUpdateModMeta(inspectedId, { ...meta, tags: [...meta.tags, clean] });
    setTagInput('');
  };

  const removeTag = (t: string) => {
    onUpdateModMeta(inspectedId, { ...meta, tags: meta.tags.filter((x) => x !== t) });
  };

  return (
    <>
      {replacement && (
        <div
          className="rounded-md border p-2.5 text-xs space-y-1.5"
          style={{ backgroundColor: 'var(--info-bg)', borderColor: 'rgba(56, 189, 248, 0.35)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--info)' }}>
              <Sparkles className="w-3.5 h-3.5" />
              Recommended Upgrade: {replacement.newName}
            </div>
            <button
              onClick={() => {
                const prev = userRules.ignoredReplacements || [];
                if (!prev.includes(inspectedId)) {
                  void onUpdateUserRules({
                    ...userRules,
                    ignoredReplacements: [...prev, inspectedId],
                  });
                }
              }}
              className="px-1.5 py-0.5 rounded text-[10px] border cursor-pointer hover:brightness-110"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              title="Dismiss this upgrade suggestion"
            >
              Dismiss
            </button>
          </div>
          <div style={{ color: 'var(--text-secondary)' }}>
            Maintained by {replacement.newAuthor || 'community'} (versions:{' '}
            {replacement.newVersions.join(', ') || gameMajorMinor})
          </div>
          <div className="flex gap-2">
            <a
              href={replacement.steamWebUrl}
              target="_blank"
              rel="noreferrer"
              className="underline font-medium"
              style={{ color: 'var(--info)' }}
            >
              Open Replacement on Steam
            </a>
            <a
              href={replacement.steamClientUrl}
              className="underline font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Steam Client
            </a>
          </div>
        </div>
      )}

      <div
        className="rounded-md border p-2.5 space-y-2"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: 'var(--text-muted)' }}
        >
          <Tag className="w-3 h-3" />
          Personal Tags & Notes
        </div>
        <div className="flex flex-wrap gap-1">
          {meta.tags.map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px]"
              style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
            >
              #{t}
              <button onClick={() => void removeTag(t)} className="cursor-pointer opacity-70 hover:opacity-100">
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}
          <div className="flex items-center gap-1">
            <input
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void addTag()}
              placeholder="Add tag..."
              className="w-24 px-1.5 py-0.5 rounded text-[11px] border outline-none"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            />
            <button
              onClick={() => void addTag()}
              className="p-0.5 rounded border cursor-pointer"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>
        <textarea
          rows={2}
          value={meta.notes || ''}
          onChange={(e) =>
            void onUpdateModMeta(inspectedId, { ...meta, notes: e.target.value })
          }
          placeholder="Notes about this mod (load quirks, MP safety, settings)..."
          className="w-full rounded border px-2 py-1 text-xs outline-none resize-y"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        />
      </div>

      <div style={{ color: 'var(--text-secondary)' }}>
        {mod.description ? (
          renderUnityRichText(mod.description)
        ) : (
          <p className="text-xs italic" style={{ color: 'var(--text-muted)' }}>
            No description provided in About.xml.
          </p>
        )}
      </div>
    </>
  );
}
