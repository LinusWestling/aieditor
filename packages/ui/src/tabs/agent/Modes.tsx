import { type AgentBackendInfo, type ApprovalMode, PROVIDERS, type ProviderId } from '@aieditor/shared';
import { useEffect, useRef } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { MODE_ORDER, MODES, openSettings, useDefaultMode } from './useSessions.ts';

export function ModePill({
  mode,
  onClick,
  pending,
}: {
  mode: ApprovalMode;
  onClick: () => void;
  pending?: boolean | undefined;
}) {
  return (
    <button
      type="button"
      className="mode"
      title="Approval mode for this session (⇧⇥)"
      onClick={onClick}
      data-testid="mode-pill"
      disabled={pending}
      aria-busy={pending}
    >
      <Icon name={MODES[mode].icon} size="s" />
      {pending ? 'Switching…' : MODES[mode].label}
      <Icon name="cd" size="s" />
    </button>
  );
}

/** Next selectable mode for ⇧⇥ (skips modes this CLI lacks). */
export function nextMode(cur: ApprovalMode, info: AgentBackendInfo | undefined): ApprovalMode {
  const ok = MODE_ORDER.filter((m) => info?.modes.find((r) => r.mode === m)?.native !== null);
  const i = ok.indexOf(cur);
  return ok[(i + 1) % ok.length] ?? cur;
}

/**
 * Approval-mode selector (ag-mode). Each mode maps to the CLI's own mode, shown on the right;
 * a mode the CLI lacks is greyed out with the reason. Yolo asks once before it switches.
 */
export function ModeMenu({
  cur,
  info,
  provider,
  onPick,
  onClose,
}: {
  cur: ApprovalMode;
  info: AgentBackendInfo | undefined;
  provider: ProviderId;
  onPick: (m: ApprovalMode) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const def = useDefaultMode(info?.backend);
  const { toast } = useApp();
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [onClose]);
  const label = PROVIDERS[provider].label;
  const curNative = info?.modes.find((r) => r.mode === cur)?.native;
  return (
    <div ref={ref} className="pop ag-mode-pop" data-testid="mode-menu">
      <div className="row" style={{ padding: 'var(--s1) var(--s2) var(--s2)' }}>
        <span className="cap">Approval mode · this session</span>
        <span className="sp" />
        <span className="kbd">⇧⇥</span>
      </div>
      {MODE_ORDER.map((m) => {
        const row = info?.modes.find((r) => r.mode === m);
        const off = row?.native === null;
        return (
          <button
            type="button"
            key={m}
            className={`mi${m === cur ? ' on' : ''}${off ? ' off' : ''}`}
            disabled={off}
            title={row?.note}
            onClick={() => !off && onPick(m)}
          >
            <Icon name={MODES[m].icon} size="s" />
            <div>
              <b className="sm">{MODES[m].label}</b>
              {m === def && <span className="t3 xs"> default</span>}
              <div className="t3 xs">
                {off ? (row?.note ?? `${label} has no such mode`) : MODES[m].desc}
                {!off && row?.note ? ` · ${row.note}` : ''}
                {row?.unverified ? ' · unverified over ACP' : ''}
              </div>
            </div>
            <span className="m">
              {off ? '—' : (row?.native ?? '')}
              {m === cur && (
                <div className="acc" style={{ marginTop: 3 }}>
                  <Icon name="check" size="s" />
                </div>
              )}
            </span>
          </button>
        );
      })}
      <hr className="d" />
      <div className="t3 xs" style={{ padding: 'var(--s1) var(--s2)' }}>
        {curNative ? (
          <>
            {label} runs with <span className="mono">{curNative}</span>.{' '}
          </>
        ) : null}
        A change applies from the next step. Your {label} config is never edited.
      </div>
      <button
        type="button"
        className="mi"
        style={{ alignItems: 'center' }}
        onClick={() => {
          onClose();
          if (!openSettings('approvals')) toast('Change the default in Settings → Approvals.');
        }}
      >
        <Icon name="gear" size="s" />
        <span className="sm">Default for new sessions</span>
        <span className="m row" style={{ gap: 4, whiteSpace: 'nowrap' }}>
          {MODES[def].label}
          <Icon name="cd" size="s" />
        </span>
      </button>
    </div>
  );
}

/** Yolo · one-time confirm (ag-yolo-confirm). Names exactly what stops asking. */
export function YoloConfirm({
  title,
  provider,
  native,
  onCancel,
  onConfirm,
}: {
  title: string;
  provider: ProviderId;
  native: string | null | undefined;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const label = PROVIDERS[provider].label;
  const cancel = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    cancel.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return (
    <div className="veil" data-testid="yolo-confirm">
      <div
        className="modal"
        style={{ width: 540 }}
        role="dialog"
        aria-modal="true"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          } else if (e.key === 'Tab') {
            e.preventDefault();
            if (e.target === cancel.current) confirm.current?.focus();
            else cancel.current?.focus();
          }
        }}
      >
        <div className="hd">
          <div className="glyph bad" style={{ width: 36, height: 36, borderRadius: 11 }}>
            <Icon name="bolt" />
          </div>
          <span className="ttl">Turn on Yolo for “{title}”?</span>
        </div>
        <div className="bd">
          <div className="t2 sm">
            {label} will edit files, run commands and use the network <b>without asking you</b>. No approval
            cards, on this computer or on your phone.
          </div>
          <div className="card pad stack" style={{ gap: 8 }}>
            <div className="row sm">
              <Icon name="undo" size="s" />
              <span>File edits stay revertible in Code review.</span>
            </div>
            <div className="row sm">
              <span className="bad-t">
                <Icon name="warn" size="s" />
              </span>
              <span>Commands and network calls can’t be undone.</span>
            </div>
            <div className="row sm">
              <Icon name="hub" size="s" />
              <span>Sub-sessions it starts run in Yolo too. Spawns still follow Delegation.</span>
            </div>
            <div className="row sm">
              <Icon name="key" size="s" />
              <span>
                {label} switches to <span className="mono">{native ?? 'its no-prompt mode'}</span> for this
                session. Your {label} config is not changed.
              </span>
            </div>
          </div>
          <div className="t3 xs">
            The session stays marked{' '}
            <span className="yolo-tag" style={{ verticalAlign: -3 }}>
              <Icon name="bolt" />
              YOLO
            </span>{' '}
            in the tree, header, strip and composer until you switch back.
          </div>
        </div>
        <div className="ft">
          <button ref={cancel} type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn danger fillb"
            ref={confirm}
            onClick={onConfirm}
            data-testid="yolo-confirm-btn"
          >
            <Icon name="bolt" size="s" />
            Turn on Yolo
          </button>
        </div>
      </div>
    </div>
  );
}
