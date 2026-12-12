# modules/usage (W7)

Usage and limits per provider (D30, D35, ARCHITECTURE §6). Only what a CLI reports is shown; a missing
value is omitted or `null` and nothing is estimated.

| File | Role |
|---|---|
| `claude-statusline.ts` | `parseClaudeStatusLine(json)` and `claudeStatusLineSetting({ sessionId, dataDir, cwd? })` for W3's `--settings` file |
| `statuslineShim.ts` | `STATUSLINE_SHIM_SOURCE` (the `usage-statusline.mjs` wrapper, as a string so it survives bundling) and `ensureShim(dataDir)` |
| `account.ts` | `AccountUsage`: Codex and Kimi plan limits, asked from each CLI (see below) |
| `claude-watcher.ts` | watches `<dataDir>/usage/claude/<sessionId>.json` drop files |
| `acp.ts` | `readAcpUsage(raw, backend)`: tolerant readers for `BackendSink.usage(raw)` |
| `limit.ts` | `parseUsageLimit`: reads plan exhaustion and reset times from CLI notices |
| `envelope.ts` | `usageEnvelopeSchema` / `UsageEnvelope`: the generic envelope below |
| `store.ts` | `UsageStore`: aggregation, `limitHit`, expiry, `usage.updated` (changed only, ≤ 4/s per provider) |

## Claude status line

W3 merges `claudeStatusLineSetting(...)` as `statusLine` into the session's `--settings` file. It runs
`node "<dataDir>/usage/bin/usage-statusline.mjs" --data-dir "<dataDir>" --session "<sessionId>"`, which writes
Claude's JSON to the drop dir first and then runs the user's own `statusLine` (read-only, Claude's precedence,
5 s timeout), relaying its stdout and exit code. See ARCHITECTURE §6.

## Account limits (Codex, Kimi)

Neither CLI sends plan limits over ACP, so `account.ts` starts one short-lived process per read:
`codex app-server` (`account/rateLimits/read`) and `kimi web --json --port 0` (loopback server with a
one-run token, `GET /api/v1/oauth/usage`). The CLI uses its existing sign-in to read quota without
a model call. Reads start at daemon startup, repeat every two minutes, and also run after turns that
report context and on Refresh. Each provider has at most one probe in flight. Daemon shutdown stops and reaps it.
Commands come from `resolveAccountLaunch` (agents/launch.ts); mock mode has none.

## Raw shapes `readAcpUsage` accepts

- ACP `usage_update`: `{ sessionUpdate: 'usage_update', used, size, cost?: { amount, currency } }` (also wrapped in `{ update }`)
- Codex rate limits: `{ rateLimits: { primary, secondary } }` or unwrapped; each `{ usedPercent, windowDurationMins, resetsAt }` (`resetsAt` Unix seconds or ISO)
- Token counts: `{ usage: { inputTokens | promptTokenCount | totalTokens } }` → context only
- Plan limit hit: `{ limitHit: { windowId?, message?, retryAfter? | resetsAt? } }`, a structured quota or usage-limit error, or a CLI plan-limit notice from session output. Transient rate limits and HTTP 429 responses are ignored by the quota store.
- The generic envelope (below)

Per backend: `kimi-acp` sessions give context and limit hits only (its windows come from the account read). `gemini-cli-acp` keeps only context and limit hits. Spend is
shown only when the backend's login method is `api-key`.

## Generic envelope (mock agent, W0)

The mock agent emits exactly this through the ACP persona channel; import `UsageEnvelope` from `envelope.ts`
or copy it. Every field but `kind` is optional; omit what the persona does not report.

```ts
{
  kind: 'usage',
  windows?: { id: string; label: string; usedPct: number | null; resetsAt?: string | number }[],
  context?: { usedTokens: number; limitTokens?: number },
  cache?: 'warm' | 'cold',
  spend?: { session?: number; today?: number; month?: number; budget?: number; currency: string },
  limitHit?: { windowId?: string; resetsAt?: string | number; message?: string },
}
```

`resetsAt` is ISO or Unix seconds/ms. A window at ≥ 100 % with a future `resetsAt` also sets `limitHit`.
Windows whose reset has passed or whose reading is four minutes old become unknown (`usedPct: null`,
`stale: true`, with the original `asOf`). A CLI limit notice takes precedence over earlier quota. A hit
with a known reset clears when the reset passes. A hit without one clears once newer quota confirms
capacity in that window. Context-only updates change neither quota freshness nor the limit status.
