import type { NativeAttention } from '@aieditor/shared';
import { useEffect, useState } from 'react';
import { useEvent } from '../../../api/hooks.ts';
import { Icon } from '../../../design/Icon.tsx';
import { useApp } from '../../../state/app.tsx';

/** `native.attention`: a terminal dialog to answer, a queued message, transcript health (W3). */
export function useAttention(sessionId: string): NativeAttention | null {
  const { api, conn } = useApp();
  const [a, setA] = useState<NativeAttention | null>(null);
  useEffect(() => {
    if (conn !== 'open') return;
    let live = true;
    api.call('native.attention', { sessionId }).then(
      (r) => live && setA(r),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, conn, sessionId]);
  useEvent('native.attention', (ev) => {
    if (ev.sessionId === sessionId) setA(ev);
  });
  return a;
}

/**
 * "Claude is asking you something": a dialog in Claude's terminal with no hook behind it (trust,
 * startup promos, menus), plus the queued-message banner. An option button is the user's own
 * click: arrow keys to it, then Enter, written to Claude's terminal like typing them (§4.3 rule 8
 * covers the agent, never the user). The phone gets the text only.
 */
export function NativeAsk({
  attention,
  onTerminal,
  onCancelQueued,
  afterChoose,
}: {
  attention: NativeAttention | null;
  /** "Answer in the terminal": focus it, or switch the chat view to it. */
  onTerminal: () => void;
  onCancelQueued: () => void;
  afterChoose?: () => void;
}) {
  const { api, toast } = useApp();
  const desktop = api.role === 'desktop';
  const d = attention?.dialog;
  const choose = (n: number) => {
    const tid = attention?.terminalId;
    if (!d || !tid) return;
    const from = d.options.find((o) => o.selected)?.n ?? 1;
    const step = n > from ? '\x1b[B' : '\x1b[A';
    const data = `${step.repeat(Math.abs(n - from))}\r`;
    api.call('terminal.write', { terminalId: tid, data }).catch((e: Error) => toast(e.message, 'error'));
    afterChoose?.();
  };
  return (
    <>
      {d && (
        <div className="native-ask" role="alert" data-testid="native-ask">
          <div className="row native-ask-hd">
            <span className="glyph warn">
              <Icon name="warn" />
            </span>
            <div className="native-ask-txt">
              <div className="b">Claude is asking you something</div>
              <div className="t2 sm ell">{d.title ?? 'See its terminal.'}</div>
            </div>
          </div>
          {desktop ? (
            <div className="row native-ask-opts">
              {d.options.map((o) => (
                <button
                  key={o.n}
                  type="button"
                  // The highlight is Claude's cursor, not a recommendation: same weight for every option.
                  className={`btn sm${o.selected ? ' native-ask-cur' : ''}`}
                  title={o.selected ? 'Highlighted in Claude’s terminal' : undefined}
                  onClick={() => choose(o.n)}
                >
                  {o.label}
                </button>
              ))}
              <button type="button" className="btn sm ghost" onClick={onTerminal}>
                <Icon name="term" size="s" />
                Answer in the terminal
              </button>
            </div>
          ) : (
            <div className="t3 sm">Answer it in Claude’s terminal on your desktop.</div>
          )}
        </div>
      )}
      {attention?.queued && (
        <div className="banner native-queued" data-testid="native-queued">
          <Icon name="history" size="s" />
          <span className="ell" style={{ flex: 1 }}>
            Queued: <span className="b">{attention.queued}</span>
            <span className="t3"> · sends when Claude’s input box is free</span>
          </span>
          <button type="button" className="btn sm ghost" onClick={onCancelQueued}>
            Cancel
          </button>
        </div>
      )}
    </>
  );
}
