/** Pure folder-tree model for the file lists (changed files, vs-base, file browser). */

export interface TreeFileNode<T> {
  kind: 'file';
  /** Full repo-relative path (also the node id). */
  id: string;
  name: string;
  item: T;
}

export interface TreeDirNode<T> {
  kind: 'dir';
  /** Full path of the deepest folder of a compacted chain (also the node id). */
  id: string;
  /** Display name: `src` or, for a compacted chain, `src/tabs/agent`. */
  name: string;
  children: Array<TreeNode<T>>;
  /** Every file below this folder, in tree order. */
  files: T[];
}

export type TreeNode<T> = TreeFileNode<T> | TreeDirNode<T>;

interface RawDir<T> {
  name: string;
  path: string;
  dirs: Map<string, RawDir<T>>;
  files: Array<TreeFileNode<T>>;
}

/** Folders first, then files, each A→Z (case-insensitive, numeric-aware), like most IDEs. */
const cmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/**
 * Build the tree. Folders that hold exactly one folder and nothing else are merged into one row
 * (`src/tabs/agent`), as VS Code does with "compact folders".
 */
export function buildTree<T extends { path: string }>(items: readonly T[]): Array<TreeNode<T>> {
  const root: RawDir<T> = { name: '', path: '', dirs: new Map(), files: [] };
  for (const item of items) {
    // Git reports an untracked nested repo or directory as `app/`: a single entry named `app/`, not a folder holding "".
    const isDir = item.path.endsWith('/');
    const parts = (isDir ? item.path.slice(0, -1) : item.path).split('/');
    let dir = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i] as string;
      let next = dir.dirs.get(part);
      if (!next) {
        next = { name: part, path: dir.path ? `${dir.path}/${part}` : part, dirs: new Map(), files: [] };
        dir.dirs.set(part, next);
      }
      dir = next;
    }
    dir.files.push({
      kind: 'file',
      id: item.path,
      name: `${parts[parts.length - 1]}${isDir ? '/' : ''}`,
      item,
    });
  }
  const convert = (d: RawDir<T>): Array<TreeNode<T>> => {
    const dirs: Array<TreeDirNode<T>> = [...d.dirs.values()]
      .sort((a, b) => cmp(a.name, b.name))
      .map((child) => {
        let cur = child;
        let name = child.name;
        while (cur.files.length === 0 && cur.dirs.size === 1) {
          cur = cur.dirs.values().next().value as RawDir<T>;
          name = `${name}/${cur.name}`;
        }
        const children = convert(cur);
        return { kind: 'dir', id: cur.path, name, children, files: collect(children) };
      });
    const files = [...d.files].sort((a, b) => cmp(a.name, b.name));
    return [...dirs, ...files];
  };
  return convert(root);
}

function collect<T>(nodes: Array<TreeNode<T>>): T[] {
  const out: T[] = [];
  for (const n of nodes) {
    if (n.kind === 'file') out.push(n.item);
    else out.push(...n.files);
  }
  return out;
}

/** Items in the order the tree shows them (used so J/K walk the list the way the eye does). */
export const treeOrder = <T extends { path: string }>(items: readonly T[]): T[] => collect(buildTree(items));

export interface VisibleRow<T> {
  node: TreeNode<T>;
  depth: number;
  /** Id of the parent folder row, or null at the top level. */
  parent: string | null;
}

/** Rows that are on screen given which folders are open. */
export function visibleRows<T>(
  nodes: Array<TreeNode<T>>,
  isOpen: (id: string) => boolean,
  depth = 0,
  parent: string | null = null,
  out: Array<VisibleRow<T>> = [],
): Array<VisibleRow<T>> {
  for (const node of nodes) {
    out.push({ node, depth, parent });
    if (node.kind === 'dir' && isOpen(node.id)) visibleRows(node.children, isOpen, depth + 1, node.id, out);
  }
  return out;
}

/** Folder ids from the top down to (not including) the file at `path`; empty if it isn't in the tree. */
export function ancestorIds<T>(nodes: Array<TreeNode<T>>, path: string): string[] {
  const walk = (list: Array<TreeNode<T>>, trail: string[]): string[] | null => {
    for (const n of list) {
      if (n.kind === 'file') {
        if (n.id === path) return trail;
      } else {
        const r = walk(n.children, [...trail, n.id]);
        if (r) return r;
      }
    }
    return null;
  };
  return walk(nodes, []) ?? [];
}

export function allDirIds<T>(nodes: Array<TreeNode<T>>, out: string[] = []): string[] {
  for (const n of nodes) {
    if (n.kind === 'dir') {
      out.push(n.id);
      allDirIds(n.children, out);
    }
  }
  return out;
}

/** Count of files per status class (M / A / D / …) below a folder, for the roll-up badge. */
export function rollup<T>(files: readonly T[], cls: (f: T) => string): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const f of files) {
    const c = cls(f);
    m.set(c, (m.get(c) ?? 0) + 1);
  }
  const order = ['M', 'A', 'D'];
  return [...m.entries()].sort((a, b) => {
    const ia = order.indexOf(a[0]);
    const ib = order.indexOf(b[0]);
    return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib);
  });
}
