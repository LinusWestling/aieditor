import type { ChatItem, ToolCall, ToolKind, ToolStatus } from '@aieditor/shared';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { editState } from '../ToolCard.tsx';
import { elapsed, foldSummary, groupTimeline, makeRel } from './group.ts';
import { Markdown, safeHref } from './Markdown.tsx';

let n = 0;
const at = '2026-12-09T10:00:00.000Z';
const user = (text: string): ChatItem => ({ kind: 'user', id: `u${n++}`, at, text, source: 'desktop' });
const agent = (text: string, streaming = false): ChatItem => ({
  kind: 'agent',
  id: `a${n++}`,
  at,
  text,
  streaming,
});
const tool = (kind: ToolKind, status: ToolStatus = 'completed'): ChatItem => {
  const id = `t${n++}`;
  const toolCall: ToolCall = { id, sessionId: 's', kind, title: kind, status, startedAt: at };
  return { kind: 'tool', id, at, toolCall };
};

describe('groupTimeline', () => {
  it('splits user bubbles and agent turns', () => {
    const b = groupTimeline([user('hi'), agent('hello'), user('more'), agent('ok')]);
    expect(b.map((x) => x.t)).toEqual(['user', 'turn', 'user', 'turn']);
  });

  it('folds finished tool calls and in-between notes of a finished turn, keeps the answer', () => {
    const items = [
      user('go'),
      agent('Let me look.'),
      tool('read'),
      tool('read'),
      agent('Now run it.'),
      tool('execute'),
      tool('edit'),
      agent('Done: **fixed**.'),
    ];
    const [, turn] = groupTimeline(items);
    if (turn?.t !== 'turn') throw new Error('no turn');
    expect(turn.parts.map((p) => p.t)).toEqual(['fold', 'item']);
    const fold = turn.parts[0];
    if (fold?.t !== 'fold') throw new Error('no fold');
    expect(fold.calls).toHaveLength(4);
    expect(fold.items).toHaveLength(6);
    expect(foldSummary(fold.calls).text).toBe('4 tool calls (2 read, 1 shell, 1 edit)');
  });

  it('keeps running and needs-you calls expanded; in a live turn the agent text stays visible', () => {
    const items = [
      user('go'),
      agent('Looking.'),
      tool('read'),
      tool('search'),
      tool('execute', 'running'),
      tool('edit', 'awaiting-permission'),
    ];
    const [, turn] = groupTimeline(items, true);
    if (turn?.t !== 'turn') throw new Error('no turn');
    expect(turn.parts.map((p) => (p.t === 'fold' ? 'fold' : p.item.kind))).toEqual([
      'agent',
      'fold',
      'tool',
      'tool',
    ]);
  });

  it('leaves a lone finished call as its own card', () => {
    const [, turn] = groupTimeline([user('x'), tool('edit'), agent('done')]);
    if (turn?.t !== 'turn') throw new Error('no turn');
    expect(turn.parts.map((p) => p.t)).toEqual(['item', 'item']);
  });

  it('counts failures in the summary', () => {
    const s = foldSummary([
      (tool('read', 'failed') as Extract<ChatItem, { kind: 'tool' }>).toolCall,
      (tool('read') as Extract<ChatItem, { kind: 'tool' }>).toolCall,
    ]);
    expect(s).toEqual({ text: '2 tool calls (2 read)', failed: 1 });
  });
});

describe('makeRel', () => {
  const rel = makeRel(['/Users/me/code/repo', '/Users/me/code/repo.wt/feat']);
  it('strips the checkout and repo root', () => {
    expect(rel('/Users/me/code/repo.wt/feat/src/a.ts')).toBe('src/a.ts');
    expect(rel('Read /Users/me/code/repo/README.md')).toBe('Read README.md');
    expect(rel('cd /Users/me/code/repo && ls')).toBe('cd . && ls');
  });
  it('shortens other home paths to ~', () => {
    expect(rel('cat /Users/me/.zshrc')).toBe('cat ~/.zshrc');
    expect(rel('/home/kim/x')).toBe('~/x');
  });
});

describe('Markdown', () => {
  const html = (text: string) => renderToStaticMarkup(createElement(Markdown, { text }));
  it('renders GFM', () => {
    const out = html(
      '## Title\n\n**Markdown files:** `a.md`\n\n- one\n- [x] two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```ts\nconst x = 1;\n```',
    );
    expect(out).toContain('<h2>Title</h2>');
    expect(out).toContain('<strong>Markdown files:</strong>');
    expect(out).toContain('<code>a.md</code>');
    expect(out).toContain('<ul>');
    expect(out).toContain('<table>');
    expect(out).toContain('const x = 1;');
    expect(out).toContain('Copy');
  });
  it('never renders raw HTML or unsafe links', () => {
    const out = html('<script>alert(1)</script>\n\nhi <img src=x onerror=alert(1)> [x](javascript:alert(1))');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;script&gt;');
    expect(out).not.toContain('javascript:');
    expect(safeHref('https://example.com')).toBe('https://example.com');
    expect(safeHref('file:///etc/passwd')).toBeNull();
  });
});

describe('elapsed', () => {
  it('formats the working timer', () => {
    expect(elapsed(12_400)).toBe('12s');
    expect(elapsed(125_000)).toBe('2m 05s');
    expect(elapsed(3_780_000)).toBe('1h 03m');
    expect(elapsed(-5)).toBe('0s');
  });
});

describe('editState', () => {
  it('says applied only once the call completed', () => {
    expect(editState('awaiting-permission', false, false)).toBe('needs your approval');
    expect(editState('running', false, false)).toBe('applying…');
    expect(editState('failed', false, false)).toBe('not applied');
    expect(editState('completed', false, true)).toBe('applied in worktree');
    expect(editState('completed', true, false)).toBe('reverted');
  });
});
