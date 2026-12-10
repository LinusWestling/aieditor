import {
  APP_NAME,
  type ApprovalMode,
  type BackendId,
  PROVIDERS,
  type ProviderId,
  type SessionSummary,
} from '@aieditor/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useSettings } from '../../features/settings/useSettings.ts';
import { useApp } from '../../state/app.tsx';
import { AgentPicker, EffortControl } from './AgentPicker.tsx';
import { Composer, type ComposerHandle, type ComposerImage } from './Composer.tsx';
import { clampEffort } from './effort.ts';
import { YoloConfirm } from './Modes.tsx';
import { providerStatus } from './providerStatus.ts';
import { type useAgents, useDefaultMode } from './useSessions.ts';

const PICK_KEY = `${APP_NAME}.agentPick`;
const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

type Pick = {
  /** Null represents an explicit reset to the backend’s CLI default. */
  model?: string | null;
  effort?: string;
  /** Last effort used with each model. */
  efforts?: Record<string, string>;
  /** Backend chosen by hand under Advanced. */
  backend?: BackendId;
};
type Stored = { provider?: ProviderId; picks: Partial<Record<ProviderId, Pick>> };

function readPicks(): Stored {
  try {
    const v = JSON.parse(localStorage.getItem(PICK_KEY) ?? 'null') as {
      provider?: string;
      model?: string;
      picks?: Partial<Record<string, Pick>>;
    } | null;
    if (!v) return { picks: {} };
    const provider = v.provider && v.provider in PROVIDERS ? (v.provider as ProviderId) : undefined;
    const picks: Stored['picks'] = {};
    for (const [k, p] of Object.entries(v.picks ?? {})) if (k in PROVIDERS && p) picks[k as ProviderId] = p;
    // Older shape: { provider, model }.
    if (provider && v.model && !picks[provider]) picks[provider] = { model: v.model };
    return { ...(provider ? { provider } : {}), picks };
  } catch {
    return { picks: {} };
  }
}

/** The last provider · model · effort the user picked by hand: the default for the next new chat. */
export function lastPick(): { provider?: ProviderId; model?: string; effort?: string } {
  const s = readPicks();
  if (!s.provider) return {};
  const { model, ...pick } = s.picks[s.provider] ?? {};
  return { provider: s.provider, ...pick, ...(model ? { model } : {}) };
}

/** The last model · effort picked for one provider. */
export function lastPickFor(provider: ProviderId): Pick {
  return readPicks().picks[provider] ?? {};
}

/** Remember a manual pick so the next new chat starts on it. */
export function rememberPick(provider: ProviderId, model: string | undefined, effort: string | undefined) {
  try {
    const s = readPicks();
    const prev = s.picks[provider] ?? {};
    const next: Pick = { ...prev, ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
    if (model && effort) next.efforts = { ...prev.efforts, [model]: effort };
    localStorage.setItem(PICK_KEY, JSON.stringify({ provider, picks: { ...s.picks, [provider]: next } }));
  } catch {}
}

/** Remember the backend override and reset this provider to that backend’s CLI default model. */
function rememberBackend(provider: ProviderId, backend: BackendId | undefined) {
  try {
    const s = readPicks();
    const { backend: _, ...prev } = s.picks[provider] ?? {};
    const next: Pick = { ...prev, model: null, ...(backend ? { backend } : {}) };
    localStorage.setItem(PICK_KEY, JSON.stringify({ ...s, picks: { ...s.picks, [provider]: next } }));
  } catch {}
}

/** The provider a draft starts with: the last manual pick, else the Settings default, else the first ready harness. */
export function draftProvider(
  agents: Parameters<typeof providerStatus>[1],
  defaultProvider: ProviderId | null | undefined,
): ProviderId {
  const last = lastPick().provider;
  const ok = (p: ProviderId | null | undefined): p is ProviderId => !!p && providerStatus(p, agents).ok;
  return [last, defaultProvider].find(ok) ?? PROVIDER_IDS.find(ok) ?? 'claude';
}

/**
 * A new session without a popup: an empty chat whose composer carries the same quiet controls as every
 * chat (attach, approval mode, workspace, agent · model), preset from the defaults. Nothing exists until
 * the user sends; the session is created by that first message.
 */
export function DraftChat({
  agents,
  mainBusy,
  onCreated,
  onProvider,
  onText,
  onDiscard,
  autoFocus = true,
}: {
  agents: ReturnType<typeof useAgents>['agents'];
  /** Another session is working in the main checkout: start in an own worktree. */
  mainBusy: boolean;
  onCreated: (s: SessionSummary) => void;
  onProvider: (p: ProviderId) => void;
  onText: (text: string) => void;
  /** Esc in the empty box. */
  onDiscard?: (() => void) | undefined;
  autoFocus?: boolean;
}) {
  const { api, repo, toast } = useApp();
  const { settings } = useSettings();
  const composer = useRef<ComposerHandle>(null);
  useEffect(() => {
    if (autoFocus) composer.current?.focus();
  }, [autoFocus]);

  const [pick, setPick] = useState<{
    provider: ProviderId;
    model: string | undefined;
    effort: string | undefined;
  } | null>(null);
  const provider = pick?.provider ?? draftProvider(agents, settings?.defaultProvider);
  const st = providerStatus(provider, agents);
  // The default backend of a harness, unless another installed one was chosen under Advanced.
  const [chosen, setChosen] = useState<Partial<Record<ProviderId, BackendId | undefined>>>(() =>
    Object.fromEntries(PROVIDER_IDS.map((p) => [p, lastPickFor(p).backend])),
  );
  const infoFor = (p: ProviderId) =>
    agents?.find((a) => a.backend === chosen[p] && a.installed) ??
    agents?.find((a) => a.backend === providerStatus(p, agents).backend);
  const info = infoFor(provider);
  // Defaults: the last manual pick for this provider, else Settings, else the CLI's own effort level.
  const last = useMemo(() => lastPickFor(provider), [provider]);
  const defaultModel = last.model === null ? undefined : last.model || settings?.defaultModels[provider];
  const model = pick && pick.provider === provider ? pick.model : defaultModel || undefined;
  const wanted =
    pick && pick.provider === provider
      ? pick.effort
      : (model ? last.efforts?.[model] : undefined) ||
        last.effort ||
        settings?.defaultEfforts?.[provider] ||
        info?.defaultEffort ||
        undefined;
  // What this backend takes; the wish itself is kept, so switching back restores it.
  const effort = clampEffort(wanted, info?.efforts, info?.defaultEffort);
  useEffect(() => onProvider(provider), [provider, onProvider]);
  const def = useDefaultMode(info?.backend);
  const [picked, setPicked] = useState<ApprovalMode | null>(null);
  const modeRow = (m: ApprovalMode) => info?.modes.find((r) => r.mode === m);
  // A mode this backend lacks falls back to Accept edits.
  const mode: ApprovalMode = (() => {
    const m = picked ?? def;
    return modeRow(m)?.native === null ? 'accept-edits' : m;
  })();
  const [yoloAsk, setYoloAsk] = useState(false);
  const [wt, setWt] = useState<boolean | null>(null);
  const folder = repo?.kind === 'folder';
  const ownWt = !folder && (wt ?? mainBusy);
  const [busy, setBusy] = useState(false);
  const branch = repo?.head.branch ?? 'main';

  const send = async (text: string, images?: ComposerImage[]) => {
    if (!repo || !info || busy) return false;
    setBusy(true);
    try {
      const base = {
        repoId: repo.id,
        provider,
        backend: info.backend,
        mode,
        worktree: ownWt ? ('new' as const) : ('main' as const),
        ...(model ? { model } : {}),
        ...(effort && info.efforts?.includes(effort) ? { effort } : {}),
      };
      // Images ride on the prompt call (session.create takes text only).
      const s = images?.length
        ? await api.call('session.create', base)
        : await api.call('session.create', { ...base, prompt: text });
      if (images?.length) await api.call('session.prompt', { sessionId: s.id, text, images });
      rememberPick(provider, model, effort);
      onCreated(s);
      return true;
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
      return false;
    }
  };

  return (
    <section className="panel grow ag-main ag-draft" style={{ position: 'relative' }} data-testid="agent-tab">
      <div className="ag-draft-hero">
        <div className="ag-draft-h">What should we work on?</div>
        {!repo && <div className="t3 sm">Open a repository first</div>}
      </div>
      <div className="ag-draft-cmp">
        <Composer
          ref={composer}
          draftKey="new"
          placeholder="Describe the task…"
          mode={mode}
          info={info}
          provider={provider}
          working={false}
          disabled={!repo || !st.ok}
          attach
          picker={
            <span className="ag-modelbar">
              <AgentPicker
                agents={agents}
                provider={provider}
                model={model}
                infoFor={infoFor}
                onBackend={(p, b) => {
                  if (b === infoFor(p)?.backend) return;
                  if (p === provider) setPick({ provider, model: undefined, effort: wanted });
                  const own = b === providerStatus(p, agents).backend ? undefined : b;
                  setChosen((c) => ({ ...c, [p]: own }));
                  rememberBackend(p, own);
                }}
                onPick={(p, m) => {
                  // A pick becomes the default for the next new chat. The model's own last effort wins,
                  // else the effort stays (another harness starts on its own).
                  const prev = lastPickFor(p);
                  const e =
                    (m ? prev.efforts?.[m] : undefined) ??
                    (p === provider ? wanted : (prev.effort ?? settings?.defaultEfforts?.[p] ?? wanted));
                  setPick({ provider: p, model: m, effort: e });
                  const to = infoFor(p);
                  rememberPick(p, m, clampEffort(e, to?.efforts, to?.defaultEffort));
                }}
              />
              <EffortControl
                info={info}
                value={effort}
                onChange={(e) => {
                  setPick({ provider, model, effort: e });
                  rememberPick(provider, model, e);
                }}
              />
            </span>
          }
          extra={
            <button
              type="button"
              className={`mode ag-wt${ownWt ? ' on' : ''}`}
              aria-pressed={ownWt}
              disabled={folder}
              onClick={() => setWt(!ownWt)}
              title={
                folder
                  ? 'A folder is not a git repository: the session works in the folder itself'
                  : ownWt
                    ? `Works in its own worktree, branched from ${branch}`
                    : `Works in the main checkout · ${branch}${mainBusy ? ' (another session is busy there)' : ''}`
              }
              data-testid="worktree-toggle"
            >
              <Icon name="wt" size="s" />
              {folder ? 'In the folder' : ownWt ? 'Own worktree' : 'Main checkout'}
            </button>
          }
          onText={onText}
          {...(onDiscard ? { onEscapeEmpty: onDiscard } : {})}
          onMode={(m) => (m === 'yolo' ? setYoloAsk(true) : setPicked(m))}
          onSend={send}
        />
      </div>
      {yoloAsk && (
        <YoloConfirm
          title="New session"
          provider={provider}
          native={modeRow('yolo')?.native}
          onCancel={() => setYoloAsk(false)}
          onConfirm={() => {
            setYoloAsk(false);
            setPicked('yolo');
          }}
        />
      )}
    </section>
  );
}
