/** Approvals (D7, D9). */
import { z } from 'zod';
import type { PermissionRequest } from '../domain/approvals.ts';
import { def } from './def.ts';
import { sessionId } from './schemas.ts';

export const approvalMethods = {
  'permission.list': def<PermissionRequest[]>()(
    z.object({ sessionId: sessionId.optional() }).strict(),
    'device',
  ),
  'permission.respond': def<null>()(
    z
      .object({
        requestId: z.string(),
        optionId: z.string(),
        /** A deny the user will explain in their next message ("Deny with note…"). */
        note: z.boolean().optional(),
      })
      .strict(),
    'device',
  ),
  /** Answer an AskUserQuestion request (`questions` set): question text → answer. */
  'permission.answer': def<null>()(
    z
      .object({
        requestId: z.string(),
        answers: z.record(z.string().max(1000), z.string().max(10_000)),
      })
      .strict(),
    'device',
  ),
} as const;
