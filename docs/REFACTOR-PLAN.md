# Refactor plan: domain-driven structure, robustness, guardrails

Started 2026-12-10 on branch `refactor/ddd` (baseline `316b6e1`: typecheck green, 66 test files, 719 passed, 1 skipped).
Inputs: three read-only audits (daemon, UI, shared/mock/tooling). Their findings are summarised here; this file is the
source of truth for the work and its status.

**Principle.** Split along domains, one owner per piece of state. Add an abstraction only when it removes more code or
more decisions than it adds. No DI container, no event-sourcing rewrite, no one-interface-per-file, no layer folders.
Moves keep a re-export at the old path until the last consumer has moved; shims are deleted in the last step.

## Phase 1: architecture

### Daemon (`packages/daemon`)
Keep `core/`, `server/`, `modules/<domain>/`. Split the hotspots along ownership seams:

| Lane | Today | Target |
|---|---|---|
| D-git | `git/ops.ts` 616 | `checkoutStatus.ts`, `action.ts`, `changes.ts`, `refs.ts`, `history.ts`, `merge.ts`; commit/remote/stash stay in `ops.ts` |
| D-acp | `agents/acp/backend.ts` 1317 | `process.ts`, `options.ts`, `errors.ts`, `session.ts`, `permissions.ts`; probes + discovery + factory stay in `backend.ts` |
| D-native | `agents/claude-native/session.ts` 1592 | `promptDelivery.ts`, `relaunch.ts`, `toolHooks.ts`, `subagentSessions.ts`; `gate.ts` stays intact |
| D-hub | `hub/service.ts` 1220 | `queries.ts`, `transcript.ts`, `spawns.ts`, `reports.ts`; `policy.ts` stays pure |
| D-sessions | `sessions/live.ts` 1408 | `store.ts`, `backendCatalog.ts`, `timeline.ts`, `revertEdit.ts`, `promptDelivery.ts`; create/start/archive/close stay |
| D-compose | WeakMap service locators, cross-module registration | construct `WorktreeService` once in `modules/index.ts` and inject; native backend + hook route registered from `agents/`, not `terminal/`; one checkout-listing read in `worktrees/checkouts.ts`; `isPackaged` → `core/config`; one agent env builder; `FakeSessionRegistry` → `test/support/` |
| D-tests | duplicated rigs | `test/support/`: one WS test client, typed test `DaemonContext`, git fixture with cleanup, `eventually` |

### Shared (`packages/shared`)
- `methods.ts` split into per-domain tables composed once in `methods.ts` (same wire names, same access).
- Provider / backend / approval-mode / memory-category values declared once as readonly tuples; unions and zod enums derived.
- Desktop bridge contract (`UpdateEvent`, `DesktopBridge`) in one shared type module used by preload and UI.

### UI (`packages/ui`)
Target: `design/` = component kit (no app imports) · `api/` = client + live stores · `domains/<domain>/` = data hooks,
pure logic, shared domain components · `tabs/`, `phone/`, `shell/` = screens that only compose.

| Step | What |
|---|---|
| U-kit | `components.css` utilities + `.modal.s/m/l/xl`; `design/hooks/` (usePopover, useDialogFocus, useFocusReturn, useEscape, useMedia, useNow, usePref, useDragResize); `design/Modal` (+ConfirmModal), `Popover`/`Menu`, `Sheet`, `controls` (Toggle, Checkbox, Segmented, IconButton), `layout` (PanelHeader, Disclosure, Empty, Glyph), `Meter`, `Dot`, `providerHue` |
| U-data | `api/live.ts` (createLiveStore: snapshot + events, one store per ApiClient), `api/action.ts` (useAction: busy + error toast); `domains/sessions/data.ts`, `domains/settings/data.ts`, `domains/agents/data.ts` (one shape each) |
| U-logic | `domains/sessions/logic.ts` (stateDot, treeOrder, MODES, sessionChangedFiles, worktreeLabel, failedPrompt, toolMeta, permissionActions) + `domains/sessions/components/` (KindLabel, PermissionButtons, HubReport, UserMessageStatus, LimitCard), `ProviderUsageRows`, `KimiAgentApproval` |
| U-adopt | one agent per area: agent tab · review · preview/terminal/palette/remote · settings/usage/shell · phone |
| U-split | ReviewTab, SessionTree, Chat + NativeSessionView, Knowledge → `domains/agents/knowledge`, phone AgentViews, UsageStrip |
| U-css | kit rules out of `agent.css` into `components.css`; inline `style` only for dynamic values |
| U-move | folder moves to the target layout; delete re-export shims |

### Mock agent and desktop
- `mock-agent`: transport-neutral scenario/step logic shared by `tui/claude-tui.ts` and `acp/runner.ts`.
- `apps/desktop/src/main.ts`: thin composition root; daemon lifecycle, window/navigation, IPC in their own files.

## Phase 2: bugs and robustness
Known from the audits (fix each with a regression test):
- Daemon: session start vs shutdown/archive race (`sessions/live`); two prompts during startup overwrite each other;
  concurrent dev-server starts spawn twice; detected-server proxy created twice; `jsonFile` same-file concurrent writes
  share one temp path; corrupt model cache rejects load; `remote/proc` hangs on spawn error; duplicate
  `session.updated` from hub auto-delegate.
- Desktop: shutdown kills the daemon before async cleanup; navigation check compares string prefixes, not parsed
  origins; unhandled `loadURL` failure; update replay after unsubscribe.
- UI: stale fetch results in `EditorPane` (can save wrong repo's text), `ConflictView`, `DevServerPane`,
  `FolderReview`; phone plan approval lacks desktop's `switch_mode` wording; Windows path labels; index keys on
  editable rows; uncleared timers.
- Mock agent: rejected turn skips cleanup; quit races status refresh.
Then a fresh bug hunt per domain by a different model than the one that refactored it.

## Phase 3: keep it that way
- `AGENTS.md` (canonical, D26) + `CLAUDE.md` → `@AGENTS.md`: module map, dependency direction, "reuse these components".
- Biome: `noRestrictedImports` per package, file-length warning (600) for production source.
- `scripts/check-boundaries.mjs`: resolved-import check of the dependency rules with an explicit exception list.
- `design/README.md`: component catalogue with when-to-use; a test that `design/` imports nothing from the app.
- CI workflow on PRs: lint, typecheck, test, boundaries.

## Status
Updated by the orchestrator as lanes merge.

| Item | State |
|---|---|
| Audits | done |
| Phase 1 | done 2026-12-10: 18 lanes merged (git, shared, U-data, D-acp, U-kit, D-hub, D-sessions, D-native, desktop, U-logic, mock-agent, D-compose, UA-sidebar, UA-preview, UA-settings, D-tests, UA-agent, UA-review, D-edges, UA-phone). Tests 66 files/719 → 82 files/802 passed. UI inline `style={{` 507 → 72. Source files > 600 lines: 9 → 2 (`sessions/live.ts` 773, `claude-native/session.ts` 666; further cuts would need an abstraction we don't want). One daemon cross-module edge left: `sessions/subagentBackfill.ts → agents/claude-native/subagent.ts`. |
| Phase 1 follow-ups | `domains/devserver/data.ts`; devserver `managedRuns`/`detectedServers` split; `agent.css` kit rules → `components.css` (U-css); UI direction violations (domains importing `tabs/agent` helpers, settings importing `shell` overlays); folder moves (U-move) optional |
| Phase 2 | in progress |
| Phase 3 | not started |
