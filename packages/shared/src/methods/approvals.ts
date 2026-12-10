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
} as const;
