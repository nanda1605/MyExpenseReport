import { type RefObject, useEffect, useRef } from 'react';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [href]';

// Reads the ref when called, not when the effect started.
const focusCurrent = (ref: RefObject<HTMLElement | null>) => ref.current?.focus();

// Keeps the keyboard inside an open modal, and gives focus back when it closes.
// `returnTo` is read at that moment, so the opener can still choose another element.
export function useModalFocus<T extends HTMLElement>(returnTo: RefObject<HTMLElement | null>) {
  const dialog = useRef<T>(null);

  useEffect(() => {
    dialog.current?.querySelector<HTMLElement>('input')?.focus();
    // On the document, because focus may have been lost to the page behind.
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !dialog.current) return;
      const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items[items.length - 1];
      const inside = dialog.current.contains(document.activeElement);
      if (inside && document.activeElement !== (event.shiftKey ? first : last)) return;
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    };
    document.addEventListener('keydown', trap);
    return () => {
      document.removeEventListener('keydown', trap);
      focusCurrent(returnTo);
    };
  }, [returnTo]);

  return dialog;
}
