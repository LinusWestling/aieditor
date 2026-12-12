import { APP_NAME, type ApprovalMode, type BackendId, PROVIDERS, resolveDefaultMode } from '@aieditor/shared';
import { useState } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { ConfirmModal } from '../../design/Modal.tsx';
import { useAgentStatus } from '../../domains/agents/data.ts';
import { useSettings } from '../../domains/settings/data.ts';
import { BACKEND_LABEL, MODE_LABEL, MODES, STATIC_MODES } from './modeTable.ts';

const BACKENDS = Object.keys(BACKEND_LABEL) as BackendId[];
const PROVIDER_OF = (b: BackendId) =>
  (Object.keys(PROVIDERS) as Array<keyof typeof PROVIDERS>).find((p) =>
    PROVIDERS[p].backends.includes(b),
  ) as keyof typeof PROVIDERS;

/** Where an agent's own "accept edits" mode asks less (or more) than the table above says. The mapping is not changed. */
const ACCEPT_EDITS_EXCEPTIONS: [string, string][] = [
  ['Codex', 'commands inside its sandbox run without asking; network access still asks.'],
  ['Claude Code', 'also runs mkdir, rm, mv, cp, sed and touch inside the repo without asking.'],
  ['Gemini CLI', 'web fetches run without asking.'],
  ['Antigravity', 'sandboxed shell commands run without asking.'],
  ['Kimi Code', 'fetch, search and read-only shell commands run without asking; on Windows edits ask.'],
  ['MiniMax Code', 'Auto mode can also approve tool calls other than edits.'],
];

/** st-approvals (D9, D34): app-wide default plus a default per agent, mapped to each CLI's own mode. */
export function ApprovalsSettings() {
  const { settings, patch } = useSettings();
  const { agents } = useAgentStatus();
  // A Yolo default skips the per-session warning for every session it applies to: confirm it here once.
  const [yoloAsk, setYoloAsk] = useState<{ who: string; save: () => void } | null>(null);
  if (!settings) return <div className="t3">Loading…</div>;
  const choose = (m: ApprovalMode | undefined, who: string, save: () => void) =>
    m === 'yolo' ? setYoloAsk({ who, save }) : save();
  return (
    <>
      {yoloAsk && (
        <ConfirmModal
          title={`Make Yolo the default for ${yoloAsk.who}?`}
          body="New sessions with this default will edit files, run commands and use the network without asking you. Each session stays marked in red."
          glyph="bolt"
          glyphTone="bad"
          danger
          confirmLabel="Use Yolo by default"
          testId="yolo-default-confirm"
          onCancel={() => setYoloAsk(null)}
          onConfirm={() => {
            yoloAsk.save();
            setYoloAsk(null);
          }}
        />
      )}
      <div className="card pad row" data-testid="approvals-default">
        <div className="grow">
          <div className="sm b">Default for new sessions</div>
          <div className="t3 xs">Used by every agent that has no default of its own</div>
        </div>
        <span className="seg">
          {MODES.map((m) => (
            <button
              type="button"
              key={m}
              className={settings.defaultMode === m ? 'on' : ''}
              aria-pressed={settings.defaultMode === m}
              onClick={() => choose(m, 'every agent', () => patch({ defaultMode: m }))}
            >
              <Icon name={MODE_LABEL[m].icon} size="s" />
              {MODE_LABEL[m].label}
            </button>
          ))}
        </span>
      </div>
      <div className="sh3">What “Accept edits” allows</div>
      <div className="card" style={{ overflow: 'hidden' }}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Action</th>
              <th>Default mode</th>
            </tr>
          </thead>
          <tbody>
            {[
              ['Edit files inside the repo or its worktree', 'Apply · revertible', true],
              ['Run a shell command', 'Ask', false],
              ['Network access', 'Ask', false],
              ['Anything outside the repo', 'Ask', false],
            ].map(([a, b, ac]) => (
              <tr key={String(a)}>
                <td>{a}</td>
                <td>
                  <span className={`chip${ac ? ' ac' : ''}`}>{b}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="stack t3 xs" style={{ gap: 2 }} data-testid="accept-edits-exceptions">
        <div className="t2 sm">Differs per agent</div>
        {ACCEPT_EDITS_EXCEPTIONS.map(([who, what]) => (
          <div key={who}>
            <b>{who}:</b> {what}
          </div>
        ))}
      </div>
      <div className="sh3">Per agent</div>
      <div className="card scroll-x">
        <table className="tbl fit" data-testid="approvals-table">
          <colgroup>
            <col style={{ width: '21%' }} />
            <col style={{ width: '19%' }} />
            <col style={{ width: '13%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '18%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>Agent</th>
              <th>Default</th>
              <th>Ask all</th>
              <th>Accept edits</th>
              <th>Plan</th>
              <th>
                <span className="bad-t">Yolo</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {BACKENDS.map((b) => {
              const detected = agents?.find((a) => a.backend === b)?.modes;
              const mapping = detected?.length ? detected : STATIC_MODES[b];
              const own = settings.backends[b]?.defaultMode;
              const effective = resolveDefaultMode(settings, b);
              const nativeOf = (m: ApprovalMode) => mapping.find((x) => x.mode === m);
              return (
                <tr key={b} data-backend={b}>
                  <td>
                    <div className="row gap-1h">
                      <Avatar provider={PROVIDER_OF(b)} size="s" />
                      <div>
                        <div className="sm">{BACKEND_LABEL[b].name}</div>
                        <div className="t3 xs mono">{BACKEND_LABEL[b].how}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <select
                      className="pill"
                      style={{ height: 24 }}
                      aria-label={`Default mode for ${BACKEND_LABEL[b].name}`}
                      value={own ?? ''}
                      onChange={(e) => {
                        const m = (e.target.value || undefined) as ApprovalMode | undefined;
                        choose(m, BACKEND_LABEL[b].name, () =>
                          patch({
                            backends: {
                              [b]: { ...(settings.backends[b] ?? { enabled: true }), defaultMode: m },
                            },
                          }),
                        );
                      }}
                    >
                      <option value="" title={`App default: ${MODE_LABEL[effective].label}`}>
                        App default
                      </option>
                      {MODES.filter((m) => nativeOf(m)?.native !== null).map((m) => (
                        <option key={m} value={m}>
                          {MODE_LABEL[m].label}
                        </option>
                      ))}
                    </select>
                  </td>
                  {MODES.map((m) => {
                    const x = nativeOf(m);
                    return (
                      <td
                        key={m}
                        className={`mono xs ${x?.native ? '' : 't3'} ${m === 'yolo' && x?.native ? 'bad-t' : ''}`}
                        title={x?.note}
                      >
                        {x?.native ? x.native.replace(/([a-z])([A-Z])/g, '$1\u200b$2') : '—'}
                        {x?.unverified ? ' †' : ''}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="t3 xs">
        Applied when a session starts. Each cell is the CLI’s own name for that mode (what {APP_NAME} passes
        it). {APP_NAME} never edits <span className="mono">~/.claude/settings.json</span>,{' '}
        <span className="mono">~/.codex/config.toml</span> or any other CLI config; allow and deny rules in
        those files still apply on top. † not yet confirmed over ACP (research). “—” means the CLI has no such
        mode, so it is greyed out in sessions with that agent.
      </div>
      <div className="sh3">Safeguards</div>
      <div className="card pad stack gap-2" data-testid="safeguards">
        <div className="row sm">
          <Icon name="bolt" size="s" />
          <span className="grow">
            Switching a session to Yolo always asks once, and the session stays marked in red
          </span>
          <span className="chip">always on</span>
        </div>
        <div className="row sm">
          <Icon name="hub" size="s" />
          <span className="grow">
            Helper sessions start in their parent’s mode and never inherit auto-delegate. A helper asks before
            starting helpers of its own, unless it runs in Yolo; the depth and “at once” limits apply either
            way
          </span>
          <span className="chip">always on</span>
        </div>
        <div className="row sm">
          <Avatar provider="kimi" size="s" />
          <span className="grow">
            {settings?.hub.kimiAgentApproval
              ? 'Agents may start Kimi Code and answer its requests (Agents → Delegation)'
              : 'Kimi Code helpers always wait for your approval (Kimi allows interactive use only)'}
          </span>
          <span className={`chip${settings?.hub.kimiAgentApproval ? ' warn' : ''}`}>
            {settings?.hub.kimiAgentApproval ? 'off' : 'on'}
          </span>
        </div>
      </div>
    </>
  );
}
