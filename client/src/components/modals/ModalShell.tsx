import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  maxWidth?: string;
  /** Adds drag handles on the right, bottom and bottom-right edges. */
  resizable?: boolean;
  /** Lets the body fill the panel instead of scrolling (for fluid content like the graph). */
  fluid?: boolean;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

const MIN_W = 480;
const MIN_H = 320;

export type ResizeKind = 'e' | 's' | 'se';

export interface ListenerTarget {
  addEventListener(type: string, listener: (ev: MouseEvent) => void): void;
  removeEventListener(type: string, listener: (ev: MouseEvent) => void): void;
}

export interface ResizeDragOptions {
  kind: ResizeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  target: ListenerTarget;
  setSize: (size: { w?: number; h?: number }) => void;
  onEnd?: () => void;
  /** Defaults to the live window viewport when omitted. */
  viewport?: { innerWidth: number; innerHeight: number };
}

/**
 * Attach a resize drag session to a listener target (window in production).
 * Returns an idempotent finish() that detaches the session — call it on
 * unmount so a drag interrupted by teardown cannot leak window listeners.
 */
export function attachResizeDrag(opts: ResizeDragOptions): () => void {
  let active = true;
  const onMove = (ev: MouseEvent) => {
    if (!active) return;
    const viewport = opts.viewport ?? window;
    const next: { w?: number; h?: number } = {};
    if (opts.kind === 'e' || opts.kind === 'se') {
      next.w = Math.max(MIN_W, Math.min(opts.w + (ev.clientX - opts.x), viewport.innerWidth - 40));
    }
    if (opts.kind === 's' || opts.kind === 'se') {
      next.h = Math.max(MIN_H, Math.min(opts.h + (ev.clientY - opts.y), viewport.innerHeight - 40));
    }
    opts.setSize(next);
  };
  const finish = () => {
    if (!active) return;
    active = false;
    opts.target.removeEventListener('mousemove', onMove);
    opts.target.removeEventListener('mouseup', finish);
    opts.onEnd?.();
  };
  opts.target.addEventListener('mousemove', onMove);
  opts.target.addEventListener('mouseup', finish);
  return finish;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  title,
  subtitle,
  maxWidth = 'max-w-3xl',
  resizable = false,
  fluid = false,
  onClose,
  children,
  footer,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const panelRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w?: number; h?: number }>({});
  const endDragRef = useRef<(() => void) | null>(null);

  // Detach any in-flight resize session when the modal unmounts so window
  // listeners and the grab cursor cannot leak past teardown.
  useEffect(() => () => endDragRef.current?.(), []);

  const beginResize = (kind: ResizeKind) => (e: React.MouseEvent) => {
    const el = panelRef.current;
    if (!el) return;
    e.preventDefault();
    const rect = el.getBoundingClientRect();
    endDragRef.current?.();
    const resetCursor = () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    endDragRef.current = () => {
      finish();
      endDragRef.current = null;
      resetCursor();
    };
    const finish = attachResizeDrag({
      kind,
      x: e.clientX,
      y: e.clientY,
      w: rect.width,
      h: rect.height,
      target: window,
      setSize,
      onEnd: () => {
        endDragRef.current = null;
        resetCursor();
      },
    });
    document.body.style.cursor = kind === 'e' ? 'ew-resize' : kind === 's' ? 'ns-resize' : 'nwse-resize';
    document.body.style.userSelect = 'none';
  };

  const bodyClass = fluid
    ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
    : 'flex-1 overflow-y-auto';

  const panelStyle: React.CSSProperties = {
    backgroundColor: 'var(--bg-surface)',
    borderColor: 'var(--border-strong)',
    ...(size.w !== undefined ? { width: size.w } : {}),
    height: size.h ?? (fluid ? '88vh' : undefined),
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={`relative w-full ${size.w === undefined ? maxWidth : ''} ${size.h === undefined ? 'max-h-[88vh]' : ''} flex flex-col rounded-xl border shadow-2xl overflow-hidden`}
        style={panelStyle}
      >
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">{title}</h2>
            {subtitle && (
              <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md border cursor-pointer hover:brightness-110 btn-transition"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className={`${bodyClass} p-4 min-h-0`}>{children}</div>

        {footer && (
          <div
            className="px-4 py-3 border-t flex items-center justify-end gap-2 shrink-0"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            {footer}
          </div>
        )}
        {resizable && (
          <>
            <div
              className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize"
              onMouseDown={beginResize('e')}
              aria-hidden
            />
            <div
              className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize"
              onMouseDown={beginResize('s')}
              aria-hidden
            />
            <div
              className="absolute bottom-0 right-0 h-3 w-3 cursor-nwse-resize"
              onMouseDown={beginResize('se')}
              aria-hidden
            />
          </>
        )}
      </div>
    </div>
  );
};
