/** App info and event subscription. */
import { z } from 'zod';
import type { AppInfo } from '../domain/system.ts';
import { def } from './def.ts';
import { empty } from './schemas.ts';

export const appMethods = {
  'app.info': def<AppInfo>()(empty, 'device'),
  'events.subscribe': def<{ topics: string[] }>()(
    z.object({ topics: z.array(z.string()).max(64) }).strict(),
    'device',
  ),
} as const;
