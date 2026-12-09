import {
  type AgentBackendInfo,
  type ModelOption,
  modelLabel,
  PROVIDERS,
  type ProviderId,
} from '@aieditor/shared';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { INSTALL } from '../../features/agents/AgentConnect.tsx';
import { useApp } from '../../state/app.tsx';
import { ProviderDot } from './ProviderDot.tsx';
import { providerStatus } from './providerStatus.ts';
import { agentLabel } from './sidebar.ts';
import { useModels } from './useSessions.ts';

const IDS = Object.keys(PROVIDERS) as ProviderId[];
/** Width of the model list (agent.css .ag-model-pop). */
const MODEL_W = 280;

/**
 * Composer agent picker (ag-empty): the harness, then its model. Hovering or clicking a harness opens its
 * models; picking one sets both. Harnesses that aren't installed are greyed out with the install command.
 */
export function AgentPicker({
  agents,
  provider,
  model,
  effort,
  onPick,
}: {
  agents: AgentBackendInfo[] | null;
  provider: ProviderId;
  model: string | undefined;
  /** Reasoning effort shown next to the model; the menu offers the levels the backend takes. */
  effort?: string | undefined;
  onPick: (provider: ProviderId, model: string | undefined, effort?: string | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const [row, setRow] = useState<ProviderId | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  // The model list goes where there is room: right of the harnesses (clear of the composer), else left,
  // else inside the menu under them.
  const [side, setSide] = useState<'right' | 'left' | 'inline'>('right');
  // Open above the whole composer, not over its text: lift by the picker's distance from the composer top.
  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    if (!open) return;
    const me = ref.current?.getBoundingClientRect();
    const box = ref.current?.closest('.cmp')?.getBoundingClientRect();
    setLift(me && box ? Math.max(0, me.top - box.top) : 0);
  }, [open]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure after the lift moved the menu
  useLayoutEffect(() => {
    if (!open || !pop.current) return;
    const r = pop.current.getBoundingClientRect();
    const need = MODEL_W + 16;
    setSide(window.innerWidth - r.right >= need ? 'right' : r.left >= need ? 'left' : 'inline');
  }, [open, lift]);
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
        aria-label={`Agent: ${label}${model ? `, model ${modelLabel(model, models ?? undefined)}` : ''}${effort ? `, effort ${effort}` : ''}`}
        onClick={() => {
          setOpen((o) => !o);
          setRow(provider);
        }}
        data-testid="agent-picker"
      >
        <ProviderDot provider={provider} />
        <span>{agentLabel({ provider, model, effort }, models ?? undefined)}</span>
        <Icon name="cd" size="s" />
      </button>
      {open && (
        <div
          ref={pop}
          className={`pop ag-agent-pop${side === 'inline' ? ' inline' : ''}`}
          role="menu"
          data-testid="agent-menu"
          style={lift ? { bottom: `calc(100% + ${lift + 6}px)` } : undefined}
        >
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
                  <ProviderDot provider={p} />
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
              side={side}
              info={agents?.find((a) => a.backend === providerStatus(row, agents).backend)}
              cur={row === provider ? model : undefined}
              effort={row === provider ? effort : undefined}
              onPick={(m) => {
                // A model pick keeps the effort when the harness stays; another harness starts on its default.
                onPick(row, m, row === provider ? effort : undefined);
                setOpen(false);
              }}
              onEffort={(e) => {
                onPick(row, row === provider ? model : undefined, e);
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
  effort,
  side,
  onPick,
  onEffort,
}: {
  info: AgentBackendInfo | undefined;
  side: 'right' | 'left' | 'inline';
  cur: string | undefined;
  effort: string | undefined;
  onPick: (model: string | undefined) => void;
  onEffort: (effort: string | undefined) => void;
}) {
  const models = useModels(info);
  return (
    <div className={`pop ag-model-pop ${side}`} role="menu" data-testid="model-menu">
      <ModelRows models={models} cur={cur} onPick={onPick} />
      <EffortRows info={info} cur={effort} onPick={onEffort} />
    </div>
  );
}

/**
 * Reasoning-effort rows: only the levels the backend offers (nothing renders when it offers none).
 * Levels the CLI reported but we could not verify are marked quietly.
 */
export function EffortRows({
  info,
  cur,
  onPick,
  withDefault = true,
}: {
  info: AgentBackendInfo | undefined;
  cur: string | undefined;
  onPick: (effort: string | undefined) => void;
  withDefault?: boolean;
}) {
  const levels = info?.efforts ?? [];
  if (levels.length === 0) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group inside a menu, not a form fieldset
    <div role="group" aria-label="Effort" data-testid="effort-rows">
      <div className="cap" style={{ padding: 'var(--s2) var(--s2) var(--s1)' }}>
        Effort{info?.effortsUnverified ? <span className="t3"> · unverified</span> : null}
      </div>
      {withDefault && (
        <button type="button" className={`mi${!cur ? ' on' : ''}`} onClick={() => onPick(undefined)}>
          {!cur ? <Icon name="check" size="s" /> : <span />}
          <span className="stack" style={{ gap: 1 }}>
            <span className="sm">CLI default{info?.defaultEffort ? ` · ${info.defaultEffort}` : ''}</span>
          </span>
          <span className="m" />
        </button>
      )}
      {levels.map((l) => (
        <button
          key={l}
          type="button"
          className={`mi${cur === l ? ' on' : ''}`}
          onClick={() => onPick(l)}
          data-testid={`effort-${l}`}
        >
          {cur === l ? <Icon name="check" size="s" /> : <span />}
          <span className="stack" style={{ gap: 1 }}>
            <span className="sm">{l}</span>
          </span>
          <span className="m" />
        </button>
      ))}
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
            {m.description ? (
              <span className="t3 xs ag-model-desc">{m.description}</span>
            ) : (
              m.label !== m.id && (
                <span className="t3 xs mono ell" title={m.id}>
                  {m.id}
                </span>
              )
            )}
          </span>
          <span className="m" />
        </button>
      ))}
    </>
  );
}
