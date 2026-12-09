import { APP_NAME } from '@aieditor/shared';
import { useEffect, useState } from 'react';
import { Icon } from '../design/Icon.tsx';
import { useApp } from '../state/app.tsx';
import { desktop } from '../state/desktop.ts';
import { overlays, useOverlays } from './overlays.ts';
import { useUpdate } from './useUpdate.ts';

interface Running {
  sessions: number;
  children: number;
  devServers: string[];
  remote: boolean;
}

/** What quitting stops, read from the daemon (D14): sessions (children included), dev servers, remote access. */
function useRunning(active: boolean): Running | null {
  const { api, repo } = useApp();
  const [r, setR] = useState<Running | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    (async () => {
      const [sessions, remote] = await Promise.all([
        api.call('session.list', {}).catch(() => []),
        api.call('remote.status', {}).catch(() => null),
      ]);
      const recent = repo ? [repo.id] : [];
      const servers = (
        await Promise.all(recent.map((id) => api.call('devserver.state', { repoId: id }).catch(() => [])))
      ).flat();
      const configs = repo ? await api.call('devserver.configs', { repoId: repo.id }).catch(() => []) : [];
      const live_ = sessions.filter((s) => ['running', 'waiting', 'starting', 'idle'].includes(s.state));
      if (!live) return;
      setR({
        sessions: live_.length,
        children: live_.filter((s) => s.parentId).length,
        devServers: servers
          .filter((s) => s.status === 'running' || s.status === 'starting')
          .map((s) => {
            const c = configs.find((x) => x.id === s.configId);
            return c ? `“${c.name}” on port ${c.port}` : s.configId;
          }),
        remote: remote?.state === 'on' || remote?.state === 'starting',
      });
    })();
    return () => {
      live = false;
    };
  }, [active, api, repo]);
  return r;
}

/** sh-quit: nothing keeps running in the background, so quitting says exactly what stops. */
export function QuitModal() {
  const { quit } = useOverlays();
  const { api } = useApp();
  const running = useRunning(quit);
  const close = () => overlays.setQuit(false);
  const doQuit = () => {
    if (desktop) desktop.quit();
    else {
      close();
    }
  };
  // Nothing would stop: quit without asking.
  useEffect(() => {
    if (quit && running && !running.sessions && !running.devServers.length && !running.remote && desktop) {
      close();
      doQuit();
    }
  });
  if (!quit || !running) return null;
  const items: string[] = [];
  if (running.sessions)
    items.push(
      `${running.sessions} running agent session${running.sessions === 1 ? '' : 's'}${running.children ? ', children included' : ''}`,
    );
  for (const d of running.devServers) items.push(`Dev server ${d}`);
  if (running.remote) items.push('Remote access · your phone shows “desktop offline”');
  return (
    <div className="veil" data-testid="quit-modal">
      <div className="modal" style={{ width: 460 }}>
        <div className="hd">
          <div className="glyph warn" style={{ width: 36, height: 36, borderRadius: 11 }}>
            <Icon name="power" />
          </div>
          <span className="ttl">Quit {APP_NAME}?</span>
        </div>
        <div className="bd">
          {items.length ? (
            <>
              <div className="t2 sm">This stops:</div>
              <div className="card pad stack" style={{ gap: 'var(--s2)' }}>
                {items.map((t) => (
                  <div className="ck" key={t}>
                    <span className="dot run" />
                    {t}
                  </div>
                ))}
              </div>
              <div className="t3 sm">Sessions can be resumed next time where the CLI supports it.</div>
            </>
          ) : (
            <div className="t2 sm">
              Nothing is running. {APP_NAME} keeps nothing in the background after you quit.
            </div>
          )}
          {api.role !== 'desktop' && <div className="t3 xs">Only the desktop app can quit.</div>}
        </div>
        <div className="ft">
          <button type="button" className="btn" onClick={close}>
            Keep running
          </button>
          <button type="button" className="btn danger fillb" onClick={doQuit} disabled={!desktop}>
            {items.length ? 'Quit and stop all' : `Quit ${APP_NAME}`}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The quiet “Update ready” chip in the top bar. */
export function UpdateChip() {
  const u = useUpdate();
  if (u.state !== 'downloaded') return null;
  return (
    <button
      type="button"
      className="chip ac"
      style={{ height: 26, cursor: 'pointer' }}
      onClick={() => overlays.setUpdate(true)}
      data-testid="update-chip"
    >
      <Icon name="download" size="s" />
      Update ready
    </button>
  );
}

/** sh-update: macOS and Linux. Because quitting stops everything (D14), the default is to restart when idle. */
export function UpdatePrompt() {
  const { update } = useOverlays();
  const u = useUpdate();
  const { api, toast } = useApp();
  const [idleRestart, setIdleRestart] = useState(false);
  const [busy, setBusy] = useState<{ sessions: number; dev: number } | null>(null);

  useEffect(() => {
    if (!update) return;
    api.call('session.list', {}).then(
      (s) =>
        setBusy({ sessions: s.filter((x) => x.state === 'running' || x.state === 'waiting').length, dev: 0 }),
      () => setBusy({ sessions: 0, dev: 0 }),
    );
  }, [update, api]);

  // "Restart when idle": poll the sessions; restart once none is running.
  useEffect(() => {
    if (!idleRestart) return;
    const t = setInterval(async () => {
      const s = await api.call('session.list', {}).catch(() => null);
      if (s && !s.some((x) => x.state === 'running' || x.state === 'waiting' || x.state === 'starting')) {
        clearInterval(t);
        desktop?.restartForUpdate?.();
      }
    }, 3000);
    return () => clearInterval(t);
  }, [idleRestart, api]);

  if (!update) return null;
  const close = () => overlays.setUpdate(false);
  const ready = u.state === 'downloaded';
  return (
    <div
      className="pop"
      style={{ right: 150, top: 48, width: 380, padding: 'var(--s4)', gap: 'var(--s3)' }}
      data-testid="update-prompt"
    >
      <div className="row">
        <div className="glyph" style={{ width: 36, height: 36, borderRadius: 11 }}>
          <Icon name="download" />
        </div>
        <div className="grow">
          <b>
            {ready
              ? `${APP_NAME} ${u.version} is ready`
              : u.state === 'checking'
                ? 'Checking for updates…'
                : u.state === 'available'
                  ? `${APP_NAME} ${u.version} is downloading`
                  : u.state === 'error'
                    ? u.releasesUrl
                      ? 'Updates are not checked automatically here'
                      : 'Could not check for updates'
                    : `${APP_NAME} is up to date`}
          </b>
          <div className="t3 xs">
            {ready
              ? `Downloaded in the background · you’re on ${desktop?.appVersion ?? api.app?.version}`
              : u.state === 'error'
                ? u.releasesUrl
                  ? `You’re on ${desktop?.appVersion ?? api.app?.version}. Download the latest from GitHub Releases.`
                  : u.error
                : `You’re on ${desktop?.appVersion ?? api.app?.version}`}
          </div>
        </div>
      </div>
      {ready && u.notes && u.notes.length > 0 && (
        <ul className="t2 sm" style={{ paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 3 }}>
          {u.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {ready && (
        <div className="card pad t2 xs">
          Restarting stops {busy?.sessions ?? 0} running session{busy?.sessions === 1 ? '' : 's'} and any dev
          server. Sessions resume where the CLI supports it.
        </div>
      )}
      <div className="acts">
        {ready ? (
          <>
            <button
              type="button"
              className="btn pri"
              disabled={idleRestart}
              onClick={() => {
                setIdleRestart(true);
                toast('Will restart when no session is running');
                close();
              }}
            >
              Restart when idle
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                close();
                desktop?.restartForUpdate?.();
              }}
            >
              Restart now
            </button>
          </>
        ) : (
          <>
            {u.state === 'error' && u.releasesUrl && (
              <a
                className="btn pri"
                href={u.releasesUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="update-releases"
              >
                Open GitHub Releases
              </a>
            )}
            <button
              type="button"
              className="btn"
              onClick={() => desktop?.checkForUpdates?.()}
              disabled={u.state === 'checking'}
            >
              Check again
            </button>
          </>
        )}
        <span className="sp" />
        <button type="button" className="btn ghost" onClick={close}>
          {ready ? 'Later' : 'Close'}
        </button>
      </div>
    </div>
  );
}
