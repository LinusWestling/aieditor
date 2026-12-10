/** Param schemas used by more than one domain table. */
import { z } from 'zod';
import { APPROVAL_MODES, BACKEND_IDS, EFFORT_ID_RE, PROVIDER_IDS } from '../domain/agents.ts';

export const repoId = z.string().min(1).max(64);
export const sessionId = z.string().min(1).max(128);
/** Repo-relative path. The daemon additionally resolves and confines it to the checkout. */
export const relPath = z.string().min(1).max(4096);
export const gitRef = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[^\s~^:?*[\\]+$/, 'invalid ref')
  .refine((s) => !s.startsWith('-'), 'ref may not start with -');
export const approvalMode = z.enum(APPROVAL_MODES);
export const effortId = z.string().regex(EFFORT_ID_RE, 'not an effort level');
export const providerId = z.enum(PROVIDER_IDS);
export const backendId = z.enum(BACKEND_IDS);
export const empty = z.object({}).strict();
export const repoOnly = z.object({ repoId }).strict();
