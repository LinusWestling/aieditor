import { EFFORT_ID_RE, type ModelOption } from '@aieditor/shared';
import type { EffortInfo } from '../backend.ts';
import type { AcpSessionSetup } from './types.ts';

/** Models from session/new or an update: the `model` config option (ACP), else the unstable `models` field. */
export function readModels(setup: Pick<AcpSessionSetup, 'configOptions' | 'models'>): {
  models: ModelOption[];
  current?: string;
  configId?: string;
} {
  const opt = setup.configOptions?.find((o) => o.category === 'model' && o.type !== 'boolean');
  if (opt?.options) {
    const models = opt.options.flatMap((o) =>
      ('group' in o ? o.options : [o]).map((x) => ({ id: x.value, label: x.name ?? x.value })),
    );
    return {
      models,
      configId: opt.id,
      ...(typeof opt.currentValue === 'string' ? { current: opt.currentValue } : {}),
    };
  }
  const m = setup.models;
  if (m?.availableModels?.length) {
    return {
      models: m.availableModels.map((x) => ({ id: x.modelId, label: x.name ?? x.modelId })),
      ...(m.currentModelId ? { current: m.currentModelId } : {}),
    };
  }
  return { models: [] };
}

/** Effort names in rising order, across CLIs (Kimi's `on` sits between low and medium). */
export const EFFORT_RANK = ['none', 'off', 'minimal', 'low', 'on', 'medium', 'high', 'xhigh', 'max', 'ultra'];

/**
 * The level to ask for: the one asked when the model offers it, else the closest it does offer, the
 * cheaper one on a tie (never a silent jump to the most expensive). Unknown names stay as asked.
 */
export function nearestEffort(asked: string, offered: string[]): string {
  if (offered.length === 0 || offered.includes(asked)) return asked;
  const r = EFFORT_RANK.indexOf(asked);
  const ranked = offered.filter((o) => EFFORT_RANK.includes(o));
  if (r < 0 || ranked.length === 0) return asked;
  return ranked.reduce((best, o) => {
    const d = Math.abs(EFFORT_RANK.indexOf(o) - r);
    const bd = Math.abs(EFFORT_RANK.indexOf(best) - r);
    return d < bd || (d === bd && EFFORT_RANK.indexOf(o) < EFFORT_RANK.indexOf(best)) ? o : best;
  });
}

/**
 * Reasoning-effort levels from the `thought_level` config option (ACP's category for it). Whatever the agent
 * calls them, we pass its own values back; only values that look like plain ids are offered. Null: none.
 */
export function readEfforts(
  setup: Pick<AcpSessionSetup, 'configOptions'>,
): (EffortInfo & { configId: string; current?: string }) | null {
  const opt = setup.configOptions?.find((o) => o.category === 'thought_level' && o.type !== 'boolean');
  if (!opt?.options) return null;
  const efforts = opt.options
    .flatMap((o) => ('group' in o ? o.options : [o]).map((x) => x.value))
    .filter((v) => EFFORT_ID_RE.test(v));
  if (!efforts.length) return null;
  return {
    efforts,
    configId: opt.id,
    ...(typeof opt.currentValue === 'string' ? { current: opt.currentValue, default: opt.currentValue } : {}),
  };
}
