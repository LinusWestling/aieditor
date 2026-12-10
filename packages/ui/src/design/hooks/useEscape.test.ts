import { describe, expect, it } from 'vitest';
import { createEscapeStack, isLayerEscape } from './useEscape.ts';

describe('createEscapeStack', () => {
  it('gives Escape only to the newest layer', () => {
    const s = createEscapeStack();
    const hits: string[] = [];
    s.push(() => hits.push('modal'));
    const removePop = s.push(() => hits.push('popover'));
    expect(s.handle('Escape')).toBe(true);
    expect(hits).toEqual(['popover']);
    removePop();
    s.handle('Escape');
    expect(hits).toEqual(['popover', 'modal']);
  });

  it('ignores other keys and an empty stack', () => {
    const s = createEscapeStack();
    expect(s.handle('Escape')).toBe(false);
    let n = 0;
    s.push(() => n++);
    expect(s.handle('Enter')).toBe(false);
    expect(n).toBe(0);
  });

  it('removes the right layer when an older one closes first', () => {
    const s = createEscapeStack();
    const hits: string[] = [];
    const removeA = s.push(() => hits.push('a'));
    s.push(() => hits.push('b'));
    removeA();
    removeA();
    expect(s.size).toBe(1);
    s.handle('Escape');
    expect(hits).toEqual(['b']);
  });
});

describe('isLayerEscape', () => {
  it('leaves an Escape that ends an IME composition to the input', () => {
    expect(isLayerEscape({ key: 'Escape', isComposing: false })).toBe(true);
    expect(isLayerEscape({ key: 'Escape', isComposing: true })).toBe(false);
    expect(isLayerEscape({ key: 'Enter', isComposing: false })).toBe(false);
  });
});
