import type { AgentBackendInfo, SessionSummary } from '@aieditor/shared';
import { ProviderDot } from '../../design/ProviderDot.tsx';
import { useModels } from '../../domains/agents/data.ts';
import { rememberPick } from '../../domains/agents/picks.ts';
import { useSessionActions } from '../../domains/sessions/data.ts';
import { agentLabel, agentParts } from '../../domains/sessions/list.ts';
import { EffortControl, ModelPicker } from './AgentPicker.tsx';
import { clampEffort } from './effort.ts';

/**
 * The session's model and effort in the composer: switchers when the backend can change them mid-session,
 * else text.
 */
export function ModelControl({ s, info }: { s: SessionSummary; info: AgentBackendInfo | undefined }) {
  const actions = useSessionActions(s.id);
  const models = useModels(info);
  const canModel = Boolean(info?.modelSwitch) && !s.parentId && (models?.length ?? 0) > 0;
  const canEffort = Boolean(info?.effortSwitch) && !s.parentId && (info?.efforts?.length ?? 0) > 0;
  // With the effort control next to it the chip names the model only.
  const chip = canEffort ? agentParts(s, models ?? undefined).model : agentLabel(s, models ?? undefined);
  // A switch queued behind running work already shows as chosen (RelaunchNotice says when it applies).
  const effort = s.pendingRelaunch?.reason === 'effort' ? s.pendingRelaunch.value : s.effort;
  return (
    <span className="ag-modelbar">
      {canModel ? (
        <ModelPicker
          providers={[s.provider]}
          agents={info ? [info] : null}
          provider={s.provider}
          model={s.model}
          infoFor={() => info}
          chip={chip}
          chipTestId="composer-model"
          menuTestId="model-menu"
          title="Switch model"
          onPick={(_, m) => {
            if (!m || m === s.model) return;
            rememberPick(s.provider, m, undefined);
            void actions.setModel(m);
          }}
        />
      ) : (
        <span
          className="pill ghost sm ag-cmp-agent fixed"
          title={s.parentId ? "Uses its parent's model" : 'This agent keeps its model for the whole session'}
          data-testid="composer-model"
        >
          <ProviderDot provider={s.provider} />
          <span className="xs t2 ell">{chip}</span>
        </span>
      )}
      {canEffort && (
        <EffortControl
          info={info}
          value={clampEffort(effort ?? info?.defaultEffort, info?.efforts, info?.defaultEffort)}
          onChange={(e) => {
            if (e === effort) return;
            rememberPick(s.provider, s.model, e);
            void actions.setEffort(e);
          }}
        />
      )}
    </span>
  );
}
