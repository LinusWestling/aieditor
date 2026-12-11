import { readFile, stat } from 'node:fs/promises';
import { METHODS } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/events.ts';
import { createLogger } from '../src/core/log.ts';
import { Router } from '../src/core/router.ts';
import { MAX_PROMPT_CHARS, planInjection, sanitizePrompt } from '../src/modules/agents/claude-native/gate.ts';
import { LiveSessionRegistry } from '../src/modules/sessions/live.ts';
import { INLINE_PROMPT_MAX, pastesDir } from '../src/modules/sessions/longPrompt.ts';
import { SettingsStore } from '../src/modules/settings/store.ts';
import { eventually } from './support/eventually.ts';
import { type FakeLive, fakeBackend } from './support/fakeBackend.ts';
import { tempDir } from './support/tmp.ts';

/** A realistic Android crash log: ANSI colours, tabs, CRLF, a NUL, emoji, a very long line; ~300 KB. */
function crashLog(): string {
  const lines: string[] = ['Why does the app crash on start? Log below:', ''];
  for (let i = 0; lines.join('\n').length < 300_000; i++) {
    lines.push(
      `12-11 10:${String(i % 60).padStart(2, '0')}:01.123  4321  4321 \x1b[31mE AndroidRuntime\x1b[0m: FATAL EXCEPTION: main\r`,
      '\tat com.example.app.MainActivity.onCreate(MainActivity.kt:42)\r',
      `\tat android.app.Activity.performCreate(Activity.java:8000) 🔥 ${'x'.repeat(i % 7 === 0 ? 5_000 : 10)}`,
    );
  }
  lines.push('Caused by: java.lang.NullPointerException\x00 \u0007 end 😀');
  return lines.join('\n');
}

async function rig() {
  const dataDir = await tempDir();
  const settings = new SettingsStore(dataDir);
  await settings.load();
  const reg = new LiveSessionRegistry({
    dataDir,
    bus: new EventBus(),
    log: createLogger('test', true),
    settings,
    env: () => ({}),
  });
  await reg.load();
  const fb = fakeBackend();
  reg.registerBackend(fb.backend);
  return { reg, fb, dataDir };
}

describe('pasting a long crash log', () => {
  const log = crashLog();

  it('passes param validation for session.prompt and session.create (was "invalid params")', async () => {
    expect(log.length).toBeGreaterThan(200_000);
    const router = new Router(createLogger('test', true));
    router.register('session.prompt', async () => null);
    const res = await router.dispatch('session.prompt', { sessionId: 's1', text: log }, {
      role: 'desktop',
    } as never);
    expect(res).toEqual({ ok: true, result: null });
    expect(
      METHODS['session.create'].params.safeParse({
        repoId: 'r',
        provider: 'claude',
        worktree: 'main',
        prompt: log,
      }).success,
    ).toBe(true);
  });

  it('names the failing field when a message is over the limit', async () => {
    const router = new Router(createLogger('test', true));
    router.register('session.prompt', async () => null);
    const res = await router.dispatch('session.prompt', { sessionId: 's1', text: 'x'.repeat(1_000_001) }, {
      role: 'desktop',
    } as never);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.message).toMatch(/^invalid params \(text: /);
  });

  it('sends the agent its start, end and a file with all of it; the chat keeps the full text', async () => {
    const { reg, fb, dataDir } = await rig();
    const s = await reg.create({ repoId: 'r', cwd: dataDir, provider: 'codex', backend: 'codex-acp' });
    await reg.waitFor(s.id, ['idle'], { timeoutMs: 2000 });
    await reg.prompt(s.id, log, 'desktop');
    const live = fb.lives[0] as FakeLive;
    await eventually(() => live.prompts.length === 1, { timeoutMs: 2000, what: 'prompt sent' });
    const sent = live.prompts[0]?.text ?? '';
    expect(sent.length).toBeLessThan(INLINE_PROMPT_MAX);
    expect(sent.startsWith('Why does the app crash on start?')).toBe(true);
    expect(sent).toContain('NullPointerException');
    const file = /saved at (\S+\.txt)/.exec(sent)?.[1] ?? '';
    expect(file.startsWith(pastesDir(dataDir, s.id))).toBe(true);
    expect(await readFile(file, 'utf8')).toBe(log);
    // The user's message in the chat is what they pasted.
    expect(reg.items(s.id).some((i) => i.kind === 'user' && i.text === log)).toBe(true);
    // Claude native's terminal accepts what is sent (it rejects > MAX_PROMPT_CHARS and control characters).
    expect(sent.length).toBeLessThan(MAX_PROMPT_CHARS);
    expect(() => planInjection(sanitizePrompt(sent, true).text)).not.toThrow();
    // Removing the session removes the file.
    await reg.close(s.id);
    await expect(stat(file)).rejects.toThrow();
    await reg.stopAll();
  });

  it('sends short messages unchanged', async () => {
    const { reg, fb, dataDir } = await rig();
    const s = await reg.create({ repoId: 'r', cwd: dataDir, provider: 'codex', backend: 'codex-acp' });
    await reg.waitFor(s.id, ['idle'], { timeoutMs: 2000 });
    const short = log.slice(0, 40_000);
    await reg.prompt(s.id, short, 'desktop');
    await eventually(() => fb.lives[0]?.prompts.length === 1, { timeoutMs: 2000, what: 'prompt sent' });
    expect(fb.lives[0]?.prompts[0]?.text).toBe(short);
    await reg.stopAll();
  });
});
