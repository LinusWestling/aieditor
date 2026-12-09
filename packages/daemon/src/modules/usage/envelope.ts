import { z } from 'zod';

/**
 * The generic usage envelope (see README.md). The mock agent (W0) emits exactly this through the
 * ACP persona channel; a real adapter may too. This is the single schema; import the type from here.
 * Times (`resetsAt`) may be ISO strings or Unix seconds/milliseconds.
 */
const time = z.union([z.string(), z.number()]);

export const usageEnvelopeSchema = z.object({
  kind: z.literal('usage'),
  windows: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        /** 0-100, or null when the CLI did not report it. */
        usedPct: z.number().nullable(),
        resetsAt: time.optional(),
      }),
    )
    .optional(),
  context: z.object({ usedTokens: z.number(), limitTokens: z.number().optional() }).optional(),
  cache: z.enum(['warm', 'cold']).optional(),
  /** Shown only for API-key logins (D35). `session` is this session's spend. */
  spend: z
    .object({
      session: z.number().optional(),
      today: z.number().optional(),
      month: z.number().optional(),
      budget: z.number().optional(),
      currency: z.string(),
    })
    .optional(),
  /** A limit the CLI says is hit. `message` is the CLI's own text. */
  limitHit: z
    .object({ windowId: z.string().optional(), resetsAt: time.optional(), message: z.string().optional() })
    .optional(),
});

export type UsageEnvelope = z.input<typeof usageEnvelopeSchema>;
