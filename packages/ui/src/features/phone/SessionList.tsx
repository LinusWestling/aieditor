import {
  type PermissionRequest,
  PROVIDERS,
  type ProviderId,
  type ProviderUsage,
  type SessionSummary,
  type SpawnRequest,
} from '@aieditor/shared';
import { useMemo, useState } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { Empty } from '../../design/layout.tsx';
import { groupArchived } from '../../domains/sessions/archive.ts';
import { childKind } from '../../domains/sessions/list.ts';
import { treeOrder } from '../../domains/sessions/logic.ts';
import { useUsage } from '../../domains/usage/data.ts';
import { orderWindows } from '../../domains/usage/format.ts';
import { ProviderUsageRows } from '../../domains/usage/ProviderUsageRows.tsx';
import { phoneStateDot } from './logic.ts';
import type { PhoneNav } from './PhoneMain.tsx';

/* ph-sessions: what needs you, the usage row, then the session tree (archived ones folded away). */

export function SessionList({
  sessions,
  perms,
  spawns,
  nav,
}: {
  sessions: SessionSummary[];
  perms: PermissionRequest[];
  spawns: SpawnRequest[];
  nav: PhoneNav;
}) {
  const asking = spawns.filter((r) => r.state !== 'queued');
  const waiting = new Set([...perms.map((p) => p.sessionId), ...asking.map((r) => r.parentSessionId)]);
  // Archived sessions (the hub puts finished children and sub-agents away) stay out of the tree.
  const { rows, archRows } = useMemo(() => {
    const { active, archived } = groupArchived(sessions);
    return { rows: treeOrder(active), archRows: treeOrder(archived) };
  }, [sessions]);
  const [showArch, setShowArch] = useState(false);

  return (
    <div className="pscroll" data-testid="ph-sessions">
      {perms.length + asking.length > 0 && (
        <NeedsYou sessions={sessions} perms={perms} asking={asking} nav={nav} />
      )}
      <UsageRow />
      <div className="cap pcap">Sessions</div>
      {[...rows, ...(showArch ? archRows : [])].map(({ s, depth }) => {
        const w = waiting.has(s.id);
        return (
          <button
            type="button"
            key={s.id}
            className="prow"
            style={{ paddingLeft: 16 + Math.min(depth, 3) * 22 }}
            onClick={() => nav.chat(s.id)}
            data-testid="ph-session-row"
          >
            <span className={`dot ${phoneStateDot(s.state, w)}`} />
            <Avatar provider={s.provider} />
            <div className="min0">
              <div className="tt ell">{s.title}</div>
              <div className={`st ell${w ? ' acc' : ''}`}>
                {s.parentId && <span className={`sx-kind ${childKind(s)}`}>{childKind(s)}</span>}
                {w ? 'needs you' : (s.statusLine ?? s.state)}
                {s.backend === 'claude-native' ? ' · native' : ''}
              </div>
            </div>
            <Icon name="cr" size="s" />
          </button>
        );
      })}
      {archRows.length > 0 && (
        <button
          type="button"
          className="btn ghost sm parch"
          onClick={() => setShowArch(!showArch)}
          data-testid="ph-archived"
        >
          <Icon name={showArch ? 'cu' : 'cd'} size="s" />
          {showArch ? 'Hide archived' : `Archived (${archRows.length})`}
        </button>
      )}
      {!rows.length && !archRows.length && <Empty>No sessions yet. Start one with +.</Empty>}
    </div>
  );
}

/** Pending permission requests and spawn requests, each opening the session that asks. */
function NeedsYou({
  sessions,
  perms,
  asking,
  nav,
}: {
  sessions: SessionSummary[];
  perms: PermissionRequest[];
  asking: SpawnRequest[];
  nav: PhoneNav;
}) {
  const title = (id: string) => sessions.find((s) => s.id === id)?.title ?? 'Session';
  const prov = (id: string): ProviderId => sessions.find((s) => s.id === id)?.provider ?? 'claude';
  const head = (id: string) => (
    <div className="h">
      <span className="dot wait" />
      <Avatar provider={prov(id)} size="s" />
      <span className="ttl">{title(id)}</span>
    </div>
  );
  return (
    <>
      <div className="cap pcap top">Needs you</div>
      <div className="stack pgutter">
        {perms.map((p) => (
          <button type="button" key={p.id} className="tc ask" onClick={() => nav.chat(p.sessionId)}>
            {head(p.sessionId)}
            {p.detail.command ? (
              <div className="cmd">{p.detail.command}</div>
            ) : (
              <div className="bd sm t2">{p.title}</div>
            )}
          </button>
        ))}
        {asking.map((r) => (
          <button type="button" key={r.id} className="tc ask" onClick={() => nav.chat(r.parentSessionId)}>
            {head(r.parentSessionId)}
            <div className="bd sm t2">
              Wants to start a {PROVIDERS[r.provider].label} session: {r.title}
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

/** Collapsible 5-hour and weekly limits on the sessions home, so they are one tap away without a chat. */
function UsageRow() {
  const { usage } = useUsage();
  const [open, setOpen] = useState(false);
  const shown = usage.filter((u) => u.available && u.windows.length);
  const top = (u: ProviderUsage) => orderWindows(u.windows).find((w) => w.usedPct !== null);
  return (
    <div className="stack pgutter" data-testid="ph-usage-row">
      <button
        type="button"
        className="bare row sm pusage"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="bolt" size="s" />
        <span className="t2">Usage</span>
        <span className="sp" />
        {!open &&
          shown.map((u) => {
            const w = top(u);
            return w ? (
              <span key={`${u.provider}:${u.backend}`} className="t3 xs">
                {PROVIDERS[u.provider].label.split(' ')[0]} {Math.round(w.usedPct ?? 0)}%
              </span>
            ) : null;
          })}
        <Icon name={open ? 'cu' : 'cd'} size="s" />
      </button>
      {open && <ProviderUsageRows usage={usage} />}
    </div>
  );
}
