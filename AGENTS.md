# StreamWindows

StreamWindows is a desktop user plugin for Electron Discord. It manages separate windows for watched screen shares and live camera feeds in Vencord or Equicord. Discord owns playback, subscriptions and the call. The standalone Windows and macOS installers bundle the same five plugin files.

## Start here

- Check `git status --short --branch` and `git log -3 --oneline`. Preserve local edits and verify which branch contains the reported behavior. The release branch is `main`. Installer testing uses `feature/standalone-installers`.
- At the December 2026 handoff, v1.1.0 was stable and v1.1.1 (source commit `eb6b2df`) was in live testing on Windows with Equicord. Check newer tags and tester feedback before relying on this snapshot.
- Use a linked worktree for an independent experiment. Start from the intended source branch. Avoid building inside a user's active client checkout during development.

## Code map

| Area | Start with |
| --- | --- |
| Discord stores, stream actions, window lifecycle, shortcuts, local profiles and mixer | `streamWindows/index.ts` |
| Electron display discovery and native popout controls | `streamWindows/native.ts` |
| Grid, snapping, display coordinates and portable layouts | `streamWindows/layout.ts` |
| Manager, stream cards and popout portals | `streamWindows/ui.tsx`, `streamWindows/style.css` |
| Source recognition, pinned clients, backups and rebuilds | `installer.mjs` |
| Probe, repair, managed update, restore and connection verification | `native/worker.mjs` |
| Platform UI and packaging | `native/windows/Installer.cs`, `native/mac/Installer.swift`, adjacent packaging scripts |
| Tool bootstrap and desktop launch | `Setup.cmd`, `Setup.command` |

## Run checks

From the repository root, use Node.js 24 and Git. See [development setup](docs/development.md#local-development-with-codex) for esbuild and npm.

- `node scripts/check.mjs --plugin` runs the plugin and React tests.
- `node scripts/check.mjs` adds the installer and upgrade fixtures from Git history. It uses temporary directories and simulated Discord installs. Report failures and skips. At handoff there were 70 plugin tests and 103 tests in the full Windows suite.
- Add a failing regression test to `test.mjs` for plugin changes or `native/test.mjs` for installer changes. Recheck the other client when store APIs or build inputs change.
- Package on the target OS with `native\windows\package.cmd` or `bash native/mac/package.sh`. These produce local artifacts under `dist/`. See [native checks](native/TESTING.md) for launch tests. The graphical build launchers also open the installer.
- CI in `.github/workflows/native.yml` builds Windows, Apple silicon and Intel Mac packages. `compatibility.yml` tests pinned and current upstream revisions. Neither suite exercises a real call.

## Reproduce the v1.1.1 reports

Follow the [Windows and Equicord checklist](native/TESTING.md#windows-and-equicord-regression-checks). Record client revision, OS, display scaling, number of streams and enabled settings. Keep names, IDs, tokens, messages and private media out of reports.

1. **Gaps or overlap**. Test odd dimensions and negative monitor origins. Neighboring tiles must share an edge. Frame compensation must be bounded.
2. **Missing manager**. Tile, return all, close the modal and reopen with Ctrl+Alt+M. Portals must detach before their host windows vanish. Test a missing close callback and a stale document.
3. **Volume sticks at 2%**. Compare the card and floating slider before and after refresh. Confirm the connection's actual units. A first reading near zero can be ambiguous. Exercise low percentages, mute, solo, reconnect and a manual Discord change. Never change voice-chat volume.
4. **Match video shape grows indefinitely**. Turn off Auto-tile, enable aspect matching, resize once and wait. Separate OS feedback from manual changes. Keep fullscreen and minimized windows out of layout updates.

## Compatibility and release boundaries

- Keep settings scoped to the current account. Preserve the existing data keys and portable layout privacy. Stop listeners, timers, overlays and temporary audio overrides when the plugin stops.
- Keep repair independent of rebuild and client update. A managed update stages a separate checkout. Verify it before switching and retain the previous build. Refuse to overwrite unknown local plugin edits.
- Source hashes are significant. Keep the repository line endings. When changing the shipped plugin, preserve the previous release's exact file hashes and upgrade fixtures. Keep version strings in the plugin, installer, worker, both native packages, tests and workflows consistent.
- A release is a separate task. Check the requested version, source commit, checksums and CI runs before changing release automation. The v1.1.0 workflow pins a specific tested commit and artifacts. Do not use those assets for a later version.
- See [compatibility](docs/compatibility.md) for client baselines and Phoenix limitations. For an upstream proposal, review [the submission checklist](SUBMISSION.md) and the maintainers' current requirements first.
