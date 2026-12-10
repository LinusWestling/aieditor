/** The JSON Claude Code pipes to the `statusLine` command (cost, context window, rate limits). */
import { CONTEXT_SIZE, type UsageState } from '../scenario/usage.ts';
import { MODEL } from './host.ts';
import { MOCK_CLAUDE_VERSION } from './transcript.ts';

export interface StatusSource {
  sessionId: string;
  transcriptPath: string;
  cwd: string;
  usage: UsageState;
  startedAt: number;
  turns: number;
  linesAdded: number;
  linesRemoved: number;
  /** API-key login: no subscription rate limits. */
  apiKey: boolean;
}

export function statusJson(s: StatusSource): Record<string, unknown> {
  const u = s.usage;
  const size = CONTEXT_SIZE['context-spend'] ?? 200_000;
  const json: Record<string, unknown> = {
    hook_event_name: 'Status',
    session_id: s.sessionId,
    transcript_path: s.transcriptPath,
    cwd: s.cwd,
    model: MODEL,
    workspace: { current_dir: s.cwd, project_dir: s.cwd },
    version: MOCK_CLAUDE_VERSION,
    output_style: { name: 'default' },
    cost: {
      total_cost_usd: Math.round(u.costUsd * 10_000) / 10_000,
      total_duration_ms: Date.now() - s.startedAt,
      total_api_duration_ms: s.turns * 2400,
      total_lines_added: s.linesAdded,
      total_lines_removed: s.linesRemoved,
    },
    exceeds_200k_tokens: u.contextUsed > 200_000,
    context_window: {
      total_input_tokens: u.contextUsed,
      total_output_tokens: Math.round(u.contextUsed / 12),
      context_window_size: size,
      used_percentage: Math.round((u.contextUsed / size) * 100),
      current_usage: {
        input_tokens: 1200,
        output_tokens: 350,
        cache_creation_input_tokens: 800,
        cache_read_input_tokens: Math.max(0, u.contextUsed - 2000),
      },
    },
    prompt_cache: {
      caching_observed: true,
      warm: true,
      ttl: 300,
      expires_at: Math.round(Date.now() / 1000) + 300,
    },
  };
  if (!s.apiKey) {
    json.rate_limits = {
      five_hour: { used_percentage: u.sessionPct, resets_at: Math.round(u.sessionResetsAt / 1000) },
      seven_day: { used_percentage: u.weeklyPct, resets_at: Math.round(u.weeklyResetsAt / 1000) },
    };
  }
  return json;
}
