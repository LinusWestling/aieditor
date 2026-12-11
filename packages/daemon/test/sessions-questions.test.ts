// AskUserQuestion through the registry: permission.answer passes the answers to the owning backend,
// a skip is said in the chat, and a request that is no question refuses answers.
import type { PermissionResolution } from '@aieditor/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/events.ts';
import { createLogger } from '../src/core/log.ts';
import { LiveSessionRegistry } from '../src/modules/sessions/live.ts';
import { SettingsStore } from '../src/modules/settings/store.ts';
import { eventually } from './support/eventually.ts';
import { fakeBackend } from './support/fakeBackend.ts';
import { tempDir } from './support/tmp.ts';

const QUESTION = {
  question: 'Which station?',
  options: [{ label: 'A' }, { label: 'B' }],
  multiSelect: false,
};

const regs: LiveSessionRegistry[] = [];
// Stop every registry (and its pending writes) before tmp.ts removes the data dirs.
afterAll(async () => {
  await Promise.all(regs.splice(0).map((r) => r.stopAll()));
});

async function rig() {
  const dataDir = await tempDir();
  const settings = new SettingsStore(dataDir);
  await settings.load();
  const bus = new EventBus();
  const resolved: PermissionResolution[] = [];
  bus.onAny((topic, data) => {
    if (topic === 'permission.resolved') resolved.push(data as PermissionResolution);
  });
  const reg = new LiveSessionRegistry({
    dataDir,
    bus,
    log: createLogger('test', true),
    settings,
    env: () => ({}),
  });
  await reg.load();
  regs.push(reg);
  const fb = fakeBackend();
  reg.registerBackend(fb.backend);
  const s = await reg.create({
    repoId: 'r',
    cwd: dataDir,
    provider: 'codex',
    backend: 'codex-acp',
    prompt: 'go',
  });
  await eventually(() => fb.lives.length === 1);
  const live = fb.lives[0];
  if (!live) throw new Error('no CLI');
  const ask = (id: string, questions = true) =>
    live.sink.permission({
      id,
      title: 'Which station?',
      kind: questions ? 'question' : 'shell',
      detail: {},
      options: [
        { id: 'allow_once', kind: 'allow_once', label: 'Submit answers' },
        { id: 'reject_once', kind: 'reject_once', label: 'Skip' },
      ],
      ...(questions ? { questions: [QUESTION] } : {}),
      source: 'claude-hook',
      createdAt: new Date().toISOString(),
    });
  return { reg, live, s, ask, resolved };
}

describe('registry: AskUserQuestion answers', () => {
  it('answerQuestion sends the answers to the backend with the submit option', async () => {
    const r = await rig();
    r.ask('q1');
    expect(r.reg.permissions(r.s.id)[0]?.questions).toEqual([QUESTION]);
    await r.reg.answerQuestion('q1', { 'Which station?': 'B' }, 'device');
    expect(r.live.responses).toEqual([
      { requestId: 'q1', optionId: 'allow_once', answers: { 'Which station?': 'B' } },
    ]);
    expect(r.reg.permissions(r.s.id)).toEqual([]);
    expect(r.resolved).toMatchObject([{ requestId: 'q1', outcome: 'selected', by: 'device' }]);
  });

  it('a skip is said in the chat as a skip, not a denial', async () => {
    const r = await rig();
    r.ask('q2');
    await r.reg.respondPermission('q2', 'reject_once', 'desktop');
    const last = r.reg.items(r.s.id).at(-1);
    expect(last).toMatchObject({ kind: 'system', text: 'You skipped Codex’s question' });
  });

  it('refuses answers for a request that is no question, or is gone', async () => {
    const r = await rig();
    r.ask('p1', false);
    await expect(r.reg.answerQuestion('p1', { x: 'y' }, 'desktop')).rejects.toMatchObject({
      code: 'bad_request',
    });
    await expect(r.reg.answerQuestion('nope', { x: 'y' }, 'desktop')).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(r.live.responses).toEqual([]);
  });
});
