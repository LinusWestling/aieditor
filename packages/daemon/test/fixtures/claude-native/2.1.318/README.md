# Recorded PTY bytes: real Claude Code 2.1.318

Captured on 2026-12-09 by W3 from the real interactive `claude` 2.1.318 in a node-pty PTY (120×32),
with a throwaway `CLAUDE_CONFIG_DIR`, a dummy API key and a local fake Messages API (no account, no
network). Each file is the whole PTY stream up to that moment, so replaying it into a headless
terminal reproduces the screen. The random parts of temp paths were replaced with same-length placeholders.

| file | screen |
|---|---|
| `trust-dialog.raw` | workspace trust dialog, `❯ No, exit` preselected (a blind Enter exits Claude) |
| `idle.raw` | empty input box `❯` + U+00A0 between two rules |
| `after-turn.raw` | one answered prompt; the past prompt is drawn `❯ …` on a grey band |
| `draft.raw` | `half typed draft` in the input box |
| `permission-dialog.raw` | Bash permission dialog (`Do you want to proceed?`, `❯ 1. Yes`, `Esc to cancel`) |

Re-record on each Claude Code release that changes the TUI (the gate's screen check is not a
documented contract).
