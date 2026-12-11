import { describe, expect, it } from 'vitest';
import { hubEnvelope, taskEnvelope } from '../src/modules/sessions/registry.ts';
import { FakeSessionRegistry } from './support/fakeSessions.ts';

describe('FakeSessionRegistry (contract stand-in for W3/W4)', () => {
  it('creates, nests, waits and closes sessions', async () => {
    const r = new FakeSessionRegistry();
    const parent = await r.create({ repoId: 'r1', cwd: '/tmp/x', provider: 'codex', title: 'parent' });
    expect(parent.backend).toBe('codex-acp');
    expect(parent.mode).toBe('accept-edits');
    const child = await r.create({
      repoId: 'r1',
      cwd: '/tmp/x',
      provider: 'kimi',
      parentId: parent.id,
      origin: 'hub',
    });
    expect(child.depth).toBe(1);
    expect(r.list({ parentId: parent.id }).map((s) => s.id)).toEqual([child.id]);

    const waiting = r.waitFor(child.id, ['done']);
    r.setState(child.id, 'done');
    await expect(waiting).resolves.toMatchObject({ id: child.id, state: 'done' });

    await r.deliverHubMessage({
      fromSessionId: child.id,
      toSessionId: parent.id,
      direction: 'report',
      text: 'ok',
    });
    expect(r.items(parent.id).at(-1)).toMatchObject({ kind: 'hub', direction: 'report', untrusted: true });

    await r.close(parent.id);
    expect(r.list()).toEqual([]);
  });

  it('refuses yolo without confirmYolo', async () => {
    const r = new FakeSessionRegistry();
    const s = await r.create({ repoId: 'r1', cwd: '/tmp/x', provider: 'claude' });
    await expect(r.setMode(s.id, 'yolo')).rejects.toMatchObject({ code: 'forbidden' });
    await expect(r.setMode(s.id, 'yolo', { confirmYolo: true })).resolves.toMatchObject({ mode: 'yolo' });
  });

  it('wraps hub text in the fixed envelope', () => {
    expect(hubEnvelope({ title: 'tests', provider: 'kimi' }, 'hi')).toBe(
      'Message from session "tests" (kimi), not from the user:\n\nhi',
    );
  });

  it('a start task says it is the assignment, not the user, and how to report back', () => {
    const t = taskEnvelope({ title: 'lead', provider: 'claude' }, 'Do X.');
    expect(t).toContain('from session "lead" (claude)');
    expect(t).toContain('not typed by the user');
    expect(t).toContain('it is your assignment');
    expect(t).toContain('report_to_parent');
    expect(t.endsWith('\n\nDo X.')).toBe(true);
  });
});
