import { Check, Circle, LoaderCircle, TriangleAlert } from 'lucide-react';
import type { ModRecord, SyncListJob, SyncListReview, SyncPhase } from '#shared';

const phases: Record<SyncPhase, string> = {
  resolve: 'Resolve',
  review: 'Review',
  subscribe: 'Subscribe',
  download: 'Download',
  install: 'Install',
  verify: 'Verify',
  draft: 'Draft',
};

const sourceNames = {
  official: 'Official',
  workshop: 'Workshop',
  local: 'Local Mods',
  multiplayer: 'Multiplayer',
};

const trustNames = {
  'built-in': 'Built-in',
  trusted: 'Trusted',
  unverified: 'Unverified',
};

const sectionStyle = { backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' };
const muted = { color: 'var(--text-muted)' };

export function SyncProgress({ job }: { job: SyncListJob }) {
  const phaseKeys = Object.keys(phases) as SyncPhase[];
  const phaseIndex = phaseKeys.indexOf(job.phase);
  const knownTotal = job.total > 0;
  return (
    <section className="space-y-3 rounded-lg border p-4" style={sectionStyle} aria-label="Sync progress">
      <ol className="flex flex-wrap justify-between gap-x-2 gap-y-2" aria-label="Sync phases">
        {phaseKeys.map((phase, index) => {
          const active = phase === job.phase;
          const completed = index < phaseIndex || job.state === 'complete';
          const Icon = completed ? Check : active && job.state === 'running' ? LoaderCircle : Circle;
          return (
            <li
              key={phase}
              aria-current={active ? 'step' : undefined}
              className="inline-flex items-center gap-1.5 font-semibold"
              style={{ color: completed ? 'var(--success)' : active ? 'var(--accent)' : 'var(--text-muted)' }}
            >
              <Icon size={14} className={Icon === LoaderCircle ? 'animate-spin' : undefined} aria-hidden />
              {phases[phase]}
            </li>
          );
        })}
      </ol>
      <div role="status" className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="break-all text-sm font-medium">{job.state === 'ready' ? 'Ready for review' :
          job.state === 'complete' ? 'All steps completed' : job.detail}</span>
        {job.state === 'running' && <span className="tabular-nums" style={muted}>
          {knownTotal ? job.done + ' of ' + job.total : 'Step ' + (phaseIndex + 1) + ' of ' + phaseKeys.length}
        </span>}
      </div>
      {job.state === 'running' && (
        <div className="relative h-2 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--border-subtle)' }}>
          <progress className="sr-only" aria-label={phases[job.phase] + ' progress'}
            value={knownTotal ? job.done : undefined} max={knownTotal ? job.total : undefined} />
          <div aria-hidden className={'h-full rounded-full transition-[width] ' + (knownTotal ? '' : 'sync-pending')}
            style={{ backgroundColor: 'var(--accent)', width: knownTotal ? (100 * job.done / job.total) + '%' : '36%' }} />
        </div>
      )}
    </section>
  );
}

export function SyncWarnings({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return (
    <section className="rounded-lg p-3" style={{ backgroundColor: 'var(--warning-bg)' }} aria-label="Sync warnings">
      <h3 className="mb-1.5 flex items-center gap-2 font-semibold" style={{ color: 'var(--warning)' }}>
        <TriangleAlert size={15} aria-hidden /> Warnings
      </h3>
      <ul className="list-disc space-y-1 break-words pl-5">
        {warnings.map((warning, index) => <li key={index}>{warning}</li>)}
      </ul>
    </section>
  );
}

export function SyncReview({
  review,
  activeIds,
  catalogById,
}: {
  review: SyncListReview;
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
}) {
  const targetIds = new Set(review.mods.map((mod) => mod.packageId.toLowerCase()));
  const currentIds = new Set(activeIds.map((id) => id.toLowerCase()));
  const added = review.mods.filter((mod) => !currentIds.has(mod.packageId.toLowerCase())).length;
  const extras = activeIds.filter((id) => !targetIds.has(id.toLowerCase()));
  const workshopMods = new Map(
    review.mods.flatMap((mod) => mod.source === 'workshop' ? [[mod.workshopId, mod.name] as const] : []),
  );
  return (
    <div className="space-y-3">
      <section className="space-y-3 rounded-lg border p-4" style={sectionStyle} aria-label="Reviewed list revision">
        <div>
          <h3 className="text-sm font-semibold">{review.name}</h3>
          <p className="mt-1 break-all" style={muted}>Commit <code>{review.commit}</code></p>
        </div>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ['Mods in order', review.mods.length],
            ['Added to draft', added],
            ['Workshop subscriptions', review.subscribe.length],
            ['Workshop downloads', review.download.length],
          ].map(([label, count]) => (
            <div key={label} className="rounded-md border p-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
              <dt style={muted}>{label}</dt>
              <dd className="text-lg font-semibold tabular-nums">{count}</dd>
            </div>
          ))}
        </dl>
        <details open>
          <summary className="cursor-pointer font-semibold">Target load order</summary>
          <ol className="mt-2 max-h-52 list-decimal space-y-1.5 overflow-auto pl-7 pr-2">
            {review.mods.map((mod) => (
              <li key={mod.packageId}>
                <span className="break-words font-medium">{mod.name}</span>
                <span style={muted}> · {sourceNames[mod.source]}</span>
                {mod.source === 'workshop' && (
                  <span style={muted}> · {[
                    mod.workshopId,
                    mod.version,
                    mod.manifest && `Manifest ${mod.manifest}`,
                  ].filter(Boolean).join(' · ')}</span>
                )}
                <div className="break-all font-mono" style={muted}>{mod.packageId}</div>
                {(mod.source === 'local' || mod.source === 'multiplayer') && (
                  <div className="break-all" style={muted}>{mod.repo} · {mod.folderName} · <code>{mod.commit}</code></div>
                )}
              </li>
            ))}
          </ol>
        </details>
        {extras.length > 0 && (
          <details open>
            <summary className="cursor-pointer font-semibold">Leaving the draft ({extras.length})</summary>
            <p className="mt-2" style={muted}>These mods remain installed. Steam subscriptions are kept.</p>
            <ul className="mt-2 max-h-32 list-disc space-y-1 overflow-auto break-words pl-7">
              {extras.map((id) => <li key={id}>{catalogById[id.toLowerCase()]?.name ?? id}</li>)}
            </ul>
          </details>
        )}
        <details>
          <summary className="cursor-pointer font-semibold">Workshop changes ({new Set([...review.subscribe, ...review.download]).size})</summary>
          {review.subscribe.length === 0 && review.download.length === 0 ? (
            <p className="mt-2" style={muted}>The required Workshop mods are available locally.</p>
          ) : (
            <ul className="mt-2 max-h-40 list-disc space-y-1 overflow-auto pl-7">
              {[...new Set([...review.subscribe, ...review.download])].map((id) => (
                <li key={id} className="break-words">
                  {workshopMods.get(id) ?? id}
                  <span style={muted}> · {[
                    review.subscribe.includes(id) && 'Subscribe',
                    review.download.includes(id) && 'Download',
                  ].filter(Boolean).join(' and ')}</span>
                </li>
              ))}
            </ul>
          )}
        </details>
      </section>
      {(review.sources.length > 0 || review.installs.length > 0) && (
        <section className="space-y-3 rounded-lg border p-4" style={sectionStyle} aria-label="GitHub installation review">
          <h3 className="text-sm font-semibold">GitHub sources and installs ({review.installs.length})</h3>
          {review.installs.some(i => i.replacing) && <p style={muted}>RimWebSort backs up each replaced folder in data/mpcompat-backups.</p>}
          {review.sources.length > 0 && (
            <ul className="space-y-1">
              {review.sources.map((source) => (
                <li key={`${source.source}:${source.repo}:${source.branch}`} className="break-words">
                  <span className="font-medium capitalize">{source.change}</span> {source.repo} @ {source.branch}
                  <span style={muted}> · {sourceNames[source.source]}</span>
                </li>
              ))}
            </ul>
          )}
          {review.installs.map((install) => (
            <details key={`${install.repo}:${install.branch}:${install.folderName}:${install.commit}`}
              className="rounded-md border p-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
              <summary className="cursor-pointer break-words font-medium">
                {install.replacing ? 'Replace' : 'Install'} {install.folderName}
                <span style={{ color: install.trust === 'unverified' ? 'var(--warning)' : 'var(--text-muted)' }}>
                  {' · '}{trustNames[install.trust]} · {install.files.length} reviewed files
                </span>
              </summary>
              <div className="mt-2 space-y-2">
                <p className="break-all" style={muted}>{install.repo} @ {install.branch} · <code>{install.commit}</code></p>
                <p className="break-all" style={muted}>Destination fingerprint · {install.destination}</p>
                <ul className="max-h-44 space-y-2 overflow-auto">
                  {install.files.map((file) => (
                    <li key={file.name}>
                      <div className="break-all font-medium">{file.name}</div>
                      <div style={muted}>{file.kind} · {file.size.toLocaleString()} bytes</div>
                      <code className="break-all" style={muted}>SHA-256 {file.sha256}</code>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          ))}
        </section>
      )}
      <SyncWarnings warnings={review.warnings} />
    </div>
  );
}
