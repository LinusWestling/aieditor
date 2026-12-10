/** App settings. */
import { z } from 'zod';
import type { Settings } from '../domain/system.ts';
import { def } from './def.ts';
import { empty } from './schemas.ts';

export const settingsMethods = {
  'settings.get': def<Settings>()(empty, 'device'),
  'settings.set': def<Settings>()(z.object({ patch: z.record(z.string(), z.unknown()) }).strict(), 'desktop'),
} as const;
