'use client';

import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Modal focus handling: moves focus into the panel on mount, closes on Escape,
 * keeps Tab inside the panel, and returns focus to the opener on unmount.
 */
export function useDialogFocus(
  panelRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  initialFocusSelector = 'input, textarea, select',
): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const first = panel?.querySelector<HTMLElement>(initialFocusSelector);
    (first ?? panel)?.focus();

    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      const head = focusable[0];
      const tail = focusable[focusable.length - 1];
      if (!head || !tail) {
        event.preventDefault();
        return;
      }
      const activeEl = document.activeElement;
      if (event.shiftKey && (activeEl === head || activeEl === panel)) {
        event.preventDefault();
        tail.focus();
      } else if (!event.shiftKey && activeEl === tail) {
        event.preventDefault();
        head.focus();
      } else if (activeEl && !panel.contains(activeEl)) {
        event.preventDefault();
        head.focus();
      }
    }

    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      previous?.focus?.();
    };
    // Runs once per mount; onClose is read through a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
