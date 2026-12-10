import { describe, expect, it } from 'vitest';
import { PROVIDER_IDS } from './domain/agents.ts';
import { HUB_TOOLS } from './hubTools.ts';

describe('HUB_TOOLS', () => {
  it('spawn_session names exactly the providers it accepts', () => {
    const listed = /provider \(([^)]*)\)/.exec(HUB_TOOLS.spawn_session.description)?.[1].split(', ');
    expect(listed).toEqual([...PROVIDER_IDS]);
  });
});
