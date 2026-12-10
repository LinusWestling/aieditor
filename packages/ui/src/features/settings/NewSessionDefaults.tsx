import { type AgentBackendInfo, PROVIDERS, type ProviderId } from '@aieditor/shared';
import { useModels } from '../../domains/agents/data.ts';
import { useSettings } from '../../domains/settings/data.ts';

/** Where a new session starts: harness and its model. Empty means "last used" / "the CLI's own default". */
export function NewSessionDefaults({ agents }: { agents: AgentBackendInfo[] | undefined }) {
  const { settings, patch } = useSettings();
  const provider = settings?.defaultProvider ?? null;
  const info = provider
    ? agents?.find((a) => a.provider === provider && a.installed && a.login.status !== 'signed-out')
    : undefined;
  const models = useModels(info);
  if (!settings) return null;
  const model = provider ? (settings.defaultModels[provider] ?? '') : '';
  const effort = provider ? (settings.defaultEfforts?.[provider] ?? '') : '';
  const levels = info?.efforts ?? [];
  return (
    <div
      className="card pad row"
      data-testid="new-session-defaults"
      style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}
    >
      <div className="grow">
        <div className="sm b">New session starts with</div>
        <div className="t3 xs">
          The agent, model and effort a new session preselects. You can change them per session.
        </div>
      </div>
      <label className="row xs t2 gap-1h">
        Agent
        <select
          className="in"
          value={provider ?? ''}
          aria-label="Default agent"
          onChange={(e) => void patch({ defaultProvider: e.target.value || null })}
        >
          <option value="">Last used</option>
          {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => (
            <option key={p} value={p}>
              {PROVIDERS[p].label}
            </option>
          ))}
        </select>
      </label>
      <label className="row xs t2 gap-1h">
        Model
        <select
          className="in"
          value={model}
          disabled={!provider}
          aria-label="Default model"
          onChange={(e) => {
            if (!provider) return;
            const next = { ...settings.defaultModels };
            if (e.target.value) next[provider] = e.target.value;
            else delete next[provider];
            void patch({ defaultModels: next });
          }}
        >
          <option value="">CLI default</option>
          {model && !models?.some((m) => m.id === model) && <option value={model}>{model}</option>}
          {models?.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      {levels.length > 0 && (
        <label className="row xs t2 gap-1h">
          Effort
          <select
            className="in"
            value={effort}
            disabled={!provider}
            aria-label="Default effort"
            onChange={(e) => {
              if (!provider) return;
              const next = { ...settings.defaultEfforts };
              if (e.target.value) next[provider] = e.target.value;
              else delete next[provider];
              void patch({ defaultEfforts: next });
            }}
          >
            <option value="">CLI default</option>
            {effort && !levels.includes(effort) && <option value={effort}>{effort}</option>}
            {levels.map((l) => (
              <option key={l} value={l}>
                {l}
                {info?.effortsUnverified ? ' (unverified)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
