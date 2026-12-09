import { describe, expect, it } from 'vitest';
import { allDirIds, ancestorIds, buildTree, rollup, treeOrder, visibleRows } from './tree.ts';

const f = (...paths: string[]) => paths.map((path) => ({ path }));

describe('file tree', () => {
  it('puts folders before files and sorts naturally', () => {
    const t = buildTree(f('b.txt', 'a/z.txt', 'a.txt', 'a/y10.txt', 'a/y2.txt'));
    expect(t.map((n) => n.name)).toEqual(['a', 'a.txt', 'b.txt']);
    const a = t[0];
    expect(a?.kind === 'dir' && a.children.map((c) => c.name)).toEqual(['y2.txt', 'y10.txt', 'z.txt']);
  });

  it('shows an untracked directory entry (`app/`) as a named row, not an empty file', () => {
    const t = buildTree(f('app/', 'src/a.ts'));
    expect(t.map((n) => n.name)).toEqual(['src', 'app/']);
    expect(t[1]?.kind).toBe('file');
  });

  it('compacts single-folder chains like VS Code', () => {
    const t = buildTree(f('src/tabs/agent/A.tsx', 'src/tabs/agent/B.tsx', 'README.md'));
    expect(t.map((n) => n.name)).toEqual(['src/tabs/agent', 'README.md']);
    expect(t[0]?.id).toBe('src/tabs/agent');
  });

  it('does not compact a folder that also holds files or several folders', () => {
    const t = buildTree(f('src/a.ts', 'src/x/b.ts', 'src/y/c.ts'));
    expect(t[0]?.name).toBe('src');
    const names = t[0]?.kind === 'dir' ? t[0].children.map((c) => c.name) : [];
    expect(names).toEqual(['x', 'y', 'a.ts']);
  });

  it('lists files in tree order and finds ancestors', () => {
    const items = f('z.txt', 'a/b/c.txt', 'a/b/d.txt', 'a/e.txt');
    expect(treeOrder(items).map((i) => i.path)).toEqual(['a/b/c.txt', 'a/b/d.txt', 'a/e.txt', 'z.txt']);
    const t = buildTree(items);
    expect(ancestorIds(t, 'a/b/d.txt')).toEqual(['a', 'a/b']);
    expect(ancestorIds(t, 'z.txt')).toEqual([]);
    expect(allDirIds(t)).toEqual(['a', 'a/b']);
  });

  it('shows only rows under open folders', () => {
    const t = buildTree(f('a/b/c.txt', 'a/b/d.txt', 'a/e.txt'));
    const closed = visibleRows(t, () => false);
    expect(closed.map((r) => r.node.name)).toEqual(['a']);
    const open = visibleRows(t, () => true);
    expect(open.map((r) => [r.node.name, r.depth, r.parent])).toEqual([
      ['a', 0, null],
      ['b', 1, 'a'],
      ['c.txt', 2, 'a/b'],
      ['d.txt', 2, 'a/b'],
      ['e.txt', 1, 'a'],
    ]);
  });

  it('rolls statuses up', () => {
    const files = [{ c: 'A' }, { c: 'M' }, { c: 'A' }, { c: 'D' }];
    expect(rollup(files, (x) => x.c)).toEqual([
      ['M', 1],
      ['A', 2],
      ['D', 1],
    ]);
  });
});
