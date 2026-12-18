import { useMemo } from 'react';
import { makeSteamWebUrl, type ModRecord, type ModRuleEntry, type PortableDependency, type PortableModPack } from '#shared';
import { comparePortablePack } from '../../utils/portablePackComparison';

function ModReference({ mod }: { mod: PortableDependency }) {
  return <>
    {mod.name || mod.packageId}
    {mod.name && mod.name !== mod.packageId && <span className="text-[var(--text-secondary)]"> · {mod.packageId}</span>}
    {mod.workshopId && (
      <a className="ml-2 underline text-[var(--accent)]" href={makeSteamWebUrl(mod.workshopId)}
        target="_blank" rel="noopener noreferrer">Workshop {mod.workshopId}</a>
    )}
  </>;
}

function ModWarning({ title, items }: { title: string; items: PortableDependency[] }) {
  if (!items.length) return null;
  return (
    <details open className="rounded-md bg-[var(--warning-bg)] p-2">
      <summary className="cursor-pointer font-semibold text-[var(--warning)]">{title} ({items.length})</summary>
      <ul className="mt-1 max-h-28 overflow-auto space-y-1">
        {items.map(mod => <li key={mod.packageId}><ModReference mod={mod} /></li>)}
      </ul>
    </details>
  );
}

function describeRule(rule: ModRuleEntry) {
  return [
    rule.loadTop && 'Load at top',
    rule.loadBottom && 'Load at bottom',
    rule.loadBefore?.length && 'Before ' + rule.loadBefore.join(', '),
    rule.loadAfter?.length && 'After ' + rule.loadAfter.join(', '),
    rule.incompatibleWith?.length && 'Incompatible with ' + rule.incompatibleWith.join(', '),
  ].filter(Boolean).join(' · ') || 'No ordering constraints';
}

interface PreviewProps {
  pack: PortableModPack;
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  gameVersion: string;
}

export function PortablePackPreview({ pack, activeIds, catalogById, gameVersion }: PreviewProps) {
  const report = useMemo(() => comparePortablePack(pack, activeIds, catalogById, gameVersion),
    [pack, activeIds, catalogById, gameVersion]);
  const rules = Object.entries(pack.rules);
  const { counts } = report;

  return (
    <div className="space-y-2 break-words">
      <h3 className="text-sm font-semibold">{pack.name}</h3>
      {pack.description && <p className="whitespace-pre-wrap">{pack.description}</p>}
      <p>Mods {pack.mods.length} · Rules {rules.length} · Settings files {Object.keys(pack.modSettings).length}</p>
      <p className="text-[var(--text-secondary)]">
        Compared with your draft · {counts.added} extra · {counts.removed} omitted · {counts.reordered} reordered
      </p>
      <p className={report.gameVersionMismatch ? 'text-[var(--warning)]' : 'text-[var(--text-secondary)]'}>
        Pack game version {pack.gameVersion || 'unknown'} · Installed game version {gameVersion || 'unknown'}
      </p>
      <ModWarning title="Unavailable local mods" items={report.missingLocal} />
      <ModWarning title="Other missing pack members" items={report.missing} />
      <ModWarning title="Missing dependencies" items={report.missingDependencies} />
      <ModWarning title="Installed dependencies outside the pack" items={report.outsideDependencies} />
      {report.mismatches.length > 0 && (
        <details open className="rounded-md bg-[var(--warning-bg)] p-2 text-[var(--warning)]">
          <summary className="cursor-pointer font-semibold">Copy and version warnings ({report.mismatches.length})</summary>
          <ul className="mt-1 max-h-28 overflow-auto space-y-1">
            {report.mismatches.map((message, index) => <li key={index}>{message}</li>)}
          </ul>
        </details>
      )}
      <details className="rounded-md border border-[var(--border-subtle)] p-2">
        <summary className="cursor-pointer font-semibold">Load order and dependencies ({pack.mods.length})</summary>
        <ol className="mt-2 list-decimal pl-7 max-h-52 overflow-auto space-y-2">
          {pack.mods.map(mod => (
            <li key={mod.packageId}>
              <ModReference mod={mod} />
              <p className="text-[var(--text-secondary)]">
                {mod.source || 'Unknown source'} · Supported game versions {mod.supportedVersions.join(', ') || 'unknown'}
              </p>
              {!!mod.dependencies.length && <p>Requires {mod.dependencies.map(dep => dep.packageId).join(', ')}</p>}
            </li>
          ))}
        </ol>
      </details>
      {!!rules.length && (
        <details className="rounded-md border border-[var(--border-subtle)] p-2">
          <summary className="cursor-pointer font-semibold">Profile rule changes ({rules.length})</summary>
          <ul className="mt-2 max-h-36 overflow-auto space-y-1">
            {rules.map(([id, rule]) => <li key={id}><strong>{id}</strong> · {describeRule(rule)}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}
