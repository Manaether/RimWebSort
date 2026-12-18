import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';

interface ActionMenuProps {
  label: string;
  icon: LucideIcon;
  compact?: boolean;
  children: ReactNode;
}

// Native popovers stay above the virtualized lists and handle Escape and outside clicks.
export function ActionMenu({ label, icon: Icon, compact, children }: ActionMenuProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const dismiss = () => menu.current?.hidePopover();
    const onScroll = (event: Event) => {
      if (event.target !== menu.current) dismiss();
    };
    window.addEventListener('resize', dismiss);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', dismiss);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  return (
    <>
      <button type="button" ref={trigger} popoverTarget={id} className="tool-button"
        title={label} aria-label={label}>
        <Icon size={15} />
        {!compact && <>{label}<ChevronDown size={12} /></>}
      </button>
      <div id={id} ref={menu} popover="auto" className="action-menu" role="group" aria-label={label}
        onToggle={event => setOpen(event.newState === 'open')}
        onBeforeToggle={event => {
          if (event.newState !== 'open' || !trigger.current) return;
          const rect = trigger.current.getBoundingClientRect();
          const above = rect.top > window.innerHeight - rect.bottom && window.innerHeight - rect.bottom < 300;
          const style = event.currentTarget.style;
          const width = Math.min(224, window.innerWidth - 16);
          style.width = `${width}px`;
          style.left = `clamp(8px, ${compact ? rect.right - width : rect.left}px, 100vw - ${width + 8}px)`;
          style.top = above ? 'auto' : `${rect.bottom + 5}px`;
          style.bottom = above ? `${window.innerHeight - rect.top + 5}px` : 'auto';
          style.maxHeight = `${(above ? rect.top : window.innerHeight - rect.bottom) - 13}px`;
        }}
        onBlur={event => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)
            && event.relatedTarget !== trigger.current) event.currentTarget.hidePopover();
        }}
      >
        {children}
      </div>
    </>
  );
}

interface ActionProps {
  icon: LucideIcon;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  danger?: boolean;
}

export function Action({ icon: Icon, children, onClick, disabled, title, danger }: ActionProps) {
  return (
    <button type="button" title={title} disabled={disabled}
      className={danger ? 'text-[var(--danger)]' : undefined}
      onClick={event => {
        event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover();
        onClick();
      }}>
      <Icon size={15} />
      {children}
    </button>
  );
}
