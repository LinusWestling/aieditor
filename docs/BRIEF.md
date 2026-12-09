# aieditor — project brief

Status: **Pre-Phase 1 (requirements grilling)**. Nothing gets built until the wireframes are explicitly approved.
Decisions made while grilling go in [DECISIONS.md](DECISIONS.md).

## One-liner
A local desktop app for one software engineer's hobby projects. In one place you review Git changes, make small manual edits, and drive existing coding-agent CLIs (Claude Code, Codex, Gemini CLI, Kimi). You can also use it from your phone.

## Owner's original spec (condensed)
- A GUI over local Git repos and existing agent CLIs. It does not replace GitHub/Azure DevOps and it is not a new agent framework.
- Core loop: open repo → fetch/checkout branch → review diff vs base → small manual edits → start/resume agent session in repo → review agent changes → commit & push.
- Boundaries:
  - local Git only, with no PR APIs, webhooks or sockets to code hosts
  - no own agent loop, tool calling, skill system or orchestration
  - launch the real CLIs and keep their own auth, config, permissions and behaviour
  - one consistent workspace and review UX across agents
  - shared instructions are plain files or links only
- Areas: repo/branch nav + status · diff review · lightweight editor · agent session panel · change review · Git actions with visible results/errors.

## Owner additions
- **Kimi** via a Moonshot AI subscription needs a harness; owner suggests **pi**. Claude Code and Codex use their own harnesses.
- **Phone use is a must.** Owner worries that hosting it as a website exposes endpoints and auth. An App Store / Play Store app is one option.
- **ACP** (Agent Client Protocol) drives the agent chat UI.
- 3 tabs:
  1. **Agent**: "controlled vibing". Diffs, sub-sessions and sub-agents are visible, with the commands they run and what they are doing right now.
  2. **Code review**: common Git functionality directly in the UI.
  3. **Preview**: PDFs, images and other documents.
- Look and feel: modern, minimal, futuristic. Show only what you need when you need it.
- Platforms: macOS + Windows required, Linux wanted.

## Architecture (from grilling, see DECISIONS.md)
- Electron shell → **Node/TS daemon** (Git, ACP agent processes, worktrees, PTY terminal, dev-server runner, file/preview server, web push) → **React UI**. The daemon also serves the same UI to the phone as a PWA.
- Agents over **ACP**: Claude Code (claude-agent ACP adapter), Codex (codex-acp), Gemini CLI (native), Kimi CLI (native).
- Remote: Cloudflare Tunnel + Access **or** Tailscale, always plus QR device pairing. The phone is a companion (Agent tab + approvals, read-only review + commit/push, Preview). No editor and no raw shell on the phone.
- Everything runs only while the app is open.

- **Claude Code** runs in native mode for subscription users: the real `claude` in a terminal, structured view from hooks + transcripts. API-key users get ACP (D22).
- **Hub MCP server**: agents from different providers read each other's chats (same repo), spawn and message each other, and report to their parent. The app itself still has no agent loop (D23–D25). Shared skills folder + `AGENTS.md` (D26).
- The app name is the `APP_NAME` constant, temporarily `aieditor` (D20). The owner reaches the app via Tailscale for now, with code.fitzapapps.com reserved (D21).

## Product boundaries (updated)
- Still true: local Git only, no PR APIs or webhooks, launch real CLIs with their own auth and config.
- **Changed by owner (D23):** cross-agent orchestration is in scope, but **only as tools the agents call** (hub MCP). There is no app-side agent loop, planner or auto-routing.

## Open research (Phase 1, see docs/research/)
1. Claude native mode: which hook events exist (tool use, approvals, sub-agent start/stop, notifications), the transcript file format incl. sub-agent transcripts, injecting prompts into the PTY, passing the hub MCP config. Re-check Anthropic's terms page, and check the Codex / Gemini / Kimi subscription terms for third-party clients.
2. Sub-agent visibility over ACP for Codex, Gemini and Kimi. Does each support `mcpServers` in `session/new` (so the hub can be injected)?
3. Agent Skills support and folder locations per CLI.
4. Web push to an installed iOS PWA over a Tailscale HTTPS hostname (MagicDNS certs / `tailscale serve`).
5. Product name: original, decided later. "contextSpace" is reference only.
6. (Deferred) Microsoft Store policy + MSIX quirks.

## Delivery phases (from spec)
1. Wireframes: **approval gate**.
2. Coding.
3. QA against wireframes.
4. Hands-on UI QA (click through the running app; static review doesn't count).

The lead session keeps this brief current and delegates bounded work (research, wireframes, implementation, review) to sub-sessions/agents, with the model and effort level matched to each task.

## Layout
- `docs/` (inside the repo since 2026-12-09; was `aieditor/docs/`): brief, decisions, research, wireframes
- the repository root (`aieditor/app/`): code, created in Phase 2
