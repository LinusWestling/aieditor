import { useEffect } from 'react';

const FOCUSABLE = 'button,input,textarea,select,a[href],[tabindex]:not([tabindex="-1"])';
const focusable = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (x) => !(x as HTMLButtonElement).disabled && x.offsetParent !== null,
  );

/**
 * Keyboard behaviour for every dialog on the `.veil` backdrop, wherever it is defined: focus moves
 * into a dialog when it opens (its marked field, else the first field, else the first footer
 * button), Tab stays inside the top dialog, and focus goes back to what opened it when it closes.
 */
export function useDialogFocus(): void {
  useEffect(() => {
    const openers = new Map<HTMLElement, HTMLElement | null>();
    let lastOutside: HTMLElement | null = null;
    const veils = () => [...document.querySelectorAll<HTMLElement>('.veil')];
    const inVeil = (el: Element | null) => !!el?.closest('.veil');

    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t !== document.body && !inVeil(t)) lastOutside = t;
    };
    const sync = () => {
      const open = veils();
      for (const v of open) {
        if (openers.has(v)) continue;
        const a = document.activeElement as HTMLElement | null;
        openers.set(v, a && a !== document.body && !inVeil(a) ? a : lastOutside);
        if (v.contains(a)) continue;
        const start =
          v.querySelector<HTMLElement>('[data-autofocus]') ??
          v.querySelector<HTMLElement>('input:not([type=checkbox]):not([type=radio]),textarea,select') ??
          v.querySelector<HTMLElement>('.ft button:not(:disabled)') ??
          focusable(v)[0];
        start?.focus();
      }
      for (const [v, opener] of [...openers]) {
        if (v.isConnected) continue;
        openers.delete(v);
        if (openers.size > 0) continue;
        setTimeout(() => {
          const a = document.activeElement;
          if (opener?.isConnected && (!a || a === document.body)) opener.focus();
        }, 30);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const top = veils().pop();
      if (!top) return;
      const f = focusable(top);
      if (f.length === 0) return;
      const first = f[0] as HTMLElement;
      const last = f[f.length - 1] as HTMLElement;
      const a = document.activeElement;
      if (!top.contains(a)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && a === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && a === last) {
        e.preventDefault();
        first.focus();
      }
    };
    const mo = new MutationObserver(sync);
    mo.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('keydown', onKey, true);
    sync();
    return () => {
      mo.disconnect();
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('keydown', onKey, true);
    };
  }, []);
}
