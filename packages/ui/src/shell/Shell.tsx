import type { GitStatus } from '@aieditor/shared';
import { useEffect, useState } from 'react';
import { useEvent, useRpc } from '../api/hooks.ts';
import { RemoteOverlay } from '../features/remote/RemoteOverlay.tsx';
import { TerminalDrawer } from '../features/terminal/Terminal.tsx';
import { useApp } from '../state/app.tsx';
import { AgentTab } from '../tabs/agent/AgentTab.tsx';
import { PreviewTab } from '../tabs/preview/PreviewTab.tsx';
import { ReviewTab } from '../tabs/review/ReviewTab.tsx';
import { TopBar } from './TopBar.tsx';

/** App frame: top bar + the active tab's body (+ drawer and overlays later). */
export function Shell() {
  const { api, conn, repo, tab, toastMsg } = useApp();
  const statusRpc = useRpc('git.status', repo ? { repoId: repo.id } : null);
  const [status, setStatus] = useState<GitStatus | undefined>();
  useEffect(() => setStatus(statusRpc.data), [statusRpc.data]);
  useEvent('git.changed', (s) => s.repoId === repo?.id && setStatus(s));

  return (
    <div className="win app">
      <TopBar status={status} />
      {conn !== 'open' && (
        <span className={`chip ${conn === 'unauthorized' ? 'bad' : 'warn'} conn`} data-testid="conn">
          {conn === 'unauthorized'
            ? 'Not authorized: reopen from the app or pair this device'
            : `Daemon ${conn}…`}
        </span>
      )}
      <div className="body">
        {tab === 'agent' && <AgentTab status={status} />}
        {tab === 'review' && <ReviewTab status={status} error={statusRpc.error} reload={statusRpc.reload} />}
        {tab === 'preview' && <PreviewTab />}
      </div>
      <TerminalDrawer />
      {api.role === 'desktop' && <RemoteOverlay />}
      {toastMsg && (
        <div className={`toast app ${toastMsg.level}`} role="status">
          {toastMsg.text}
        </div>
      )}
    </div>
  );
}
