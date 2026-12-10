# Working in this repo (agents and humans)

TypeScript monorepo: `apps/desktop` (Electron shell, no product logic) · `packages/daemon` (Node, all product logic) ·
`packages/ui` (React, desktop + phone) · `packages/shared` (zod contracts) · `packages/mock-agent` (dev/QA only).
Architecture: `docs/ARCHITECTURE.md`. Decisions: `docs/DECISIONS.md`. Ongoing refactor: `docs/REFACTOR-PLAN.md`.

## Commands
`npm run typecheck` · `npm test` (vitest, ~1 min) · `npm run lint` · `npm run format`. All must pass before you finish.

## Architecture rules
- **Domain first.** Code lives with the domain it belongs to (sessions, agents, hub, git, worktrees, preview,
  devserver, remote, usage, settings, skills, knowledge, terminal), not with the screen or workstream that first needed it.
- **One owner per piece of state.** A mutable collection, a process or a file has exactly one module that creates,
  changes and cleans it up. Others ask that owner.
- **No speculative abstractions.** Add a helper, interface or layer only when it removes more code or decisions than it
  adds. Prefer a plain function in the owning domain. No DI containers, no service locators (WeakMap lookups), no
  base classes that need transport branches.
- **Files stay small.** Aim for < 400 lines; over 600 is a signal to split along an ownership seam.

### Dependency direction
- `shared` imports nothing from the workspace. Every client-visible type and RPC contract lives here.
- `ui` imports `shared` only (never `daemon`, `mock-agent`, `desktop`).
- `daemon`: modules talk through `DaemonContext`, the event bus and explicitly exported entry points. A module does not
  import another module's internals. Composition (constructing services, registering backends) happens in
  `daemon.ts` / `modules/index.ts`.
- Production code never contains test doubles; they live in `test/support/`.

### UI
- `design/` is the component kit: it imports nothing from the app. Use its components before writing markup:
  Modal/ConfirmModal, Popover/Menu, Sheet, Toggle, Checkbox, Segmented, IconButton, PanelHeader, Disclosure, Empty,
  Glyph, Meter, Dot, Icon/Avatar, and hooks in `design/hooks/`. Missing something? Add it to `design/`, don't inline it.
- Data comes from domain hooks (`domains/<domain>/data.ts`, built on `api/live.ts`), not from ad-hoc
  `api.call` in effects. Mutations use `useAction` (busy flag + error toast).
- Pure logic goes in `domains/<domain>/logic.ts` with a colocated `*.test.ts`.
- Desktop (`tabs/`) and phone (`phone/`) are screens: they compose domain pieces and must not reimplement them.
- Styles: design tokens and classes from `design/*.css`. Inline `style` only for dynamic values.

### Daemon
- RPC: add the method to the owning domain's table in `packages/shared`, then its handler in the module; set `access`.
- Every child process the daemon starts is stopped in its module's `stop()` (D14). Async start must not outlive stop.
- Persist through `core/jsonFile` (atomic writes); one writer per file.
- Agent CLIs launch only via `modules/agents/launch.ts` `resolveLaunch` so mock and real share code.

## Workflow
- Behaviour changes come with a test. Pure moves keep existing tests green without editing their assertions.
- Do not edit `docs/DECISIONS.md` decisions without being asked; append new ones.
