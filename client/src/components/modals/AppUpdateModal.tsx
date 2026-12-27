import { saveSession } from '../../services/session';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  CheckCircle2,
  ExternalLink,
  GitCommitHorizontal,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { api } from '../../api';
import type { AppUpdateStatus } from '../../types';
import { ModalShell } from './ModalShell';

interface AppUpdateModalProps {
  isDirty: boolean;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
  onClose: () => void;
}

const POLL_INTERVAL_MS = 1000;
const POLL_MAX_ATTEMPTS = 45;

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  isDirty,
  onToast,
  onClose,
}) => {
  const [status, setStatus] = useState<AppUpdateStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [reloadReady, setReloadReady] = useState(false);
  const [restartTimedOut, setRestartTimedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const unmountedRef = useRef(false);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      stopPolling();
    };
  }, [stopPolling]);

  const checkForUpdates = useCallback(async (signal?: AbortSignal) => {
    setChecking(true);
    setError(null);
    setNotice(null);
    try {
      const next = await api.checkAppUpdate(signal);
      if (signal?.aborted || unmountedRef.current) return;
      setStatus(next);
    } catch (err) {
      if ((err as Error).name === 'AbortError' || unmountedRef.current) return;
      setError((err as Error).message);
      try {
        const local = await api.getAppUpdateStatus(signal);
        if (!signal?.aborted && !unmountedRef.current) setStatus(local);
      } catch {
        // Keep original check error visible.
      }
    } finally {
      if (!signal?.aborted && !unmountedRef.current) setChecking(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void checkForUpdates(controller.signal);
    return () => controller.abort();
  }, [checkForUpdates]);

  const pollUntilBack = useCallback(
    (attempt: number) => {
      if (unmountedRef.current) return;
      if (attempt >= POLL_MAX_ATTEMPTS) {
        setRestarting(false);
        setRestartTimedOut(true);
        return;
      }
      pollTimerRef.current = window.setTimeout(async () => {
        if (unmountedRef.current) return;
        try {
          await api.getAppUpdateStatus();
          if (unmountedRef.current) return;
          window.location.reload();
        } catch {
          pollUntilBack(attempt + 1);
        }
      }, POLL_INTERVAL_MS);
    },
    []
  );

  const handleApply = async () => {
    setApplying(true);
    setError(null);
    setNotice(null);
    setRestartTimedOut(false);
    try {
      if (!status?.latestSha) throw new Error('Check for updates again.');
      const res = await api.applyAppUpdate(status.latestSha);
      if (res.restartSession) saveSession(res.restartSession);
      if (unmountedRef.current) return;

      if (!res.updated) {
        setNotice(res.message);
        onToast('info', res.message);
        void checkForUpdates();
        return;
      }

      if (res.restarting) {
        setApplying(false);
        setRestarting(true);
        setNotice(res.message);
        // Wait briefly so the old server exits before we begin polling.
        pollTimerRef.current = window.setTimeout(() => pollUntilBack(0), 1500);
        return;
      }

      setNotice(res.message);
      setReloadReady(true);
      onToast('success', res.message);
      void checkForUpdates();
    } catch (err) {
      if (unmountedRef.current) return;
      const msg = (err as Error).message;
      setError(msg);
      onToast('error', `Update failed: ${msg}`);
    } finally {
      if (!unmountedRef.current) setApplying(false);
    }
  };

  const busy = applying || restarting;

  const badge = (() => {
    if (restarting) return { text: 'Restarting…', bg: 'var(--info-bg)', color: 'var(--info)' };
    if (applying) return { text: 'Building…', bg: 'var(--info-bg)', color: 'var(--info)' };
    if (checking && !status) return { text: 'Checking…', bg: 'var(--bg-elevated)', color: 'var(--text-secondary)' };
    switch (status?.state) {
      case 'up_to_date':
        return { text: 'Up to date', bg: 'var(--success-bg)', color: 'var(--success)' };
      case 'update_available':
        return {
          text: `${status.behindCount} update${status.behindCount === 1 ? '' : 's'} available`,
          bg: 'var(--accent-bg, var(--info-bg))',
          color: 'var(--accent)',
        };
      case 'blocked':
        return { text: 'Blocked', bg: 'var(--warning-bg)', color: 'var(--warning)' };
      case 'unavailable':
        return { text: 'Unavailable', bg: 'var(--bg-elevated)', color: 'var(--text-muted)' };
      default:
        return null;
    }
  })();

  return (
    <ModalShell
      title="Update RimWebSort"
      subtitle="Retrieve the latest RimWebSort files from GitHub (Manaether/RimWebSort)."
      maxWidth="max-w-lg"
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer disabled:opacity-50"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Close
          </button>
          <button
            type="button"
            disabled={checking || busy}
            onClick={() => void checkForUpdates()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs border cursor-pointer disabled:opacity-50"
            style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-elevated)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            Check again
          </button>
          {reloadReady || restartTimedOut ? (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reload page
            </button>
          ) : (
            <button
              type="button"
              disabled={!status?.canUpdate || checking || busy}
              onClick={() => void handleApply()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ArrowDownToLine className="w-3.5 h-3.5" />
              )}
              {applying ? 'Updating…' : restarting ? 'Restarting…' : 'Update now'}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-3 text-xs">
        {isDirty && (
          <div
            className="rounded-md border px-3 py-2 flex items-start gap-2"
            style={{
              backgroundColor: 'var(--warning-bg)',
              borderColor: 'var(--warning)',
              color: 'var(--warning)',
            }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              You have unsaved load order changes. Save <code>ModsConfig.xml</code> before updating so your draft is not lost when the page reloads.
            </span>
          </div>
        )}

        {status && (
          <div
            className="rounded-md border p-3 space-y-2"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <a
                  href={`https://github.com/${status.repo}/tree/${encodeURIComponent(status.branch)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono font-medium hover:underline truncate"
                  style={{ color: 'var(--info)' }}
                >
                  {status.repo}@{status.branch}
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              </div>
              {badge && (
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap"
                  style={{ backgroundColor: badge.bg, color: badge.color }}
                >
                  {badge.text}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              <span>
                Installed:{' '}
                <code className="font-mono" style={{ color: 'var(--text-primary)' }}>
                  {status.currentShortSha ?? 'unknown'}
                </code>
              </span>
              {status.latestShortSha && (
                <span>
                  Latest:{' '}
                  <code className="font-mono" style={{ color: 'var(--text-primary)' }}>
                    {status.latestShortSha}
                  </code>
                </span>
              )}
              {status.isDevServer && (
                <span style={{ color: 'var(--text-muted)' }}>Dev server (no auto-restart)</span>
              )}
            </div>
          </div>
        )}

        {status?.state === 'up_to_date' && !notice && (
          <div
            className="rounded-md border px-3 py-2 flex items-center gap-2"
            style={{
              backgroundColor: 'var(--success-bg)',
              borderColor: 'var(--success)',
              color: 'var(--success)',
            }}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>RimWebSort is already running the latest commit from GitHub.</span>
          </div>
        )}

        {status?.reason && (
          <div
            className="rounded-md border px-3 py-2 flex items-start gap-2"
            style={{
              backgroundColor: 'var(--warning-bg)',
              borderColor: 'var(--warning)',
              color: 'var(--warning)',
            }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{status.reason}</span>
          </div>
        )}

        {status?.lastError && (
          <div
            className="rounded-md border px-3 py-2 text-[11px]"
            style={{
              backgroundColor: 'var(--danger-bg)',
              borderColor: 'var(--danger)',
              color: 'var(--danger)',
            }}
          >
            <strong>Previous update failed:</strong> {status.lastError}
          </div>
        )}

        {error && (
          <div
            className="rounded-md border px-3 py-2"
            style={{
              backgroundColor: 'var(--danger-bg)',
              borderColor: 'var(--danger)',
              color: 'var(--danger)',
            }}
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            className="rounded-md border px-3 py-2 flex items-center gap-2"
            style={{
              backgroundColor: 'var(--info-bg)',
              borderColor: 'var(--info)',
              color: 'var(--info)',
            }}
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
            <span>{notice}</span>
          </div>
        )}

        {applying && (
          <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Downloading archive, installing dependencies, and building the update in staging. This may take a minute…
          </div>
        )}

        {restartTimedOut && (
          <div
            className="rounded-md border px-3 py-2 text-[11px]"
            style={{
              backgroundColor: 'var(--warning-bg)',
              borderColor: 'var(--warning)',
              color: 'var(--warning)',
            }}
          >
            The server is taking longer than expected to come back online. Wait a moment and click <strong>Reload page</strong>, or restart RimWebSort via <code>start-rimwebsort.bat</code>.
          </div>
        )}

        {status && status.commits.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Incoming commits ({status.behindCount})
            </div>
            <div
              className="rounded-md border divide-y max-h-48 overflow-y-auto"
              style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}
            >
              {status.commits.map((commit) => (
                <div
                  key={commit.sha}
                  className="px-2.5 py-1.5 flex items-start gap-2 text-[11px]"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <GitCommitHorizontal className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--text-muted)' }} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
                      {commit.subject}
                    </div>
                    <div className="flex items-center gap-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      <code className="font-mono">{commit.shortSha}</code>
                      {commit.date && <span>{new Date(commit.date).toLocaleString()}</span>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {status && (
          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
            Checked {new Date(status.checkedAt).toLocaleTimeString()} · Your mods, saves, and settings in <code>data/</code> are preserved.
          </div>
        )}
      </div>
    </ModalShell>
  );
};
