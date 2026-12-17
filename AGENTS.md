# StreamWindows

StreamWindows is a desktop user plugin for Vencord and Equicord on Electron Discord. It manages popouts for watched screen shares and live cameras. Discord owns the call, subscriptions, playback and voice audio. Never start watching a share on the user's behalf. Phoenix is unsupported.

## Start here

- **Published baseline** — [v1.1.2](https://github.com/FrostByte404/StreamWindows/releases/tag/v1.1.2) is the stable release. Tag `v1.1.2` points to `a2119b8`. Its parent `66532eb` is the tested source. The release commit changed only the README, client compatibility guide, [release notes](releases/v1.1.2.md) and publishing workflow.
- **Live testing** — The tester reported that the final Windows candidate worked after the launcher auto-hide change. Repeat the in-call and popout checks after changes to React roots, pointer handling or focus. Test with floating controls on and off. The previous Windows candidate was `4c0cd96`.
- **Documentation** — Keep the GitHub README download links, the verification commands in `docs/setup.md` and the release filenames in sync. The sample screenshots use the v1.1.2 components with fictional participants.
- Check `git status --short --branch`, `git log -3 --oneline --decorate` and newer tags before relying on this snapshot. Preserve local edits. Start new work from the intended source, including release changes on `main`. Use a linked worktree for independent experiments and a separate client checkout for builds.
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
| Electron display discovery, popout ownership, movement and fullscreen | `streamWindows/native.ts` |
| Tiling, snapping, display coordinates, camera and share layout assignments | `streamWindows/layout.ts` |
| Manager modal, cards, in-call and popout portals, floating controls | `streamWindows/ui.tsx`, `streamWindows/style.css` |
| Source recognition, client revisions, locks, backups, rebuilds and bundle verification | `installer.mjs` |
| Probe, running-client checks, repair, managed updates, restore and connection verification | `native/worker.mjs` |
| Installer UI, packaging and bootstrap | `native/windows/Installer.cs`, `native/mac/Installer.swift`, adjacent packaging scripts, `Setup.cmd`, `Setup.command` |

## Behavior to preserve

### Videos and Stream Manager

- `readTiles()` combines watched shares with other participants' live cameras in the current call. Exclude self, locally disabled cameras, voice-only participants and duplicates. Camera discovery is optional. A missing camera API must leave shares usable.
- A camera and share from the same person have independent window keys, pins, defaults and layout slots. `slotOwner()` preserves existing owner IDs for shares and prefixes local camera assignments with `camera:`. Strip both from portable exports. **Pop out all** includes both kinds of video. **Auto-open cameras** is separate and off by default.
- Keep one split-window button at the upper left of each eligible in-call video and popout, even with **Floating controls** off. Each video has an independent React root and portal. Keep the launcher mounted when idle, let clicks pass through it and reveal it on pointer activity or keyboard focus. Check the control layers after opening and closing the modal. Keep the server list free of visible buttons. `syncInline()` and `scanInline()` follow media mounts and fullscreen changes when Discord replaces tiles without a store event. Avoid patches tied to minified client code.
- Popout buttons open the modal in the main Discord window. Hiding the button in **General** leaves the context menu, plugin settings and configured shortcut available. Defaults outside text fields are **Ctrl+Alt+M** on Windows and **Control+Command+M** on Mac.
- Detach portals before closing windows. Handle stale documents, delayed store removal, ignored returns and missing modal close callbacks. **Return all** cancels queued openings. A returned camera should stay in the call.

### Window and audio controls

- **Pop out all** arranges a fresh group once when eligible. Respect remembered positions and streamer defaults with **Auto-tile** off. Explicit layout pins override **Pin new**. Use shared tile edges, bounded frame correction and delayed resize handling. **Match video shape** must settle after a manual resize. Skip minimized and fullscreen windows during layout.
- The Electron helper discovers even unoccupied displays. Validate the main frame, origin, session, opener, unique popout key and current window ID. Resolve destinations by display ID and verify the move. Keep renderer fallbacks for missing helper access, including the in-window fullscreen prompt. On stop, exit fullscreen sessions the manager started and preserve external fullscreen.
- Limit the optional mixer to independent screen-share connections. Never change voice or camera audio. Prefer Discord's stream volume setting, then the individual connection. Distinguish gain (0–2) from percent (0–200). Unit overrides apply per connection. Reject stale readings during a drag while accepting later manual Discord changes. Restore temporary mixes on disable or stop without overwriting external changes.
- Preserve existing storage keys and isolate settings by account. Share snapshots across cards, coalesce opacity writes and media scans, and use store events where possible. Cancel pending work on account changes. Release observers, timers, listeners, portals and audio overrides on shutdown.

## Run checks

Use Git, Node.js 24 and esbuild from the repository root. See [local development](docs/development.md#local-development-with-codex) for the shared tooling cache and `STREAMWINDOWS_TEST_ROOT`. Add a failing regression test in `test.mjs` for plugin changes or `native/test.mjs` for installer changes.

| Command | v1.1.2 baseline |
| --- | --- |
| `node scripts/check.mjs --plugin` | 132 plugin and React tests with the DOM dependencies |
| `node scripts/check.mjs` | 193 total with the DOM dependencies, including simulated installs and upgrades from Git history |
| `native\windows\package.cmd` | Windows EXE and startup check |
| `bash native/mac/package.sh` | Local Mac architecture, ad hoc signing, startup check and ZIP |
| `bash native/mac/test-package.sh` | Mock Apple silicon, Rosetta, Intel and universal packaging |

Run with the React DOM dependencies for release checks. The suites include repeated manager cycles in two documents, 250 open and return cycles with garbage collection, profile migration, and the minified plugin's runtime import graph. Report failures and skips. The raw Node test command can skip missing fixtures. Package on the target OS under `dist/`. The graphical launchers also open the installer. CI checks both clients and all three packages. Live calls require separate testing.

### Live regression checks

Follow the [Windows and Equicord checklist](native/TESTING.md#windows-and-equicord-regression-checks). Record client revision, OS, display scaling, video count and relevant settings. Keep names, IDs, tokens, paths, messages and private media out of reports.

1. Tile three videos on scaled displays with odd dimensions and negative origins. Check seams and outside edges. Resize once with **Match video shape** on and **Auto-tile** off. Wait for delayed frame updates and verify the window stops growing.
2. Watch one person's share and camera together, then try a camera-only call. Switch between grid, focused and fullscreen views. Check both launchers, pop out, tile, return all and immediately reopen by button and shortcut. For missing buttons compare `inlineTargets` with `inlineButtons`, then `popoutTargets` with `popoutButtons` and `floatingBars` (when enabled) in **Advanced → Preview report**.
3. Fully quit and reopen Discord after upgrading. Check `desktopHelper`, find three displays including an empty one, move both ways and disconnect a monitor. Enter, exit and re-enter fullscreen from the manager. Hover at the bottom without clicking. Hidden controls must ignore clicks.
4. Compare the card, floating slider and Discord volume at 1%, 2%, 44%, 100% and 137% after refresh. Check **Auto · Discord** and **Auto · Connection** where available. Test manual changes, mute, solo, reconnect and disabling audio. Confirm voice stays unchanged.

## Installer and upgrade safety

- Both installers use `plugin-files.txt` to ship the same 17 plugin files. The manifest is bundled alongside the platform setup script, `installer.mjs` and `native/worker.mjs`. Verify the renderer and desktop patcher together. v1.1.2 uses `SW_RENDERER_112_RELEASE` and `SW_NATIVE_112_RELEASE`. v1.1.1 uses `SW_RENDERER_111_RELEASE` and `SW_NATIVE_111_RELEASE`. Reject mixed builds. Keep Windows log updates batched and Mac log reads bounded.
- Preserve checkout and Discord installation locks. Protect the build a running Discord uses while permitting **Build only** on an unrelated checkout. Recheck Standard mode after switching from Advanced. Keep repair independent of rebuilds. Stage and verify managed client updates separately, retain the previous build and test restore after a failed switch.
- Preserve repository line endings and exact file sets. Recognized Windows previews through Test Build 6 are classified as `1.1.1-test` and can upgrade in place. Reject unknown edits, mixed or incomplete sources. Keep the older four-file fixtures intact.
- The five exact v1.1.1 hashes are in `shipped111`. `RELEASE111` uses `1efce7a` and includes `native.ts`. Preserve the four-file `CURRENT` and `PREVIEW` fixtures for `34048ff` and `eb6b2df`. Both v1.1.2 previews have ten files each, pinned in `preview112a` and `preview112b`. Keep `TEST112B` at `e39f9bc`. The first v1.1.2 candidate at `4c0cd96` is pinned in `candidate112` and lacks `data-sw-idle`. Preserve the exact v1.1.2 release hashes before editing a shipped plugin.

## Release process

Publishing is a separate task. Keep versions, build markers, tests, platform metadata, documentation and artifact filenames consistent. The Windows EXE is unsigned. Mac apps are ad hoc signed and unnotarized.

1. Test the exact source on `feature/standalone-installers`. Verify `native.yml` on Windows, Apple silicon and Intel Mac, and `compatibility.yml` against pinned and current Vencord and Equicord revisions.
2. Pin that source SHA, both successful run IDs and the three installer SHA-256 hashes in `.github/workflows/release.yml`. Hash the installer files after extracting the Actions archives. Never reuse a prior release's artifacts.
3. Keep the release commit directly above the tested source. The workflow checks its parent and allowed file changes. A push to `main` changing the configured release notes path triggers publication. After publishing, verify the tag, latest stable status, all three downloads and `SHA256SUMS.txt`.

4. Check the [StreamWindows-Plugin sync](https://github.com/FrostByte404/StreamWindows-Plugin/actions/workflows/sync.yml) and its [release mapping](https://github.com/FrostByte404/StreamWindows-Plugin/blob/main/.github/release.json). The hourly job checks the latest stable release, builds Equicord with `pnpm build --dev` and Vencord with `pnpm build`, then publishes the exact plugin files at the repository root. Make plugin changes here in `streamWindows/`. The separate repository owns its own README and sync workflow. Pushes and manual runs additionally test Vencord with a pinned version of nin0’s optional UserpluginInstaller. If GitHub has [disabled the schedule after inactivity](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule), re-enable it. **Run workflow** on `main` checks for a release immediately.

v1.1.2 verification history — [installers](https://github.com/FrostByte404/StreamWindows/actions/runs/49970077356) · [client compatibility](https://github.com/FrostByte404/StreamWindows/actions/runs/49970077354) · [publication](https://github.com/FrostByte404/StreamWindows/actions/runs/49971062522) · [main compatibility](https://github.com/FrostByte404/StreamWindows/actions/runs/49971062607) · [Equicord user plugin](https://github.com/FrostByte404/StreamWindows-Plugin/actions/runs/49976517131).

v1.1.1 verification history — [installers](https://github.com/FrostByte404/StreamWindows/actions/runs/49955450118) · [client compatibility](https://github.com/FrostByte404/StreamWindows/actions/runs/49955450066) · [publication](https://github.com/FrostByte404/StreamWindows/actions/runs/49956780656) · [main compatibility](https://github.com/FrostByte404/StreamWindows/actions/runs/49956780722).
