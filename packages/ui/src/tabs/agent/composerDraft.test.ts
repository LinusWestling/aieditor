import { describe, expect, it } from 'vitest';
import { type DraftStorage, readDraft, switchDraft, writeDraft } from './composerDraft.ts';

function mem(): DraftStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

describe('composer drafts', () => {
  it('keeps text per conversation and removes it when emptied (sent)', () => {
    const s = mem();
    writeDraft('a', 'hello', s);
    writeDraft('b', 'other', s);
    expect(readDraft('a', s)).toBe('hello');
    expect(readDraft('b', s)).toBe('other');
    writeDraft('a', '', s);
    expect(readDraft('a', s)).toBe('');
    expect(s.map.size).toBe(1);
  });

  it('ignores a missing key', () => {
    const s = mem();
    writeDraft(undefined, 'x', s);
    expect(s.map.size).toBe(0);
    expect(readDraft(undefined, s)).toBe('');
  });

  it('moves the text to a new key that has no draft of its own', () => {
    const s = mem();
    writeDraft('new:r1', 'task', s);
    expect(switchDraft('new:r1', 'new:r2', 'task', s)).toBe('task');
    expect(readDraft('new:r1', s)).toBe('');
    expect(readDraft('new:r2', s)).toBe('task');
  });

  it("shows the new key's own draft and keeps the old text under the old key", () => {
    const s = mem();
    writeDraft('new:r2', 'saved for r2', s);
    expect(switchDraft('new:r1', 'new:r2', 'typed in r1', s)).toBe('saved for r2');
    expect(readDraft('new:r1', s)).toBe('typed in r1');
  });
});
