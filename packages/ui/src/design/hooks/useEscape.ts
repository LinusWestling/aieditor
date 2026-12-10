import { useEffect, useRef } from 'react';

/**
 * The open layers that close on Escape (modals, popovers, menus), oldest first. Only the newest one
 * gets the key, so Escape in a popover inside a modal closes the popover and leaves the modal.
 */
export function createEscapeStack() {
  const layers: Array<() => void> = [];
  return {
    /** Add a layer on top; the returned function removes it. */
    push(run: () => void): () => void {
      layers.push(run);
      return () => {
        const i = layers.lastIndexOf(run);
        if (i >= 0) layers.splice(i, 1);
      };
    },
    /** Run the top layer for an Escape; true when one took it. */
    handle(key: string): boolean {
      const top = layers.at(-1);
      if (key !== 'Escape' || !top) return false;
      top();
      return true;
    },
    get size() {
      return layers.length;
    },
  };
}

const stack = createEscapeStack();

/** An Escape for the layers: not the one that cancels an IME composition (e.g. in a filter box). */
export const isLayerEscape = (e: Pick<KeyboardEvent, 'key' | 'isComposing'>): boolean =>
  e.key === 'Escape' && !e.isComposing;

// Capture phase, and the key stops here: with the terminal focused (native Claude) xterm would
// otherwise swallow Escape and send it to the agent, interrupting its turn.
const onKey = (e: KeyboardEvent) => {
  if (!isLayerEscape(e) || stack.size === 0) return;
  e.stopPropagation();
  e.preventDefault();
  stack.handle(e.key);
};

/**
 * Call `onEscape` when Escape is pressed while `active`. Layers stack: the most recently activated
 * one wins. `onEscape` need not be stable.
 */
export function useEscape(onEscape: () => void, active = true): void {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const remove = stack.push(() => latest.current());
    if (stack.size === 1) document.addEventListener('keydown', onKey, true);
    return () => {
      remove();
      if (stack.size === 0) document.removeEventListener('keydown', onKey, true);
    };
  }, [active]);
}
