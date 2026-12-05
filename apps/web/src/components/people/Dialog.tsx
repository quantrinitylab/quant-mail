'use client';

/** Small modal dialog used by the People module (editor, delete confirmation). */
import { X } from 'lucide-react';
import { useId, useRef, type ReactNode } from 'react';
import { useDialogFocus } from '../../lib/use-dialog-focus';

interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** Clicking the dimmed backdrop closes the dialog. Off for forms so typing is never lost. */
  dismissOnBackdrop?: boolean;
}

export default function Dialog({
  title,
  onClose,
  children,
  footer,
  wide = false,
  dismissOnBackdrop = true,
}: DialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(panelRef, onClose, 'input, textarea, select, button.qp-primary');

  return (
    <div
      className="qp-overlay"
      onMouseDown={(event) => {
        if (dismissOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={`qp-dialog${wide ? ' qp-dialog-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="qp-dialog-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="qp-icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        <div className="qp-dialog-body">{children}</div>
        {footer ? <footer className="qp-dialog-foot">{footer}</footer> : null}
      </div>
    </div>
  );
}
