'use client';

import { X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useDialogFocus } from '@/lib/use-dialog-focus';

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  /** Uses the danger button style for destructive actions. */
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

/** Small confirmation modal built on the mail `overlay` / `modal` styles. */
export default function ConfirmDialog({ title, message, confirmLabel, danger = false, onConfirm, onCancel }: ConfirmDialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const cancel = () => {
    if (!busyRef.current) onCancel();
  };
  // Initial focus goes to Cancel so Enter never confirms a destructive action by accident.
  useDialogFocus(panelRef, cancel, 'button[data-confirm-cancel]');

  const confirm = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && cancel()}>
      <div ref={panelRef} tabIndex={-1} className="modal narrow" role="alertdialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <h2 className="modal-title" id={titleId}>
            {title}
          </h2>
          <button type="button" className="btn ghost" onClick={cancel} aria-label="Close" disabled={busy}>
            <X size={14} aria-hidden />
          </button>
        </div>
        <div className="modal-body">
          <p>{message}</p>
        </div>
        <div className="modal-foot">
          <button type="button" className={`btn ${danger ? 'danger' : 'primary'}`} onClick={() => void confirm()} disabled={busy}>
            {busy ? <span className="spinner" aria-hidden /> : null}
            {confirmLabel}
          </button>
          <span className="act-spacer" />
          <button type="button" className="btn ghost" data-confirm-cancel onClick={cancel} disabled={busy}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
