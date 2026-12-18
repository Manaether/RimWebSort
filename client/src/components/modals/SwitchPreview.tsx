import type { ModGroup, ModRecord, ProfilePreview } from '#shared';
import { compareModLists } from '../../utils/listComparison';

export interface RestoreProps {
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  groups: ModGroup[];
  onClose: () => void;
  onApplied: () => Promise<void>;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

function ChangeList({ title, items, warn }: { title: string; items: string[]; warn?: boolean }) {
  if (!items.length) return null;
  return (
    <details className="rounded border border-[var(--border-subtle)] px-3 py-2">
      <summary className="cursor-pointer" style={{ color: warn ? 'var(--warning)' : undefined }}>
        {title} ({items.length})
      </summary>
      <ul className="mt-2 max-h-40 overflow-auto space-y-1 break-all text-[var(--text-secondary)]">
        {items.map((item, index) => <li key={index}>{item}</li>)}
      </ul>
    </details>
  );
}

export function SwitchPreview({ preview, activeIds, catalogById }: Pick<RestoreProps, 'activeIds' | 'catalogById'> & {
  preview: ProfilePreview;
}) {
  const { added, removed, reordered } = compareModLists({
    base: { id: 'draft', name: 'Current draft', kind: 'draft', activeMods: activeIds },
    target: { id: 'profile', name: 'Profile', kind: 'profile', activeMods: preview.activeMods },
    catalogById,
  });
  const missing = preview.activeMods.filter(id => !catalogById[id.toLowerCase()]);
  return (
    <>
      <p>
        {preview.gameVersion && <>Saved for RimWorld {preview.gameVersion} · </>}
        Active mods {activeIds.length} → {preview.activeMods.length} · Groups {preview.groupCount} ·{' '}
        Rules {preview.rulesCount} · Metadata entries {preview.metadataCount}
      </p>
      <p>Sort ties by {preview.tieBreaker === 'alphabetical' ? 'mod name' : 'load order'}.</p>
      <ChangeList title="Missing from catalog" items={missing} warn />
      <ChangeList title="Enable" items={added.map(mod => mod.name)} />
      <ChangeList title="Disable" items={removed.map(mod => mod.name)} />
      <ChangeList title="Position changes" items={reordered.map(mod =>
        (mod.baseIndex + 1) + ' → ' + (mod.targetIndex + 1) + ' · ' + mod.name
      )} />
      <ChangeList title="Mod settings files to write" items={preview.writeFiles} />
      <ChangeList title="Mod settings files to remove" items={preview.removeFiles} warn />
      <p className="text-[var(--warning)]">
        Close RimWorld before applying. A recovery snapshot saves your current draft and settings
        before RimWebSort writes ModsConfig.xml and replaces your rules, groups, metadata and mod settings.
      </p>
    </>
  );
}
