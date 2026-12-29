import { AlertTriangle, ShieldAlert } from 'lucide-react';
import type { DiagnosticsResult } from '../types';

interface DiagnosticsFooterProps {
  counts: DiagnosticsResult['counts'];
  onOpenIssues: (filter: 'errors' | 'warnings') => void;
}

export function DiagnosticsFooter({ counts, onOpenIssues }: DiagnosticsFooterProps) {
  return (
    <footer aria-label="Load order diagnostics"
      className="diagnostics-footer shrink-0 flex justify-end items-center gap-1 px-2.5 py-0.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <button type="button" className="tool-button" title="View errors" aria-label={`${counts.errors} errors`}
        style={counts.errors ? { color: 'var(--danger)', background: 'var(--danger-bg)' } : undefined}
        onClick={() => onOpenIssues('errors')}>
        <ShieldAlert size={14} />{counts.errors} Errors
      </button>
      <button type="button" className="tool-button" title="View warnings" aria-label={`${counts.warnings} warnings`}
        style={counts.warnings ? { color: 'var(--warning)', background: 'var(--warning-bg)' } : undefined}
        onClick={() => onOpenIssues('warnings')}>
        <AlertTriangle size={14} />{counts.warnings} Warnings
      </button>
    </footer>
  );
}
