import type { CompatBaseline, CompatVerdict, MpCompatFixEntry } from '#shared';
import { compatStatusLabels } from '../../utils/compatRevalidation';

const verdictColor: Record<CompatVerdict, string> = {
  verified: 'var(--success)',
  untested_update: 'var(--warning)',
  multiplayer_changed: 'var(--warning)',
  incompatible: 'var(--danger)',
  unknown: 'var(--text-secondary)',
};

export function CompatStatus({ verdict = 'unknown' }: { verdict?: CompatVerdict }) {
  return <span
    className="text-[11px] font-medium"
    style={{ color: verdictColor[verdict] }}
    title={verdict === 'verified' ? 'Builds match the tested baseline' : undefined}
  >
    {compatStatusLabels[verdict]}
  </span>;
}

const offlineLabels = { passed: 'Passed', pending: 'Pending', failed: 'Failed' };
const liveLabels = { confirmed: 'Confirmed', pending: 'Pending', failed: 'Failed' };

function BuildLabel({ version, hashes }: { version?: string; hashes?: string[] }) {
  if (!hashes?.length) return <>{version ?? 'Unknown'}</>;
  return <>{version}<code className="block text-[10px] text-[var(--text-secondary)]" title={hashes.join('\n')}>
    SHA {hashes.map(hash => hash.slice(0, 10)).join(' · ')}
  </code></>;
}

function Evidence({ baseline }: { baseline?: CompatBaseline }) {
  return <span className="flex flex-wrap gap-x-4 gap-y-1">
    <span>Offline checks · {baseline ? offlineLabels[baseline.offline] : 'Unknown'}</span>
    <span>Live multiplayer · {baseline ? liveLabels[baseline.live] : 'Unknown'}</span>
  </span>;
}

export function CompatAssessmentDetails({ row }: { row: MpCompatFixEntry }) {
  const assessment = row.compatibility;
  const baseline = assessment?.baseline;
  const current = new Map(assessment?.current.map(build => [build.packageId.toLowerCase(), build]));
  const tested = new Map(baseline?.targets.map(build => [build.packageId.toLowerCase(), build]));
  if (baseline?.colonyTogether) {
    tested.set(baseline.colonyTogether.packageId.toLowerCase(), baseline.colonyTogether);
  }
  const targetIds = [...new Set([...row.targetPackageIds, ...(baseline?.targets.map(build => build.packageId.toLowerCase()) ?? [])])];
  const componentIds = [...new Set([...targetIds.map(id => id.toLowerCase()), ...current.keys(), ...tested.keys()])];
  const reasons = assessment?.reasons ?? ['Build assessment unavailable.'];
  return <section aria-label="Build assessment" className="space-y-2 border-y border-[var(--border-subtle)] py-2">
    {assessment?.status === 'verified' && <p>Builds match the tested baseline.</p>}
    {!!reasons.length && <ul className="list-disc space-y-0.5 pl-4">
      {reasons.map(reason => <li key={reason}>{reason}</li>)}
    </ul>}
    <Evidence baseline={baseline} />
    {baseline?.note && <p className="text-[var(--text-secondary)]">{baseline.note}</p>}
    <table aria-label="Installed and tested builds" className="text-left [&_td]:pr-4 [&_th]:pr-4">
      <thead><tr className="text-[var(--text-secondary)]">
        <th scope="col">Component</th><th scope="col">Installed</th><th scope="col">Tested</th>
      </tr></thead>
      <tbody>
        <tr><th scope="row">Compatibility fix</th>
          <td>{assessment?.installedVersion ?? (row.installStatus === 'not_installed' ? 'Not installed' : 'Unknown')}</td>
          <td>{baseline?.patchVersion ?? 'Unknown'}</td>
        </tr>
        <tr><th scope="row">RimWorld</th><td>{assessment?.gameVersion ?? 'Unknown'}</td><td>{baseline?.rimworld ?? 'Unknown'}</td></tr>
        {componentIds.map(id => {
          const build = current.get(id);
          const expected = tested.get(id);
          return <tr key={id}><th scope="row" className="font-normal"><code>{id}</code></th>
            <td>{build?.installed === false ? 'Not installed' : <BuildLabel version={build?.version} hashes={build?.hashes} />}</td>
            <td><BuildLabel version={expected?.version} hashes={expected?.files.map(f => f.sha256)} /></td>
          </tr>;
        })}
      </tbody>
    </table>
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[var(--text-secondary)]">
      {assessment?.checkedVersion && <span>Assessed fix · {assessment.checkedVersion}</span>}
      {baseline?.multiplayerApi !== undefined && <span>Tested Multiplayer API · {baseline.multiplayerApi}</span>}
      {row.targetWorkshopId && <span>Target Workshop ID · {row.targetWorkshopId}</span>}
      {targetIds.length > 0 && <span>Target package IDs · {targetIds.join(', ')}</span>}
    </div>
    {!!assessment?.history.length && <details>
      <summary className="cursor-pointer">Test history ({assessment.history.length})</summary>
      <ul className="mt-1 space-y-1">
        {assessment.history.map((entry, index) => <li key={index} className="border-t border-[var(--border-subtle)] py-1">
          <div className="font-medium">Fix {entry.patchVersion} · RimWorld {entry.rimworld}
            {entry.multiplayerApi !== undefined && ` · Multiplayer API ${entry.multiplayerApi}`}
          </div>
          {entry.colonyTogether && <div>
            <code>{entry.colonyTogether.packageId}</code> · {entry.colonyTogether.version ?? 'Unknown version'}
          </div>}
          {entry.targets.map(target => <div key={target.packageId}>
            <code>{target.packageId}</code> · <BuildLabel version={target.version} hashes={target.files.map(f => f.sha256)} />
          </div>)}
          <Evidence baseline={entry} />
          {entry.note && <p>{entry.note}</p>}
        </li>)}
      </ul>
    </details>}
  </section>;
}
