import type { ModelOption } from '@aieditor/shared';

export function visibleModels(
  models: readonly ModelOption[],
  hidden: ReadonlySet<string>,
  selected?: string | null,
): ModelOption[] {
  return models.filter((model) => model.id === selected || !hidden.has(model.id));
}

/** A matching provider name includes all its visible models. Null omits a nonmatching provider. */
export function filterModelGroup(
  providerLabel: string,
  models: readonly ModelOption[],
  hidden: ReadonlySet<string>,
  selected: string | null | undefined,
  query: string,
): ModelOption[] | null {
  const visible = visibleModels(models, hidden, selected);
  const search = query.trim().toLowerCase();
  if (providerLabel.toLowerCase().includes(search)) return visible;
  const matches = visible.filter(
    ({ id, label }) => id.toLowerCase().includes(search) || label.toLowerCase().includes(search),
  );
  return matches.length ? matches : null;
}

/** Preserve backend order while listing each model ID once per provider. */
export function mergeModelLists(lists: readonly ModelOption[][]): ModelOption[] {
  const models = new Map<string, ModelOption>();
  for (const list of lists) {
    for (const model of list) {
      if (!models.has(model.id)) models.set(model.id, model);
    }
  }
  return [...models.values()];
}

/**
 * Whether picking a model closes the model menu. With an effort control under the list the menu stays
 * open so effort can be set next; a pick that starts a new chat with another harness still closes it.
 */
export function closesOnPick(hasEffort: boolean, startsNewChat: boolean): boolean {
  return startsNewChat || !hasEffort;
}
