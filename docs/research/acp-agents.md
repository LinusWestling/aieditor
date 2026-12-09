# ACP agents: what each CLI supports (checked 2026-12-08)

Evidence tags: **[run]** ran `--help` or an ACP `initialize` handshake (throwaway HOME, no login) · **[src]** read in source at today's HEAD · **[doc]** stated in vendor docs/terms · **[issue]** open bug report, not reproduced here · **UNVERIFIED** could not confirm. No prompt was run against any model, so nothing here is an end-to-end test. Terms notes are a reading, not legal advice.

Source links: claude = [claude-agent-acp@ccd6c6c](https://github.com/agentclientprotocol/claude-agent-acp/tree/ccd6c6c), codex = [codex-acp@9bcc3ee](https://github.com/agentclientprotocol/codex-acp/tree/9bcc3ee), gemini = [gemini-cli@47337ee](https://github.com/google-gemini/gemini-cli/tree/47337ee), kimi = [kimi-code@06b2ad6](https://github.com/MoonshotAI/kimi-code/tree/06b2ad6).

## Bottom line

1. **Gemini CLI is no longer the Google consumer agent.** Free and AI Pro/Ultra accounts moved to Antigravity CLI on 2026-06-18 ([Google](https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/)). Ship **Antigravity (`agy acp`)** for them; keep `gemini --acp` only for Code Assist Standard/Enterprise and API keys. Antigravity terms explicitly allow a third-party ACP UI ([terms](https://antigravity.google/terms)). Affects D4.
2. **`kimi-cli` is archived.** Its successor is **Kimi Code** (TypeScript, still `kimi acp`) ([old repo](https://github.com/MoonshotAI/kimi-cli)). Affects D3/D4.
3. **ChatGPT-plan login through Codex is not allowed for commercial or hosted products** ([app-server docs](https://learn.chatgpt.com/docs/app-server)). Local or open-source apps may continue. D13 + D18 must account for this.
4. **Launch the Claude adapter with `--hide-claude-auth`**, otherwise it offers a claude.ai subscription login, which D22 rules out.
5. **Sub-agent nesting (D5a) works over ACP only for Claude and Codex.** Kimi hides it, Gemini CLI does not report it, Antigravity flattens it.
6. **D9 cannot be met identically by agent modes.** The daemon needs a per-agent mode table plus its own checks (see "D9 mapping").
7. **Inject the hub as a stdio MCP server** (a small shim that talks to the daemon). stdio is mandatory in ACP v1 ([spec](https://agentclientprotocol.com/protocol/v1/session-setup)); HTTP support varies in practice.

## Protocol status

- Stable wire version is `protocolVersion: 1`; every agent here negotiates 1 ([registry matrix 2026-12-08](https://github.com/agentclientprotocol/registry/blob/f14e042/.protocol-matrix/latest.md)).
- **v2 is in Preview** since 2026-11-20, not frozen; no stable date given ([announcement](https://agentclientprotocol.com/announcements/acp-v2-preview)). Claude and Codex adapters already serve it next to v1.
- v2 breaking changes ([migration guide](https://agentclientprotocol.com/protocol/v2/migration)): `session/prompt` response no longer ends the turn; client `fs/*`, `terminal/*` and `session/set_mode` are removed (modes become config options); `session/load` becomes `session/resume` with replay; SSE MCP is removed; permission requests get `title` and a `subject`; sub-agents are baseline.
- Recommendation: build on v1, read modes from config options, do not rely on client `fs/*`/`terminal/*`, keep v2 behind a flag.
- **Sub-agent sessions are stable in v1** ([spec](https://agentclientprotocol.com/protocol/v1/subagents), [RFD](https://agentclientprotocol.com/rfds/subagents)). The client must send `clientCapabilities.subagents: {}`. Children arrive as their own `sessionId` (`subagent_update`, `session_message`), with nesting, state and optional `cwd`; the user cannot prompt a child, only cancel it if advertised.
- Permission flow: `session/request_permission` with option kinds `allow_once`, `allow_always`, `reject_once`, `reject_always`, or a `cancelled` outcome. The agent owns what "always" remembers ([tool calls](https://agentclientprotocol.com/protocol/v1/tool-calls)).
- Moving fast: `auth/status` stabilized 2026-12-07, `quota/status` is Draft (useful for D24 cost control), `session/options` in Preview ([RFD updates](https://agentclientprotocol.com/rfds/updates)).

## Claude (claude-agent-acp)

- **Package/launch:** `@agentclientprotocol/claude-agent-acp` 0.115.1, binary `claude-agent-acp` ([npm](https://www.npmjs.com/package/@agentclientprotocol/claude-agent-acp), [run]). `@zed-industries/claude-agent-acp` and `claude-code-acp` are deprecated. Standalone binaries exist; `CLAUDE_CODE_EXECUTABLE` can point at the user's CLI, 2.1.328 or newer ([README](https://github.com/agentclientprotocol/claude-agent-acp/blob/ccd6c6c/README.md), [doc]).
- **Auth [run]:** terminal methods `claude-ai-login` and `console-login`. With `--hide-claude-auth` only `console-login` is listed, and sessions that a Free/Pro/Max/Team plan would pay for are refused (Enterprise excepted) ([hide-claude-auth.ts](https://github.com/agentclientprotocol/claude-agent-acp/blob/ccd6c6c/src/hide-claude-auth.ts), [src]). `ANTHROPIC_API_KEY` and cloud providers work.
- **Terms [doc]** ([legal page](https://code.claude.com/docs/en/legal-and-compliance)): third parties may not offer Claude.ai login or route subscription credentials; Agent SDK products should use API keys. The same page sets conditions for running Claude Code inside a product: accept the Commercial Terms, do not modify the binary, do not remove or restrict its built-in auth methods, do not pay for or resell usage, and do not use the Claude Code name or logo as branding. These matter for D13 and for native mode (D22). Whether `--hide-claude-auth` on the adapter counts as "restricting" auth is UNVERIFIED (it does not touch the binary).
- **MCP [src][run]:** stdio, http, sse (and `acp`) are passed to the SDK ([mcp-servers.ts](https://github.com/agentclientprotocol/claude-agent-acp/blob/ccd6c6c/src/mcp-servers.ts)). Organization policy can block client servers. An older report says a session stdio server never reached the model ([#883](https://github.com/agentclientprotocol/claude-agent-acp/issues/883), [issue]; last seen on 0.70.0). Test this first.
- **Sub-agents [src]:** full standard child sessions when the client declares `subagents` ([doc](https://github.com/agentclientprotocol/claude-agent-acp/blob/ccd6c6c/docs/subagent-sessions.md)). Without it, child tool calls carry `_meta.claudeCode.parentToolUseId` ([sdk-to-acp.ts](https://github.com/agentclientprotocol/claude-agent-acp/blob/ccd6c6c/src/sdk-to-acp.ts)). Workflow-tool agents get no child session.
- **Sessions [run]:** load, list, resume, fork, close, delete.
- **Permissions [src]:** modes `default` (Manual), `acceptEdits`, `plan`, `auto`, `bypassPermissions`. With no user setting the session starts in **`auto`** when available ([session-mode.ts](https://github.com/agentclientprotocol/claude-agent-acp/blob/ccd6c6c/src/session-mode.ts)). User/project settings and allow rules are loaded.

## Codex (codex-acp)

- **Package/launch:** `@agentclientprotocol/codex-acp` 2.13.0, binary `codex-acp`; bundles `@openai/codex` ^0.174.0, override with `CODEX_PATH` ([README](https://github.com/agentclientprotocol/codex-acp/blob/9bcc3ee/README.md)). `@zed-industries/codex-acp` is deprecated. It is a bridge to Codex app-server.
- **Auth [run][src]:** `api-key` (`CODEX_API_KEY` / `OPENAI_API_KEY`) and `chat-gpt`; device code and gateway need client capabilities; `NO_BROWSER` hides browser login ([CodexAuthMethod.ts](https://github.com/agentclientprotocol/codex-acp/blob/9bcc3ee/src/CodexAuthMethod.ts)). The adapter forwards our ACP `clientInfo` to OpenAI, so send an honest app name ([CodexAcpClient.ts](https://github.com/agentclientprotocol/codex-acp/blob/9bcc3ee/src/CodexAcpClient.ts)).
- **Subscription terms [doc]:** the [app-server docs](https://learn.chatgpt.com/docs/app-server) say local or open-source apps already using app-server auth may continue, recommend moving to Sign in with ChatGPT, and state: "App-server authentication has never been permitted for commercial or hosted services." Paid or hosted apps join a partner waitlist.
  - [Sign in with ChatGPT plan usage](https://developers.openai.com/siwc/token-sharing-open-source) is self-serve for open-source and locally hosted apps. Its [app-server recipe](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server) has **our app** hold and refresh the OAuth token, which breaks "never handles tokens", and codex-acp support for it is UNVERIFIED.
  - Whether a free, closed-source, local app that merely launches codex-acp is allowed is **UNVERIFIED**. Ask OpenAI. Enterprise use also asks for a [known-client registration](https://learn.chatgpt.com/docs/app-server).
- **MCP [src][run]:** stdio and http; **no sse** ([McpServerConfig.ts](https://github.com/agentclientprotocol/codex-acp/blob/9bcc3ee/src/McpServerConfig.ts)). **Codex sub-agents cannot call `session/new` MCP servers** ([#761](https://github.com/agentclientprotocol/codex-acp/issues/761), [issue]), so they get no hub. A server with the same name in the user's config wins over ours ([#817](https://github.com/agentclientprotocol/codex-acp/issues/817)): use a unique hub name.
- **Sub-agents [src]:** standard child sessions with their own permissions and cancel; without the capability they are plain tool calls ([doc](https://github.com/agentclientprotocol/codex-acp/blob/9bcc3ee/docs/subagent-sessions.md)).
- **Sessions [run]:** load, list, resume, fork, close, delete.
- **Permissions [src]:** modes `read-only`, `workspace-write`, `agent` (auto review, **the default**), `agent-full-access`, plus user permission profiles; `INITIAL_AGENT_MODE` sets the start ([AgentMode.ts](https://github.com/agentclientprotocol/codex-acp/blob/9bcc3ee/src/AgentMode.ts)). `workspace-write` runs shell commands **inside the sandbox without asking** and asks for network or outside-workspace actions ([approvals docs](https://learn.chatgpt.com/docs/agent-approvals-security), [doc]). The old `untrusted` approval policy is retired.

## Google: Gemini CLI and Antigravity CLI

### Gemini CLI (enterprise and API keys only)
- **Package/launch:** `@google/gemini-cli` 0.72.1, `gemini --acp` (`--experimental-acp` deprecated) [run].
- **Audience [doc]:** the [README](https://github.com/google-gemini/gemini-cli/blob/47337ee/README.md) limits it to Code Assist Standard/Enterprise (plus paid API / Vertex keys) and says it is not tuned for Gemini 4 models.
- **Auth [run]:** `oauth-personal`, `gemini-api-key`, `vertex-ai`, `gateway`.
- **Terms [doc]:** third-party software that directly uses Gemini CLI OAuth to reach Google's backend violates the terms and risks suspension ([ToS](https://github.com/google-gemini/gemini-cli/blob/47337ee/docs/resources/tos-privacy.md), [FAQ](https://github.com/google-gemini/gemini-cli/blob/47337ee/docs/resources/faq.md)). Driving the official CLI through its [ACP mode](https://github.com/google-gemini/gemini-cli/blob/47337ee/docs/cli/acp-mode.md) is a documented integration, not that case.
- **MCP [src]:** stdio, http, sse merged with the user's servers ([acpSessionManager.ts](https://github.com/google-gemini/gemini-cli/blob/47337ee/packages/cli/src/acp/acpSessionManager.ts)).
- **Sub-agents [src]:** no `subagent_update`, no parent link, and no live tool output: the tool is executed with only an abort signal, so `invoke_agent` is one tool call with a final result ([acpSession.ts](https://github.com/google-gemini/gemini-cli/blob/47337ee/packages/cli/src/acp/acpSession.ts)). How sub-agent approvals surface is UNVERIFIED.
- **Sessions [run]:** `session/load` only; no list or resume. `close` is on HEAD but not advertised by 0.72.1.
- **Permissions [src]:** modes `default`, `autoEdit`, `yolo`, `plan`; options allow once/always, reject once. **`autoEdit` also auto-allows `web_fetch`**; shell still asks ([write.toml](https://github.com/google-gemini/gemini-cli/blob/47337ee/packages/core/src/policy/policies/write.toml)). Privileged modes are refused in untrusted folders ([config.ts](https://github.com/google-gemini/gemini-cli/blob/47337ee/packages/core/src/config/config.ts)).

### Antigravity CLI (consumer: free, AI Pro, Ultra)
- **Launch [doc]:** `agy acp`; sign-in via `agy` or `agy acp --login` ([ACP guide](https://antigravity.google/docs/ide/extensions/acp/)). Closed source, not on npm, so nothing below is [src] or [run]. The registry's [`antigravity-acp` 1.5.2](https://github.com/agentclientprotocol/registry/blob/f14e042/antigravity-acp/agent.json) is a separate downloadable server binary.
- **Auth [doc]:** `oauth-personal`, `oauth-business`, `gemini-api-key`, `agent-platform`, terminal login.
- **Terms [doc]** ([terms §6](https://antigravity.google/terms), [FAQ](https://antigravity.google/docs/faq/)): **allowed**: unmodified harness behind a third-party UI via ACP, called as a tool/sub-agent by another harness, headless, and configured with MCP/skills/hooks. **Not allowed**: using its OAuth tokens in other software, using it as a raw model proxy, pooling or reselling entitlements. A [forum reply](https://discuss.ai.google.dev/t/an-acp-service-compliance-question/200200) of 2026-11-13 was stricter than today's text. Unattended or scheduled runs on consumer plans are unclear ([#2301](https://github.com/google-antigravity/antigravity-cli/issues/2301)).
- **MCP:** `session/new` servers are used. HTTP needs `--process-per-session` [doc] and is missing from advertised capabilities ([#1604](https://github.com/google-antigravity/antigravity-cli/issues/1604), [issue]). All client MCP tools are loaded eagerly under a small budget and **the largest are silently dropped** ([#1530](https://github.com/google-antigravity/antigravity-cli/issues/1530), [issue]). Keep hub tools few and descriptions short.
- **Sub-agents [issue]:** child tool calls land on the parent stream unmarked ([#2079](https://github.com/google-antigravity/antigravity-cli/issues/2079)); ID/status exposure is only requested ([#1887](https://github.com/google-antigravity/antigravity-cli/issues/1887)); a research sub-agent's command asked no permission and timed out ([#1658](https://github.com/google-antigravity/antigravity-cli/issues/1658)).
- **Sessions [doc]:** load, resume (no history replay), list, close.
- **Permissions:** Allow/Deny prompts [doc]. The CLI has `accept-edits` mode and starts in `auto` where available; with the terminal sandbox, sandboxed commands run without asking ([permissions](https://antigravity.google/docs/cli/permissions/), [doc]). Whether `accept-edits` is selectable over ACP is UNVERIFIED. One report says a shell write ran with no prompt despite a deny rule ([#2339](https://github.com/google-antigravity/antigravity-cli/issues/2339), [issue]).

## Kimi Code (successor to kimi-cli)

- **Package/launch:** `@moonshot-ai/kimi-code` 2.9.1, `kimi acp` [run] ([repo](https://github.com/MoonshotAI/kimi-code)). The unscoped npm `kimi-code` is someone else's package ([npm](https://www.npmjs.com/package/kimi-code)). The old Python CLI gets no more fixes and Moonshot says installs will stop working ([notice](https://github.com/MoonshotAI/kimi-cli)). The registry still lists it as `kimi` (Legacy); use `kimi-code`.
- **Auth [run][src]:** one terminal method, `login` (device code; `kimi acp --login [--region mainland-cn|global]`). API-key provider setups over ACP are UNVERIFIED.
- **Terms [doc]** ([community guidelines](https://www.kimi.com/code/docs/en/kimi-code/community-guidelines.html), [membership guide](https://www.kimi.com/en-cn/help/kimi-code/membership-guide)): membership is for **interactive, personal** use; scripted batch or other non-interactive use is outside it; repackaging it as a product to sell is not allowed; never alter the client identifier. First response is a review and e.g. concurrency limits. Editor use via `kimi acp` is [documented](https://github.com/MoonshotAI/kimi-code/blob/06b2ad6/docs/en/customization/ides.md). Whether hub-spawned sessions (D23/D24) count as non-interactive is UNVERIFIED.
- **MCP [src][run]:** stdio, http, sse on new/load/resume; `fork` ignores them ([server.ts](https://github.com/MoonshotAI/kimi-code/blob/06b2ad6/packages/acp-server/src/server.ts), [convert.ts](https://github.com/MoonshotAI/kimi-code/blob/06b2ad6/packages/acp-server/src/convert.ts)).
- **Sub-agents [src]:** the ACP server subscribes only to the `main` agent, so you see the `Agent` / swarm tool call and its result, nothing nested ([session.ts](https://github.com/MoonshotAI/kimi-code/blob/06b2ad6/packages/acp-server/src/session.ts), [#2482](https://github.com/MoonshotAI/kimi-code/issues/2482), [#4394](https://github.com/MoonshotAI/kimi-code/issues/4394)). Sub-agent approvals are reported fixed in 2.5.2 ([#4657](https://github.com/MoonshotAI/kimi-code/issues/4657)).
- **Sessions [run]:** load, list, resume, fork, close, delete.
- **Permissions [src]:** modes `default`, `plan`, `auto`, `yolo`; options approve once / for session / reject. In `default`, in-workspace `Write`/`Edit` in a git work tree is auto-approved **on POSIX only** (Windows prompts), shell asks unless read-only, and **`FetchURL`, `WebSearch` and `Agent` are auto-approved** ([policies](https://github.com/MoonshotAI/kimi-code/tree/06b2ad6/packages/agent-core-v2/src/agent/permissionPolicy)).

## D9 mapping (edits auto, ask for shell / network / outside repo)

| Agent | Set at session start | Gap vs D9 |
|---|---|---|
| Claude | `acceptEdits` (not the default) | also auto-runs in-scope `mkdir rm mv cp sed` etc. ([modes](https://code.claude.com/docs/en/permission-modes)) |
| Codex | `workspace-write` (not the default) | sandboxed shell runs unasked |
| Gemini CLI | `autoEdit` | `web_fetch` unasked |
| Antigravity | `accept-edits` if exposed (UNVERIFIED) | sandboxed shell unasked; open bug |
| Kimi | `default` | web fetch/search unasked; Windows edits prompt (daemon can auto-answer `allow_once`) |

The user's own allow rules apply in every agent (consistent with "keep their config"). **Enforce D24 spawn approval inside the hub/daemon**, not through agent permission prompts, which vary and can be auto-allowed.

## Open questions

1. OpenAI: may a distributed, possibly paid, local app drive codex-acp with the user's ChatGPT login? If not: API key only, or open-source + Sign in with ChatGPT.
2. Moonshot and Google: are agent-spawned or agent-messaged sessions (D23, auto-delegate in D24) acceptable on consumer plans?
3. Anthropic: do the in-product conditions apply to a desktop app launching the user's own `claude`, and is `--hide-claude-auth` compatible with them?
4. Spike before wireframe sign-off: stdio hub injection with a real account per agent, including Codex and Claude sub-agents and Antigravity's tool budget.

## Capability matrix

| | Claude | Codex | Gemini CLI | Antigravity | Kimi Code |
|---|---|---|---|---|---|
| Launch | `claude-agent-acp --hide-claude-auth` | `codex-acp` | `gemini --acp` | `agy acp` | `kimi acp` |
| Version checked | 0.115.1 | 2.13.0 | 0.72.1 | docs; reports up to 1.5.26 | 2.9.1 |
| Consumer subscription in our app | No (native mode, D22) | Restricted (not commercial/hosted) | No (consumer access ended) | Yes, via ACP | Yes, interactive personal use |
| API key | Yes | Yes | Yes | Yes | UNVERIFIED |
| MCP stdio / http / sse | yes / yes / yes | yes / yes / no | yes / yes / yes | yes / flag + bugs / UNVERIFIED | yes / yes / yes |
| Nested sub-agents over ACP | Yes (standard) | Yes (standard) | No | Flat, unmarked | No |
| load / resume / list | yes / yes / yes | yes / yes / yes | yes / no / no | yes / yes / yes | yes / yes / yes |
| fork | yes | yes | no | UNVERIFIED | yes |
| `request_permission` | yes | yes | yes | yes (bugs) | yes |
| ACP v2 Preview | yes | yes | no evidence | no (v1) | no evidence |
| Open source | adapter yes, CLI no | yes | yes | no | yes |
