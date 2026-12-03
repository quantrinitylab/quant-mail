'use client';

/** Small shared UI pieces for the calendar module: modal shell and anchored popovers. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';

export function useOutsideClose(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void, ignore?: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (ref.current?.contains(t)) return;
      if (ignore?.current?.contains(t)) return;
      onClose();
    };
    const id = window.setTimeout(() => document.addEventListener('pointerdown', onDown), 0);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open, onClose, ref, ignore]);
}

export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatch(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [query]);
  return match;
}

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  /** Extra header content, right of the title. */
  headerExtra?: ReactNode;
}

export function Modal({ title, onClose, children, footer, className, headerExtra }: ModalProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = boxRef.current?.querySelector<HTMLElement>('[data-autofocus], input, select, textarea, button');
    first?.focus();
    return () => prev?.focus?.();
  }, []);
  return (
    <div
      className="qm-cal-overlay"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={boxRef}
        className={`qm-cal-modal ${className ?? ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <header className="qm-cal-modal-head">
          <h2>{title}</h2>
          {headerExtra}
          <button type="button" className="qm-cal-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="qm-cal-modal-body">{children}</div>
        {footer ? <footer className="qm-cal-modal-foot">{footer}</footer> : null}
      </div>
    </div>
  );
}

/** Positions a fixed popover next to an anchor rect, clamped to the viewport. */
export function usePopoverPosition(anchor: DOMRect | null, popRef: RefObject<HTMLElement | null>, gap = 8): CSSProperties {
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => {
    const el = popRef.current;
    if (!anchor || !el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = anchor.right + gap;
    if (left + w > vw - 8) left = anchor.left - gap - w;
    if (left < 8) left = Math.max(8, Math.min(vw - w - 8, anchor.left));
    let top = anchor.top;
    if (top + h > vh - 8) top = vh - h - 8;
    if (top < 8) top = 8;
    setStyle({ left, top, visibility: 'visible' });
  }, [anchor, popRef, gap]);
  return style;
}

interface MenuProps {
  anchorRef: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  align?: 'left' | 'right';
  className?: string;
}

/** Dropdown menu below an anchor button. */
export function Menu({ anchorRef, open, onClose, children, align = 'left', className }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  useOutsideClose(ref, open, onClose, anchorRef);
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => {
    if (!open) return;
    const a = anchorRef.current?.getBoundingClientRect();
    const el = ref.current;
    if (!a || !el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = align === 'right' ? a.right - w : a.left;
    left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
    let top = a.bottom + 4;
    if (top + h > window.innerHeight - 8) top = Math.max(8, a.top - h - 4);
    setPos({ left, top, visibility: 'visible' });
  }, [open, anchorRef, align]);
  if (!open) return null;
  return (
    <div
      ref={ref}
      className={`qm-cal-menu ${className ?? ''}`}
      role="menu"
      style={pos}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
          anchorRef.current?.focus();
        }
      }}
    >
      {children}
    </div>
  );
}
