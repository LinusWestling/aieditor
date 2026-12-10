/** The shape of one RPC method; the domain tables next to this file are composed in `../methods.ts`. */
import type { z } from 'zod';

export type Access = 'device' | 'desktop';

export interface MethodDef<P extends z.ZodType, R> {
  params: P;
  access: Access;
  /** Phantom: never set at runtime. */
  readonly __result?: R;
}

export const def =
  <R>() =>
  <P extends z.ZodType>(params: P, access: Access): MethodDef<P, R> => ({ params, access });
