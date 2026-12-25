import type { FrozenCopyCheck } from '#shared';

export function InstalledCopies({ check }: { check: FrozenCopyCheck }) {
  const { candidates, available } = check;
  if (!candidates.length) return <p>No installed copy found.</p>;
  return (
    <div className="space-y-1">
      {available === 'ambiguous' && (
        <p className="text-[var(--warning)]">Multiple copies share this package ID. RimWorld’s choice is unknown.</p>
      )}
      {available === 'other' && <p>The installed copy does not match the managed versions.</p>}
      <details>
        <summary className="cursor-pointer font-medium">Review installed folders ({candidates.length})</summary>
        <ul className="mt-1 space-y-1 text-[var(--text-primary)]">
          {candidates.map(copy => (
            <li key={copy.path} className="rounded bg-[var(--bg-surface)] p-2">
              <span className="font-semibold capitalize">{copy.source}</span>
              {copy.workshopId && <> · Workshop ID {copy.workshopId}</>}
              {copy.frozenAt && <> · Frozen {new Date(copy.frozenAt).toLocaleString()}</>}
              {copy.source === 'local' && !copy.frozenAt && <> · Unmanaged</>}
              <code className="block break-all select-all text-[var(--text-secondary)]">{copy.path}</code>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
