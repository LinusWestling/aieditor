import type { AgentBackendInfo, BackendId, ExternalSession, SessionSummary } from '@aieditor/shared';
import { useEffect, useMemo, useState } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';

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
export function ResumeList({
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

/** "Resume a CLI session": the list of past CLI sessions in a small dialog (opened from the + button's menu). */
export function ResumeDialog({
  repoId,
  agents,
  onClose,
  onCreated,
}: {
  repoId: string;
  agents: AgentBackendInfo[] | null;
  onClose: () => void;
  onCreated: (s: SessionSummary) => void;
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="veil" data-testid="resume-dialog">
      <div
        className="modal"
        style={{ width: 600 }}
        role="dialog"
        aria-modal="true"
        aria-label="Resume a past CLI session"
      >
        <div className="hd">
          <span className="ttl">Resume a past CLI session</span>
          <span className="sp" />
          <button
            type="button"
            className="btn icon sm ghost"
            onClick={onClose}
            title="Close (esc)"
            aria-label="Close"
          >
            <Icon name="x" size="s" />
          </button>
        </div>
        <ResumeList repoId={repoId} agents={agents} onCreated={onCreated} onNew={onClose} />
      </div>
    </div>
  );
}
