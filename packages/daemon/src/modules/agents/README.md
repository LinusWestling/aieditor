# Agent backends

- `backend.ts`: the `AgentBackend` contract. Shared by every backend.
- `acp/` (W2): one generic ACP client (protocol v1) plus a small per-CLI table:
  launch command, auth notes, mode mapping, quirks. Covers claude-agent-acp (`--hide-claude-auth`),
  codex-acp, `agy acp`, `gemini --acp`, `kimi acp`.
- `claude-native/` (W3): real `claude` in a PTY, hooks over loopback HTTP, the PTY input gate,
  best-effort transcript reading. See aieditor/docs/ARCHITECTURE.md "PTY input gate".
