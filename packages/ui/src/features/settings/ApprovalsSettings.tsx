import { APP_NAME, type ApprovalMode, type BackendId, PROVIDERS, resolveDefaultMode } from '@aieditor/shared';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { BACKEND_LABEL, MODE_LABEL, MODES, STATIC_MODES } from './modeTable.ts';
import { useAgents } from './useAgents.ts';
import { useSettings } from './useSettings.ts';

const BACKENDS = Object.keys(BACKEND_LABEL) as BackendId[];
const PROVIDER_OF = (b: BackendId) =>
  (Object.keys(PROVIDERS) as Array<keyof typeof PROVIDERS>).find((p) =>
    PROVIDERS[p].backends.includes(b),
  ) as keyof typeof PROVIDERS;

/** st-approvals (D9, D34): app-wide default plus a default per agent, mapped to each CLI's own mode. */
export function ApprovalsSettings() {
  const { settings, patch } = useSettings();
  const { agents } = useAgents();
  if (!settings) return <div className="t3">Loading…</div>;
  return (
    <>
      <div className="card pad row" data-testid="approvals-default">
        <div className="grow">
          <div className="sm b">Default for new sessions</div>
          <div className="t3 xs">Used by every agent that has no default of its own</div>
        </div>
        <span className="seg">
          {MODES.map((m) => (
            <button
              type="button"
              key={m}
              className={settings.defaultMode === m ? 'on' : ''}
              aria-pressed={settings.defaultMode === m}
              onClick={() => patch({ defaultMode: m })}
            >
              <Icon name={MODE_LABEL[m].icon} size="s" />
              {MODE_LABEL[m].label}
            </button>
          ))}
        </span>
      </div>
      <div className="sh3">Per agent</div>
      <div className="card" style={{ overflowX: 'auto' }}>
        <table className="tbl fit" data-testid="approvals-table">
          <colgroup>
            <col style={{ width: '21%' }} />
            <col style={{ width: '19%' }} />
            <col style={{ width: '13%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '18%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>Agent</th>
              <th>Default</th>
              <th>Ask all</th>
              <th>Accept edits</th>
              <th>Plan</th>
              <th>
                <span className="bad-t">Yolo</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {BACKENDS.map((b) => {
              const detected = agents?.find((a) => a.backend === b)?.modes;
              const mapping = detected?.length ? detected : STATIC_MODES[b];
              const own = settings.backends[b]?.defaultMode;
              const effective = resolveDefaultMode(settings, b);
              const nativeOf = (m: ApprovalMode) => mapping.find((x) => x.mode === m);
              return (
                <tr key={b} data-backend={b}>
                  <td>
                    <div className="row" style={{ gap: 6 }}>
                      <Avatar provider={PROVIDER_OF(b)} size="s" />
                      <div>
                        <div className="sm">{BACKEND_LABEL[b].name}</div>
                        <div className="t3 xs mono">{BACKEND_LABEL[b].how}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <select
                      className="pill"
                      style={{ height: 24 }}
                      aria-label={`Default mode for ${BACKEND_LABEL[b].name}`}
                      value={own ?? ''}
                      onChange={(e) =>
                        patch({
                          backends: {
                            [b]: {
                              ...(settings.backends[b] ?? { enabled: true }),
                              defaultMode: e.target.value || undefined,
                            },
                          },
                        })
                      }
                    >
                      <option value="" title={`App default: ${MODE_LABEL[effective].label}`}>
                        App default
                      </option>
                      {MODES.filter((m) => nativeOf(m)?.native !== null).map((m) => (
                        <option key={m} value={m}>
                          {MODE_LABEL[m].label}
                        </option>
                      ))}
                    </select>
                  </td>
                  {MODES.map((m) => {
                    const x = nativeOf(m);
                    return (
                      <td
                        key={m}
                        className={`mono xs ${x?.native ? '' : 't3'} ${m === 'yolo' && x?.native ? 'bad-t' : ''}`}
                        title={x?.note}
                      >
                        {x?.native ? x.native.replace(/([a-z])([A-Z])/g, '$1\u200b$2') : '—'}
                        {x?.unverified ? ' †' : ''}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="t3 xs">
        Applied when a session starts. Each cell is the CLI’s own name for that mode (what {APP_NAME} passes
        it). {APP_NAME} never edits <span className="mono">~/.claude/settings.json</span>,{' '}
        <span className="mono">~/.codex/config.toml</span> or any other CLI config; allow and deny rules in
        those files still apply on top. † not yet confirmed over ACP (research). “—” means the CLI has no such
        mode, so it is greyed out in sessions with that agent.
      </div>
      <div className="sh3">Safeguards</div>
      <div className="card pad stack" style={{ gap: 8 }}>
        <div className="row sm">
          <Icon name="bolt" size="s" />
          <span className="grow">
            Switching a session to Yolo always asks once, and the session stays marked in red
          </span>
          <span className="chip">always on</span>
        </div>
        <div className="row sm">
          <Icon name="hub" size="s" />
          <span className="grow">Children start in the default mode, never in their parent’s Yolo</span>
          <span className="chip">always on</span>
        </div>
        <div className="row sm">
          <Avatar provider="kimi" size="s" />
          <span className="grow">Spawns of Kimi Code always ask (membership: interactive use only)</span>
          <span className="chip">always on</span>
        </div>
      </div>
    </>
  );
}
