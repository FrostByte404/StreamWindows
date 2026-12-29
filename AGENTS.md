# StreamWindows

StreamWindows is a Windows desktop user plugin for Vencord and Equicord on Electron Discord. It manages popouts for watched screen shares and live cameras. Discord owns the call, subscriptions, playback and voice audio. Never start watching a share on the user's behalf. Phoenix is unsupported.

## Start here

- **Published baseline** — Treat the [latest release](https://github.com/FrostByte404/StreamWindows/releases/latest) as the stable baseline. On `main`, `.github/workflows/release.yml` names its version and pins the tested source as `TESTED_SHA`. The release tag points to the commit directly above that source. The release commit may change only the README, `docs/compatibility.md`, that version's file in `releases/` and the publishing workflow.
- **Live testing** — The [client compatibility guide](docs/compatibility.md#what-the-checks-cover) records the automated results for the current release. Those runs do not cover live Discord calls. Repeat the in-call and popout checks after changes to React roots, pointer handling, focus or window placement. Test with floating controls on and off.
- **Documentation** — Keep the GitHub README download links, the verification commands in `docs/setup.md` and the release filenames in sync. The sample screenshots in `docs/` use the simulated call in `tests/appearance.mjs` with fictional participants.
- Check `git status --short --branch`, `git log -3 --oneline --decorate` and newer tags before starting. Preserve local edits. Start new work from the intended source, including release changes on `main`. Use a linked worktree for independent experiments and a separate client checkout for builds.
- See the [manager guide](docs/manager.md), [setup and recovery](docs/setup.md), [client baselines](docs/compatibility.md) and [upstream submission checklist](SUBMISSION.md).

## Code map

| Area | Start with |
| --- | --- |
| Plugin lifecycle and Discord store events | `streamWindows/index.ts` |
| Manager actions, reconciliation, subscriptions and scheduling | `streamWindows/controller.ts`, `runtime.ts` |
| Popout tracking, Electron window state, displays and fullscreen | `streamWindows/windows.ts`, `windowState.ts`, `displays.ts`, `fullscreen.ts` |
| Shortcuts and diagnostics | `streamWindows/shortcuts.ts`, `diagnostics.ts` |
| Host tracking and React roots | `streamWindows/overlays.ts` |
| Video discovery, connection volume and account settings | `streamWindows/video.ts`, `audio.ts`, `profiles.ts` |
| Electron display discovery, popout ownership, movement, side-by-side splits, pinning and fullscreen | `streamWindows/native.ts` |
| Tiling, snapping, display coordinates, camera and share layout assignments | `streamWindows/layout.ts` |
| Manager modal, cards, in-call and popout portals, floating controls | `streamWindows/ui.tsx`, `streamWindows/style.css` |
| Source recognition, client revisions, locks, backups, rebuilds and bundle verification | `installer.mjs` |
| Probe, running-client checks, repair, managed updates, restore and connection verification | `native/worker.mjs` |
| Simulated calls, browser appearance and Electron placement checks | `tests/call.test.mjs`, `tests/appearance.mjs`, `tests/electron/check.mjs` |
| Installer UI, packaging and bootstrap | `native/windows/Installer.cs`, `native/windows/package.cmd`, `Setup.cmd` |

## Behavior to preserve

### Videos and Stream Manager

- `readTiles()` combines watched shares with other participants' live cameras in the current call. Exclude self, locally disabled cameras, voice-only participants and duplicates. Camera discovery is optional. A missing camera API must leave shares usable.
- A camera and share from the same person have independent window keys, pins, defaults and layout slots. `slotOwner()` preserves existing owner IDs for shares and prefixes local camera assignments with `camera:`. Strip both from portable exports. **Pop out all** includes both kinds of video. **Auto-open cameras** is separate and off by default.
- Keep one split-window button at the upper left of each eligible in-call video and popout, even with **Floating controls** off. Each video has an independent React root and portal. Keep the launcher mounted when idle, let clicks pass through it and reveal it on pointer activity or keyboard focus. Check the control layers after opening and closing the modal. Keep the server list free of visible buttons. `syncInline()` and `scanInline()` follow media mounts and fullscreen changes when Discord replaces tiles without a store event. Avoid patches tied to minified client code.
- Popout buttons open the modal in the main Discord window. Hiding the button in **General** leaves the context menu, plugin settings and configured shortcut available. The default outside text fields is **Ctrl+Alt+M**.
- Detach portals before closing windows. Handle stale documents, delayed store removal, ignored returns and missing modal close callbacks. **Return all** cancels queued openings. A returned camera should stay in the call.

### Window and audio controls

- **Pop out all** arranges a fresh group once when eligible. Respect remembered positions and streamer defaults with **Auto-tile** off. Explicit layout pins override **Pin new popouts**. Use shared tile edges, bounded frame correction and delayed resize handling. **Match video shape** must settle after a manual resize. Skip minimized and fullscreen windows during layout.
- The Electron helper discovers even unoccupied displays. Validate the main frame, origin, session, opener, unique popout key and current window ID. Resolve destinations by display ID and verify the move. Keep renderer fallbacks for missing helper access, including the in-window fullscreen prompt. On stop, exit fullscreen sessions the manager started and preserve external fullscreen.
- Limit the optional mixer to independent screen-share connections. Never change voice or camera audio. Prefer Discord's stream volume setting, then the individual connection. Distinguish gain (0–2) from percent (0–200). Unit overrides apply per connection. Reject stale readings during a drag while accepting later manual Discord changes. Restore temporary mixes on disable or stop without overwriting external changes.
- Preserve existing storage keys and isolate settings by account. Share snapshots across cards, coalesce opacity writes and media scans, and use store events where possible. Cancel pending work on account changes. Release observers, timers, listeners, portals and audio overrides on shutdown.

## Run checks

Use Git, Node.js 24 and esbuild from the repository root. See [local development](docs/development.md#local-development-with-codex) for the shared tooling cache and `STREAMWINDOWS_TEST_ROOT`. Add a failing regression test in `test.mjs` or `tests/call.test.mjs` for plugin changes, or in `native/test.mjs` for installer changes.

| Command | Coverage |
| --- | --- |
| `node scripts/check.mjs --plugin` | Plugin tests, plus React and simulated call tests with the DOM dependencies |
| `node scripts/check.mjs` | The plugin suite plus installer tests, including simulated installs and upgrades from Git history |
| `node scripts/check.mjs --call` | Simulated call tests only. Requires the DOM dependencies |
| `node scripts/check.mjs --appearance` | [Browser layout and control checks](docs/development.md#simulated-discord-calls). Requires the DOM dependencies and Playwright |
| `node scripts/check.mjs --electron` | [Windows placement check](docs/development.md#windows-electron-placement-check) with a standalone Electron executable |
| `native\windows\package.cmd` | Windows EXE and startup check |

The test runner prints the current totals. The [compatibility guide](docs/compatibility.md#what-the-checks-cover) records the totals for the current release. Some installer tests run only on Windows, so totals are lower on other systems. Run with the React DOM dependencies for release checks. The suites include repeated manager cycles in two documents, 250 open and return cycles with garbage collection, profile migration, and the minified plugin's runtime import graph. Report failures and skips. The raw Node test command can skip missing fixtures. Package on Windows under `dist/`. The graphical launcher also opens the installer. CI checks both clients, launches the Windows EXE and verifies the downloaded copy. Live calls require separate testing.

### Live regression checks

Follow the [Windows and Equicord checklist](native/TESTING.md#windows-and-equicord-regression-checks). Record client revision, OS, display scaling, video count and relevant settings. Keep names, IDs, tokens, paths, messages and private media out of reports.

1. Tile three videos on scaled displays with odd dimensions and negative origins. Check seams and outside edges. Resize once with **Match video shape** on and **Auto-tile** off. Wait for delayed frame updates and verify the window stops growing.
2. Watch one person's share and camera together, then try a camera-only call. Switch between grid, focused and fullscreen views. Check both launchers, pop out, tile, return all and immediately reopen by button and shortcut. For missing buttons compare `inlineTargets` with `inlineButtons`, then `popoutTargets` with `popoutButtons` and `floatingBars` (when enabled) in **Advanced → Preview report**.
3. Fully quit and reopen Discord after upgrading. Check `desktopHelper`, find three displays including an empty one, move both ways and disconnect a monitor. Enter, exit and re-enter fullscreen from the manager. Hover at the bottom without clicking. Hidden controls must ignore clicks.
4. Compare the card, floating slider and Discord volume at 1%, 2%, 44%, 100% and 137% after refresh. Check **Auto · Discord** and **Auto · Connection** where available. Test manual changes, mute, solo, reconnect and disabling audio. Confirm voice stays unchanged.

## Installer and upgrade safety

- The Windows installer uses `plugin-files.txt` to ship every plugin file. The manifest is bundled alongside the platform setup script, `installer.mjs` and `native/worker.mjs`. Verify the renderer and desktop patcher together. The current `SW_RENDERER_…` and `SW_NATIVE_…` build markers are in `streamWindows/diagnostics.ts` and `streamWindows/native.ts`. `verifyRenderer()` in `installer.mjs` maps the markers for v1.1.1 and later, including the v1.1.2 previews. Reject mixed builds. Keep Windows log updates batched.
- Preserve checkout and Discord installation locks. Protect the build a running Discord uses while permitting **Build only** on an unrelated checkout. Recheck Standard mode after switching from Advanced. Keep repair independent of rebuilds. Stage and verify managed client updates separately, retain the previous build and test restore after a failed switch.
- Preserve repository line endings and exact file sets. Recognized Windows previews through Test Build 6 are classified as `1.1.1-test` and can upgrade in place. Reject unknown edits, mixed or incomplete sources. Keep the older four-file fixtures intact.
- `installer.mjs` keeps the exact hashes of earlier releases in `shipped…` maps. It recognizes the current release by comparing against the bundled `streamWindows/` files. Use `node scripts/release.mjs prepare VERSION` to preview preservation of the shipped hashes from the tag. With `--write` it updates `release.json` and extends the upgrade and restore coverage in `native/test.mjs` and `native/worker.mjs`. Both Windows CI and local tests use the same fixture pins.
- The older fixtures are irregular. `CURRENT` is v1.1.0 at `34048ff` and `PREVIEW` is the first v1.1.1 test build at `eb6b2df`. Both have four files. `RELEASE111` uses `1efce7a` and adds `native.ts`, matching the five hashes in `shipped111`. Both v1.1.2 previews have ten files each, pinned in `preview112a` and `preview112b`. Keep `TEST112B` at `e39f9bc`. The first v1.1.2 candidate at `4c0cd96` is pinned in `candidate112` and lacks `data-sw-idle`.

## Release process

Publishing is a separate task. Keep versions, build markers, tests, platform metadata, documentation and artifact filenames consistent. Starting with v1.2.4, publish only the unsigned Windows EXE and `SHA256SUMS.txt`. Preserve historical releases.

1. Follow the [release checklist](docs/development.md#prepare-a-windows-release) to generate and check the version and upgrade fixtures. Test the exact source on `feature/standalone-installers`. Verify `native.yml` on Windows, including its download check, and `compatibility.yml` against pinned and current Vencord and Equicord revisions.
2. Pin that source SHA, both successful run IDs and the Windows installer SHA-256 in the publication step’s `env` in `.github/workflows/release.yml` as `TESTED_SHA`, `NATIVE_RUN`, `CLIENT_RUN` and `WINDOWS_SHA256`. Hash the EXE after extracting the Actions archive. Never reuse a prior release's artifacts.
3. Keep the release commit directly above the tested source. The workflow checks its parent and allowed file changes. A push to `main` changing the configured release notes path triggers publication. After publishing, verify the tag, latest stable status, the EXE and `SHA256SUMS.txt`.

4. Check the [StreamWindows-Plugin sync](https://github.com/FrostByte404/StreamWindows-Plugin/actions/workflows/sync.yml) and its [release mapping](https://github.com/FrostByte404/StreamWindows-Plugin/blob/main/.github/release.json). The hourly job checks the latest stable release. For a new release it builds Equicord with `pnpm build --dev` and Vencord with `pnpm build`, then publishes the exact plugin files at the repository root. Make plugin changes here in `streamWindows/`. The separate repository owns its own README and sync workflow. Pushes and manual runs additionally test Vencord with a pinned version of nin0’s optional UserpluginInstaller. If GitHub has [disabled the schedule after inactivity](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule), re-enable it. **Run workflow** on `main` checks for a release immediately.

The automatic sync request follows public release verification. A manual run of the release workflow on `main` retries sync only. See [retry a plugin sync](docs/development.md#retry-a-plugin-sync) for permissions and fallback steps.

For past verification runs, read the pinned source commit and run IDs in `.github/workflows/release.yml` at the release tag, or open the [workflow history](https://github.com/FrostByte404/StreamWindows/actions).
