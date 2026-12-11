# Working in this repo (agents and humans)

Read this before writing code. Then read the README of the area you touch:
`packages/daemon/src/modules/README.md`, `packages/ui/src/domains/README.md`, `packages/ui/src/design/README.md`.
Architecture: `docs/ARCHITECTURE.md` (§2 module map, §9 known gaps). Decisions: `docs/DECISIONS.md`. Background research: `docs/research/`.

## What's where
| Package | Role | Imports from the workspace |
|---|---|---|
| `packages/shared` | zod contracts: domain types, RPC tables (`src/methods/<domain>.ts`), events, protocol | nothing |
| `packages/daemon` | Node process with all product logic | `shared` |
| `packages/ui` | React app, same bundle on desktop and phone | `shared` only |
| `packages/mock-agent` | fake ACP agent + fake Claude TUI for dev/QA | `shared` |
| `apps/desktop` | Electron shell: starts the daemon, opens the window. No product logic | `shared` |

**Daemon** (`packages/daemon/src`): `main.ts` → `daemon.ts` (builds `DaemonContext`) → `modules/index.ts` (registers
every module once, passes cross-module services explicitly). `core/` = config, router, bus, log, paths, jsonFile,
signing. `server/` = HTTP + WS + auth. `modules/<domain>/index.ts` is the module's entry point (`register<Domain>`);
the other files listed in `modules/README.md` as contracts (`agents/backend.ts`, `agents/launch.ts`,
`sessions/registry.ts`, `git/runner.ts` …) are the only things other modules may import.

**UI** (`packages/ui/src`), layered top to bottom:
1. `design/` — component kit, hooks, CSS tokens. Imports nothing from the app.
2. `api/` — `client.ts` (ApiClient), `live.ts` (live stores: snapshot + events), `action.ts` (`useAction`).
3. `domains/<domain>/` — `data.ts` (hooks on `api/live.ts`), `logic.ts` (pure, tested), `components/` shared
   by screens. Domains: sessions, agents (+ knowledge), settings, git, usage, remote, preview, terminal.
4. Screens — `tabs/` (agent, review, preview), `features/` (palette, settings, remote, terminal, worktrees,
   onboarding, `phone/`), `shell/` (TopBar, Shell). `state/` holds app-wide context (repo, tab, theme, overlays,
   update) and the cross-screen request channels (`previewLink`, `reviewLink`, `terminalLink`).

## Dependency direction
- `shared` imports no workspace package. `ui` imports `shared` only. Biome `noRestrictedImports` enforces both.
- UI: `design` ← `api` ← `domains` ← screens ← `shell/` (the shell mounts screens). Domains never import screens.
  Screens never import each other: a piece two screens need moves into `domains/<domain>/`. The allowlist
  (`scripts/boundaries-allowlist.json`) is empty; keep it that way. `design/` imports only React, `react-dom` and
  `@aieditor/shared` types.
- Daemon: modules talk through `DaemonContext`, the event bus and the declared entry points. A module never imports
  another module's internals. Construction and wiring happen only in `daemon.ts` and `modules/index.ts`.
- Production code never contains test doubles; they live in `test/support/`.

## Before writing UI
- Check `design/README.md` and `domains/*` first. Modal/ConfirmModal, Popover/PortalPopover/Menu, Sheet, Toggle,
  Checkbox, Segmented, IconButton, PanelHeader, Disclosure, Empty, Glyph, Meter, Dot, Icon/Avatar and the hooks in
  `design/hooks/` (useEscape, usePopover, useMedia, useNow, usePref, useDragResize …) already exist.
- Missing a building block? Extend the kit in `design/` (and its README), don't inline markup in a screen.
- Data: domain hooks (`domains/<domain>/data.ts`, built on `api/live.ts`), never ad-hoc `api.call` in a `useEffect`.
  New domain data → add a store/hook to that domain's `data.ts`.
- Mutations: `useAction` from `api/action.ts` (busy flag + error toast).
- Pure logic: `domains/<domain>/logic.ts` (or a screen-local `*.ts`) with a colocated `*.test.ts`.
- Desktop and phone render the same domain pieces; a phone view must not reimplement desktop logic.
- Styles: tokens and classes from `design/*.css`. Inline `style` only for dynamic values (positions, `--v`, `--pc`).

## Before adding daemon code
- Find the owning module (`modules/README.md`). Add there; don't create a module for one screen's needs.
- One owner per piece of state: a collection, process or file has exactly one module that creates, changes and cleans
  it up. Others ask that owner through its entry point or an event.
- Every child process is stopped on shutdown: register cleanup on `ctx.onStop` (D14); an async start must not outlive it.
- Persist through `core/jsonFile.ts` (atomic, serialized writes); one writer per file.
- Agent CLIs launch only via `modules/agents/launch.ts` `resolveLaunch`, so mock and real share code.
- New RPC: add it to `packages/shared/src/methods/<domain>.ts` (params, result, `access: 'device' | 'desktop'`), then
  the handler in the module's `register<Domain>`. New event: `packages/shared/src/events.ts`.
- New cross-module dependency: pass it explicitly from `modules/index.ts`; don't look it up at run time.

## No speculative abstractions
Add a helper, interface or layer only when it removes more code or decisions than it adds. Prefer a plain function in
the owning domain. What not to do (the first and last were removed in the refactor):
- **Service locators.** `WeakMap<DaemonContext, Service>` lookups so module A could find module B's service. Now one
  `WorktreeService` is built in `modules/index.ts` and passed to sessions and hub as an argument.
- **Base classes across transports.** A shared agent base class for ACP (stdio JSON-RPC) and Claude native (PTY)
  needs `if (transport === …)` branches everywhere. They share the `AgentBackend` contract in `agents/backend.ts`
  and small functions (`agentEnv`, `resolveLaunch`), not a class hierarchy.
- **Hand-written modal markup.** Screens used to build their own `.veil > .modal` with Escape and focus handling.
  Use `Modal`/`ConfirmModal` from `design/`.
Also: no DI containers, no one-interface-per-file, no layer folders.

## Size
Aim for < 400 lines per file. Over 600 (Biome warns: `noExcessiveLinesPerFile`) is a signal to split along an
ownership seam, not to add a helper layer.

## Tests
- Every behaviour change and every bug fix comes with a test (a fix gets a regression test that failed before it).
- Pure moves keep existing tests green without editing their assertions.
- Daemon: use `packages/daemon/test/support/` — `context.ts` (typed test `DaemonContext`), `ws.ts` (WS test client),
  `git.ts` (git fixture with cleanup), `tmp.ts`, `eventually.ts`, `fakeSessions.ts`. Don't write a new rig.
- UI: pure logic in colocated `*.test.ts`; test `logic.ts`, not components.

## Commands and workflow
`npm run typecheck` · `npm test` (vitest) · `npm run lint` (Biome; warnings don't fail) · `npm run format` ·
`npm run check:boundaries` (Boundaries: import rules above, `scripts/check-boundaries.mjs`).
`npm run app` builds the packaged app for this computer (OS + CPU) when the checkout changed, then opens it.
- Hardware-friendly: while iterating run `npm run typecheck` and the targeted tests (`npx vitest run <path>`) plus
  `npx biome check <files>`. Run the full `npm test` once at the end, not after every edit.
- Run `npm run check:boundaries` before finishing. Never add to `scripts/boundaries-allowlist.json`; fix the import
  instead (the list only shrinks: stale entries fail too).
- Work on a branch and open a pull request; `main` is protected (owner approval + green CI). Merging releases the
  next patch version; write `Version: X.Y.Z` in the PR description to release another (D43).
- All five must pass before you finish. CI (`.github/workflows/ci.yml`) runs lint, typecheck, test and
  `check:boundaries` on every PR.
- Do not edit `docs/DECISIONS.md` decisions without being asked; append new ones.
- When you add a module, domain or kit component, update the matching README in the same change.
