/** Skills and instruction files. */
import { z } from 'zod';
import type { InstructionFileInfo, SkillInfo } from '../domain/system.ts';
import { def } from './def.ts';
import { repoId, repoOnly } from './schemas.ts';

export const skillMethods = {
  'skills.list': def<SkillInfo[]>()(z.object({ repoId: repoId.optional() }).strict(), 'device'),
  /** Link one skill folder into the checkout's `.claude/skills` (a symlink; junction on Windows). Never overwrites a real folder. */
  'skills.link': def<SkillInfo[]>()(
    z
      .object({ repoId: repoId.optional(), name: z.string().min(1).max(64), scope: z.enum(['user', 'repo']) })
      .strict(),
    'desktop',
  ),
  'skills.unlink': def<SkillInfo[]>()(
    z
      .object({ repoId: repoId.optional(), name: z.string().min(1).max(64), scope: z.enum(['user', 'repo']) })
      .strict(),
    'desktop',
  ),
  'skills.instructions': def<InstructionFileInfo[]>()(repoOnly, 'device'),
  /** Apply the proposed import line to CLAUDE.md or GEMINI.md of the repo, after the UI showed the diff. */
  'skills.instructions.fix': def<InstructionFileInfo[]>()(
    z.object({ repoId, file: z.enum(['CLAUDE.md', 'GEMINI.md']) }).strict(),
    'desktop',
  ),
} as const;
