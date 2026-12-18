import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../../api';
import type { ParsedLogResult } from '../../types';
import { ModalShell } from './ModalShell';

interface LogViewerModalProps {
  onInspectMod: (idLower: string) => void;
  onClose: () => void;
}

export const LogViewerModal: React.FC<LogViewerModalProps> = ({ onInspectMod, onClose }) => {
  const [log, setLog] = useState<ParsedLogResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [levelFilter, setLevelFilter] = useState<'all' | 'error' | 'warning'>('all');
  const [search, setSearch] = useState('');

  const load = () => {
    setLoading(true);
    api
      .getPlayerLog()
      .then(setLog)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const entries = useMemo(() => {
    if (!log) return [];
    const q = search.trim().toLowerCase();
    return log.entries.filter((e) => {
      if (levelFilter !== 'all' && e.level !== levelFilter) return false;
      if (q && !e.rawSnippet.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [log, levelFilter, search]);

  const logFilename = log?.path ? log.path.split(/[\\/]/).pop() || 'Player.log' : 'Player.log';

  return (
    <ModalShell
      title="Game Log Analyzer"
      subtitle={
        log?.exists
          ? `${logFilename} · ${log.summary.errors} errors · ${log.summary.warnings} warnings · Last modified ${new Date(log.mtimeMs).toLocaleString()}`
          : 'Game log not found'
      }
      maxWidth="max-w-4xl"
      onClose={onClose}
      footer={
        <>
          <button
            onClick={load}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reload
          </button>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Close
          </button>
        </>
      }
    >
      {loading ? (
        <div className="p-6 text-center text-xs">Parsing game log...</div>
      ) : !log?.exists ? (
        <div className="p-6 text-center text-xs space-y-1.5" style={{ color: 'var(--text-muted)' }}>
          <div>Could not find a RimWorld log file at {log?.path || '(unconfigured)'}.</div>
          <div>Checked Logs/Player.log, Player.log, latest.log, and latest. You can also set the log path or Logs folder in Settings.</div>
        </div>
      ) : (
        <div className="space-y-3 text-xs">
          <div
            className="px-2.5 py-1.5 rounded border font-mono text-[11px] truncate"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
            title={log.path}
          >
            {log.path}
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter log messages or stack traces..."
              className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded border outline-none"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            />
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as 'all' | 'error' | 'warning')}
              className="px-2.5 py-1.5 rounded border"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <option value="all">All ({log.entries.length})</option>
              <option value="error">Errors Only</option>
              <option value="warning">Warnings Only</option>
            </select>
          </div>

          {entries.length === 0 ? (
            <div className="p-6 text-center" style={{ color: 'var(--success)' }}>
              No matching error or warning entries found in {logFilename}.
            </div>
          ) : (
            <div className="space-y-2">
              {entries.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-md border p-2.5 space-y-1.5"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase"
                        style={{
                          backgroundColor:
                            entry.level === 'error' ? 'var(--danger-bg)' : 'var(--warning-bg)',
                          color: entry.level === 'error' ? 'var(--danger)' : 'var(--warning)',
                        }}
                      >
                        {entry.level}
                      </span>
                      {entry.count > 1 && (
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] tabular-nums"
                          style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
                        >
                          ×{entry.count}
                        </span>
                      )}
                      {entry.attributedMods.map((m) => (
                        <button
                          key={m.packageIdLower}
                          onClick={() => {
                            onInspectMod(m.packageIdLower);
                            onClose();
                          }}
                          className="px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer hover:underline"
                          style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info)' }}
                        >
                          {m.name}
                        </button>
                      ))}
                    </div>
                  </div>
                  <pre
                    className="font-mono text-[11px] whitespace-pre-wrap break-all overflow-x-auto"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {entry.rawSnippet}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
};
