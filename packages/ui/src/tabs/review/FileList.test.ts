import type { GitStatusEntry } from '@aieditor/shared';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { treeOrder } from '../../domains/git/tree.ts';
import { changedFiles } from './changes.ts';
import { ChangesList } from './FileList.tsx';

const edited = (path: string): GitStatusEntry => ({ path, index: 'unmodified', worktree: 'modified' });
const counts = { staged: 1, unstaged: 1, untracked: 0, conflicted: 0 };

function render(entries: GitStatusEntry[], bulk?: 'stage' | 'unstage') {
  return renderToStaticMarkup(
    createElement(ChangesList, {
      tree: false,
      items: changedFiles(entries, ''),
      counts,
      staged: undefined,
      unstaged: undefined,
      sel: { path: 'a.txt', side: 'staged' },
      bulk,
      onSelect: () => {},
      onStage: () => {},
      onUnstage: () => {},
      onBulk: () => {},
    }),
  );
}

describe('review staging list', () => {
  it('keeps the same paths in flat and folder order when staging changes', () => {
    const before = [edited('src/b.txt'), edited('a.txt')];
    const after: GitStatusEntry[] = [
      { path: 'src/b.txt', index: 'modified', worktree: 'unmodified' },
      { path: 'a.txt', index: 'modified', worktree: 'modified' },
    ];
    const paths = (html: string) => [...html.matchAll(/data-path="([^"]+)"/g)].map((match) => match[1]);
    expect(paths(render(before))).toEqual(['a.txt', 'src/b.txt']);
    expect(paths(render(after))).toEqual(paths(render(before)));
    const inTree = (entries: GitStatusEntry[]) =>
      treeOrder(changedFiles(entries, '')).map((item) => item.path);
    expect(inTree(after)).toEqual(inTree(before));
    expect(render(after)).toContain('aria-checked="mixed"');
  });

  it.each([
    ['stage', 'Staging…'],
    ['unstage', 'Unstaging…'],
  ] as const)('shows pending feedback during bulk %s', (action, label) => {
    const html = render([edited('a.txt')], action);
    expect(html).toContain(label);
    expect(html).toMatch(/data-testid="stage-all"[^>]+disabled/);
    expect(html).toMatch(/data-testid="unstage-all"[^>]+disabled/);
    expect(html).toContain('aria-busy="true"');
  });
});
