import {
  type AgentBackendInfo,
  type BackendId,
  modelLabel,
  PROVIDERS,
  type ProviderId,
} from '@aieditor/shared';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { INSTALL } from '../../features/agents/AgentConnect.tsx';
import { useApp } from '../../state/app.tsx';
import { effortLabel } from './effort.ts';
import { ProviderDot } from './ProviderDot.tsx';
import { providerStatus } from './providerStatus.ts';
import { agentParts } from './sidebar.ts';
import { useModels } from './useSessions.ts';

const IDS = Object.keys(PROVIDERS) as ProviderId[];
/** Width of the menu (agent.css .ag-model-pop). */
const MENU_W = 300;

const BACKEND_NAME: Partial<Record<BackendId, string>> = {
  'claude-native': 'Native CLI',
  'claude-acp': 'ACP adapter',
  'antigravity-acp': 'Antigravity',
  'gemini-cli-acp': 'Gemini CLI',
};

/** The draft composer's agent · model chip: every harness's models in one menu. */
export function AgentPicker({
  agents,
  provider,
  model,
  infoFor,
  onBackend,
  onPick,
}: {
  agents: AgentBackendInfo[] | null;
  provider: ProviderId;
  model: string | undefined;
  /** The backend a new session of this harness would use. */
  infoFor: (p: ProviderId) => AgentBackendInfo | undefined;
  onBackend: (p: ProviderId, backend: BackendId) => void;
  onPick: (provider: ProviderId, model: string | undefined) => void;
}) {
  const models = useModels(infoFor(provider));
  const label = PROVIDERS[provider].label;
  return (
    <ModelPicker
      providers={IDS}
      agents={agents}
      provider={provider}
      model={model}
      infoFor={infoFor}
      onBackend={onBackend}
      onPick={onPick}
      chip={agentParts({ provider, model }, models ?? undefined).model}
      chipClass="ag-picker"
      chipTestId="agent-picker"
      menuTestId="agent-menu"
      ariaLabel={`Agent: ${label}${model ? `, model ${modelLabel(model, models ?? undefined)}` : ''}`}
    />
  );
}

/**
 * A chip that opens one list of models under their harness names. Headers and the Advanced rows keep
 * it open. Type to filter, arrows to move, Enter to pick, Esc to close.
 */
export function ModelPicker({
  providers,
  agents,
  provider,
  model,
  infoFor,
  onBackend,
  onPick,
  chip,
  chipClass = '',
  chipTestId,
  menuTestId,
  ariaLabel,
  title,
}: {
  providers: ProviderId[];
  agents: AgentBackendInfo[] | null;
  provider: ProviderId;
  model: string | undefined;
  infoFor: (p: ProviderId) => AgentBackendInfo | undefined;
  /** Set to offer the backend override of harnesses that have several. */
  onBackend?: (p: ProviderId, backend: BackendId) => void;
  onPick: (provider: ProviderId, model: string | undefined) => void;
  chip: string;
  chipClass?: string;
  chipTestId: string;
  menuTestId: string;
  ariaLabel?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ bottom?: string; right?: number; maxHeight?: number }>({});

  // Open above the whole composer, not over its text, and stay inside the window.
  useLayoutEffect(() => {
    if (!open) return;
    const me = ref.current?.getBoundingClientRect();
    if (!me) return;
    const top = ref.current?.closest('.cmp')?.getBoundingClientRect().top ?? me.top;
    setPlace({
      bottom: `calc(100% + ${Math.max(0, me.top - top) + 6}px)`,
      right: Math.min(0, me.right - MENU_W - 8),
      maxHeight: Math.min(480, Math.max(220, top - 16)),
    });
    search.current?.focus();
  }, [open]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.isComposing ||
        e.keyCode === 229 ||
        !ref.current?.contains(document.activeElement)
      )
        return;
      e.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    const rows = [...(list.current?.querySelectorAll<HTMLButtonElement>('[data-nav]') ?? [])];
    const inSearch = e.target === search.current;
    // The row that Enter / ArrowDown reach from the search box: the first match, else the current model.
    const lead = (query ? undefined : rows.find((r) => r.getAttribute('aria-checked') === 'true')) ?? rows[0];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (inSearch) {
        (e.key === 'ArrowDown' ? lead : rows.at(-1))?.focus();
        return;
      }
      const next = rows.indexOf(e.target as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1);
      (rows[next] ?? search.current)?.focus();
    } else if (e.key === 'Enter' && inSearch) {
      e.preventDefault();
      if (lead?.hasAttribute('data-model')) lead.click();
    } else if (!inSearch && e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey) {
      search.current?.focus();
    }
  };

  return (
    <span
      ref={ref}
      className="ag-agentpick"
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={`pill ghost sm ag-cmp-agent ${chipClass}`}
        style={{ height: 26 }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title}
        onClick={() => {
          setQuery('');
          setOpen((o) => !o);
        }}
        data-testid={chipTestId}
      >
        <ProviderDot provider={provider} />
        <span className="xs t2 ell">{chip}</span>
        <Icon name="cd" size="s" />
      </button>
      {open && (
        <div
          className="pop ag-model-pop"
          role="dialog"
          aria-label="Choose a model"
          style={place}
          onKeyDown={onKeyDown}
          // Clicks on headers and gaps keep the focus (and the keyboard) in the menu.
          onMouseDown={(e) => {
            if (e.target !== search.current && e.target !== list.current) e.preventDefault();
          }}
          data-testid={menuTestId}
        >
          <input
            ref={search}
            className="ag-ml-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter models…"
            aria-label="Filter models"
            spellCheck={false}
            data-testid="model-filter"
          />
          <div ref={list} className="ag-ml-list">
            {providers.map((p) => (
              <ProviderGroup
                key={p}
                p={p}
                agents={agents}
                info={infoFor(p)}
                query={query.trim().toLowerCase()}
                selected={p === provider ? (model ?? null) : undefined}
                onBackend={onBackend}
                onPick={(m) => {
                  close();
                  onPick(p, m);
                }}
              />
            ))}
          </div>
        </div>
      )}
    </span>
  );
}

/** One harness: its name (not clickable), its models, and the backend override when it has several. */
function ProviderGroup({
  p,
  agents,
  info,
  query,
  selected,
  onBackend,
  onPick,
}: {
  p: ProviderId;
  agents: AgentBackendInfo[] | null;
  info: AgentBackendInfo | undefined;
  query: string;
  /** The current model when this is the current harness (null: its CLI default). */
  selected: string | null | undefined;
  onBackend: ((p: ProviderId, backend: BackendId) => void) | undefined;
  onPick: (model: string | undefined) => void;
}) {
  const { toast } = useApp();
  const [advanced, setAdvanced] = useState(false);
  const st = providerStatus(p, agents);
  const off = agents !== null && !st.ok;
  const models = useModels(off ? undefined : info);
  const { label } = PROVIDERS[p];
  const named = label.toLowerCase().includes(query);
  const shown = (models ?? []).filter(
    (m) => named || m.label.toLowerCase().includes(query) || m.id.toLowerCase().includes(query),
  );
  if (query && !named && !shown.length) return null;
  const backends = (agents ?? []).filter((a) => a.provider === p && a.installed);
  const overridden = info && st.backend && info.backend !== st.backend;
  const row = (id: string | undefined, name: string, hint?: string) => {
    const on = selected === (id ?? null);
    return (
      // biome-ignore lint/a11y/useSemanticElements: a menu choice that closes on pick, not a form radio
      <button
        key={id ?? ''}
        type="button"
        role="radio"
        aria-checked={on}
        className={`mi${on ? ' on' : ''}`}
        title={hint}
        onClick={() => onPick(id)}
        onContextMenu={(e) => {
          if (!id) return;
          e.preventDefault();
          navigator.clipboard?.writeText(id).then(
            () => toast(`Copied ${id}`),
            () => {},
          );
        }}
        data-nav
        data-model
        data-testid={id ? `model-${id}` : `model-default-${p}`}
      >
        {on ? <Icon name="check" size="s" /> : <span />}
        <span className="sm ell">{name}</span>
        <span className="m" />
      </button>
    );
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a titled group of choices, not a form fieldset
    <div className={`ag-ml-group${off ? ' off' : ''}`} role="group" aria-label={label}>
      <div className="ag-ml-head" data-testid={`agent-row-${p}`}>
        <ProviderDot provider={p} />
        <span className="cap">{label}</span>
        <span className="t3 xs ell">{off ? 'Not installed' : st.line}</span>
      </div>
      {off ? (
        <div className="ag-ml-note mono ell" title={INSTALL[p]}>
          {INSTALL[p]}
        </div>
      ) : models === null ? (
        <div className="ag-ml-note">Asking the CLI for its models…</div>
      ) : models.length === 0 ? (
        row(undefined, 'CLI default model', 'The CLI did not list its models')
      ) : (
        shown.map((m) => row(m.id, m.label, m.description ?? m.id))
      )}
      {!off && !query && onBackend && backends.length > 1 && (
        <>
          <button
            type="button"
            className="ag-ml-adv"
            aria-expanded={advanced}
            onClick={() => setAdvanced((a) => !a)}
            data-nav
            data-testid={`advanced-${p}`}
          >
            <Icon name={advanced ? 'cd' : 'cr'} size="s" />
            Advanced
            {overridden ? ` · ${BACKEND_NAME[info.backend] ?? info.backend}` : ''}
          </button>
          {advanced && (
            <div className="ag-ml-backends">
              {backends.map((b) => (
                <button
                  key={b.backend}
                  type="button"
                  className={`chip${b.backend === info?.backend ? ' on' : ''}`}
                  aria-pressed={b.backend === info?.backend}
                  onClick={() => onBackend(p, b.backend)}
                  data-nav
                  data-testid={`backend-${b.backend}`}
                >
                  {BACKEND_NAME[b.backend] ?? b.backend}
                  {b.backend === st.backend ? ' (default)' : ''}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Reasoning effort next to the model chip: one click switches, only the levels the backend takes. */
export function EffortControl({
  info,
  value,
  onChange,
}: {
  info: AgentBackendInfo | undefined;
  value: string | undefined;
  onChange: (effort: string) => void;
}) {
  const levels = info?.efforts ?? [];
  if (levels.length === 0) return null;
  const unverified = info?.effortsUnverified ? ' (list not verified with the CLI)' : '';
  return (
    // biome-ignore lint/a11y/useSemanticElements: a segmented control, not a form fieldset
    <div className="seg ag-effort" role="group" aria-label="Effort" data-testid="effort-control">
      {levels.map((l) => (
        <button
          key={l}
          type="button"
          className={value === l ? 'on' : ''}
          aria-pressed={value === l}
          title={`Effort: ${l}${unverified}`}
          onClick={() => onChange(l)}
          data-testid={`effort-${l}`}
        >
          {effortLabel(l)}
        </button>
      ))}
    </div>
  );
}
