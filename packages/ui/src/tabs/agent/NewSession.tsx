import {
  type AgentBackendInfo,
  type ApprovalMode,
  type BackendId,
  type ExternalSession,
  PROVIDERS,
  type ProviderId,
  type SessionSummary,
} from '@aieditor/shared';
import { useEffect, useMemo, useState } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { YoloConfirm } from './Modes.tsx';
import { MODE_ORDER, MODES, useDefaultMode, useModels } from './useSessions.ts';

const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

/** Best backend of a provider for a new session, and a one-line status for its card. */
export function providerStatus(p: ProviderId, agents: AgentBackendInfo[] | null) {
  const mine = (agents ?? []).filter((a) => a.provider === p);
  const ready =
    mine.find((a) => a.installed && a.login.status === 'signed-in') ??
    mine.find((a) => a.installed && a.login.status !== 'signed-out');
  const any = mine.find((a) => a.installed);
  if (!agents) return { backend: undefined, line: 'checking…', ok: false };
  if (ready) {
    const kind =
      ready.backend === 'claude-native'
        ? 'native'
        : ready.backend === 'gemini-cli-acp'
          ? 'Gemini CLI'
          : 'ACP';
    const plan =
      ready.login.plan ?? (ready.login.method === 'api-key' ? 'API key' : (ready.login.method ?? ''));
    return {
      backend: ready.backend,
      line: [kind, plan].filter(Boolean).join(' · '),
      ok: true,
      mock: ready.mock,
    };
  }
  if (any) return { backend: any.backend, line: 'not signed in', ok: true, mock: any.mock };
  if (!mine.length) return { backend: undefined, line: 'not available yet', ok: false };
  return { backend: undefined, line: 'not installed', ok: false };
}

/** New session dialog (ag-new): agent, model, approval mode, task, workspace; plus resume a past CLI session. */
export function NewSessionDialog({
  repoId,
  repoName,
  branch,
  agents,
  sessions,
  initialTab,
  onClose,
  onCreated,
}: {
  repoId: string;
  repoName: string;
  branch: string;
  agents: AgentBackendInfo[] | null;
  sessions: SessionSummary[];
  initialTab: 'new' | 'resume';
  onClose: () => void;
  onCreated: (s: SessionSummary) => void;
}) {
  const { api, toast } = useApp();
  const [tab, setTab] = useState(initialTab);
  const firstOk = PROVIDER_IDS.find((p) => providerStatus(p, agents).ok) ?? 'codex';
  const [provider, setProvider] = useState<ProviderId>(firstOk);
  const status = providerStatus(provider, agents);
  const backends = (agents ?? []).filter((a) => a.provider === provider && a.installed);
  const [backend, setBackend] = useState<BackendId | undefined>(status.backend);
  useEffect(() => setBackend(providerStatus(provider, agents).backend), [provider, agents]);
  const info = (agents ?? []).find((a) => a.backend === backend);
  // The settings default for this backend until the user picks a mode.
  const def = useDefaultMode(backend);
  const [picked, setMode] = useState<ApprovalMode | null>(null);
  const mode = picked ?? def;
  const [model, setModel] = useState('');
  const models = useModels(info);
  // Models belong to a backend: a new backend starts on its CLI default.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the backend changes
  useEffect(() => setModel(''), [backend]);
  const [task, setTask] = useState('');
  const mainBusy = sessions.some(
    (s) =>
      s.repoId === repoId && s.origin !== 'subagent' && ['running', 'waiting', 'starting'].includes(s.state),
  );
  const [ownWt, setOwnWt] = useState(mainBusy);
  const [yoloAsk, setYoloAsk] = useState(false);
  const [busy, setBusy] = useState(false);

  // A mode this backend lacks falls back to the default.
  const modeRow = (m: ApprovalMode) => info?.modes.find((r) => r.mode === m);
  useEffect(() => {
    if (modeRow(mode)?.native === null) setMode('accept-edits');
  });

  const start = async () => {
    if (!backend || busy) return;
    setBusy(true);
    try {
      const s = await api.call('session.create', {
        repoId,
        provider,
        backend,
        mode,
        worktree: ownWt ? 'new' : 'main',
        ...(model.trim() ? { model: model.trim() } : {}),
        ...(task.trim() ? { prompt: task.trim() } : {}),
      });
      onCreated(s);
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !yoloAsk) onClose();
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && tab === 'new') {
        e.preventDefault();
        void start();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  });

  return (
    <div className="veil" data-testid="new-session">
      <div className="modal ag-new-modal" style={{ width: 620 }} role="dialog" aria-modal="true">
        <div className="hd">
          <span className="seg">
            <button type="button" className={tab === 'new' ? 'on' : ''} onClick={() => setTab('new')}>
              <Icon name="plus" size="s" />
              New session
            </button>
            <button type="button" className={tab === 'resume' ? 'on' : ''} onClick={() => setTab('resume')}>
              <Icon name="history" size="s" />
              Resume a past CLI session
            </button>
          </span>
          <span className="sp" />
          <button type="button" className="btn icon sm ghost" onClick={onClose} title="Close (esc)">
            <Icon name="x" size="s" />
          </button>
        </div>
        {tab === 'resume' ? (
          <ResumeList repoId={repoId} agents={agents} onCreated={onCreated} onNew={() => setTab('new')} />
        ) : (
          <>
            <div className="bd">
              <div className="ag-prov">
                {PROVIDER_IDS.map((p) => {
                  const st = providerStatus(p, agents);
                  return (
                    <button
                      type="button"
                      key={p}
                      className={`opt${p === provider ? ' on' : ''}${st.ok ? '' : ' ag-off'}`}
                      disabled={!st.ok}
                      title={st.ok ? undefined : st.line}
                      onClick={() => setProvider(p)}
                      data-testid={`provider-${p}`}
                    >
                      <Avatar provider={p} size="l" />
                      <b className="sm">{PROVIDERS[p].label}</b>
                      <span className="t3 xs">
                        {st.line}
                        {st.mock ? ' · MOCK' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
              {backends.length > 1 && (
                <div className="field">
                  <span className="field-l">Backend</span>
                  <div className="row">
                    <span className="seg">
                      {backends.map((b) => (
                        <button
                          type="button"
                          key={b.backend}
                          className={b.backend === backend ? 'on' : ''}
                          onClick={() => setBackend(b.backend)}
                        >
                          {BACKEND_LABEL[b.backend]}
                        </button>
                      ))}
                    </span>
                    <span className="t3 xs">
                      {info?.login.status === 'signed-in' ? 'signed in' : info?.login.status}
                    </span>
                  </div>
                </div>
              )}
              <div className="field">
                <span className="field-l">Model</span>
                <div className="in" style={{ maxWidth: 260 }}>
                  <select
                    className="ag-select"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    aria-label="Model"
                    data-testid="model-select"
                  >
                    <option value="">CLI default</option>
                    {models?.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                        {m.label !== m.id ? ` (${m.id})` : ''}
                      </option>
                    ))}
                    {models === null && <option disabled>Asking the CLI for its models…</option>}
                  </select>
                  <Icon name="cd" size="s" />
                </div>
              </div>
              <div className="field">
                <span className="field-l">Approval mode</span>
                <div className="row wrap">
                  <span className="seg">
                    {MODE_ORDER.map((m) => {
                      const off = modeRow(m)?.native === null;
                      return (
                        <button
                          type="button"
                          key={m}
                          className={`${m === mode ? 'on' : ''}${off ? ' ag-off' : ''}`}
                          disabled={off}
                          title={off ? modeRow(m)?.note : MODES[m].desc}
                          onClick={() => (m === 'yolo' ? setYoloAsk(true) : setMode(m))}
                          style={m === 'yolo' && mode === 'yolo' ? { color: 'var(--bad)' } : undefined}
                        >
                          <span style={{ display: 'contents' }}>
                            <IconFor m={m} />
                            {MODES[m].label}
                          </span>
                        </button>
                      );
                    })}
                  </span>
                  <span className="t3 xs">default from Settings → Approvals</span>
                </div>
              </div>
              <div className="field">
                <span className="field-l">Task</span>
                <textarea
                  className="in ta ag-ta"
                  placeholder="What should it do? (optional)"
                  value={task}
                  onChange={(e) => setTask(e.target.value)}
                  aria-label="Task"
                />
              </div>
              <div className="field">
                <span className="field-l">Workspace</span>
                <div className="stack" style={{ gap: 2 }}>
                  <button type="button" className="row sm ag-plain" onClick={() => setOwnWt((x) => !x)}>
                    <span className={`chk${ownWt ? ' on' : ''}`} />
                    <b>Own worktree</b>
                    <span className="mono t3 xs">
                      {ownWt ? `../${repoName}.wt/<new> ← ${branch}` : `main checkout · ${branch}`}
                    </span>
                  </button>
                  {mainBusy && (
                    <div className="t3 xs" style={{ paddingLeft: 23 }}>
                      Another session is working in the main checkout.
                    </div>
                  )}
                </div>
              </div>
              <div className="field">
                <span className="field-l">Context</span>
                <div className="row sm t2 wrap">
                  <Icon name="file" size="s" />
                  <span className="mono">AGENTS.md</span>·<Icon name="hub" size="s" />
                  hub tools
                </div>
              </div>
            </div>
            <div className="ft">
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="btn pri"
                disabled={!backend || busy}
                onClick={() => void start()}
                data-testid="start-session"
              >
                Start session <span className="k">⌘⏎</span>
              </button>
            </div>
          </>
        )}
      </div>
      {yoloAsk && (
        <YoloConfirm
          title={task.trim() ? task.trim().split(/\s+/).slice(0, 6).join(' ') : 'New session'}
          provider={provider}
          native={modeRow('yolo')?.native}
          onCancel={() => setYoloAsk(false)}
          onConfirm={() => {
            setYoloAsk(false);
            setMode('yolo');
          }}
        />
      )}
    </div>
  );
}

function IconFor({ m }: { m: ApprovalMode }) {
  return <Icon name={MODES[m].icon} size="s" />;
}

const BACKEND_LABEL: Record<BackendId, string> = {
  'claude-native': 'Native · subscription',
  'claude-acp': 'ACP · API key',
  'codex-acp': 'Codex ACP',
  'antigravity-acp': 'Antigravity · Google account',
  'gemini-cli-acp': 'Gemini CLI · API key',
  'kimi-acp': 'Kimi ACP',
};

/** Resume chips mix providers, so they name the CLI itself. */
const CLI_LABEL: Record<BackendId, string> = {
  'claude-native': 'Claude Code',
  'claude-acp': 'Claude Code',
  'codex-acp': 'Codex',
  'antigravity-acp': 'Antigravity',
  'gemini-cli-acp': 'Gemini CLI',
  'kimi-acp': 'Kimi Code',
};

/** Resume a past CLI session (session.external.list → session.resume). */
function ResumeList({
  repoId,
  agents,
  onCreated,
  onNew,
}: {
  repoId: string;
  agents: AgentBackendInfo[] | null;
  onCreated: (s: SessionSummary) => void;
  onNew: () => void;
}) {
  const { api, toast } = useApp();
  const can = useMemo(() => (agents ?? []).filter((a) => a.installed && a.capabilities.list), [agents]);
  // Two backends of one CLI (Claude native and ACP) need telling apart.
  const chip = (b: BackendId) => {
    const p = can.find((a) => a.backend === b)?.provider;
    const twin = can.filter((a) => a.provider === p).length > 1;
    return twin ? `${CLI_LABEL[b]} · ${b.endsWith('-native') ? 'native' : 'ACP'}` : CLI_LABEL[b];
  };
  const [backend, setBackend] = useState<BackendId | undefined>(can[0]?.backend);
  useEffect(() => {
    if (!backend && can[0]) setBackend(can[0].backend);
  }, [can, backend]);
  const [list, setList] = useState<ExternalSession[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!backend) return;
    setList(null);
    setErr(null);
    api.call('session.external.list', { repoId, backend }).then(setList, (e: Error) => setErr(e.message));
  }, [api, repoId, backend]);
  return (
    <div className="bd" data-testid="resume-list">
      {can.length === 0 ? (
        <div className="t3 sm">No installed agent can list its past sessions.</div>
      ) : (
        <>
          <span className="seg">
            {can.map((a) => (
              <button
                type="button"
                key={a.backend}
                className={a.backend === backend ? 'on' : ''}
                onClick={() => setBackend(a.backend)}
              >
                <Avatar provider={a.provider} size="s" />
                {chip(a.backend)}
              </button>
            ))}
          </span>
          <div className="stack ag-resume">
            {err && <div className="bad-t sm">{err}</div>}
            {!list && !err && <div className="t3 sm">Asking the CLI…</div>}
            {list?.length === 0 && backend && (
              <div
                className="stack t3 sm"
                style={{ gap: 8, alignItems: 'flex-start' }}
                data-testid="resume-empty"
              >
                <span>
                  No past {chip(backend)} sessions in this repository yet. Sessions you run here, in the app
                  or with the CLI in this folder, show up in this list.
                </span>
                <button type="button" className="btn sm" onClick={onNew}>
                  <Icon name="plus" size="s" />
                  Start a new session
                </button>
              </div>
            )}
            {list?.map((x) => (
              <button
                type="button"
                key={x.externalId}
                className="opt ag-row"
                onClick={() =>
                  api
                    .call('session.resume', { repoId, backend: x.backend, externalId: x.externalId })
                    .then(onCreated, (e: Error) => toast(e.message, 'error'))
                }
              >
                <Icon name="history" size="s" />
                <div className="grow">
                  <b className="sm">{x.title}</b>
                  <div className="t3 xs mono">{x.externalId}</div>
                </div>
                <span className="t3 xs">{x.updatedAt ? new Date(x.updatedAt).toLocaleString() : ''}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
