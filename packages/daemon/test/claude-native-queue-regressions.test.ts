// Claude native: queued effort switches are worded as effort switches, and a prompt Claude queued
// during a turn that was then interrupted (Esc / Stop) cannot swallow a later identical terminal prompt.
import { afterEach, describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/events.ts';
import { createLogger } from '../src/core/log.ts';
import { ClaudeNativeBackend } from '../src/modules/agents/claude-native/backend.ts';
import { HookRouter } from '../src/modules/agents/claude-native/hooks.ts';
import type { NativeSession } from '../src/modules/agents/claude-native/session.ts';
import { TerminalService } from '../src/modules/terminal/service.ts';
import { FakePty, recordingSink, tempDirSync, tui, until } from './claude-native-helpers.ts';

const log = createLogger('test', true);
const signal = () => new AbortController().signal;
const INTERRUPTED = '  ⎿  Interrupted · What should Claude do instead?';

interface Rig {
  session: NativeSession;
  pty: FakePty;
  sinkLog: ReturnType<typeof recordingSink>['log'];
  terminals: TerminalService;
}

const rigs: Rig[] = [];
afterEach(async () => {
  for (const r of rigs.splice(0)) await r.session.close();
});

async function rig(queueMs = 3000): Promise<Rig> {
  const terminals = new TerminalService(new EventBus(), log);
  const pty = new FakePty();
  const backend = new ClaudeNativeBackend({
    terminals,
    hooks: new HookRouter(log),
    log,
    dataDir: tempDirSync(),
    baseUrl: () => 'http://127.0.0.1:1',
    resolveLaunch: () => ({ command: 'claude', args: [], mock: true }),
    spawn: () => pty,
    timing: {
      settleMs: 5,
      confirmMs: 100,
      commandConfirmMs: 20,
      queueMs,
      rewakePollMs: 200,
      relaunchGraceMs: 30,
    },
  });
  const { sink, log: sinkLog } = recordingSink();
  await backend.start(
    { sessionId: 'sess-1', cwd: process.cwd(), mode: 'accept-edits', hub: null, env: {} },
    sink,
  );
  const session = backend.session('sess-1') as NativeSession;
  pty.emit(tui());
  await session.onHook(
    { hook_event_name: 'SessionStart', session_id: 'claude-1', source: 'startup' },
    signal(),
  );
  const r: Rig = { session, pty, sinkLog, terminals };
  rigs.push(r);
  return r;
}

const submit = (r: Rig, prompt: string) =>
  r.session.onHook({ hook_event_name: 'UserPromptSubmit', prompt }, signal());

/** A turn runs ('first', typed in the terminal); the app sends 'repeat me', which Claude queues. */
async function queuedPrompt(r: Rig): Promise<void> {
  await submit(r, 'first');
  await r.session.prompt('repeat me', 'device');
  expect(r.pty.written.at(-1)).toBe('\r');
}

const userTexts = (r: Rig) => r.sinkLog.items.filter((i) => i.item.kind === 'user').map((i) => i.item.text);

describe('Claude native queued switch wording', () => {
  it('Stop on a queued effort switch calls it an effort switch', async () => {
    const r = await rig();
    await submit(r, 'first');
    const switching = r.session.setEffort('high');
    await r.session.cancel();
    await expect(switching).rejects.toMatchObject({
      code: 'conflict',
      message: 'The queued effort switch was cancelled',
    });
  });

  it('an effort switch that waits too long says to switch the effort later', async () => {
    const r = await rig(50);
    await submit(r, 'first');
    await expect(r.session.setEffort('high')).rejects.toMatchObject({
      code: 'conflict',
      message: 'Claude is still working: switch the effort when it is done',
    });
  });
});

describe('Claude native: a prompt Claude queued, then the turn was interrupted', () => {
  it('Stop (Esc) interrupts: a later identical prompt typed in the terminal is recorded', async () => {
    const r = await rig();
    await queuedPrompt(r);
    await r.session.cancel();
    r.pty.emit(tui({ above: [INTERRUPTED] }));
    await until(() => r.sinkLog.states.at(-1)?.[1] === 'interrupted', 3000);
    await submit(r, 'repeat me');
    expect(userTexts(r)).toEqual(['first', 'repeat me']);
  });

  it('Esc in the terminal interrupts: the same', async () => {
    const r = await rig();
    await queuedPrompt(r);
    r.terminals.write(r.session.terminalId, '\x1b');
    r.pty.emit(tui({ above: [INTERRUPTED] }));
    await until(() => r.sinkLog.states.at(-1)?.[1] === 'interrupted', 3000);
    await submit(r, 'repeat me');
    expect(userTexts(r)).toEqual(['first', 'repeat me']);
  });

  it('a turn that ends normally keeps it: Claude submits the queued prompt, which is still ours', async () => {
    const r = await rig();
    await queuedPrompt(r);
    await r.session.onHook({ hook_event_name: 'Stop', last_assistant_message: 'done' }, signal());
    await submit(r, 'repeat me');
    expect(userTexts(r)).toEqual(['first']);
  });
});

describe('Claude native restart', () => {
  it('a late SessionEnd from the replaced process does not hold messages for ever', async () => {
    const r = await rig();
    // Let the startup screen watcher see SessionStart's readiness and end.
    await new Promise((resolve) => setTimeout(resolve, 300));
    await r.session.onHook({ hook_event_name: 'SessionEnd', reason: 'other' }, signal());
    await r.session.prompt('commit and push', 'desktop');
    expect(r.pty.written.at(-1)).toBe('\r');
  });
});
