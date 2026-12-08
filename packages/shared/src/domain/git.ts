/** Repository + Git domain types (D5, D10). Every git op shows its result or error (spec). */

export type RepoId = string;

export interface BranchHead {
  /** Branch name, or null when HEAD is detached. */
  branch: string | null;
  oid: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
}

export interface RepoInfo {
  id: RepoId;
  /** Absolute, real path of this checkout's top level. */
  path: string;
  name: string;
  /** True when `path` is a linked worktree; `mainPath` is then the main checkout. */
  isWorktree: boolean;
  mainPath: string;
  head: BranchHead;
}

export interface RecentRepo {
  id: RepoId;
  path: string;
  name: string;
  lastOpenedAt: string;
}

export type GitFileState =
  | 'unmodified'
  | 'modified'
  | 'added'
  | 'deleted'
  | 'renamed'
  | 'copied'
  | 'typechange'
  | 'untracked'
  | 'ignored'
  | 'conflicted';

export type ConflictKind =
  | 'both-modified'
  | 'both-added'
  | 'both-deleted'
  | 'added-by-us'
  | 'added-by-them'
  | 'deleted-by-us'
  | 'deleted-by-them';

export interface GitStatusEntry {
  path: string;
  /** Set for renames/copies. */
  origPath?: string;
  /** State in the index (staged side). */
  index: GitFileState;
  /** State in the working tree (unstaged side). */
  worktree: GitFileState;
  conflict?: ConflictKind;
  submodule?: boolean;
}

export interface GitStatus {
  repoId: RepoId;
  branch: BranchHead;
  entries: GitStatusEntry[];
  counts: { staged: number; unstaged: number; untracked: number; conflicted: number };
  clean: boolean;
  /** ISO time the status was read. */
  at: string;
}

export interface DiffLine {
  kind: 'context' | 'add' | 'del' | 'meta';
  text: string;
  oldNo?: number;
  newNo?: number;
}

export interface DiffHunk {
  /** Stable id within one diff result: used to stage/unstage/discard a single hunk. */
  id: string;
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface GitDiffFile {
  path: string;
  oldPath?: string;
  status: GitFileState;
  binary: boolean;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

export interface GitBranch {
  name: string;
  remote: boolean;
  current: boolean;
  upstream?: string;
  ahead?: number;
  behind?: number;
  lastCommit?: { oid: string; subject: string; date: string };
}

export interface GitCommit {
  oid: string;
  short: string;
  subject: string;
  body?: string;
  author: string;
  email: string;
  date: string;
  parents: string[];
  refs: string[];
}

export interface GitStash {
  index: number;
  ref: string;
  message: string;
  date: string;
}

/** The visible result of a git action (cr-fetched, cr-push-ok, cr-push-err). */
export interface GitOpResult {
  ok: boolean;
  /** The command as shown to the user, e.g. `git push origin feat/x`. */
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  /** Fresh status after the op, when cheap to include. */
  status?: GitStatus;
}

export interface ConflictFile {
  path: string;
  kind: ConflictKind;
  base: string | null;
  ours: string | null;
  theirs: string | null;
  /** Working-tree content with conflict markers. */
  merged: string;
}

export interface WorktreeInfo {
  path: string;
  branch: string | null;
  head: string | null;
  isMain: boolean;
  locked: boolean;
  /** Session that created it (D5), if any. */
  sessionId?: string;
}

export interface FileEntry {
  name: string;
  path: string;
  type: 'file' | 'dir' | 'symlink';
  size?: number;
}

export interface FileContent {
  path: string;
  content: string;
  encoding: 'utf8' | 'base64';
  binary: boolean;
  size: number;
  /** Modification time in ms; pass back to fs.write to detect concurrent edits. */
  mtimeMs: number;
}
