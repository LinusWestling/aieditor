import {
  APP_NAME,
  type ApprovalMode,
  PROVIDERS,
  type ProviderId,
  type SessionSummary,
} from '@aieditor/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useSettings } from '../../features/settings/useSettings.ts';
import { useApp } from '../../state/app.tsx';
import { AgentPicker } from './AgentPicker.tsx';
import { Composer, type ComposerHandle, type ComposerImage } from './Composer.tsx';
import { YoloConfirm } from './Modes.tsx';
import { providerStatus } from './providerStatus.ts';
import { type useAgents, useDefaultMode } from './useSessions.ts';

const PICK_KEY = `${APP_NAME}.agentPick`;
const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

function lastPick(): { provider?: ProviderId; model?: string } {
  try {
    const v = JSON.parse(localStorage.getItem(PICK_KEY) ?? 'null') as {
      provider?: string;
      model?: string;
    } | null;
    if (v?.provider && v.provider in PROVIDERS)
      return { provider: v.provider as ProviderId, ...(v.model ? { model: v.model } : {}) };
  } catch {}
  return {};
}

/** The provider a draft starts with: Settings default, else the last pick, else the first ready harness. */
export function draftProvider(
  agents: Parameters<typeof providerStatus>[1],
  defaultProvider: ProviderId | null | undefined,
): ProviderId {
  const last = lastPick().provider;
  const ok = (p: ProviderId | null | undefined): p is ProviderId => !!p && providerStatus(p, agents).ok;
  return [defaultProvider, last].find(ok) ?? PROVIDER_IDS.find(ok) ?? 'claude';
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
  const last = useMemo(lastPick, []);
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
  const model =
    pick && pick.provider === provider
      ? pick.model
      : settings?.defaultModels[provider] ||
        (last.provider === provider ? last.model : undefined) ||
        undefined;
  const effort =
    pick && pick.provider === provider ? pick.effort : settings?.defaultEfforts?.[provider] || undefined;
  useEffect(() => onProvider(provider), [provider, onProvider]);

  const st = providerStatus(provider, agents);
  const info = agents?.find((a) => a.backend === st.backend);
  const def = useDefaultMode(st.backend);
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
    if (!repo || !st.backend || busy) return false;
    setBusy(true);
    try {
      const base = {
        repoId: repo.id,
        provider,
        backend: st.backend,
        mode,
        worktree: ownWt ? ('new' as const) : ('main' as const),
        ...(model ? { model } : {}),
        ...(effort && info?.efforts?.includes(effort) ? { effort } : {}),
      };
      // Images ride on the prompt call (session.create takes text only).
      const s = images?.length
        ? await api.call('session.create', base)
        : await api.call('session.create', { ...base, prompt: text });
      if (images?.length) await api.call('session.prompt', { sessionId: s.id, text, images });
      try {
        localStorage.setItem(PICK_KEY, JSON.stringify({ provider, ...(model ? { model } : {}) }));
      } catch {}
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
          placeholder="Describe the task…"
          mode={mode}
          info={info}
          provider={provider}
          working={false}
          disabled={!repo || !st.ok}
          attach
          picker={
            <AgentPicker
              agents={agents}
              provider={provider}
              model={model}
              effort={effort}
              onPick={(p, m, e) => setPick({ provider: p, model: m, effort: e })}
            />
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
