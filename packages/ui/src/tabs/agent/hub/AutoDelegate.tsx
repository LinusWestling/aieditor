import type { SessionSummary } from '@aieditor/shared';
import { useRpc } from '../../../api/hooks.ts';
import { Avatar, Icon } from '../../../design/Icon.tsx';
import { usePopover } from '../../../shell/usePopover.ts';
import { useApp } from '../../../state/app.tsx';
import { liveHubChildren } from './useHub.ts';

/**
 * ag-auto: the per-session auto-delegate chip (always visible while on) and its popover with the
 * limits. The daemon enforces the limits (D24); this only shows and toggles them. Children never
 * inherit the toggle. Max depth / children are app settings (desktop only; the phone reads them).
 */
export function AutoDelegateControl({
  session,
  sessions,
  menuButton,
  reported,
}: {
  session: SessionSummary;
  sessions: SessionSummary[];
  /** Also render the "…" session-menu button that opens the popover (chat header). */
  menuButton?: boolean;
  /** Children that reported back (see reportedChildren); they no longer count as running. */
  reported?: ReadonlySet<string>;
}) {
  const { api, toast } = useApp();
  const pop = usePopover();
  const settings = useRpc('settings.get', {});
  const limits = settings.data?.hub ?? { maxDepth: 2, maxRunningChildren: 4 };
  const running = liveHubChildren(sessions, session.id, reported).length;
  const isDesktop = api.role === 'desktop';

  const toggle = async () => {
    try {
      await api.call('hub.autoDelegate.set', { sessionId: session.id, enabled: !session.autoDelegate });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const setLimit = async (key: 'maxDepth' | 'maxRunningChildren', v: number) => {
    try {
      await api.call('settings.set', { patch: { hub: { ...limits, [key]: v } } });
      settings.reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const atLimit = running >= limits.maxRunningChildren;

  return (
    <div ref={pop.ref} style={{ position: 'relative', display: 'flex', gap: 'var(--s2)' }}>
      {session.autoDelegate && (
        <button type="button" className="chip ac" onClick={pop.toggle} data-testid="autodelegate-chip">
          <Icon name="hub" size="s" />
          Auto-delegate · {running}/{limits.maxRunningChildren}
        </button>
      )}
      {menuButton && (
        <button type="button" className="btn icon sm ghost" title="Session menu" onClick={pop.toggle}>
          <Icon name="more" />
        </button>
      )}
      {pop.open && (
        <div
          className="pop"
          style={{ right: 0, top: 30, width: 310, padding: 'var(--s4)', gap: 'var(--s3)' }}
          data-testid="autodelegate-pop"
        >
          <div className="row">
            <b>Auto-delegate</b>
            <span className="sp" />
            <button
              type="button"
              className={`tog${session.autoDelegate ? ' on' : ''}`}
              aria-pressed={session.autoDelegate}
              aria-label="Auto-delegate"
              onClick={toggle}
            />
          </div>
          <div className="t2 sm">This session may start sessions without asking, within limits.</div>
          <div className="stack" style={{ gap: 6 }}>
            <div className="row sm">
              <span className="t2">Max depth</span>
              <span className="sp" />
              <Seg
                values={[1, 2]}
                value={limits.maxDepth}
                disabled={!isDesktop}
                onPick={(v) => setLimit('maxDepth', v)}
              />
            </div>
            <div className="row sm">
              <span className="t2">Max running children</span>
              <span className="sp" />
              <Seg
                values={[2, 4, 6]}
                value={limits.maxRunningChildren}
                disabled={!isDesktop}
                onPick={(v) => setLimit('maxRunningChildren', v)}
              />
            </div>
            <div className="row sm">
              <span className="t2">Running now</span>
              <span className="sp" />
              <b className={atLimit ? 'warn-t' : ''}>
                {running} of {limits.maxRunningChildren}
              </b>
            </div>
          </div>
          <hr className="d" />
          <div className="row xs t2" style={{ gap: 6, alignItems: 'flex-start' }}>
            <Avatar provider="kimi" size="s" />
            <span>Kimi spawns always ask: its membership covers interactive use only.</span>
          </div>
          <div className="t3 xs">
            Children never inherit auto-delegate. Their shell and network actions follow their own approval
            mode.
          </div>
        </div>
      )}
    </div>
  );
}

function Seg({
  values,
  value,
  disabled,
  onPick,
}: {
  values: number[];
  value: number;
  disabled?: boolean;
  onPick: (v: number) => void;
}) {
  return (
    <span className="seg">
      {values.map((v) => (
        // biome-ignore lint/a11y/useSemanticElements: the design system styles `.seg span` segments
        <span
          key={v}
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-pressed={v === value}
          aria-disabled={disabled}
          className={v === value ? 'on' : ''}
          onClick={() => !disabled && v !== value && onPick(v)}
        >
          {v}
        </span>
      ))}
    </span>
  );
}
