# aieditor

A desktop workspace for coding with AI agents on top of Git. Run Claude Code, Codex, Gemini or Kimi side by side in your own repositories, review their changes as diffs, and keep an eye on every agent's usage limits. Your CLIs keep their own logins; aieditor never touches a token.

- [Install on Windows](#install-on-windows) · [macOS](#install-on-macos) · [Linux](#install-on-linux)
- [Before you start](#before-you-start) · [First run](#first-run) · [Updating](#updating) · [Develop from source](#develop-from-source)

## Install on Windows

1. Open the [Releases page](../../releases/latest) of this repository and download **`aieditor-Setup-x.y.z.exe`** (this is a private repository, so sign in to GitHub first).
2. Run it. The installer is not signed yet, so Windows SmartScreen says "Windows protected your PC": click **More info**, then **Run anyway**.
3. Pick the folder (the default is fine) and finish. aieditor appears in the Start menu and on the desktop.

It installs for your user only, so no administrator prompt. Files go to `%LOCALAPPDATA%\Programs\aieditor`; your sessions and settings live in `%APPDATA%\aieditor`.

**Uninstall:** Settings → Apps → Installed apps → aieditor → Uninstall. Your settings and sessions in `%APPDATA%\aieditor` are kept; delete that folder too for a clean slate.

## Install on macOS

Download `aieditor-x.y.z-mac-arm64.dmg` from Releases (Apple silicon), drag aieditor to Applications. The app is not signed yet: the first time, right-click it → **Open** → **Open**.

## Install on Linux

Download `aieditor-x.y.z-x64.AppImage` from Releases, then `chmod +x` it and run it.

## Before you start

You need two things on the computer, then aieditor does the rest.

**1. Git** — [git-scm.com/download/win](https://git-scm.com/download/win) (macOS: `xcode-select --install`; Linux: your package manager). Check with `git --version`.

**2. At least one agent CLI, installed and signed in.** They are installed with npm, which comes with [Node.js](https://nodejs.org) (LTS). Open a new terminal (PowerShell) after installing anything, then:

| Agent | Install | Sign in |
|---|---|---|
| Claude Code | `npm install -g @anthropic-ai/claude-code` | `claude auth login` |
| Codex | `npm install -g @openai/codex @agentclientprotocol/codex-acp` | `codex login` |
| Gemini CLI | `npm install -g @google/gemini-cli` | run `gemini`, choose *Login with Google* (or set `GEMINI_API_KEY`) |
| Kimi Code | `npm install -g @moonshot-ai/kimi-code` | `kimi acp --login` |

You only need the ones you want to use. The sign-in lives in each CLI, not in aieditor; the **Sign in** buttons inside aieditor run the same commands for you in its terminal drawer.

## First run

1. aieditor opens a short setup: **choose a repository** (any folder that is a Git repository; it offers `git init` for a plain folder).
2. **Agents** shows which CLIs it found on your PATH and whether you are signed in. Use *Sign in* or *Install* for any that are missing, then *Re-check*.
3. **Remote access** (optional) lets your phone reach the app while it is open on this computer, through Tailscale or Cloudflare. Choose *Not now* to skip it; it can be turned on later in Settings.
4. Type a task in **Agent**, pick who does it, and send. Review what changed in **Code review**.

## Updating

Updates are not installed automatically from this private repository. **Profile menu → Check for updates** tells you when it cannot check and offers *Open GitHub Releases*: download the newer `aieditor-Setup-x.y.z.exe` and run it over the old install. Your settings and sessions stay.

## Develop from source

Needs Node 24+ and Git.

```bash
npm ci
npm run build
npm start          # the desktop app
```

```bash
npm run dev        # daemon + Vite UI at http://localhost:5173
npm run typecheck && npm run lint && npm test    # the gate
npm run qa:serve   # seeded demo repo with mock agents, for clicking through the UI
```

Layout: `packages/shared` (API types, `APP_NAME`), `packages/daemon` (Node service), `packages/ui` (React), `apps/desktop` (Electron). The product name lives only in `packages/shared/src/app.ts`.

Docs: `docs/` holds the brief, architecture, decisions (D1…), research notes and the current UI designs (`docs/ui-rework/`, open the `.html` wireframes in the app's Preview tab). `docs/archive/` (handovers and screenshots from the first build phases) stays on disk only and is git-ignored.

Working on aieditor in aieditor: open this folder (the one with `package.json`) as the repository, not its parent, so agents see the git history.

Version: there is only one, the latest `vX.Y.Z` git tag. Tag and push it to release; the app, the installers and a source checkout all read it from there (between tags a checkout shows e.g. `0.1.1-3-gabc1234`). The `version` fields in package.json are unused placeholders.

Packaging: `npm run package:win` (NSIS installer), `package:mac`, `package:linux`, `package:win:store` (Microsoft Store). A pushed `vX.Y.Z` tag builds all three installers in GitHub Actions and attaches them to a Release (`.github/workflows/release.yml`).
