import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, CheckCircle2, Download, GitBranch, Link2, LoaderCircle, Pencil, Plus, RefreshCw, Unlink2 } from 'lucide-react';
import type { ModRecord, SyncListJob, SyncListLocation, SyncListSubscription } from '#shared';
import { api } from '../../api';
import { downloadJson } from '../../services/downloadJson';
import { ModalShell } from './ModalShell';
import { SyncProgress, SyncReview, SyncWarnings } from './SyncReview';

const emptyLocation: SyncListLocation = { repo: '', branch: 'main', path: 'rimwebsort.json' };
const panelStyle = { backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' };
const muted = { color: 'var(--text-muted)' };

const inputStyle = {
  backgroundColor: 'var(--bg-surface)',
  borderColor: 'var(--border-strong)',
  color: 'var(--text-primary)',
};

const displaySource = (subscription: SyncListSubscription) =>
  [subscription.repo, subscription.branch, subscription.path].join(' · ');
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

interface SyncedListsDialogProps {
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  onSynced: (ids: string[], modKeys: string[]) => Promise<void>;
  onBack: () => void;
  onClose: () => void;
}

export function SyncedListsDialog({ activeIds, catalogById, onSynced, onBack, onClose }: SyncedListsDialogProps) {
  const [subscriptions, setSubscriptions] = useState<SyncListSubscription[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const loadRequest = useRef<{ attempt: number; response: Promise<SyncListSubscription[]> } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [operationError, setOperationError] = useState('');
  const [pollError, setPollError] = useState('');
  const [editing, setEditing] = useState<(SyncListLocation & { id?: string }) | null>(null);
  const [forgetting, setForgetting] = useState<string | null>(null);
  const [exportName, setExportName] = useState('');
  const [exported, setExported] = useState(false);
  const [selected, setSelected] = useState<SyncListSubscription | null>(null);
  const [job, setJob] = useState<SyncListJob | null>(null);
  const [busy, setBusy] = useState(false);
  const action = useRef(false);
  // Change on every manual action so an older status request cannot overwrite it.
  const statusGeneration = useRef(0);
  const [draftUpdated, setDraftUpdated] = useState(false);
  const [draftError, setDraftError] = useState('');
  const appliedJob = useRef<string | null>(null);

  useEffect(() => {
    let current = true;
    if (loadRequest.current?.attempt !== loadAttempt) {
      loadRequest.current = { attempt: loadAttempt, response: api.listSyncSubscriptions() };
    }
    loadRequest.current.response.then(
      (next) => {
        if (current) setSubscriptions(next);
      },
      (error: unknown) => {
        if (current) setLoadError(errorMessage(error));
      },
    ).finally(() => {
      if (current) setInitialLoading(false);
    });
    return () => { current = false; };
  }, [loadAttempt]);

  const perform = async (operation: () => Promise<void>) => {
    if (action.current) return;
    action.current = true;
    statusGeneration.current += 1;
    setBusy(true);
    setOperationError('');
    try {
      await operation();
    } catch (error) {
      setOperationError(errorMessage(error));
    } finally {
      action.current = false;
      setBusy(false);
    }
  };

  useEffect(() => {
    if (job?.state !== 'running' || busy || pollError) return;
    const generation = statusGeneration.current;
    let current = true;
    const timer = window.setTimeout(async () => {
      try {
        const status = await api.getSyncJob(job.id);
        if (current && generation === statusGeneration.current) setJob(status);
      } catch (error) {
        if (current && generation === statusGeneration.current) setPollError(errorMessage(error));
      }
    }, 750);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [job, busy, pollError]);

  useEffect(() => {
    if (job?.state !== 'complete' || !job.result || appliedJob.current === job.id) return;
    appliedJob.current = job.id;
    onSynced(job.result.activeIds, job.result.modKeys).then(
      () => setDraftUpdated(true),
      (error: unknown) => setDraftError(errorMessage(error)),
    );
  }, [job, onSynced]);

  const upsert = (subscription: SyncListSubscription) => {
    setSubscriptions((previous) => previous.some((item) => item.id === subscription.id)
      ? previous.map((item) => item.id === subscription.id ? subscription : item)
      : [...previous, subscription]);
  };

  const startReview = (subscription: SyncListSubscription) => perform(async () => {
    setSelected(subscription);
    setJob(null);
    setPollError('');
    setDraftUpdated(false);
    setDraftError('');
    setJob(await api.previewSyncList(subscription.id));
  });

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    void perform(async () => {
      const updated = await api.saveSyncSubscription({
        id: editing.id,
        repo: editing.repo.trim(),
        branch: editing.branch.trim(),
        path: editing.path.trim(),
        pin: editing.pin?.trim() || undefined,
      });
      upsert(updated);
      setEditing(null);
    });
  };

  const exportList = (event: FormEvent) => {
    event.preventDefault();
    void perform(async () => {
      const manifest = await api.exportSyncList(exportName.trim(), activeIds);
      downloadJson(manifest.name, manifest, true);
      setExported(true);
    });
  };

  const openEditor = (subscription: SyncListSubscription | null) => {
    setOperationError('');
    setForgetting(null);
    setEditing(subscription ?? emptyLocation);
  };

  const resetReview = () => {
    setOperationError('');
    setPollError('');
    setSelected(null);
    setJob(null);
    // Refresh persisted lastCommit after a run changes it.
    setLoadError('');
    setInitialLoading(true);
    setLoadAttempt((attempt) => attempt + 1);
  };

  const updatingDraft = job?.state === 'complete' && !draftUpdated && !draftError;
  const locked = busy || job?.state === 'running' || updatingDraft;
  const mayNavigate = () => !action.current && !locked;
  const ready = job?.state === 'ready' && job.review;
  const reviewFailure = job?.state === 'failed' || job?.state === 'cancelled' || !job;
  const cancel = () => {
    if (job?.state !== 'running') return;
    void perform(async () => {
      const next = await api.cancelSyncJob(job.id);
      setPollError('');
      setJob(next);
    });
  };

  return (
    <ModalShell
      title={selected ? 'Sync list' : 'Synced lists'}
      subtitle={selected ? displaySource(selected) : 'Follow a GitHub list or share your current draft as JSON.'}
      maxWidth="max-w-3xl"
      onClose={() => { if (mayNavigate()) onClose(); }}
      footer={(
        <>
          <div className="mr-auto">
            <SyncButton disabled={locked} onClick={() => {
              if (mayNavigate()) selected ? resetReview() : onBack();
            }}>
              <ArrowLeft size={14} aria-hidden /> {selected ? 'Subscriptions' : 'Mod lists'}
            </SyncButton>
          </div>
          {selected && job?.state === 'running' && (
            <SyncButton disabled={busy} onClick={cancel}>Cancel sync</SyncButton>
          )}
          {selected && !busy && (reviewFailure || draftError || (ready && operationError)) && (
            <SyncButton primary={!ready} onClick={() => void startReview(selected)}>
              <RefreshCw size={14} aria-hidden /> Retry review
            </SyncButton>
          )}
          {selected && ready && job && (
            <SyncButton primary disabled={busy} onClick={() => void perform(async () => {
              setJob(await api.applySyncList(job.id));
            })}>
              <RefreshCw size={14} aria-hidden /> Sync
            </SyncButton>
          )}
          {selected && draftUpdated && (
            <SyncButton primary onClick={onClose}>Done</SyncButton>
          )}
        </>
      )}
    >
      <div className="space-y-4 text-xs">
        {operationError && (
          <p role="alert" className="break-words rounded-md p-3" style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}>
            {operationError}
          </p>
        )}
        {selected ? (
          <>
            {!job && busy && <p role="status" className="flex items-center gap-2"><LoaderCircle size={16} className="animate-spin" aria-hidden /> Starting review…</p>}
            {job && <SyncProgress job={updatingDraft ? { ...job, state: 'running', phase: 'draft', done: 0, total: 0, detail: 'Updating the draft…' } : job} />}
            {job?.state === 'failed' && <p role="alert" className="break-words" style={{ color: 'var(--danger)' }}>{job.error ?? 'Sync failed.'}</p>}
            {job?.state === 'cancelled' && <p role="status" style={muted}>Sync cancelled. Completed downloads and installs are kept.</p>}
            {pollError && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3" style={panelStyle}>
                <span className="break-words" style={{ color: 'var(--warning)' }}>Unable to check sync progress. {pollError}</span>
                <SyncButton disabled={busy} onClick={() => setPollError('')}>Retry status check</SyncButton>
              </div>
            )}
            {ready && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p style={muted}>Sync updates your draft. Save to RimWorld separately.</p>
                  <SyncButton disabled={busy || selected.pin === ready.commit} onClick={() => void perform(async () => {
                    const updated = await api.saveSyncSubscription({
                      id: selected.id, repo: selected.repo, branch: selected.branch, path: selected.path, pin: ready.commit,
                    });
                    upsert(updated);
                    setSelected(updated);
                  })}>
                    <GitBranch size={14} aria-hidden /> {selected.pin === ready.commit ? 'Revision pinned' : 'Pin this revision'}
                  </SyncButton>
                </div>
                <SyncReview review={ready} activeIds={activeIds} catalogById={catalogById} />
              </>
            )}
            {draftError && (
              <div role="alert" className="space-y-2" style={{ color: 'var(--danger)' }}>
                <p>Downloads and installs completed. Updating the draft failed. {draftError}</p>
                <SyncButton onClick={() => {
                  const result = job?.result;
                  if (!result) return;
                  void perform(async () => {
                    setDraftError('');
                    try {
                      await onSynced(result.activeIds, result.modKeys);
                      setDraftUpdated(true);
                    } catch (error) {
                      setDraftError(errorMessage(error));
                    }
                  });
                }}>Retry draft update</SyncButton>
              </div>
            )}
            {draftUpdated && job?.result && (
              <>
                <section className="rounded-lg p-4" style={{ backgroundColor: 'var(--success-bg)' }}>
                  <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--success)' }}>
                    <CheckCircle2 size={17} aria-hidden /> Draft updated
                  </h3>
                  <p className="mt-1">{job.result.activeIds.length} mods from {job.result.name}. Save the draft to apply it in RimWorld.</p>
                </section>
                <SyncWarnings warnings={job.result.warnings} />
              </>
            )}
          </>
        ) : (
          <>
            <section className="space-y-3 rounded-lg border p-4" style={panelStyle}>
              <header className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold"><Link2 size={16} style={{ color: 'var(--accent)' }} aria-hidden /> Subscriptions</h3>
                <SyncButton primary disabled={busy || initialLoading || Boolean(editing)} onClick={() => openEditor(null)}>
                  <Plus size={14} aria-hidden /> New subscription
                </SyncButton>
              </header>
              {initialLoading && <p role="status" style={muted}>Loading subscriptions…</p>}
              {loadError && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
                  <span className="break-words" style={{ color: 'var(--danger)' }}>{loadError}</span>
                  <SyncButton onClick={() => {
                    setLoadError('');
                    setInitialLoading(true);
                    setLoadAttempt((attempt) => attempt + 1);
                  }}>Reload subscriptions</SyncButton>
                </div>
              )}
              {!initialLoading && !loadError && subscriptions.length === 0 && !editing && (
                <p style={muted}>Add a GitHub repository, branch and list file to review its changes here.</p>
              )}
              {editing && (
                <form onSubmit={save} className="space-y-3 rounded-md border p-3" style={{ borderColor: 'var(--border-subtle)' }}>
                  <h4 className="font-semibold">{editing.id ? 'Edit subscription' : 'New subscription'}</h4>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SyncInput label="GitHub repository" placeholder="owner/repository" required value={editing.repo}
                      onChange={(repo) => setEditing({ ...editing, repo })} disabled={busy} />
                    <SyncInput label="Branch" required value={editing.branch}
                      onChange={(branch) => setEditing({ ...editing, branch })} disabled={busy} />
                    <SyncInput label="List file" required value={editing.path}
                      onChange={(path) => setEditing({ ...editing, path })} disabled={busy} />
                    <SyncInput label="Commit pin (optional)" placeholder="Full 40-character commit SHA" value={editing.pin ?? ''}
                      onChange={(pin) => setEditing({ ...editing, pin })} pattern="[0-9a-fA-F]{40}" disabled={busy} />
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <SyncButton disabled={busy} onClick={() => { setOperationError(''); setEditing(null); }}>Cancel edit</SyncButton>
                    <SyncButton primary submit disabled={busy}>Save subscription</SyncButton>
                  </div>
                </form>
              )}
              {subscriptions.length > 0 && (
                <ul className="space-y-2">
                  {subscriptions.map((subscription) => (
                    <li key={subscription.id} className="space-y-2 rounded-md border p-3" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <h4 className="break-words font-semibold">{subscription.name ?? subscription.repo}</h4>
                          <p className="mt-1 break-words" style={muted}>{displaySource(subscription)}</p>
                          <p className="mt-1 break-all" style={muted}>
                            {subscription.pin ? <>Pinned <code>{subscription.pin}</code></>
                              : subscription.lastCommit ? <>Last synced <code>{subscription.lastCommit}</code></>
                                : 'Following branch'}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <SyncButton disabled={busy || Boolean(editing) || forgetting !== null} onClick={() => openEditor(subscription)}>
                            <Pencil size={14} aria-hidden /> Edit
                          </SyncButton>
                          <SyncButton disabled={busy || Boolean(editing) || forgetting !== null} onClick={() => {
                            setOperationError('');
                            setForgetting(subscription.id);
                          }}><Unlink2 size={14} aria-hidden /> Forget</SyncButton>
                          <SyncButton primary disabled={busy || Boolean(editing) || forgetting !== null}
                            onClick={() => void startReview(subscription)}>Review changes</SyncButton>
                        </div>
                      </div>
                      {forgetting === subscription.id && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2" style={{ borderColor: 'var(--border-subtle)' }}>
                          <p style={muted}>Forget this link? Installed mods and Steam subscriptions are kept.</p>
                          <div className="flex gap-2">
                            <SyncButton disabled={busy} onClick={() => setForgetting(null)}>Keep link</SyncButton>
                            <SyncButton disabled={busy} onClick={() => void perform(async () => {
                              const result = await api.forgetSyncSubscription(subscription.id);
                              if (!result.ok) throw new Error('Could not forget the subscription.');
                              setSubscriptions((previous) => previous.filter((item) => item.id !== subscription.id));
                              setForgetting(null);
                            })}>Forget link</SyncButton>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <form onSubmit={exportList} className="space-y-3 rounded-lg border p-4" style={panelStyle}>
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold"><Download size={16} style={{ color: 'var(--accent)' }} aria-hidden /> Export current draft</h3>
                <p className="mt-1" style={muted}>Export {activeIds.length} active mods in load order. Commit the JSON to GitHub and use its path when subscribing.</p>
                <p className="mt-1" style={muted}>GitHub mods use the commit recorded at installation. Local file edits are excluded.</p>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[12rem] flex-1">
                  <SyncInput label="List name" placeholder="Campaign mod list" required value={exportName}
                    onChange={(name) => { setExportName(name); setExported(false); }} disabled={busy} />
                </div>
                <SyncButton primary submit disabled={busy || !exportName.trim()}>
                  <Download size={14} aria-hidden /> Export JSON
                </SyncButton>
              </div>
              {exported && <p role="status" style={{ color: 'var(--success)' }}>JSON export downloaded.</p>}
            </form>
          </>
        )}
      </div>
    </ModalShell>
  );
}

function SyncInput({ label, onChange, ...input }: {
  label: string;
  onChange: (value: string) => void;
  value: string;
  disabled: boolean;
  placeholder?: string;
  required?: boolean;
  pattern?: string;
}) {
  return (
    <label className="block min-w-0 space-y-1">
      <span className="font-medium">{label}</span>
      <input {...input}
        className="block w-full rounded-md border px-2.5 py-2 text-xs disabled:opacity-60"
        style={inputStyle}
        onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function SyncButton({ children, primary, submit, disabled, onClick }: {
  children: ReactNode;
  primary?: boolean;
  submit?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type={submit ? 'submit' : 'button'}
      className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium cursor-pointer hover:brightness-110 disabled:cursor-default disabled:opacity-50"
      style={primary
        ? { color: 'var(--accent-fg)', backgroundColor: 'var(--accent)', borderColor: 'var(--accent)' }
        : { color: 'var(--text-primary)', borderColor: 'var(--border-strong)' }}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
