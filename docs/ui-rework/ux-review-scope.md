# UX review: sidebar scope / follow-session / folder workspaces

Reviewed: impl-scope-* (dark + light), wireframe intent, RepoSwitcher.tsx, SessionTree.tsx (scope use).

## P1 must-fix
1. Group order reshuffles on every cross-repo click. follows-session-dark vs all-repos-dark: selecting "Fix sync conflict" moves fitzap above app, so the row you just clicked jumps and the list you were scanning changes under your cursor. Fix: groupByRepo (scope.ts) must use a stable order independent of the selected session (user/pinned order, else name). Never sort by "current repo first". Keep the selected row highlighted in place; the pill already says where you are.
2. Pill and sidebar disagree in All scope, and the menu shows two "on" rows. all-repos / menu: pill says "app" + "main" while the list shows 4 repos; in the menu both "All repositories" and "app" have the selected style. Fix: in the menu highlight only "All repositories" when scope==='all' (drop the `on` class from the repo row; keep bold on the current repo only in repo scope). Pill stays the repo the window follows (correct), but the sidebar title must make the contrast obvious (see 3).
3. Scope toggle is undiscoverable and not reversible where you see it. Only entry points: a row inside the repo picker and a shortcut shown as faint text. The sidebar title "All repositories"/"Sessions" is a dead label. Fix: make the sidebar title itself the toggle (plain text button, no chip): click flips repo<->all, tooltip "Show all repositories ⌘⇧A". Title in repo scope should name the scope, e.g. "Sessions" stays, but add the toggle affordance via a subtle chevron on hover only. In the menu, when All is active the row should read "This repository  ⌘⇧A" (a true toggle) instead of the dead "showing".
4. "app" is ambiguous (basename of aieditor/app) and inconsistent: pill/menu/group header say "app", folder-review list says "aieditor/app". Fix: one helper repoLabel() used everywhere: basename, but parent/basename when the basename collides OR is generic (app, src, web, client, server, packages, frontend, backend). Use it in pill, menu, group headers, "Archived · x", and FolderReview list.

## P2 should-fix
5. Folder is stated three times: menu row tag "folder", group header "Programmering folder", top bar "folder" label (folder-review-dark). Fix: drop the top-bar "folder" label entirely (leave the pill alone; no branch pill is enough). Keep the tag only in the menu and group header, or only the menu.
6. Group header counts duplicate the rows when expanded ("1 running" above the one visibly running row; all-repos-dark). Fix: show the counts only when the group is collapsed (watchLocker already shows "3 sessions"); when collapsed, show attention counts ("1 needs you" amber) instead of "3 sessions" if any exist, so a needs-you session is never hidden by a fold.
7. Picking a repo in the pill resets scope to this-repo, but clicking a session in All keeps scope. Mixed rules feel like a surprise when you used All to browse and only wanted to jump. Fix: keep reset (right for an explicit repo choice) but give no silent change: the sidebar title flips to "Sessions" which is already the cue; also keep ⌘⇧A a pure toggle that remembers nothing else.
8. Surprise repo switch when clicking a session in All: pill, branch, Code review badge (4 -> 3) all change at once while a Code review tab is open elsewhere. Fix: if the active tab is Code review/Preview, a session click in All should not change tab but the change is fine; just ensure no flash (keep tab, update badge). Verify focus returns to the composer after the switch and after the pill closes.
9. Uppercase captions violate the brief: menu "REPOSITORIES" (menu-dark), "4 REPOSITORIES IN THIS FOLDER" and "CHANGES · 4" (folder-review). Fix: remove the "Repositories" cap (a divider is enough); sentence-case the other two ("4 repositories", "Changes 4").
10. Inconsistent row meta: menu "main · 4" / "main · clean" (unlabelled 4) vs folder review "4 changed". Fix: "4 changed" everywhere (RepoSwitcher RepoStatus line 28), drop the branch for non-current repos if width is tight.
11. "Draft · app" / "Archived · repo" (SessionTree 361, 740): drafts always belong to the current repo, so in All scope put the draft row inside that repo's group and keep the plain label "Draft"; keep "Archived · repo" only where the row is outside its group.
12. Pre-existing repetition now more visible next to the new pill: "Claude Code · default" appears in the row, the header strip and the composer; Yolo appears in header chip, banner and composer chip; "MOCK" amber chip uses amber for a non-state. Fix: header chip and banner for Yolo go (composer chip only); MOCK becomes plain muted text; agent/model shown once per surface.

## P3 nice
13. Light theme "running" is indigo, not teal (all-repos-light: "1 running", group counts, active row). If teal is the rule, make light running a darker teal (~#0f766e) so state colour is identical in both themes.
14. Narrow rail in All scope is flat: rows from different repos are indistinguishable. Fix: 8px gap plus a 1px hairline between repo runs and tooltip = repo label.
15. Light menu: "showing"/⌘⇧A and the mono status are low contrast (t3 on near-white, menu-light). Use t2 for these, or drop "showing" per item 3.
16. Menu mixes folders and repos in one list ("Programmering folder" between app and fitzap). Sort: repos by recency, folders last, or give folders the same icon with a different glyph (folder vs git-branch).
17. Enter in the filter selects items[0] but never All; typing "all" should match the All row (currently hidden once q is set).
18. Folder review: repo list is selected by highlight only; add the repo name to the diff header path (src/a.ts -> aieditor/app · src/a.ts) so which repo you are in is never implied.

## Verdict
- The model is right (one switcher, window follows session, folders reuse repos) and visually quiet, but All scope is hidden and the reordering is hostile.
- Fix 1-4 before shipping: stable group order, one selected row in the menu, a clickable sidebar title toggle, one repoLabel() helper.
- Then trim duplicates (folder x3, counts when expanded, uppercase captions, Yolo/model repeats) to meet the "do not repeat ourselves" brief.
