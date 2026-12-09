import type { GitStatus } from '@aieditor/shared';
import type { ReactNode } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { usePopover } from '../../shell/usePopover.ts';
import type { ReviewCmd } from './util.ts';

export type View = 'split' | 'uni' | 'edit';

/** Toolbar over the diff: view switch + Fetch / Pull / Push + the ⋯ menu (cr-more). */
export function ReviewBar({
  title,
  view,
  onView,
  wrap,
  onWrap,
  narrow,
  status,
  busy,
  onFetch,
  onPull,
  onPush,
  onCmd,
  extra,
  wrapBar,
}: {
  title: ReactNode;
  view?: View | undefined;
  onView?: ((v: View) => void) | undefined;
  wrap?: boolean | undefined;
  onWrap?: (() => void) | undefined;
  narrow: boolean;
  status: GitStatus | undefined;
  busy: boolean;
  onFetch: () => void;
  onPull: () => void;
  onPush: () => void;
  onCmd: (c: ReviewCmd) => void;
  extra?: ReactNode;
  /** Let the toolbar flow onto a second line instead of running out of its panel. */
  wrapBar?: boolean;
}) {
  const more = usePopover();
  const head = status?.branch;
  const ahead = head?.ahead ?? 0;
  const behind = head?.behind ?? 0;
  const noUpstream = !!head?.branch && !head.upstream;
  const unborn = !!head && head.oid === null && !!head.branch;
  return (
    <div
      className="ph"
      style={
        wrapBar
          ? { gap: 'var(--s2)', flexWrap: 'wrap', height: 'auto', minHeight: 48, paddingBlock: 6 }
          : { gap: 'var(--s2)' }
      }
    >
      {title}
      <span className="sp" />
      {extra}
      {view && onView && (
        <span className="seg" role="tablist">
          {(['split', 'uni', 'edit'] as const).map((v) => {
            const hidden = narrow && v === 'split';
            if (hidden) return null;
            return (
              <button
                type="button"
                key={v}
                className={view === v ? 'on' : ''}
                onClick={() => onView(v)}
                data-testid={`view-${v}`}
              >
                {v === 'split' ? 'Split' : v === 'uni' ? 'Unified' : 'Edit'}
              </button>
            );
          })}
        </span>
      )}
      {view && view !== 'edit' && onWrap && (
        <button
          type="button"
          className={`btn sm ghost${wrap ? ' on' : ''}`}
          aria-pressed={wrap}
          title="Wrap long lines (W)"
          onClick={onWrap}
          data-testid="wrap-btn"
        >
          Wrap
        </button>
      )}
      <span className="row" style={{ gap: 2, marginLeft: 'var(--s2)', flex: 'none' }}>
        <button
          type="button"
          className="btn sm ghost"
          onClick={onFetch}
          disabled={busy}
          data-testid="fetch-btn"
          title="Fetch"
        >
          <Icon name="refresh" size="s" />
          {narrow ? '' : 'Fetch'}
        </button>
        <button
          type="button"
          className="btn sm ghost"
          onClick={onPull}
          disabled={busy || !head?.upstream}
          data-testid="pull-btn"
          title={
            head?.upstream
              ? `Pull from ${head.upstream}`
              : unborn
                ? 'Nothing to pull yet: this repository has no commits'
                : 'No upstream to pull from'
          }
        >
          <Icon name="down" size="s" />
          {narrow ? '' : 'Pull'}
          {behind > 0 ? ` ${behind}` : ''}
        </button>
        <button
          type="button"
          className="btn sm"
          onClick={onPush}
          disabled={busy || !head?.branch || unborn}
          data-testid="push-btn"
          title={
            unborn
              ? 'Make a first commit before publishing'
              : noUpstream
                ? 'Publish this branch to origin'
                : 'Push'
          }
        >
          <Icon name="up" size="s" />
          {noUpstream ? 'Publish' : 'Push'}
          {ahead > 0 ? ` ${ahead}` : ''}
        </button>
        <span ref={more.ref} style={{ position: 'relative' }}>
          <button
            type="button"
            className="btn icon sm ghost"
            onClick={more.toggle}
            data-testid="more-btn"
            title="More Git actions"
          >
            <Icon name="more" size="s" />
          </button>
          {more.open && (
            <div className="pop" style={{ right: 0, top: 32, width: 240 }} data-testid="more-menu">
              {(
                [
                  ['history', 'History', 'log'],
                  ['stash', 'Stash changes…', 'stash'],
                  ['merge', 'Merge a branch…', 'merge'],
                  ['branch', 'New branch…', 'new-branch'],
                  ['cmd', 'Keyboard shortcuts', 'keys'],
                ] as const
              ).map(([icon, label, cmd]) => (
                <button
                  type="button"
                  key={cmd}
                  className="it"
                  onClick={() => {
                    more.setOpen(false);
                    onCmd(cmd);
                  }}
                >
                  <Icon name={icon} size="s" />
                  <span className="sm">{label}</span>
                </button>
              ))}
              <hr className="d" />
              <button
                type="button"
                className="it bad-t"
                onClick={() => {
                  more.setOpen(false);
                  onCmd('discard-all');
                }}
              >
                <Icon name="trash" size="s" />
                <span className="sm">Discard all changes…</span>
              </button>
            </div>
          )}
        </span>
      </span>
    </div>
  );
}
