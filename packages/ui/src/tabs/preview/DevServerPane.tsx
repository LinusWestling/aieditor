import type { DevServerConfig, DevServerState } from '@aieditor/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useEvent, useRpc } from '../../api/hooks.ts';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { RunConfigModal } from './RunConfigModal.tsx';

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping ANSI colour codes from process logs
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

/** pv-dev, pv-dev-stopped, pv-dev-config: run configs, live iframe on the isolated origin, logs. */
export function DevServerPane() {
  const { api, repo, toast } = useApp();
  const repoId = repo?.id ?? '';
  const configs = useRpc('devserver.configs', repo ? { repoId } : null);
  const states = useRpc('devserver.state', repo ? { repoId } : null);
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState(false);
  const [frameKey, setFrameKey] = useState(0);
  const [logs, setLogs] = useState('');
  const [logFrom, setLogFrom] = useState(0);
  const logRef = useRef<HTMLDivElement>(null);

  const list = configs.data ?? [];
  const cfg: DevServerConfig | undefined = list.find((c) => c.id === sel) ?? list[0];
  const state: DevServerState | undefined = states.data?.find((s) => s.configId === cfg?.id);
  const status = state?.status ?? 'stopped';

  // Events carry status only (no URLs/tickets); a transition reloads the state for fresh URLs.
  useEvent('devserver.state', (s) => {
    if (s.repoId === repoId) states.reload();
  });
  useEvent('devserver.log', (l) => {
    if (l.repoId === repoId && l.configId === cfg?.id) setLogs((cur) => (cur + l.chunk).slice(-60_000));
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload logs when the selected config changes
  useEffect(() => {
    setLogFrom(0);
    if (!cfg || !repo) return setLogs('');
    api.call('devserver.logs', { repoId, configId: cfg.id, tail: 500 }).then(
      (t) => setLogs(t),
      () => setLogs(''),
    );
  }, [api, repoId, cfg?.id]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: follow the tail when logs grow
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [logs]);

  const act = useCallback(
    async (kind: 'start' | 'stop' | 'restart') => {
      if (!cfg) return;
      try {
        if (kind !== 'start') await api.call('devserver.stop', { repoId, configId: cfg.id });
        if (kind !== 'stop') await api.call('devserver.start', { repoId, configId: cfg.id });
      } catch (e) {
        toast((e as Error).message, 'error');
      }
      states.reload();
    },
    [api, cfg, repoId, states.reload, toast],
  );

  const visibleLogs = logs.slice(logFrom).replace(ANSI, '');
  const running = status === 'running' && state?.previewUrl;
  const dot =
    status === 'running' ? 'run' : status === 'starting' ? 'wait' : status === 'crashed' ? 'err' : 'done';

  return (
    <section
      className="panel grow"
      style={{ position: 'relative' }}
      data-testid="preview-dev"
      data-status={status}
    >
      <div
        className="ph"
        style={{ flexWrap: 'wrap', height: 'auto', minHeight: 48, padding: 'var(--s2) var(--s4)' }}
      >
        {list.length > 0 && (
          <span className="seg">
            {list.map((c) => (
              <button
                type="button"
                key={c.id}
                className={c.id === cfg?.id ? 'on' : ''}
                onClick={() => setSel(c.id)}
              >
                {c.name} :{c.port}
              </button>
            ))}
          </span>
        )}
        {cfg && (
          <>
            <span className={`dot ${dot}`} />
            <span className="t2 xs" data-testid="dev-status">
              {status === 'running'
                ? 'running'
                : status === 'starting'
                  ? 'starting…'
                  : status === 'crashed'
                    ? `crashed${state?.exitCode !== undefined ? ` (exit ${state.exitCode})` : ''}`
                    : 'stopped'}
            </span>
            {status === 'running' || status === 'starting' ? (
              <>
                <button type="button" className="btn sm ghost" onClick={() => void act('stop')}>
                  <Icon name="stop" size="s" />
                  Stop
                </button>
                <button type="button" className="btn sm ghost" onClick={() => void act('restart')}>
                  <Icon name="refresh" size="s" />
                  Restart
                </button>
              </>
            ) : (
              <button type="button" className="btn sm pri" onClick={() => void act('start')}>
                <Icon name="play" size="s" />
                {status === 'crashed' ? 'Restart' : 'Start'}
              </button>
            )}
          </>
        )}
        <span className="sp" />
        <span className="seg">
          <button
            type="button"
            className={phone ? '' : 'on'}
            title="Desktop width"
            onClick={() => setPhone(false)}
          >
            <Icon name="monitor" size="s" />
          </button>
          <button
            type="button"
            className={phone ? 'on' : ''}
            title="Phone width"
            onClick={() => setPhone(true)}
          >
            <Icon name="phone" size="s" />
          </button>
        </span>
        {cfg && (
          <button
            type="button"
            className="btn sm"
            title={cfg.phone ? undefined : 'Enable “Phone” for this configuration first'}
            onClick={() =>
              toast(
                cfg.phone
                  ? 'Paired devices open this through the remote preview origin once remote access is on (Settings → Remote).'
                  : 'Enable “Phone” for this configuration first.',
              )
            }
          >
            Open on phone
          </button>
        )}
        <button
          type="button"
          className="btn icon sm ghost"
          title="Run configurations"
          onClick={() => setEditing(true)}
          data-testid="dev-config-open"
        >
          <Icon name="gear" size="s" />
        </button>
      </div>

      {running ? (
        <div
          style={{ flex: 1, display: 'flex', padding: 'var(--s3)', minHeight: 0, justifyContent: 'center' }}
        >
          <div className="devframe" style={phone ? { maxWidth: 375, flex: '0 0 375px' } : undefined}>
            <div className="devbar">
              <button
                type="button"
                className="btn icon sm ghost"
                title="Back to start"
                onClick={() => setFrameKey((k) => k + 1)}
              >
                <Icon name="cl" size="s" />
              </button>
              <button
                type="button"
                className="btn icon sm ghost"
                title="Reload"
                onClick={() => setFrameKey((k) => k + 1)}
              >
                <Icon name="refresh" size="s" />
              </button>
              <div className="in grow" style={{ height: 24, minHeight: 24 }}>
                <span className="mono xs t2 ell">
                  {state?.localUrl ?? new URL(state.previewUrl as string).origin}
                </span>
              </div>
            </div>
            <iframe
              key={`${frameKey}:${state?.pid}`}
              title="Dev server preview"
              src={state?.previewUrl}
              sandbox="allow-scripts allow-forms allow-same-origin"
              referrerPolicy="no-referrer"
              data-testid="dev-frame"
              style={{ flex: 1, border: 0, width: '100%', background: '#fff' }}
            />
          </div>
        </div>
      ) : (
        <div className="fill">
          <div className="empty" data-testid="dev-empty">
            <div className="glyph">
              <Icon name="globe" />
            </div>
            {!cfg ? (
              <>
                <b>No run configurations yet</b>
                <span className="t3 xs">Add the command and port of your dev server.</span>
                <button type="button" className="btn pri" onClick={() => setEditing(true)}>
                  <Icon name="plus" size="s" />
                  Add configuration
                </button>
              </>
            ) : status === 'starting' ? (
              <>
                <b>Starting “{cfg.name}”…</b>
                <span className="mono t3 xs">waiting for port {cfg.port}</span>
              </>
            ) : (
              <>
                <b>
                  “{cfg.name}” is {status === 'crashed' ? 'not running: it crashed' : 'not running'}
                </b>
                <span className="mono t3 xs">
                  {cfg.command} → port {cfg.port}
                </span>
                <button type="button" className="btn pri" onClick={() => void act('start')}>
                  <Icon name="play" size="s" />
                  {status === 'crashed' ? 'Restart' : 'Start'}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <div
        style={{
          height: 168,
          flex: 'none',
          display: 'flex',
          flexDirection: 'column',
          borderTop: '1px solid var(--line)',
        }}
      >
        <div className="row" style={{ height: 34, padding: '0 var(--s4)', flex: 'none' }}>
          <span className="cap">Logs</span>
          <span className="sp" />
          <button type="button" className="btn sm ghost" onClick={() => setLogFrom(logs.length)}>
            Clear
          </button>
        </div>
        <div
          className="term"
          ref={logRef}
          style={{ paddingTop: 0, overflow: 'auto', whiteSpace: 'pre-wrap' }}
          data-testid="dev-logs"
        >
          {visibleLogs || (status === 'stopped' ? <i>No output yet.</i> : null)}
        </div>
      </div>

      {editing && (
        <RunConfigModal
          initial={list}
          canSave={true}
          onClose={() => setEditing(false)}
          onSave={async (next) => {
            try {
              await api.call('devserver.saveConfigs', { repoId, configs: next });
              configs.reload();
              states.reload();
              setEditing(false);
            } catch (e) {
              toast((e as Error).message, 'error');
            }
          }}
        />
      )}
    </section>
  );
}
