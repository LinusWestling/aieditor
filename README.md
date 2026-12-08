# {{APP_NAME}} app

The product name comes from `APP_NAME` in `packages/shared/src/app.ts` (D20). Docs live outside this repo in `../docs` (ARCHITECTURE.md, WORKSTREAMS.md, DECISIONS.md).

```
packages/shared   API types: methods (zod params + access), events, protocol, APP_NAME
packages/daemon   Node service: one loopback HTTP + WebSocket API for desktop and phone
packages/ui       React UI (Vite), design tokens copied from the approved wireframes
apps/desktop      Electron shell: starts the daemon, shows the UI
```

Requires Node ≥ 24 (dev runs the daemon's TypeScript directly) and git.

| Command | What it does |
|---|---|
| `npm install` | one install for all workspaces |
| `npm run dev` | daemon on :4870 (restarts on change) + Vite UI on http://localhost:5173 |
| `npm run build` | shared → daemon → ui → desktop |
| `npm start` | Electron app (after `build`) |
| `npm run serve` | built daemon on :4871, prints a `#token=` URL for a browser |
| `npm test` / `npm run typecheck` / `npm run lint` | Vitest, tsc per workspace, Biome |
