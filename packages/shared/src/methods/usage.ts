/** Usage (D30). */
import { z } from 'zod';
import type { ProviderUsage } from '../domain/usage.ts';
import { def } from './def.ts';
import { empty, providerId } from './schemas.ts';

export const usageMethods = {
  'usage.snapshot': def<ProviderUsage[]>()(empty, 'device'),
  'usage.refresh': def<ProviderUsage[]>()(z.object({ provider: providerId.optional() }).strict(), 'device'),
} as const;
