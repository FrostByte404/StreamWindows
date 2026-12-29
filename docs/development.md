[← StreamWindows](../README.md) · [Installer troubleshooting](setup.md) · [Native packaging checks](../native/TESTING.md)

# Building from source

For a ready-to-open installer, use the [release downloads](../README.md#download). To work on the project, clone this repository or extract the entire source archive into a writable folder. Keep the folder structure and line endings intact. Installer version checks depend on file contents.

See [Client compatibility](compatibility.md) for the build matrix, baseline revisions and runtime checks.

## Build the graphical installer

On Windows 10 or 11, open **Build Windows Installer.cmd** from the project root. The launcher uses the .NET Framework 4.8 C# compiler, checks the EXE in `dist` and opens it. See [native checks](../native/TESTING.md) for startup tests and signing limitations.

## Prepare a Windows release

Use Node.js 24, Git with Bash and a full clone including release tags. The [release manifest](../release.json) tracks the current version and the Git commits used for upgrade tests. The installer still carries its own offline copy of the historical file hashes. Keep all published tags intact.

1. From a clean checkout, run `node scripts/release.mjs check`. Preview `node scripts/release.mjs prepare 1.2.9`, substituting the next version. Repeat with `--write` to record the current tag’s plugin hashes, add its upgrade fixture and update the new version, markers, launcher, tests and workflow filenames. Review the diff. The README and client results still describe the public release.
2. Run `node scripts/release.mjs check`, `node scripts/check.mjs` with the DOM tools and `native\windows\package.cmd`. Follow the [Windows checklist](../native/TESTING.md). Commit the candidate and push it to `feature/standalone-installers`. Every push to that branch builds both clients. Documentation-only pull requests and documentation-only pushes to `main` still check release metadata.
3. Check that **Standalone installers** and **Client compatibility** succeeded on the same push. Check both clients at the pinned and current revisions, including TypeScript. Download and extract `StreamWindows-Windows` from that run. From the exact tested commit, run `node scripts/release.mjs pin WINDOWS_RUN CLIENT_RUN EXE_PATH` with the two numeric run IDs and extracted EXE path. Compare the computed SHA-256 with the download job summary. Repeat with `--write` to record the pins and update the README links.
4. Write `releases/vVERSION.md` and update `docs/compatibility.md` with both run links, the source commit, client revisions and the installer checksum. Commit only those files, the README and `.github/workflows/release.yml` directly above the tested source. Run `node scripts/release.mjs check --final` on that commit. Only the four pins can change in the workflow. The publication job checks the GitHub evidence again.
5. Pushing that release to `main` triggers publication. Confirm the tag, latest stable status and both public assets. The release workflow requests a [plugin sync](https://github.com/FrostByte404/StreamWindows-Plugin/actions/workflows/sync.yml) after verification. Check the [published mapping](https://github.com/FrostByte404/StreamWindows-Plugin/blob/main/.github/release.json) and both client builds.

### Retry a plugin sync

The repository secret `STREAMWINDOWS_SYNC` in StreamWindows needs a fine-grained token restricted to StreamWindows-Plugin with **Actions → Read and write**. The release job passes it only to the dispatch step. To retry, run **Publish StreamWindows** manually on `main`. A manual run only requests sync. Locally, provide `STREAMWINDOWS_SYNC_TOKEN` through a secret manager and run `node scripts/release.mjs sync` from a checkout with the stable tag. Both paths send the expected tag and source commit. A successful request means GitHub accepted the job. Check the companion workflow for its outcome.

Without the secret, run **Sync stable StreamWindows** directly on the plugin repository’s `main` branch or wait for the hourly fallback. GitHub can delay scheduled jobs. Pull requests and branch tests have read-only access. The publisher rechecks the tested tree and pushes the files and tag together.

The [repository settings](../.github/repository-settings.json) describe the topics and rules applied in both projects. The rules protect `main` and `v*` tags against deletion and force pushes while allowing normal release and sync pushes. Changes to the file alone do not modify GitHub settings.

## Command-line setup

Run these commands from the project root as your normal user. The command-line setup builds a client with StreamWindows directly. It can also prepare the tools separately.

| Task | Windows Command Prompt |
| --- | --- |
| Check tools | `Setup.cmd --check` |
| Prepare tools only | `Setup.cmd --tools-only` |
| Start setup | `Setup.cmd` |

1. Choose **1** for Vencord or **2** for Equicord. If Git is missing, install [Git for Windows](https://git-scm.com/install/windows). The Windows launcher can use winget.
2. Choose **N** for a separate build, a number to reuse a listed checkout, or **P** to paste the path to an existing source folder. Include spaces as written, without shell escapes. The folder should contain `package.json` and `src`.
3. Review the source and confirm the build. Setup reuses compatible Node.js and npm when available. Otherwise it verifies the downloaded Node.js 24.24.0 archive against a pinned SHA-256 digest. It uses the client’s pinned pnpm version. On an existing build, you can reuse dependencies or refresh them from the lockfile.
4. If Discord already uses this checkout, answer **N** at the final installer prompt and restart Discord completely. Otherwise, quit Discord and answer **Y** to apply the build. Use only one client modification per Discord installation.
5. Reopen Discord and enable **StreamWindows** on the client’s **Plugins** page. Keep the active checkout in place.

Use a separate checkout when testing. Existing checkouts retain other user plugins and their current upstream revision. For upgrades from older releases, see [backups and recovery](setup.md#update-repair-or-remove). If a verified 0.3.0 backup is available for the selected client and the bundled plugin version is installed, choose **R** when offered to rebuild the older plugin.

## Project map

| Path | Purpose |
| --- | --- |
| [streamWindows/index.ts](../streamWindows/index.ts) | Plugin entry point and Discord store subscriptions |
| `streamWindows/controller.ts`, `runtime.ts` | Manager actions, reconciliation, notifications and timers |
| `streamWindows/windows.ts`, `windowState.ts`, `displays.ts`, `fullscreen.ts` | Popout lifecycle, ownership, display placement and fullscreen transitions |
| `streamWindows/shortcuts.ts`, `diagnostics.ts` | Key handling, status reports and update checks |
| [streamWindows/overlays.ts](../streamWindows/overlays.ts) | Per-video React roots, removal observers and control counts |
| `streamWindows/video.ts`, `audio.ts`, `profiles.ts` | Participant lookup, stream audio, account migration and validation |
| [streamWindows/native.ts](../streamWindows/native.ts) | Electron display enumeration and window controls for verified stream popouts |
| [streamWindows/layout.ts](../streamWindows/layout.ts) | Placement and layout calculations |
| [streamWindows/ui.tsx](../streamWindows/ui.tsx) and [style.css](../streamWindows/style.css) | React manager, popout controls and styles |
| [installer.mjs](../installer.mjs) | Client selection, build tools, backups and plugin changes |
| [native](../native) | Windows installer, worker and packaging script |

Keep client checkouts, builds, logs, personal settings and release archives out of version control. See the [submission checklist](../SUBMISSION.md) for considerations before proposing upstream inclusion. StreamWindows is an independent user plugin outside the official client catalogs.

## Local development with Codex

Open the folder containing `AGENTS.md` and `.git`. A full clone provides the past plugin versions for the upgrade tests. Use the testing branch for unreleased installer changes. The Codex environment in `.codex/environments/environment.toml` includes actions for both test suites and Git status. Neither test action connects to a live Discord installation.

Use Git, Node.js 24 and npm. If you have an existing client checkout with esbuild, set `STREAMWINDOWS_TEST_ROOT` to its absolute path. Alternatively, from a fresh checkout, install only the development compiler locally with `npm install --no-save --package-lock=false esbuild@0.28.2`. The installer does not ship this test dependency. The configured Windows workspace also supports a shared Git-local tool cache in the common Git directory under `streamwindows`.

```sh
node scripts/check.mjs --plugin
node scripts/check.mjs
```

Both commands include the React DOM and [simulated call tests](#simulated-discord-calls) when their dependencies are present. The native and client compatibility jobs run them via `test.mjs`.

Keep the names of all packaged plugin files in [plugin-files.txt](../plugin-files.txt), one filename per line, with LF endings. The installer and packaging script read this list. Preserve previous build hashes separately for upgrade checks.

Both commands check the minified module graph for cycles and run 250 open and return rounds in one session with garbage collection enabled. The second command extracts historical sources into a temporary folder, including the v1.1.1 helper, the ten files listed in the v1.1.2 Test Build 2 manifest and the complete v1.1.2, v1.1.3, v1.1.4, v1.1.5 and v1.2.0 releases. It leaves the branch and working files in place. Run both commands from a linked worktree to test that worktree's changes. If a shallow clone lacks a required revision, fetch the missing history before running the full suite.

### Run simulated calls on GitHub

Open [Windows call simulator](https://github.com/FrostByte404/StreamWindows/actions/workflows/simulator.yml), choose **Run workflow**, select the branch and start the run. You can close your browser and turn off your PC. Changes to the plugin, installer or tests on `main` or `feature/standalone-installers` also start the workflow. It has read-only repository access and runs independently of publishing.

Each Windows job checks out the latest Vencord or Equicord main commit, builds it with the plugin and verifies the renderer and desktop patcher. The simulation bundles that checkout’s plugin entry, native helper, IPC registration and preload bridge into a disposable Electron app. It supplies fictional Discord stores, events and media. It never signs in or loads a Discord profile. The page uses a local response, denies external requests and device access, and routes synthetic audio through offline meters.

Each client runs twice with new profiles. The deterministic suite covers opening deadlines, cancellation, layouts, shortcuts and simulated monitor geometry. The Electron call drives the manager and video windows. Windows checks focus, foreground order, fullscreen and four frame styles. A known gap, a covered manager and a missing share must be detected. An unreadable desktop fails the job. Check the job summary and download **simulator-Vencord** or **simulator-Equicord** for revisions, SHA-256 hashes, per-run results and failures.

Treat this as source-level integration. The built client bundles are verified separately. Keep the [live checklist](../native/TESTING.md) for Discord API changes, actual subscriptions, codec and device behavior, physical drags and mixed-DPI displays.

To repeat the hidden call locally on Windows with an existing isolated client build, set `STREAMWINDOWS_TEST_ROOT` to that checkout, `STREAMWINDOWS_DOM_ROOT` to the test dependencies below and `STREAMWINDOWS_ELECTRON` to Electron 44.13.2’s executable. Run `node tests/hosted/run.mjs Vencord --existing` or substitute `Equicord`. Only the hosted `--desktop` mode builds a fresh client and shows test windows.

### Simulated Discord calls

From the repository root with Node.js 24, install the test tools once. Skip this step if you already have esbuild and the React DOM test dependencies.

```sh
npm install --prefix dist/dom-tools --ignore-scripts --no-save --package-lock=false esbuild@0.28.2 react@18.3.1 react-dom@18.3.1 jsdom@26.1.0
```

Run the call scenarios offline with no Discord installation, account, participants or capture devices.

```sh
node scripts/check.mjs --call
```

For optional browser checks, install Playwright alongside the tools above by adding `playwright` to the same npm install command. Install its Chromium browser with `node dist/dom-tools/node_modules/playwright/cli.js install chromium`. To use a separate Playwright installation, set `STREAMWINDOWS_BROWSER_ROOT` to its project directory.

```sh
node scripts/check.mjs --appearance
```

The browser mounts the React layout editor to exercise native scrolling, slot changes and cleanup. It clicks the center of each custom slot before and after changing the selection. It also renders snapshots from the simulated call and measures what fits in the manager and popouts. It checks keyboard controls, contrast and click targets on black and white video backgrounds. The call suite tests the React event handlers and changes to the model.

The command `node scripts/check.mjs --call` compiles the current renderer and Electron helper in memory. It fails if the test tools are missing. It looks for React and jsdom in `dist/dom-tools` and the repository root. Set `STREAMWINDOWS_DOM_ROOT` to use another directory. `STREAMWINDOWS_TEST_ROOT` still takes priority for esbuild.

| [Windows checklist](../native/TESTING.md#windows-and-equicord-regression-checks) | What the harness checks |
| --- | --- |
| 1, 4, 6, 13 | Three shares, odd work areas, shared edges at 125% and 150%, negative origins, moves across three displays, disconnect and rescale, minimized cards, saved positions and delayed frames after a 4:3 resize |
| 1, 4, 6, 13 | Replays of 175% and 200% moves to a 100% primary, stale screen data, covered windows, frameless bounds, repeated Apply and late size changes with snapping or Match video shape enabled |
| 2, 3, 7, 10 | Grid, focused and fullscreen media replacements, repeated manager opens, idle and hover styles, floating controls, shortcut and context menu, delayed returns |
| 5 | Native and in-window fullscreen, Escape, borderless F11, compact handle, local activation fallback and ownership on shutdown |
| 8, 11–13 | Camera-only calls, separate camera and share automation, the five-second camera lookup grace period, call changes, independent pins and layout assignments, stale and rejected pin changes, exported pin flags, editing and saving slots with asynchronous scrolling, cancellation and explicit reopen |
| 11 | Applying Side by side to open and newly opened windows, blocked and delayed edge clamps on either secondary display, desktop helper refusal, delayed outer frames with varying content insets, verification before success and manual overrides |
| 11 | Late shrinks in either order, frameless margins, updated failure counts, newer feedback and clearing stale layout warnings and confirmations |
| 3, 8, 14 | Discord amplitude, connection percentages and gain at 1%, 2%, 44%, 100% and 137%, both sliders, stale reads, manual changes, solo, mute, restore, reconnect and voice isolation |

To add a scenario, start with `await call(t, { shares: ["11", "12"], cameras: ["11"] })` in [call.test.mjs](../tests/call.test.mjs). The manager starts open. Use `c.click("Pop out all")` and `await c.advance(1800)` to run the pending store events and React updates. Inspect `c.pop(share("11"))` and `c.pop("11")` for the same fictional participant’s share and camera. [fictional.mjs](../tests/fictional.mjs) supplies the shared in-memory stores, call events and audio connections. [desktop.mjs](../tests/desktop.mjs) supplies the clock, documents, Electron windows and displays.

The fullscreen tests require zero native window listeners after shutdown, including when Electron’s fullscreen reply arrives late. They also check that externally started fullscreen stays active.

The tests inspect DOM state, CSS, volume writes and window coordinates. Real playback, audible levels, hit testing, OS focus and fullscreen transitions, installed client integration and physical monitor seams still need [live checks](../native/TESTING.md#windows-and-equicord-regression-checks). Installer upgrades in step 9 run separately in the full suite.

To regenerate the guide screenshots, set `STREAMWINDOWS_SCREENSHOTS=1` for the appearance check. Review the three images in `docs/` before committing. The fixture uses invented names and never connects to Discord.

### Windows Electron placement check

For a hardware check, set `STREAMWINDOWS_ELECTRON` to the absolute path of a standalone Windows x64 Electron executable. Use 44.13.2 to reproduce the frameless overlap and 41.2.1 for comparison. Run `node scripts/check.mjs --electron` with the same esbuild setup as the call suite. The test compiles a small frame measurement tool with the Windows .NET Framework compiler.

This opens two hidden, silent test windows in a temporary profile. A local page supplies the Discord origin required by the helper. The test blocks external requests. It moves the camera from each connected display to the right half of the primary, then compares both native window rectangles with the plugin measurements and placement results after 6.2 seconds. It repeats the check with and without window frames. Use a 100% primary and 175% and 200% secondaries to reproduce the original mixed-DPI setup. With one display the test reapplies the split on that display.

For frameless windows the test also reads the visible frame bounds from Windows Desktop Window Manager. At 100% scaling Windows paints an extra pixel on the sides and bottom of each client rectangle. Two 1280 × 1392 slots therefore need 1278 × 1391 client rectangles. Both visible edges must meet at the same pixel.

In each run, the test reapplies the right slot and waits 2.3 seconds. It reduces the window’s width and height by 96 pixels without moving its top-left corner. The manager must withdraw success once and leave the new size alone.

To exercise the visible frameless margins on Windows, set `STREAMWINDOWS_ELECTRON_VISIBLE=1` for the same command. Two silent windows will briefly cover part of the desktop. They close automatically. Leave this variable unset for hidden checks.

## Test the plugin

Run the offline suite from the project root with Node.js 24.

```sh
node --expose-gc --test test.mjs native/test.mjs
```

The bare command skips tests when optional inputs are absent. For manual runs, point each variable to the `streamWindows` directory in the corresponding revision. The local and Windows CI runners both read the full commit IDs from [release.json](../release.json). Use a full clone so Git can extract every fixture.

| Variable | Git revision | Upgrade coverage |
| --- | --- | --- |
| `STREAMWINDOWS_LEGACY` | `2a10208` | v0.5.0 and v0.7.0 |
| `STREAMWINDOWS_PREVIOUS` | `ef936c1` | v0.8.0 |
| `STREAMWINDOWS_RECENT` | `27d8d27` | v0.9.0 |
| `STREAMWINDOWS_STABLE` | `4be2ea7` | v1.0.0 |
| `STREAMWINDOWS_CURRENT` | `34048ff` | v1.1.0 |
| `STREAMWINDOWS_RELEASE111` | `1efce7a` | v1.1.1 release with the desktop helper |
| `STREAMWINDOWS_TEST112B` | `e39f9bc` | v1.1.2 Test Build 2 |
| `STREAMWINDOWS_RELEASE112` | `a2119b8` | v1.1.2 release with all 17 plugin files |
| `STREAMWINDOWS_RELEASE113` | `cdab809` | v1.1.3 release with all 17 plugin files |
| `STREAMWINDOWS_RELEASE114` | `99a1d1e` | v1.1.4 release before the fullscreen listener fix |
| `STREAMWINDOWS_RELEASE115` | `4ee7481` | v1.1.5 release before the manager and installer redesign |
| `STREAMWINDOWS_RELEASE120` | `3a6c88a` | v1.2.0 Windows upgrade and restore |
| `STREAMWINDOWS_RELEASE121` | `615732c` | v1.2.1 Windows upgrade and restore |
| `STREAMWINDOWS_RELEASE122` | `2596aeb` | v1.2.2 Windows upgrade and restore |
| `STREAMWINDOWS_RELEASE123` | `ef493a7` | v1.2.3 Windows upgrade and restore |
| `STREAMWINDOWS_RELEASE124` | `cc42d74` | v1.2.4 Windows upgrade and restore |
| `STREAMWINDOWS_RELEASE125` | `d676827` | v1.2.5 Windows upgrade and restore |
| `STREAMWINDOWS_RELEASE126` | `d8c59a5` | v1.2.6 Windows upgrade and restore |
| `STREAMWINDOWS_RELEASE127` | `28fbc10` | v1.2.7 Windows upgrade and restore |
| `STREAMWINDOWS_RELEASE128` | `c1ef2c2` | v1.2.8 Windows upgrade and restore |
| `STREAMWINDOWS_RELEASE129` | `c6ce425` | v1.2.9 Windows upgrade and restore |
| `STREAMWINDOWS_PREVIEW` | `eb6b2df` | Original v1.1.1 test build |

Tests simulate Discord stores, windows, React hooks, button presses and portals. They cannot verify compatibility with a live call.

### Live call checklist

Test both clients on Windows. Record client versions and operating system details.

- [ ] Join a call and verify there is no server-list icon. Watch two shares and check the button appears on each video. Open the manager from a popout, move one to another display, resize each edge, pin it and save a layout.
- [ ] Return both shares, apply the layout and check their positions. Test fullscreen and Escape, the taskbar and both drag handles. Check the controls with Discord minimized and with the server list hidden.
- [ ] Design a two-display layout. Swap streams, edit a custom slot, save and apply. Disconnect one screen and reconnect it at a different scale. Check the restored positions, then export and reimport the layout.
- [ ] Enable recovery, interrupt a stream and resume watching. Confirm that manually returning a stream keeps its popout closed.
- [ ] Try Focus mode, switch the main stream, then restore windows. Check a portrait screen and a second display.
- [ ] If isolated audio is available, change one slider, switch Solo, mute all and restore. Confirm voice chat is unaffected. Save a level and reconnect the stream. Check that manually muted streams stay silent.
- [ ] Sleep and wake the computer. Verify that a reconnecting share recovers in the original call and that disabling the plugin restores temporary levels.
- [ ] Disable the plugin while popouts are open. Confirm shortcuts, drag handles and floating controls disappear. Re-enable it and check that each control appears once. Leave the call and verify that the icon disappears.
