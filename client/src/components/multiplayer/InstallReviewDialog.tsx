import type { InstallReview } from '#shared';
import { ModalShell } from '../modals/ModalShell';

export function InstallReviewDialog({ rows, finish, title = 'Review compatibility fixes', force = false }: {
  rows: InstallReview[];
  force?: boolean;
  finish: (ok: boolean) => void;
  title?: string;
}) {
  return <ModalShell title={title} onClose={() => finish(false)}
    subtitle="Approval expires in five minutes. Files are checked again before installation."
    maxWidth="max-w-3xl"
    footer={<>
      <button className="px-3 py-2 cursor-pointer" onClick={() => finish(false)}>Cancel</button>
      <button className="px-3 py-2 rounded cursor-pointer" style={{ background: 'var(--accent)' }}
        onClick={() => finish(true)}>{force ? 'Resync reviewed files' : 'Install reviewed files'}</button>
    </>}>
    <p className="text-sm mb-3">DLLs can run code with your account’s permissions when RimWorld loads them.
      A matching hash confirms the file stayed the same. Only install code from authors you trust.</p>
    {rows.some(row => row.replacing) && <p className="text-xs mb-3 text-[var(--warning)]">
      Close RimWorld and the dedicated server first. RimWebSort backs up each existing folder and replaces it
      with the reviewed runtime files. Local edits and extra files remain in the backup.
    </p>}
    {rows.map(row => <section key={row.repo + row.branch + row.folderName} className="border-t py-3 space-y-1 text-xs break-all">
      <strong>{row.replacing ? 'Replace and back up' : 'Install'} {row.folderName}</strong>
      <p>{row.repo} · {row.branch} · {row.trust}</p>
      <code>{row.commit}</code>
      {row.files.filter(file => file.kind !== 'data').map(file =>
        <p key={file.name} className="font-semibold">{file.name} · {file.kind} DLL</p>)}
      <details>
        <summary className="cursor-pointer">View all {row.files.length} files and SHA-256 hashes</summary>
        {row.files.map(file => <div key={file.name} className="mt-2">{file.name} · {file.size} bytes<br/><code>{file.sha256}</code></div>)}
      </details>
    </section>)}
  </ModalShell>;
}
