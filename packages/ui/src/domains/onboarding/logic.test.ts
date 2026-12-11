import { describe, expect, it } from 'vitest';
import { checklist } from './logic.ts';

const none = { repos: 0, agentsReady: 0, sessions: 0, reviewed: false, previewed: false, phone: false };

describe('checklist', () => {
  it('starts with nothing done and points at opening a project', () => {
    const c = checklist(none);
    expect(c.steps.map((s) => s.id)).toEqual(['repo', 'agent', 'task', 'review', 'preview', 'phone']);
    expect([c.done, c.required, c.allDone, c.next]).toEqual([0, 4, false, 'repo']);
  });

  it('counts only the required steps, and skips past done ones to the next', () => {
    const c = checklist({ ...none, repos: 1, agentsReady: 2, phone: true });
    expect([c.done, c.next]).toEqual([2, 'task']);
    expect(c.steps.find((s) => s.id === 'phone')).toMatchObject({ done: true, optional: true });
  });

  it('is all done only when the optional steps are done too', () => {
    const required = { ...none, repos: 1, agentsReady: 1, sessions: 3, reviewed: true };
    expect(checklist(required)).toMatchObject({ done: 4, allDone: false, next: 'preview' });
    expect(checklist({ ...required, previewed: true, phone: true })).toMatchObject({
      allDone: true,
      next: null,
    });
  });
});
