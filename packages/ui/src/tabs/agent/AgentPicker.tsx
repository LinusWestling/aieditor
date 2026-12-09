import {
  type AgentBackendInfo,
  type ModelOption,
  modelLabel,
  PROVIDERS,
  type ProviderId,
} from '@aieditor/shared';
import { useEffect, useRef, useState } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { INSTALL } from '../../features/agents/AgentConnect.tsx';
import { useApp } from '../../state/app.tsx';
import { providerStatus } from './NewSession.tsx';
import { useModels } from './useSessions.ts';

const IDS = Object.keys(PROVIDERS) as ProviderId[];

/**
 * Composer agent picker (ag-empty): the harness, then its model. Hovering or clicking a harness opens its
 * models; picking one sets both. Harnesses that aren't installed are greyed out with the install command.
 */
export function AgentPicker({
  agents,
  provider,
  model,
  onPick,
}: {
  agents: AgentBackendInfo[] | null;
  provider: ProviderId;
  model: string | undefined;
  onPick: (provider: ProviderId, model: string | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const [row, setRow] = useState<ProviderId | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const info = agents?.find((a) => a.backend === providerStatus(provider, agents).backend);
  const models = useModels(info);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const label = PROVIDERS[provider].label;
  return (
    <span ref={ref} className="ag-agentpick">
      <button
        type="button"
        className="pill ghost sm ag-picker"
        style={{ height: 26 }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Agent: ${label}${model ? `, model ${modelLabel(model, models ?? undefined)}` : ''}`}
        onClick={() => {
          setOpen((o) => !o);
          setRow(provider);
        }}
        data-testid="agent-picker"
      >
        <Avatar provider={provider} size="s" />
        <span>
          {label}
          {model ? ` · ${modelLabel(model, models ?? undefined)}` : ''}
        </span>
        <Icon name="cd" size="s" />
      </button>
      {open && (
        <div className="pop ag-agent-pop" role="menu" data-testid="agent-menu">
          <div className="cap" style={{ padding: 'var(--s1) var(--s2) var(--s2)' }}>
            Who does it · model
          </div>
          {IDS.map((p) => {
            const st = providerStatus(p, agents);
            const off = !st.ok;
            return (
              <div key={p} className="ag-agentrow" onMouseEnter={() => !off && setRow(p)}>
                <button
                  type="button"
                  className={`mi${p === provider ? ' on' : ''}${off ? ' off' : ''}`}
                  disabled={off}
                  aria-haspopup={off ? undefined : 'menu'}
                  aria-expanded={row === p}
                  onClick={() => setRow(p)}
                  data-testid={`agent-row-${p}`}
                >
                  <Avatar provider={p} size="s" />
                  <span className="stack" style={{ gap: 1 }}>
                    <b className="sm">{PROVIDERS[p].label}</b>
                    <span className="t3 xs">{off ? 'Not installed' : st.line}</span>
                    {off && st.line !== 'checking…' && (
                      <span className="mono xs t3 ell" title={INSTALL[p]}>
                        {INSTALL[p]}
                      </span>
                    )}
                  </span>
                  <span className="m">{!off && <Icon name="cr" size="s" />}</span>
                </button>
              </div>
            );
          })}
          {row && providerStatus(row, agents).ok && (
            <ModelMenu
              key={row}
              info={agents?.find((a) => a.backend === providerStatus(row, agents).backend)}
              cur={row === provider ? model : undefined}
              onPick={(m) => {
                onPick(row, m);
                setOpen(false);
              }}
            />
          )}
        </div>
      )}
    </span>
  );
}

/** A harness's models: "CLI default" plus what the backend offers. */
function ModelMenu({
  info,
  cur,
  onPick,
}: {
  info: AgentBackendInfo | undefined;
  cur: string | undefined;
  onPick: (model: string | undefined) => void;
}) {
  const models = useModels(info);
  return (
    <div className="pop ag-model-pop" role="menu" data-testid="model-menu">
      <ModelRows models={models} cur={cur} onPick={onPick} />
    </div>
  );
}

/** Model rows, shared by the composer picker and the chat header's model menu. */
export function ModelRows({
  models,
  cur,
  onPick,
  withDefault = true,
}: {
  models: ModelOption[] | null;
  cur: string | undefined;
  onPick: (model: string | undefined) => void;
  withDefault?: boolean;
}) {
  const { toast } = useApp();
  return (
    <>
      {withDefault && (
        <button type="button" className={`mi${!cur ? ' on' : ''}`} onClick={() => onPick(undefined)}>
          {!cur ? <Icon name="check" size="s" /> : <span />}
          <span className="stack" style={{ gap: 1 }}>
            <span className="sm">CLI default</span>
            <span className="t3 xs">Whatever the CLI is set to</span>
          </span>
          <span className="m" />
        </button>
      )}
      {models === null && (
        <div className="t3 xs" style={{ padding: 'var(--s2)' }}>
          Asking the CLI for its models…
        </div>
      )}
      {models?.length === 0 && (
        <div className="t3 xs" style={{ padding: 'var(--s2)' }}>
          The CLI did not list its models (sign in first, or it has no choice).
        </div>
      )}
      {models?.map((m) => (
        <button
          key={m.id}
          type="button"
          className={`mi${cur === m.id ? ' on' : ''}`}
          onClick={() => onPick(m.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            navigator.clipboard?.writeText(m.id).then(
              () => toast(`Copied ${m.id}`),
              () => {},
            );
          }}
          data-testid={`model-${m.id}`}
        >
          {cur === m.id ? <Icon name="check" size="s" /> : <span />}
          <span className="stack" style={{ gap: 1 }}>
            <span className="sm">{m.label}</span>
            {(m.description || m.label !== m.id) && (
              <span className="t3 xs mono ell">{m.description ?? m.id}</span>
            )}
          </span>
          <span className="m" />
        </button>
      ))}
    </>
  );
}
