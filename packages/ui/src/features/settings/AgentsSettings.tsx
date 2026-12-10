import {
  type AgentBackendInfo,
  APP_NAME,
  type BackendId,
  PROVIDERS,
  type ProviderId,
} from '@aieditor/shared';
import { useState } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { overlays } from '../../shell/overlays.ts';
import { useModels } from '../../tabs/agent/useSessions.ts';
import { ConnectButtons, useConnect } from '../agents/AgentConnect.tsx';
import { useUsage } from '../usage/useUsage.ts';
import { useAgents } from './useAgents.ts';
import { useSettings } from './useSettings.ts';

/** Where an agent's own "accept edits" mode asks less (or more) than the table above says. The mapping is not changed. */
const ACCEPT_EDITS_EXCEPTIONS: [string, string][] = [
  ['Codex', 'commands inside its sandbox run without asking; network access still asks.'],
  ['Claude Code', 'also runs mkdir, rm, mv, cp, sed and touch inside the repo without asking.'],
  ['Gemini CLI', 'web fetches run without asking.'],
  ['Antigravity', 'sandboxed shell commands run without asking.'],
  ['Kimi Code', 'fetch, search and read-only shell commands run without asking; on Windows edits ask.'],
];

const BACKEND: Record<BackendId, { label: string; cmd: string; usage: string }> = {
  'claude-native': {
    label: 'Native · subscription',
    cmd: 'claude',
    usage: 'Usage from Claude Code’s status line',
  },
  'claude-acp': { label: 'ACP · API key', cmd: 'claude-agent-acp', usage: 'Usage as the adapter reports it' },
  'codex-acp': {
    label: 'ACP · codex-acp',
    cmd: 'codex-acp',
    usage: 'Usage from the rate limits Codex reports',
  },
  'antigravity-acp': {
    label: 'Antigravity · Google account',
    cmd: 'agy acp',
    usage: 'Usage not confirmed yet: shown as n/a',
  },
  'gemini-cli-acp': {
    label: 'Gemini CLI · API key / enterprise',
    cmd: 'gemini --acp',
    usage: 'Token counts only, no limits',
  },
  'kimi-acp': { label: 'ACP · kimi acp', cmd: 'kimi acp', usage: 'No usage data reported' },
};

function loginText(a: AgentBackendInfo | undefined): string {
  if (!a) return 'not checked';
  if (!a.installed) return 'not found on PATH';
  const l = a.login;
  const base =
    l.status === 'signed-in'
      ? 'signed in'
      : l.status === 'expired'
        ? 'login expired'
        : l.status === 'signed-out'
          ? 'not signed in'
          : 'login unknown';
  return [a.version, l.plan, base].filter(Boolean).join(' · ');
}

function BackendRow({
  id,
  info,
  connect,
}: {
  id: BackendId;
  info: AgentBackendInfo | undefined;
  connect: ReturnType<typeof useConnect>;
}) {
  const { settings, patch } = useSettings();
  const [open, setOpen] = useState(false);
  const cfg = settings?.backends[id];
  const enabled = cfg?.enabled ?? true;
  const ok = info?.installed && info.login.status === 'signed-in';
  return (
    <div className="stack" style={{ gap: 6 }} data-testid={`backend-${id}`}>
      <div className="row sm" style={{ paddingLeft: 36, flexWrap: 'wrap', rowGap: 6 }}>
        <span className={`chip${ok ? ' ac' : ''}`} style={{ maxWidth: '100%' }}>
          <span className={`dot ${ok ? 'ok' : 'idle'}`} />
          {BACKEND[id].label}
        </span>
        <span
          className="mono xs t3 ell"
          style={{ maxWidth: 420, minWidth: 0, flex: '1 1 140px' }}
          title={info?.command ?? BACKEND[id].cmd}
        >
          {info?.command ?? BACKEND[id].cmd}
        </span>
        <span className="row" style={{ marginLeft: 'auto', flex: 'none' }}>
          <ConnectButtons info={info} connect={connect} />
          <button
            type="button"
            className="btn sm ghost"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
          >
            Options
          </button>
          <button
            type="button"
            className={`tog${enabled ? ' on' : ''}`}
            aria-label={`Use ${BACKEND[id].label}`}
            aria-pressed={enabled}
            style={{ border: 0 }}
            onClick={() => patch({ backends: { [id]: { ...(cfg ?? {}), enabled: !enabled } } })}
          />
        </span>
      </div>
      <div className="t3 xs" style={{ paddingLeft: 36 }}>
        {loginText(info)} · {BACKEND[id].usage}
      </div>
      {open && (
        <div className="row xs" style={{ paddingLeft: 36 }}>
          <span className="t2">Launch command</span>
          <label className="in" style={{ flex: 1 }}>
            <input
              key={cfg?.command ?? ''}
              defaultValue={cfg?.command ?? ''}
              placeholder={`${BACKEND[id].cmd} (found on PATH)`}
              aria-label={`Launch command for ${BACKEND[id].label}`}
              className="mono"
              onBlur={(e) => {
                const v = e.currentTarget.value.trim();
                if (v !== (cfg?.command ?? ''))
                  void patch({ backends: { [id]: { ...(cfg ?? { enabled }), command: v || undefined } } });
              }}
            />
          </label>
          <span className="t3">Empty = use PATH</span>
        </div>
      )}
    </div>
  );
}

/** Where a new session starts: harness and its model. Empty means "last used" / "the CLI's own default". */
function NewSessionDefaults({ agents }: { agents: AgentBackendInfo[] | undefined }) {
  const { settings, patch } = useSettings();
  const provider = settings?.defaultProvider ?? null;
  const info = provider
    ? agents?.find((a) => a.provider === provider && a.installed && a.login.status !== 'signed-out')
    : undefined;
  const models = useModels(info);
  if (!settings) return null;
  const model = provider ? (settings.defaultModels[provider] ?? '') : '';
  const effort = provider ? (settings.defaultEfforts?.[provider] ?? '') : '';
  const levels = info?.efforts ?? [];
  return (
    <div
      className="card pad row"
      data-testid="new-session-defaults"
      style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}
    >
      <div className="grow">
        <div className="sm b">New session starts with</div>
        <div className="t3 xs">
          The agent, model and effort a new session preselects. You can change them per session.
        </div>
      </div>
      <label className="row xs t2" style={{ gap: 6 }}>
        Agent
        <select
          className="in"
          value={provider ?? ''}
          aria-label="Default agent"
          onChange={(e) => void patch({ defaultProvider: e.target.value || null })}
        >
          <option value="">Last used</option>
          {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => (
            <option key={p} value={p}>
              {PROVIDERS[p].label}
            </option>
          ))}
        </select>
      </label>
      <label className="row xs t2" style={{ gap: 6 }}>
        Model
        <select
          className="in"
          value={model}
          disabled={!provider}
          aria-label="Default model"
          onChange={(e) => {
            if (!provider) return;
            const next = { ...settings.defaultModels };
            if (e.target.value) next[provider] = e.target.value;
            else delete next[provider];
            void patch({ defaultModels: next });
          }}
        >
          <option value="">CLI default</option>
          {model && !models?.some((m) => m.id === model) && <option value={model}>{model}</option>}
          {models?.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      {levels.length > 0 && (
        <label className="row xs t2" style={{ gap: 6 }}>
          Effort
          <select
            className="in"
            value={effort}
            disabled={!provider}
            aria-label="Default effort"
            onChange={(e) => {
              if (!provider) return;
              const next = { ...settings.defaultEfforts };
              if (e.target.value) next[provider] = e.target.value;
              else delete next[provider];
              void patch({ defaultEfforts: next });
            }}
          >
            <option value="">CLI default</option>
            {effort && !levels.includes(effort) && <option value={effort}>{effort}</option>}
            {levels.map((l) => (
              <option key={l} value={l}>
                {l}
                {info?.effortsUnverified ? ' (unverified)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

/** st-agents: per-agent connection, plan and usage source, plus delegation limits (D22, D24, D31–D33). */
export function AgentsSettings() {
  const { agents, pending, recheck } = useAgents();
  const connect = useConnect(recheck);
  const { usage } = useUsage();
  const { settings, patch } = useSettings();
  return (
    <>
      {agents === undefined && !pending && (
        <div className="note-k">
          <Icon name="warn" size="s" />
          Agent detection is not available yet; showing the supported agents without their login state.
        </div>
      )}
      <div className="row t3 xs">
        <span className="grow">
          Sign-in runs the CLI’s own login in the terminal drawer; {APP_NAME} never sees a token.
        </span>
        <button
          type="button"
          className="btn sm"
          disabled={connect.checking}
          onClick={() => void connect.check()}
        >
          <Icon name="refresh" size="s" />
          Re-check all
        </button>
      </div>
      <NewSessionDefaults agents={agents} />
      {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => {
        const u = usage.find((x) => x.provider === p);
        return (
          <div
            className="card stack"
            style={{ padding: 'var(--s2) var(--s3)', gap: 8 }}
            key={p}
            data-testid={`agent-${p}`}
          >
            <div className="row">
              <Avatar provider={p} size="l" />
              <div className="grow">
                <b className="sm">{PROVIDERS[p].label}</b>
                <div className="t3 xs">
                  {PROVIDERS[p].backends.length > 1
                    ? 'One provider, two backends · a session uses the one you’re signed in to'
                    : (u?.login.plan ?? '')}
                </div>
              </div>
            </div>
            {PROVIDERS[p].backends.map((b) => (
              <BackendRow key={b} id={b} info={agents?.find((a) => a.backend === b)} connect={connect} />
            ))}
          </div>
        );
      })}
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
      <div className="row t3 xs">
        Rules in each CLI’s own config still apply.
        <button type="button" className="btn sm ghost" onClick={() => overlays.openSettings('approvals')}>
          <Icon name="shield" size="s" />
          Approval modes
        </button>
      </div>
      <div className="sh3">Delegation</div>
      <div className="card pad row" data-testid="delegation">
        <div className="grow">
          <div className="sm">Starting another session</div>
          <div className="t3 xs">
            Auto-delegate is switched on per session ·{' '}
            {settings?.hub.kimiAgentApproval ? 'Kimi follows the same rules' : 'Kimi always asks'}
          </div>
        </div>
        <label className="row xs t2" style={{ gap: 6 }}>
          Max depth
          <select
            className="pill"
            style={{ height: 26 }}
            value={settings?.hub.maxDepth ?? 2}
            onChange={(e) => patch({ hub: { maxDepth: Number(e.target.value) } })}
          >
            {[1, 2].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="row xs t2" style={{ gap: 6 }}>
          Max running children
          <select
            className="pill"
            style={{ height: 26 }}
            value={settings?.hub.maxRunningChildren ?? 4}
            onChange={(e) => patch({ hub: { maxRunningChildren: Number(e.target.value) } })}
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span className="pill" style={{ height: 28 }}>
          <span className="sm">Ask first</span>
        </span>
      </div>
      <div className="card pad row" data-testid="kimi-agent-approval">
        <div className="grow">
          <div className="sm">Let agents approve Kimi</div>
          <div className="t3 xs">
            An orchestrating session may start Kimi sessions and answer their permission requests without
            asking you. Kimi&apos;s membership terms allow interactive personal use only: this can get your
            Kimi account suspended. Your decision (D39).
          </div>
        </div>
        <input
          type="checkbox"
          aria-label="Let agents approve Kimi"
          checked={settings?.hub.kimiAgentApproval === true}
          onChange={(e) => patch({ hub: { kimiAgentApproval: e.target.checked } })}
        />
      </div>
      <div className="sh3">Usage</div>
      <div className="card pad row">
        <div className="grow">
          <div className="sm">Warn me near a limit</div>
          <div className="t3 xs">
            The strip turns amber and offers a calm next step at this percentage of any window
          </div>
        </div>
        <select
          className="pill"
          style={{ height: 26 }}
          aria-label="Warn threshold"
          value={settings?.usageWarnPct ?? 90}
          onChange={(e) => patch({ usageWarnPct: Number(e.target.value) })}
        >
          {[70, 80, 90, 95, 100].map((n) => (
            <option key={n} value={n}>
              {n === 100 ? 'only at the limit' : `${n}%`}
            </option>
          ))}
        </select>
      </div>
      <div className="sh3">Setup</div>
      <div className="card pad row" data-testid="rerun-onboarding">
        <div className="grow">
          <div className="sm">Welcome tour</div>
          <div className="t3 xs">Open the first-run screens again: agents, phone access, pairing</div>
        </div>
        <button type="button" className="btn sm" onClick={() => overlays.openOnboarding()}>
          Run onboarding again
        </button>
      </div>
    </>
  );
}
