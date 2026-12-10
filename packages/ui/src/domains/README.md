# UI domains

A domain folder holds what more than one screen needs about one subject:
- `data.ts`: live stores and hooks built on `api/live.ts` (snapshot + events, one store per ApiClient). Screens read
  data here, never with ad-hoc `api.call` in an effect. Mutations in screens go through `useAction` (`api/action.ts`).
- `logic.ts`: pure functions, tested in a colocated `logic.test.ts`.
- `components/` (or top-level `.tsx`): domain components that desktop (`tabs/`, `features/`) and phone
  (`features/phone/`) both render.

A domain imports `design/`, `api/`, `state/` and other domains, never `tabs/`, `features/` or `shell/`.
Known debt (don't copy): `usage/ProviderUsageRows` and `agents/knowledge/AgentDetail` import
`features/usage/format.ts`; `agents/knowledge/MemoryView` imports `tabs/agent/sidebar.ts` (`formatAgo`) and
`tabs/agent/timeline/Markdown.tsx`. Those belong in a domain or `design/`.
Before writing a hook, a helper or a component in a screen, look here; when a second screen needs something that
lives in a screen, move it into its domain.

| Domain | Data hooks | Logic | Components |
|---|---|---|---|
| `sessions` | `useSessions`, `useTranscript`, `usePermissions`, `useSpawnRequests`, `useSessionActions` | `stateDot`, `isBusy`, `treeOrder`, `MODES`/`MODE_ORDER`, `worktreeLabel`, `sessionChangedFiles`, `changedFilesTotals`, `failedPrompt`, `kindInfo`, `toolMeta`, `limitCountdown`, `permissionActions` | `components/`: `KindLabel`, `PermissionButtons` (+`usePermissionAnswer`), `HubReport`, `UserMessageStatus` (+`useUnsent`), `LimitCard` |
| `agents` | `useAgents` (`data.ts`) | `launch.ts`: `backendsFor`, `pickBackend`, `modelChoices`, `initialEffort` | — |
| `agents/knowledge` | `useSkills`, `useInstructions`, `useMemory` | `skillKey`, `callName` | `AgentDetail`, `KnowledgeHeader`, `SkillsView`, `MemoryView`, `MemoryForm` |
| `settings` | `useSettings` (patch with validation toast), `useDefaultMode` | — | `KimiAgentApproval` |
| `git` | `useBranches` | `baseName`, `dirName` | — |
| `usage` | — (usage data still in `features/usage/useUsage.ts`) | — | `ProviderUsageRows`, `ProviderLimits`, `handoff.tsx` (`useHandoff`, `HandoffConfirm`) |

Adding a domain: create `domains/<name>/` with `data.ts` and/or `logic.ts` (+ test), add a row here.
