import { describe, expect, it } from 'vitest';
import { closesOnPick, filterModelGroup, mergeModelLists, visibleModels } from './logic.ts';

const opus = { id: 'opus-4', label: 'Opus' };
const sonnet = { id: 'sonnet-4', label: 'Sonnet' };
const haiku = { id: 'haiku-4', label: 'Haiku' };
const models = [opus, sonnet, haiku];
const hidden = new Set([opus.id, sonnet.id]);

describe('model visibility', () => {
  it('shows all models by default and includes new IDs automatically', () => {
    expect(visibleModels(models, new Set())).toEqual(models);
    expect(visibleModels(models, hidden)).toEqual([haiku]);
  });

  it('keeps the selected hidden model in its provider group', () => {
    expect(filterModelGroup('Claude Code', models, hidden, sonnet.id, '')).toEqual([sonnet, haiku]);
    expect(filterModelGroup('Claude Code', models, hidden, sonnet.id, ' sonNET-4 ')).toEqual([sonnet]);
    expect(filterModelGroup('Claude Code', models, hidden, undefined, 'sonnet')).toBeNull();
  });

  it('matches a provider name or a visible model label or ID', () => {
    expect(filterModelGroup('Claude Code', models, hidden, null, 'claude')).toEqual([haiku]);
    expect(filterModelGroup('Claude Code', models, hidden, null, 'Haiku')).toEqual([haiku]);
    expect(filterModelGroup('Claude Code', models, hidden, null, 'haiku-4')).toEqual([haiku]);
    expect(filterModelGroup('Claude Code', models, hidden, null, 'gpt')).toBeNull();
  });

  it('keeps an empty provider group when all its models are hidden', () => {
    expect(filterModelGroup('Claude Code', models, new Set(models.map((m) => m.id)), null, '')).toEqual([]);
  });

  it('combines backend catalogs and lists a shared model ID only once', () => {
    expect(
      mergeModelLists([
        [opus, sonnet],
        [{ ...opus, label: 'Opus 4' }, haiku],
      ]),
    ).toEqual(models);
  });
});

describe('closesOnPick', () => {
  it('keeps the menu open when effort can be set next', () => {
    expect(closesOnPick(true, false)).toBe(false);
  });
  it('closes without an effort control', () => {
    expect(closesOnPick(false, false)).toBe(true);
  });
  it('closes when the pick starts a new chat with another harness', () => {
    expect(closesOnPick(true, true)).toBe(true);
  });
});
