import {
  type ApprovalMode,
  PROVIDERS,
  type ProviderId,
  type ProviderUsage,
  type SessionSummary,
} from '@aieditor/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAction } from '../../../api/action.ts';
import { Avatar, Icon } from '../../../design/Icon.tsx';
import { Empty } from '../../../design/layout.tsx';
import { useAgents } from '../../../domains/agents/data.ts';
import { LimitCard } from '../../../domains/sessions/components/LimitCard.tsx';
import { NativeAsk, useAttention } from '../../../domains/sessions/components/NativeAttention.tsx';
import { QuestionCard } from '../../../domains/sessions/components/QuestionCard.tsx';
import { SpawnCards } from '../../../domains/sessions/components/SpawnCard.tsx';
import {
  usePermissions,
  useSessionActions,
  useSessions,
  useSpawnRequests,
  useTranscript,
} from '../../../domains/sessions/data.ts';
import { isBusy, MODES } from '../../../domains/sessions/logic.ts';
import { orderItems } from '../../../domains/sessions/timeline.ts';
import { useUsage } from '../../../domains/usage/data.ts';
import { useApp } from '../../../state/app.tsx';
import { PreviewOpener } from '../../../state/previewLink.ts';
import { inWorktree, phoneStateDot } from '../logic.ts';
import { BackButton } from '../PhoneHeader.tsx';
import type { PhoneNav } from '../PhoneMain.tsx';
import { ModeSheet, UsageSheet, YoloSheet } from '../sheets.tsx';
import { AskCard, Item, StaleCard } from './items.tsx';
import { PreviewSheet } from './PreviewSheet.tsx';

/* One session's chat (ph-chat): header, transcript, prompts, usage strip, composer and its sheets. */

export function PhoneChat({
  sessionId,
  staleReq,
  nav,
}: {
  sessionId: string;
  staleReq: string | null;
  nav: PhoneNav;
}) {
  const { api } = useApp();
  const { items, error } = useTranscript(sessionId);
  const { list: sessions } = useSessions();
  const s = useMemo(() => sessions.find((x) => x.id === sessionId) ?? null, [sessions, sessionId]);
  const { usage } = useUsage();
  const spawns = useSpawnRequests(sessionId);
  const perms = usePermissions();
  const { byBackend } = useAgents();
  const actions = useSessionActions(sessionId);
  const attention = useAttention(sessionId);
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState<'mode' | 'yolo' | 'usage' | null>(null);
  // A tapped `preview:` link: the file shows in a sheet over the chat, which stays mounted (and scrolled) below.
  const [peek, setPeek] = useState<string | null>(null);
  const [handoff] = useAction(async (provider: ProviderId) => {
    const n = await api.call('hub.handoff', { sessionId, provider });
    nav.chat(n.id);
  });
  // Same order as the desktop: queued / not-sent messages after the live turn, discarded hidden.
  const { main, pending } = useMemo(() => orderItems(items), [items]);
  const streamRef = useRef<HTMLDivElement>(null);
  const mine = perms.filter((p) => p.sessionId === sessionId);
  const stale = !!staleReq && !perms.some((p) => p.id === staleReq);
  const u = s
    ? (usage.find((x) => x.provider === s.provider && x.backend === s.backend) ??
      usage.find((x) => x.provider === s.provider))
    : undefined;
  const limited = !!u?.limitHit;
  const native = s?.backend === 'claude-native';

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll to the end when items or prompts change
  useEffect(() => {
    const el = streamRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items.length, mine.length, spawns.length, !!attention?.dialog]);

  if (error) return <Empty tone="t2">{error.message}</Empty>;
  if (!s) return <Empty>Loading…</Empty>;
  const providerOf = (id: string) => sessions.find((x) => x.id === id)?.provider ?? s.provider;
  const parent = s.parentId ? sessions.find((x) => x.id === s.parentId) : undefined;
  const yolo = s.mode === 'yolo';
  const busy = isBusy(s.state);
  const stop = () => void actions.cancel();

  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setText('');
    if (!(await actions.prompt(t))) setText(t);
  };
  const setMode = async (mode: ApprovalMode, confirmYolo?: boolean) => {
    if (await actions.setMode(mode, { confirmYolo: !!confirmYolo })) setSheet(null);
  };

  return (
    <PreviewOpener.Provider value={setPeek}>
      <div className="phd">
        <BackButton onBack={nav.back} />
        <Avatar provider={s.provider} size="l" />
        <div className="grow">
          <div className="ttl">{s.title}</div>
          <div className="t3 xs ell">
            {native
              ? 'native · terminal on desktop'
              : parent
                ? `child of ${parent.title}`
                : `${PROVIDERS[s.provider].label} · ${s.statusLine ?? s.state}${yolo ? ' · no prompts' : ''}`}
            {inWorktree(s.worktreePath) ? ' · worktree' : ''}
          </div>
        </div>
        {yolo && (
          <span className="yolo-tag" title="Yolo: this session runs without approval prompts">
            <Icon name="bolt" />
            YOLO
          </span>
        )}
      </div>
      <div className="pbody">
        <div className="pstream scroll fade-top" ref={streamRef} data-testid="ph-chat">
          {[...main, ...pending].map((it) => (
            <Item key={it.id} it={it} nav={nav} providerOf={providerOf} sessionId={sessionId} />
          ))}
          {stale && <StaleCard />}
          {mine.map((p) =>
            p.questions ? (
              <QuestionCard key={p.id} req={p} provider={s?.provider ?? 'claude'} layout="stack" />
            ) : (
              <AskCard key={p.id} p={p} />
            ),
          )}
          {spawns.length > 0 && <SpawnCards requests={spawns} phone />}
          {native && <NativeAsk attention={attention} onTerminal={() => {}} onCancelQueued={stop} />}
          {limited && u && <LimitCard s={s} usage={u} onHandoff={(p) => void handoff(p)} />}
          {native && (
            <div className="t3 xs pnote">
              Native session: prompts and approvals you send here are typed into the desktop terminal for you.
            </div>
          )}
        </div>
      </div>
      <UsageStrip s={s} u={u} limited={limited} onOpen={() => setSheet('usage')} />
      <div className="pcmp">
        <button
          type="button"
          className={`pmode${yolo ? ' yolo' : ''}`}
          title="Approval mode"
          onClick={() => setSheet('mode')}
          data-testid="ph-mode-chip"
        >
          <Icon name={MODES[s.mode].icon} size="s" />
          {MODES[s.mode].short}
        </button>
        <textarea
          rows={1}
          value={text}
          disabled={limited}
          placeholder={
            native ? 'Message Claude… /btw for a side question' : `Message ${PROVIDERS[s.provider].label}…`
          }
          onChange={(e) => setText(e.target.value)}
        />
        {busy && !text.trim() ? (
          // Nothing typed while it works: the button stops the turn (one Esc for a native session).
          <button type="button" className="send" onClick={stop} aria-label="Stop" data-testid="ph-stop">
            <Icon name="stop" size="s" />
          </button>
        ) : (
          <button
            type="button"
            className={`send${text.trim() && !limited ? '' : ' off'}`}
            onClick={send}
            aria-label="Send"
          >
            <Icon name="send" size="s" />
          </button>
        )}
      </div>
      {sheet === 'mode' && (
        <ModeSheet
          s={s}
          info={byBackend.get(s.backend)}
          onPick={(m) => (m === 'yolo' ? setSheet('yolo') : setMode(m))}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'yolo' && (
        <YoloSheet s={s} onConfirm={() => setMode('yolo', true)} onCancel={() => setSheet('mode')} />
      )}
      {sheet === 'usage' && <UsageSheet usage={usage} current={u} onClose={() => setSheet(null)} />}
      {peek && <PreviewSheet path={peek} onClose={() => setPeek(null)} />}
    </PreviewOpener.Provider>
  );
}

/** ph-usage-strip: state, the session window's percentage, context and cache; opens the usage sheet. */
function UsageStrip({
  s,
  u,
  limited,
  onOpen,
}: {
  s: SessionSummary;
  u?: ProviderUsage | undefined;
  limited: boolean;
  onOpen: () => void;
}) {
  const w = u?.windows.find((x) => x.id === 'session') ?? u?.windows[0];
  const pct = w?.usedPct;
  const ctx = u?.context ? `${Math.round(u.context.usedTokens / 1000)}k` : null;
  return (
    <button
      type="button"
      className={`pus${s.mode === 'yolo' ? ' yolo' : ''}`}
      onClick={onOpen}
      data-testid="ph-usage-strip"
    >
      <span className={`dot ${limited ? 'err' : phoneStateDot(s.state, false)}`} />
      <b>{limited ? 'Paused' : s.state}</b>
      <span className="div" />
      <Avatar provider={s.provider} size="s" />
      <b className={limited ? 'bad-t' : ''}>
        {pct === null || pct === undefined ? 'n/a' : `${Math.round(pct)}%`}
      </b>
      {ctx && (
        <>
          <span className="div" />
          <span className="t2">{ctx}</span>
        </>
      )}
      {u?.cache && (
        <>
          <span className="div" />
          <span className={`dot ${u.cache === 'warm' ? 'ok' : 'cold'}`} />
          <span className="t2">{u.cache}</span>
        </>
      )}
      <span className="sp" />
      <Icon name="cu" size="s" />
    </button>
  );
}
