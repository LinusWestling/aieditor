# Shared Agent Skills + AGENTS.md across the agent CLIs (checked 2026-12-08)

Tags: **DOCS** = stated in vendor docs, **SRC** = read in source (commit-pinned), **TEST** = run here on macOS in a throwaway HOME (Claude Code 2.1.337, Codex 0.174.0, Gemini CLI 0.72.1, Kimi Code 2.9.1; no login), **UNVERIFIED** = not confirmed.

## Recommendation
1. All CLIs here read SKILL.md natively. D26's hub `list_skills`/`get_skill` fallback is not needed.
2. Canonical folders: `~/.agents/skills/` and `<repo>/.agents/skills/`. Codex, Gemini and Kimi read both as is. **Only Claude needs links** (table below).
3. For Claude, keep `.claude/skills/` a real folder and link **one folder per skill** into it (symlink on macOS/Linux, junction on Windows). Never link a `SKILL.md` file (Codex skips it).
4. Do not link the whole `~/.claude/skills`: Claude writes `synced/` (claude.ai skills) and `.trash/` there [C-skills], and Codex/Kimi scan recursively [X-walk] [K-walk], so synced skills would leak to them (nested pickup: TEST).
5. Layout `<root>/<name>/SKILL.md`, folder name = `name`, only `name` + `description` required by us [spec]. No loose `.md` at the root: Kimi loads each as a skill [K-walk] (TEST).

**Successors that affect D3/D4**
- `MoonshotAI/kimi-cli` is **archived**; the successor is **Kimi Code** (`@moonshot-ai/kimi-code`, still `kimi`, `kimi acp`) [K-arch]. Everything "Kimi" below is Kimi Code.
- Gemini CLI stopped serving **free and Google AI Pro/Ultra** users on 2026-06-18; they moved to **Antigravity CLI** (`agy`). Gemini CLI remains for Code Assist Standard/Enterprise and paid API keys [G-eol] [G-readme]. `agy acp` exists [A-acp].

## Skill paths
| CLI | User level | Project level | Extra dirs | Same name |
|---|---|---|---|---|
| Claude Code | `~/.claude/skills` (moves with `CLAUDE_CONFIG_DIR`). **No `.agents`** (TEST) [C-skills] [C-env] | `.claude/skills`, cwd up to repo root, nested on demand [C-skills] | `--add-dir X` loads `X/.claude/skills`; the `additionalDirectories` setting does not [C-skills] | enterprise > **user > project** [C-skills] |
| Codex CLI | `~/.agents/skills`; `$CODEX_HOME/skills` (deprecated) [X-roots] | `.agents/skills`, cwd up to repo root [X-repo] [X-docs]; also `.codex/skills` [X-roots] | No flag/env/config found. App-server RPC `skills/extraRoots/set` only [X-rpc] | **both listed**, no override [X-docs] (TEST) |
| Gemini CLI | `~/.gemini/skills`, `~/.agents/skills` [G-mgr] [G-docs] | `.gemini/skills`, `.agents/skills`, workspace folder only, if trusted [G-mgr] | `gemini skills link` [G-docs]; `GEMINI_CLI_HOME` moves the whole home, `.agents` included [G-home] | project > user; within a level `.agents` > `.gemini`; warns [G-prec] |
| Kimi Code | `$KIMI_CODE_HOME/skills` (default `~/.kimi-code/skills`), `~/.agents/skills` (stays in real home) [K-docs] [K-roots] | `.kimi-code/skills`, `.agents/skills` at the `.git` root [K-docs] | `extra_skill_dirs` in `config.toml`; `--skills-dir` **replaces** discovery [K-docs] and is not passed on by `kimi acp` [K-acp] | project > user > extra > built-in [K-prio]; within a level `.kimi-code` wins [K-roots] [K-walk] |
| Antigravity (if added) | `~/.gemini/config/skills`, also `~/.gemini/antigravity-cli/skills`, `~/.gemini/skills`. `~/.agents/skills` not documented [A-skills] | `.agents/skills`, up to repo root [A-skills] | none documented [A-skills] | UNVERIFIED |

## Symlinks
| Case (user and project level) | Claude | Codex | Gemini | Kimi |
|---|---|---|---|---|
| Linked skill folder (TEST) | yes | yes | yes | yes |
| Linked whole `skills` folder, incl. a link to a link (TEST) | yes | yes | yes | yes |
| Real folder, linked `SKILL.md` file (TEST, user level) | yes | **no, silent** | yes | yes |

- Claude: per-skill folder links are documented, and one target reached twice loads once [C-skills]. Whole-folder links work today but are not documented and have regressed before (fixed) [C-38051].
- Codex: follows directory links for user/repo/admin roots [X-policy]; file links are dropped by the walker [X-file]. Docs only promise symlinked skill folders [X-docs].
- Gemini: do **not** also link into `~/.gemini/skills`; the same name at two paths raises a "Skill conflict" warning [G-prec].
- Kimi: uses `stat`, which follows links [K-stat]; roots are deduped by real path [K-roots].
- Antigravity: link following UNVERIFIED; a user reports junctions not listed on Windows [A-junction].

## Windows (nothing here was run on Windows: all UNVERIFIED in practice)
- Symlinks need admin or Developer Mode [C-memory]. Directory junctions do not [G-junction]. Junctions are directory-only and need an absolute local target [node-fs].
- Expected to work: Codex (Rust reports a junction as a symlink [rust], which Codex follows [X-policy]); Gemini creates junctions itself [G-junction]; Kimi uses `stat` [K-stat]. Claude: older junction reports are closed (the desktop menu one as not planned) [C-41177] [C-68318].
- **Open Claude Desktop (MSIX) bugs:** kernel memory leak when a junction sits under AppData [C-96870]; runaway `skills\.trash` loop when the whole config `skills` folder was a junction [C-111021]. So: per-skill junctions, nothing under `%APPDATA%`/`%LOCALAPPDATA%`.
- Codex **desktop app** (not the CLI) may not load repo `.agents/skills` on Windows [X-40458].
- Our MSIX build (D19): virtualized apps get new files under AppData redirected to a private store [MS-msix]. `%USERPROFILE%\.agents`, `.claude`, `.codex` are outside AppData, so links there should be real. Keep the canonical store and links out of AppData. Whether spawned CLIs inherit the virtualization, and link creation from a packaged build, are UNVERIFIED: test early.
- Fallback where links fail (network/FAT): copy, with an app manifest so only our copies are overwritten or removed.

## Repo level and worktrees (D5, D23)
- Commit `.agents/skills/`. Create the Claude links locally, per worktree, and list them in `.git/info/exclude`. Never replace an existing real `.claude/skills/<name>`.
- Committed symlinks check out as text files without `core.symlinks` [C-memory] [git]. How Git treats junctions on Windows: UNVERIFIED (expect it to see duplicate files unless excluded).
- Claude falls back to the main checkout's skills only when the worktree root has no `.claude/skills` [C-skills], so create links in every new worktree.

## AGENTS.md
| CLI | Project | User level |
|---|---|---|
| Claude (≥2.1.277) | Native, **only if no `CLAUDE.md`/`.claude/CLAUDE.md`/`CLAUDE.local.md` in cwd or above**; setting `claude-md-and-agents-md` loads both [C-memory] | `~/.claude/CLAUDE.md` containing `@~/.agents/AGENTS.md`; user-scope imports need no approval. `.agents/` is never read on its own [C-memory] |
| Codex | Native, repo root down to cwd [X-agents]; 32 KiB default cap; skipped for untrusted projects [X-untrust] | `~/.codex/AGENTS.override.md` or `AGENTS.md` [X-home] |
| Gemini | Needs `context.fileName: ["AGENTS.md","GEMINI.md"]` in settings, or a `GEMINI.md` with `@AGENTS.md` [G-md] | Same names under `~/.gemini/` [G-global]. An `@import` pointing outside `~/.gemini` is **rejected** (SRC) [G-import] |
| Kimi | Native `AGENTS.md` and `.kimi-code/AGENTS.md`, root down to cwd [K-agents] | `~/.kimi-code/AGENTS.md` and `~/.agents/AGENTS.md` [K-agents] |

- Canonical user file: `~/.agents/AGENTS.md`. Claude imports it. Codex and Gemini need a file symlink (macOS/Linux) or an app-managed copy (Windows: junctions cannot target files). Kimi reads it natively.
- Per repo: ship only `AGENTS.md`. If a `CLAUDE.md` exists on the path, add `@AGENTS.md` to the repo's own `CLAUDE.md` (import rather than symlink, for Windows) [C-memory].
- Claude API-key/ACP mode (D22): the adapter loads `user`, `project`, `local` setting sources [acp]. Native AGENTS.md reading inside SDK sessions is UNVERIFIED.

## Same SKILL.md, different behaviour
| Item | Claude [C-skills] | Codex [X-parse] | Gemini [G-parse] | Kimi [K-docs] [K-parse] |
|---|---|---|---|---|
| Required | nothing | `description` | `name`, `description` | `name`, `description` |
| `disable-model-invocation` | honoured | **ignored**; use `agents/openai.yaml` → `policy.allow_implicit_invocation: false` [X-docs] | ignored | honoured |
| `allowed-tools` | **pre-approves tools** | ignored | ignored | not documented |
| Other extras | `when_to_use`, `context`, `model`, `hooks`, `paths`, `shell`, … | `metadata.short-description` | ignored | `whenToUse`, `arguments`; `type: flow` = manual only; unknown `type` = **skill skipped** |
| Body variables | `$ARGUMENTS`, `${CLAUDE_SKILL_DIR}`, `` !`cmd` `` | none found | none found | `$ARGUMENTS`, `${KIMI_SKILL_DIR}` |
| Manual call | `/name` | `$name` | model activates, with consent prompt [G-docs] | `/skill:name` |

- **D9 risk:** a repo skill's `allowed-tools` lets Claude run those tools without asking, even in a never-trusted folder under `-p` [C-skills]. The app should flag skills that declare it.
- Portable skills: spec fields only (`name` ≤64 lowercase/hyphens, `description` ≤1024) [spec], quoted description if it contains `: `, relative paths in the body, no vendor variables.
- Collisions resolve differently (Claude: user wins; Gemini/Kimi: project wins; Codex: both). The app should warn on duplicate names.

## Open questions
- Keep Gemini CLI in v1 (Enterprise/API-key only), swap to Antigravity, or ship both? Antigravity would need per-skill links in `~/.gemini/config/skills`, and its link following needs a test.
- May the app edit users' CLI config (Gemini `context.fileName`, `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`)? It should ask at onboarding and be reversible (D4, D13).
- Windows pass needed: junction discovery in all CLIs, MSIX link creation, Git behaviour with junctions.

<!-- sources: link definitions for the labels above -->
[spec]: https://github.com/agentskills/agentskills/blob/83021e2be457a9b6679148719c1f6074f0ad975e/docs/specification.mdx
[C-skills]: https://code.claude.com/docs/en/skills
[C-memory]: https://code.claude.com/docs/en/memory
[C-env]: https://code.claude.com/docs/en/env-vars
[C-38051]: https://github.com/anthropics/claude-code/issues/38051
[C-41177]: https://github.com/anthropics/claude-code/issues/41177
[C-68318]: https://github.com/anthropics/claude-code/issues/68318
[C-96870]: https://github.com/anthropics/claude-code/issues/96870
[C-111021]: https://github.com/anthropics/claude-code/issues/111021
[acp]: https://github.com/agentclientprotocol/claude-agent-acp/blob/ccd6c6cf98e745bc5ced4506b71ae44a42d25e70/src/v1/acp-agent.ts#L11122
[X-docs]: https://learn.chatgpt.com/docs/build-skills
[X-roots]: https://github.com/openai/codex/blob/6933743d6eeabb395edd053583b3a89968cecd5b/codex-rs/ext/skills/src/host_roots.rs#L128
[X-repo]: https://github.com/openai/codex/blob/6933743d6eeabb395edd053583b3a89968cecd5b/codex-rs/ext/skills/src/host_roots.rs#L193
[X-rpc]: https://github.com/openai/codex/blob/6933743d6eeabb395edd053583b3a89968cecd5b/codex-rs/app-server-protocol/src/protocol/common.rs#L1000
[X-policy]: https://github.com/openai/codex/blob/6933743d6eeabb395edd053583b3a89968cecd5b/codex-rs/ext/skills/src/loader/host.rs#L161
[X-walk]: https://github.com/openai/codex/blob/6933743d6eeabb395edd053583b3a89968cecd5b/codex-rs/ext/skills/src/loader/discovery.rs
[X-file]: https://github.com/openai/codex/blob/6933743d6eeabb395edd053583b3a89968cecd5b/codex-rs/exec-server/src/local_file_system.rs#L618
[X-parse]: https://github.com/openai/codex/blob/6933743d6eeabb395edd053583b3a89968cecd5b/codex-rs/skills/src/parser.rs#L7
[X-agents]: https://github.com/openai/codex/blob/6933743d6eeabb395edd053583b3a89968cecd5b/codex-rs/core/src/agents_md.rs#L3
[X-untrust]: https://github.com/openai/codex/blob/6933743d6eeabb395edd053583b3a89968cecd5b/codex-rs/core/src/agents_md.rs#L74
[X-home]: https://github.com/openai/codex/blob/6933743d6eeabb395edd053583b3a89968cecd5b/codex-rs/codex-home/src/instructions/mod.rs#L43
[X-40458]: https://github.com/openai/codex/issues/40458
[G-readme]: https://github.com/google-gemini/gemini-cli/blob/47337ee168e88a99efc7a3f88fefcb539156d9e6/README.md
[G-eol]: https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/
[G-docs]: https://github.com/google-gemini/gemini-cli/blob/47337ee168e88a99efc7a3f88fefcb539156d9e6/docs/cli/skills.md
[G-md]: https://github.com/google-gemini/gemini-cli/blob/47337ee168e88a99efc7a3f88fefcb539156d9e6/docs/cli/gemini-md.md
[G-mgr]: https://github.com/google-gemini/gemini-cli/blob/47337ee168e88a99efc7a3f88fefcb539156d9e6/packages/core/src/skills/skillManager.ts#L54
[G-prec]: https://github.com/google-gemini/gemini-cli/blob/47337ee168e88a99efc7a3f88fefcb539156d9e6/packages/core/src/skills/skillManager.ts#L124
[G-parse]: https://github.com/google-gemini/gemini-cli/blob/47337ee168e88a99efc7a3f88fefcb539156d9e6/packages/core/src/skills/skillLoader.ts#L42
[G-home]: https://github.com/google-gemini/gemini-cli/blob/47337ee168e88a99efc7a3f88fefcb539156d9e6/packages/core/src/utils/paths.ts#L19
[G-junction]: https://github.com/google-gemini/gemini-cli/blob/47337ee168e88a99efc7a3f88fefcb539156d9e6/packages/cli/src/utils/skillUtils.ts#L276
[G-import]: https://github.com/google-gemini/gemini-cli/blob/47337ee168e88a99efc7a3f88fefcb539156d9e6/packages/core/src/utils/memoryImportProcessor.ts#L336
[G-global]: https://github.com/google-gemini/gemini-cli/blob/47337ee168e88a99efc7a3f88fefcb539156d9e6/packages/core/src/utils/memoryDiscovery.ts#L317
[K-arch]: https://github.com/MoonshotAI/kimi-cli/blob/9ab1286b8fe4e6bcd116949a27ce5e0ac3389c82/README.md
[K-docs]: https://github.com/MoonshotAI/kimi-code/blob/06b2ad6f014d63f67604e8f6541ffc7948d88bc0/docs/en/customization/skills.md
[K-roots]: https://github.com/MoonshotAI/kimi-code/blob/06b2ad6f014d63f67604e8f6541ffc7948d88bc0/packages/agent-core-v2/src/features/skill/catalog/skillRoots.ts#L29
[K-walk]: https://github.com/MoonshotAI/kimi-code/blob/06b2ad6f014d63f67604e8f6541ffc7948d88bc0/packages/agent-core-v2/src/features/skill/catalog/fileSkillDiscovery.ts#L98
[K-stat]: https://github.com/MoonshotAI/kimi-code/blob/06b2ad6f014d63f67604e8f6541ffc7948d88bc0/packages/agent-core-v2/src/features/skill/catalog/fileSkillDiscovery.ts#L247
[K-prio]: https://github.com/MoonshotAI/kimi-code/blob/06b2ad6f014d63f67604e8f6541ffc7948d88bc0/packages/agent-core-v2/src/features/skill/catalog/skillSource.ts#L12
[K-parse]: https://github.com/MoonshotAI/kimi-code/blob/06b2ad6f014d63f67604e8f6541ffc7948d88bc0/packages/agent-core-v2/src/features/skill/catalog/parser.ts#L52
[K-agents]: https://github.com/MoonshotAI/kimi-code/blob/06b2ad6f014d63f67604e8f6541ffc7948d88bc0/packages/agent-core-v2/src/agent/profile/context.ts#L152
[K-acp]: https://github.com/MoonshotAI/kimi-code/blob/06b2ad6f014d63f67604e8f6541ffc7948d88bc0/apps/kimi-code/src/cli/sub/acp.ts#L64
[A-skills]: https://antigravity.google/docs/skills
[A-acp]: https://antigravity.google/docs/cli/acp.md
[A-junction]: https://discuss.ai.google.dev/t/antigravity-cli-skills-menu-fails-to-list-skills-on-windows-using-junctions/145746
[node-fs]: https://nodejs.org/api/fs.html#fssymlinktarget-path-type-callback
[rust]: https://github.com/rust-lang/rust/blob/master/library/std/src/sys/fs/windows.rs
[git]: https://git-scm.com/docs/git-config#Documentation/git-config.txt-coresymlinks
[MS-msix]: https://learn.microsoft.com/en-us/windows/msix/desktop/desktop-to-uwp-behind-the-scenes
