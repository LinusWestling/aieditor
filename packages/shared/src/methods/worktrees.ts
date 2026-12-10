/** Worktrees (D5). */
import { z } from 'zod';
import type { GitOpResult, WorktreeInfo } from '../domain/git.ts';
import { def } from './def.ts';
import { gitRef, repoId, repoOnly } from './schemas.ts';

export const worktreeMethods = {
  'worktree.list': def<WorktreeInfo[]>()(repoOnly, 'device'),
  'worktree.create': def<WorktreeInfo>()(
    z.object({ repoId, branch: gitRef, from: gitRef.optional() }).strict(),
    'desktop',
  ),
  'worktree.remove': def<GitOpResult>()(
    z
      .object({
        repoId,
        path: z.string().min(1).max(4096),
        force: z.boolean().optional(),
        /** Also delete the worktree's branch (Discard worktree…). */
        deleteBranch: z.boolean().optional(),
      })
      .strict(),
    'desktop',
  ),
} as const;
