import type { ModRecord } from '../types';

interface Props {
  dependents: string[];
  catalogById: Record<string, ModRecord>;
}

export function DependentWarning({ dependents, catalogById }: Props) {
  if (!dependents.length) return null;
  return (
    <div
      className="rounded border px-2.5 py-2 text-[11px]"
      style={{ backgroundColor: 'var(--warning-bg)', borderColor: 'transparent', color: 'var(--warning)' }}
    >
      Warning: {dependents.length} active mod(s) depend on this selection:{' '}
      {dependents.slice(0, 4).map((id) => catalogById[id]?.name || id).join(', ')}
      {dependents.length > 4 ? ' (+' + (dependents.length - 4) + ' more)' : ''}
    </div>
  );
}
