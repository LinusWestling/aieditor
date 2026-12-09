# Claude native mode: real `claude` in a PTY with a structured UI beside it

Checked 2026-12-08 against Claude Code **2.1.318** and the current docs.

Evidence tags: **[docs]** = stated in official docs. **[test]** = observed here by running the real interactive TUI in a PTY with a throwaway config dir, a dummy API key and a local fake model server (no login, no real model). Because flag fetching was off in that sandbox, flag-gated behaviour may differ on a real install. **UNVERIFIED** = not confirmed.

## Bottom line

- **Feasible.** Hooks give tool calls, sub-agents, turn ends and permission requests. A `PermissionRequest` hook can approve or deny from our UI or phone while the terminal dialog stays usable.
- **Per-session wiring works without touching user files:** `--settings`, `--mcp-config`, `--session-id`.
- **PTY input is the risky part.** Typed at the wrong moment it can approve a permission, or run a shell command with no prompt. The daemon needs a strict input gate (see "Injecting a prompt").
- **Transcript JSONL is an internal, changing format** [docs]. Use hooks as the primary event source and treat transcript parsing as best-effort.
- **Terms:** a good fit for the login rule, but **not condition-free**: running Claude Code inside a product requires Anthropic's Commercial Terms.

## 1. Hooks

Source: <https://code.claude.com/docs/en/hooks> [docs]

**Events:** SessionStart, Setup, UserPromptSubmit, UserPromptExpansion, PreSkillShellCommand, PreToolUse, PermissionRequest, PermissionDenied, PostToolUse, PostToolUseFailure, PostToolBatch, Notification, MessageDisplay, SubagentStart, SubagentStop, TaskCreated, TaskCompleted, Stop, StopFailure, TeammateIdle, InstructionsLoaded, ConfigChange, CwdChanged, DirectoryAdded, FileChanged, WorktreeCreate, WorktreeRemove, PreCompact, PostCompact, PreModelSwitch, PostModelSwitch, Elicitation, ElicitationResult, SessionEnd.

**Common input fields:** `session_id`, `prompt_id`, `transcript_path`, `cwd`, `permission_mode`, `effort`, `hook_event_name`, `scratchpad_dir`, and inside a sub-agent `agent_id` + `agent_type`. Not every event carries all of them.

| Event | Event-specific input | What the hook can return |
|---|---|---|
| SessionStart | `source` (startup/resume/clear/compact/fork), `model` | context, `sessionTitle`; `initialUserMessage` only applies with `-p` |
| UserPromptSubmit | `prompt` | block, add context (cannot rewrite) |
| PreToolUse | `tool_name`, `tool_input`, `tool_use_id`, `mcp_server` | `permissionDecision` allow/deny/ask/defer, `updatedInput` |
| **PermissionRequest** | `tool_name`, `tool_input`, `permission_suggestions` (**no `tool_use_id`**) | `decision.behavior` allow/deny, `updatedInput`, `updatedPermissions`, `message` |
| PermissionDenied | auto-mode classifier denials only | `retry` |
| PostToolUse | `tool_response`, `tool_use_id`, `duration_ms` | feedback, `updatedToolOutput` |
| PostToolUseFailure | `error`, `is_interrupt` | context |
| Notification | `message`, `notification_type` (permission_prompt, idle_prompt, elicitation_dialog, agent_needs_input, …) | nothing |
| SubagentStart | `agent_id`, `agent_type` | context |
| SubagentStop | + `agent_transcript_path`, `last_assistant_message`, `background_tasks` | block, context |
| Stop | `last_assistant_message`, `background_tasks`, `session_crons`, `stop_hook_active` | block, context. **Does not run on user interrupt** |
| Elicitation | `mcp_server_name`, `message`, `requested_schema` | accept/decline/cancel + content |
| SessionEnd | `reason` | nothing (1.5 s budget) |

Hook types include `command` and `http` (also mcp_tool, prompt, agent). `http` suits us: no shell script, same on Windows, supports headers with env interpolation via `allowedEnvVars`. Default timeout 600 s. On timeout, connection failure or non-2xx the hook is **non-blocking**: Claude Code carries on with its normal flow (unless `onFailure: "block"`). SessionStart accepts only command and mcp_tool hooks. [docs]

### Can approvals come from our UI or the phone? Yes

Reply to `PermissionRequest` with:

```json
{"hookSpecificOutput":{"hookEventName":"PermissionRequest",
  "decision":{"behavior":"allow"}}}
```

`deny` takes an optional `message`. A hook cannot approve what a deny rule refuses. [docs]

Observed [test], for both command and http hooks:

- The **terminal dialog is shown while the hook is still pending**. Whoever answers first wins.
- Hook answers first: the dialog closes and the TUI says "Allowed/Denied by PermissionRequest hook".
- Terminal answers **No or Esc**: the command hook gets SIGTERM; the http request is closed.
- Terminal answers **Yes**: the pending hook is **not** cancelled. Its late answer is ignored. So clear the phone card when the matching `PostToolUse` arrives (which is only after the tool finishes, so a long command leaves a stale card). Match on `agent_id` + `tool_name` + `tool_input`.
- Sub-agent tool calls fire `PermissionRequest` too, with `agent_id`.
- MCP tools fire it with `mcp_server: {"name":"hub","source":"dynamic"}`.
- `Notification` `permission_prompt` follows about 6 s later; use `PermissionRequest` itself as the signal.

Gaps: a sandboxed command's network request does not fire `PermissionRequest` (only the notification) [docs]. `ExitPlanMode` and `AskUserQuestion` need `updatedInput` for an allow to count [docs]. The workspace trust dialog comes before any settings hook runs [docs], so only the terminal can answer it.

**Security:** a hook endpoint that can say "allow" is as powerful as the keyboard. Bind to localhost and require a per-session token.

**D9 mapping:** start with `--permission-mode acceptEdits`. It also auto-runs in-scope `mkdir`, `rm`, `mv`, `cp`, `sed` and similar, and the user's own allow rules apply [docs: <https://code.claude.com/docs/en/permission-modes>]. Without the flag the session may start in a different mode, such as `auto`.

## 2. Transcripts

- Path: `~/.claude/projects/<project>/<session-id>.jsonl`; `<project>` is the cwd with non-alphanumerics replaced by `-` (long names are truncated and hashed). `CLAUDE_CONFIG_DIR` moves the root. [docs: <https://code.claude.com/docs/en/sessions#where-transcripts-are-stored>] Always take `transcript_path` from the hook instead of computing it.
- The docs say the entry format **is internal and changes between versions**, and recommend not parsing it. [docs, same link]
- Sub-agents: `<session-id>/subagents/agent-<agentId>.jsonl` + `agent-<agentId>.meta.json`. Large tool output spills to `<session-id>/tool-results/`. [docs: <https://code.claude.com/docs/en/claude-directory>, <https://code.claude.com/docs/en/sub-agents>]
- Retention: deleted after `cleanupPeriodDays` (default 30). Plaintext, can contain secrets. [docs: <https://code.claude.com/docs/en/claude-directory>] Relevant to D25 (agents reading each other's chats).
- Hook `transcript_path` content may lag the live conversation. [docs: hooks]

Record shapes in 2.1.318 [test]:

```jsonc
// user prompt
{"type":"user","uuid":"…","parentUuid":null,"isSidechain":false,"promptId":"…",
 "message":{"role":"user","content":"…"},
 "origin":{"kind":"human"},"promptSource":"typed","turnOrigin":"human",
 "timestamp":"…","sessionId":"…","cwd":"…","gitBranch":"main","version":"2.1.318"}
// assistant (one record per content block; has apiBlockIndex)
{"type":"assistant","message":{"id":"msg_…","model":"…","stop_reason":"tool_use","usage":{…},
 "content":[{"type":"tool_use","id":"toolu_…","name":"Bash","input":{…}}]},…}
// tool result
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_…","content":"…"}]},
 "toolUseResult":{…structured…},"sourceToolAssistantUUID":"…",
 "permissionDecision":{"decision":"accept","source":"hook"}}
```

- Sub-agent records: same shapes plus `isSidechain:true` and `agentId`. `meta.json` has `agentType`, `description`, `toolUseId` (links to the parent's `Agent` call), `spawnDepth`, `finished`.
- Many non-chat record types are mixed in (`attachment`, `system`, `mode`, `api-request*`, `file-history-snapshot`, `queue-operation`, `cost-state`, …). Parser must ignore unknown types.
- Sub-agents run in the background by default: `PostToolUse` for `Agent` returns at once with `status:"async_launched"` and `agentId`; completion arrives as a **synthetic `UserPromptSubmit`** starting with `<task-notification>` (`origin.kind:"task-notification"`). The UI must not show that as a user message. [test]
- Missing transcripts: a `claude` that inherits `CLAUDE_CODE_CHILD_SESSION` (app started from inside Claude Code) does not save them. Strip `CLAUDE*` variables from the PTY environment, or set `CLAUDE_CODE_FORCE_SESSION_PERSISTENCE=1`. [docs: <https://code.claude.com/docs/en/env-vars>, <https://code.claude.com/docs/en/errors>]

## 3. Injecting a prompt

**Method:** bracketed paste, then Enter: `ESC[200~ <text> ESC[201~` then `\r`. Confirm delivery by the matching `UserPromptSubmit`.

Observed [test]:

| Case | Result |
|---|---|
| Multi-line or 1,500-char bracketed paste | delivered intact |
| Same text written as plain keystrokes in one write | **truncated** (1,500 chars arrived as 493) |
| Paste + Enter **while a permission dialog is open** | **the tool call was approved**, the prompt was lost |
| Paste starting with `!` | **ran as a shell command**, no permission prompt, no `UserPromptSubmit` |
| Paste starting with `/` | ran the slash command, no `UserPromptSubmit` |
| Leading space before `!` or `/` | sent to the model as ordinary text |
| `#` or `&` at the start | ordinary text |
| User has a half-typed draft | draft and paste are **merged** into one prompt |
| Ctrl+S (stash), then paste | prompt sent alone, draft restored afterwards |
| Paste while a turn is running | queued and delivered; `UserPromptSubmit` fires |
| Paste immediately after spawn | delivered |
| Esc before the reply starts | no `Stop`, nothing new in the transcript, prompt returns to the input box |
| Initial prompt as argv (`claude -- "…"`) | submitted; a leading `!` stayed ordinary text |

**Input gate rules (required):**

1. Never write while a dialog may be open: pending `PermissionRequest` or `Elicitation`, `AskUserQuestion`, plan approval, trust or other startup dialogs, or a slash-command panel. Hooks do not announce all of these, so the daemon also needs a screen-state check from its terminal emulator. The reliability of that check is UNVERIFIED.
2. Strip all control characters (including `ESC`, which could end the paste early); keep `\n` and tab.
3. Prefix a space if the text starts with `!` or `/`, unless the user deliberately sends a command from the desktop terminal.
4. Stash or refuse when the input box is not empty.
5. If no matching `UserPromptSubmit` arrives within a few seconds, report failure; do not blindly retry.

Long pastes (over 800 characters or 3 lines) are collapsed and, on normal installs, **marked to the model as pasted rather than typed** [docs: <https://code.claude.com/docs/en/terminal-config#paste-large-content>]. Claude may then treat a phone prompt as reference material. Not reproducible in the sandbox (UNVERIFIED how much it matters). Likely fix: type one short plain line ("Do what the pasted text asks") before the paste.

**Other delivery channels:**

- **`asyncRewake` hook** [docs: hooks; test]: a background command hook that exits 2 wakes an idle session with its output. It left a half-typed draft and the keyboard alone. It arrives labelled as hook feedback from a task notification, not as the user. Good for **hub `send_message` / child reports** (D23); not for the human's phone prompts. It is a documented feature used for a purpose the docs describe as reporting background failures, so expect it could change.
- **Channels** (MCP push with built-in permission relay): research preview, only Anthropic-allowlisted plugins, custom ones need `--dangerously-load-development-channels`. **Not usable in a shipped product today.** [docs: <https://code.claude.com/docs/en/channels>, <https://code.claude.com/docs/en/channels-reference>]
- Anthropic's own **Remote Control** already continues a local session from the Claude phone app for subscription users [docs: <https://code.claude.com/docs/en/remote-control>]. It overlaps with our phone companion for Claude only.

## 4. Passing hub + hooks without editing user settings

```
claude --session-id <uuid> --settings <ours.json> --mcp-config <hub.json>
```

- `--settings` (file or inline JSON) applies to this session only, writes nothing, and sits above user/project/local settings; lists, hooks included, **merge** with the user's. [docs: <https://code.claude.com/docs/en/settings>, <https://code.claude.com/docs/en/cli-reference>] Verified: the user's own hook and ours both ran. [test]
- `--mcp-config` adds servers on top of the user's. Do **not** use `--strict-mcp-config` (it would hide theirs). HTTP server with `headers` worked, including `${ENV}` expansion for the token. [test; docs: <https://code.claude.com/docs/en/mcp>]
- **Set `"alwaysLoad": true`** on the hub. Otherwise its tools are deferred behind tool search and not in the model's initial tool list. [test]
- Hub tool calls prompt for permission by default. Pre-allow the read-only ones via `permissions.allow` in our `--settings`; keep `spawn` prompting unless auto-delegate is on (D24). MCP tool timeout default is very long (about 28 h), so a blocking hub `wait` is possible; for HTTP servers there is also a per-request first-byte timer of at least 60 s. [docs: mcp]
- What blocks this: managed `allowManagedHooksOnly` / `disableAllHooks`, or managed MCP policy, on company machines. Hooks from settings are also held back until the workspace is trusted. [docs: hooks] Whether `allowManagedHooksOnly` also drops `--settings` hooks is UNVERIFIED (assume yes). Detect with a missing `SessionStart` and fall back to a terminal-only view.
- `/clear`, `/resume` and compaction can change the session: follow `SessionStart.source` and the new `transcript_path`. [docs: hooks]

## 5. Terms

Sources: <https://code.claude.com/docs/en/legal-and-compliance>, <https://code.claude.com/docs/en/agent-sdk/overview>, <https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan> (updated 2026-10-30), <https://www.anthropic.com/legal/consumer-terms> (effective 2025-10-08).

**What they say**

- Third-party developers may not offer Claude.ai login in their apps, route requests through Free/Pro/Max/Ultra credentials for users, or collect or intermediate Claude.ai credentials or tokens (legal page; the SDK overview says the same for Agent SDK agents).
- An end user signing in to the **unmodified** Claude Code binary with their own subscription is explicitly not prevented, including where a platform hosts it.
- **New condition to note:** preinstalling **or running** Claude Code in your product requires agreeing to the **Commercial Terms**, plus: binary unmodified, no built-in auth method removed or restricted, no paying for / reselling / intermediating usage, each user authenticates with their own credential.
- Naming: we may say the app runs Claude Code, in plain text; no Anthropic/Claude Code names or logos in our product or feature names.
- Plan limits assume "ordinary, individual usage".
- Consumer Terms bar access by automated or non-human means, except with an API key or where Anthropic explicitly permits it.
- Support article: Agent SDK and `claude -p` still draw from subscription limits (the planned separate credit was paused). This does not lift the third-party login rule.

**Verdict: clean on credentials, mostly clean overall, with two things to handle.** (This is a reading of public pages, not legal advice.)

1. **Clean:** native PTY mode runs the real binary, the user logs in through Claude Code, we never see tokens. Hooks, `--settings` and `--mcp-config` are documented extension points.
2. **To do before shipping (D13):** accept the Commercial Terms as publisher and follow the conditions and naming rules. "Running Claude Code in your products" is broad enough that a launcher app should assume it applies.
3. **Grey:** automation that drives a subscription session with no human behind each prompt: hub-spawned Claude children, agent-to-agent messages, auto-delegate (D23, D24). No page names this case. Phone prompts and approvals are a human acting, and look fine. Ask Anthropic before advertising unattended multi-agent runs on Pro/Max; keep the approval-first default.

## Open / UNVERIFIED

- Behaviour on a real subscription login (all tests used an API key against a fake server).
- Windows ConPTY: none of the injection results were tested there. Same for Linux.
- Screen-state detection for dialogs that no hook announces.
- Effect of the "pasted text" marking on phone prompts.
- Pin a tested version range and re-run these checks on each Claude Code release; the TUI behaviour above is not a documented contract.
