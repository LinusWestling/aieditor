import type { SkillInfo } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { skillInsert, slashMatches, slashQuery } from './SlashMenu.tsx';

const sk = (name: string, o: Partial<SkillInfo> = {}): SkillInfo => ({
  name,
  description: '',
  scope: 'user',
  path: `/s/${name}`,
  linkedInto: ['claude', 'codex', 'gemini', 'kimi'],
  claude: 'linked',
  ...o,
});

describe('the / menu', () => {
  it('opens only while the box is a single /word', () => {
    expect(slashQuery('/')).toBe('');
    expect(slashQuery('/Rel')).toBe('rel');
    expect(slashQuery('/cloudflare:wr')).toBe('cloudflare:wr');
    expect(slashQuery('/release now')).toBeNull();
    expect(slashQuery('fix /this')).toBeNull();
  });

  it('lists what reaches the agent, name matches first, then descriptions', () => {
    const list = [
      sk('notes', { description: 'Write release notes' }),
      sk('release', {}),
      sk('shot', { source: 'claude', linkedInto: ['claude'] }),
      sk('wrangler', { source: 'plugin', plugin: 'cloudflare', linkedInto: ['claude'] }),
    ];
    expect(slashMatches(list, 'claude', 'rel').map((s) => s.name)).toEqual(['release', 'notes']);
    expect(slashMatches(list, 'codex', '').map((s) => s.name)).toEqual(['notes', 'release']);
    expect(slashMatches(list, 'claude', 'cloudflare:').map((s) => s.name)).toEqual(['wrangler']);
  });

  it('Claude gets a slash command, other agents are asked to use the skill', () => {
    expect(skillInsert(sk('release'), 'claude')).toBe('/release ');
    expect(skillInsert(sk('wrangler', { source: 'plugin', plugin: 'cloudflare' }), 'claude')).toBe(
      '/cloudflare:wrangler ',
    );
    expect(skillInsert(sk('release'), 'codex')).toBe('Use the release skill: ');
  });
});
