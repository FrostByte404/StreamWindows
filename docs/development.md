[← StreamWindows](../README.md) · [Installer troubleshooting](setup.md) · [Native packaging checks](../native/TESTING.md)

# Building from source

For a ready-to-open installer, use the [release downloads](../README.md#download). To work on the project, clone this repository or extract the entire source archive into a writable folder. Keep the folder structure and line endings intact. Installer version checks depend on file contents.

[Local tests](#local-development-with-codex) · [Hosted simulator](#run-simulated-calls-on-github) · [Live call checklist](#live-call-checklist) · [Release procedure](#prepare-a-windows-release) · [Client compatibility](compatibility.md)

## Build the graphical installer

On Windows 10 or 11, open **Build Windows Installer.cmd** from the project root. The launcher uses the .NET Framework 4.8 C# compiler, checks the EXE in `dist` and opens it. See [native checks](../native/TESTING.md) for startup tests and signing limitations.

## Prepare a Windows release

Use Node.js 24, Git with Bash and a full clone including release tags. The [release manifest](../release.json) tracks the current version and the Git commits used for upgrade tests. The installer still carries its own offline copy of the historical file hashes. Keep all published tags intact.

1. Start with a clean checkout that includes the latest release tag. Run `node scripts/release.mjs check`. Preview `node scripts/release.mjs prepare VERSION`, replacing `VERSION` with the next stable version without a leading `v`. Repeat with `--write` and inspect the diff. This preserves the previous tag’s plugin hashes, adds its upgrade fixture and updates build markers, filenames and workflow triggers. The README and compatibility guide still point to the published version.
2. Run `node scripts/release.mjs check`, `node scripts/check.mjs` with the [DOM dependencies](#simulated-discord-calls), and `native\windows\package.cmd`. Follow the [Windows checklist](../native/TESTING.md). Record failures, skips and live tests separately.
3. Commit the candidate and push it to `feature/standalone-installers`. Verify the **Standalone installers** and **Client compatibility** runs are both successful **push** runs for that exact commit. Check the Windows startup and download jobs, both client baselines and current revisions, and TypeScript results. Review [Windows call simulator](#run-simulated-calls-on-github) separately for both clients. It does not supply a publication pin.
4. Download and extract `StreamWindows-Windows` from the Windows run. At the tested commit run `node scripts/release.mjs pin WINDOWS_RUN CLIENT_RUN EXE_PATH`. Supply the two numeric workflow run IDs and the path to the extracted EXE. Compare its SHA-256 with the download job summary. Repeat with `--write` to record the four pins and update the README links. Use the extracted EXE for this step. A local rebuild can differ.
5. Write `releases/vVERSION.md`. Update `docs/compatibility.md` with the source commit, run links, client revisions, results, untested scenarios and installer checksum. Commit only those two files, `README.md` and the four pins in `.github/workflows/release.yml` directly above the tested source. Run `node scripts/release.mjs check --final` **on the release commit**. Later documentation commits use the ordinary `check`.
6. When publishing, push that exact release commit to `main`. A change to the configured release notes triggers publication. Check the tag and latest stable release, download the public EXE and `SHA256SUMS.txt`, and compare both with the verified installer and its checksum. Keep published notes and tags intact. Update the active guides separately.
7. Follow the [plugin sync](https://github.com/FrostByte404/StreamWindows-Plugin/actions/workflows/sync.yml) to completion. Verify the [release mapping](https://github.com/FrostByte404/StreamWindows-Plugin/blob/main/.github/release.json). Its `commit` is the StreamWindows release commit and its `tree` is the source tag’s `streamWindows` directory. The companion commit has its own SHA. Compare the tagged plugin files at its root with [the manifest](../plugin-files.txt) at the source release tag. The companion README can change independently.

### Retry a plugin sync

The StreamWindows repository secret `STREAMWINDOWS_SYNC` supplies a fine-grained token restricted to StreamWindows-Plugin with **Actions → Read and write**. Only the dispatch step uses it. Never paste the value into a report, issue or chat.

If the version on `main` has its published tag, run **Publish StreamWindows** manually on `main` to request sync again. A manual run does not publish a release. If `main` is preparing an untagged version, run **Sync stable StreamWindows** on the companion repository’s `main` instead. Leave both optional inputs empty to use the latest stable release, or supply the matching source tag and commit together.

For a local retry, use a checkout of the stable source tag. Supply `STREAMWINDOWS_SYNC_TOKEN` through a secret manager and run `node scripts/release.mjs sync`. Check the companion workflow after the request. A successful dispatch only confirms that GitHub accepted it.

Without the secret, use the companion workflow directly or wait for the hourly fallback. GitHub may delay scheduled runs. If the schedule stops after inactivity, [check whether it needs re-enabling](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). The publisher rechecks the tested tree before pushing the files and tag together.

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
3. Quit Discord before rebuilding its connected checkout. Review the source and confirm the build. Setup reuses compatible Node.js and npm when available. Otherwise it verifies the downloaded Node.js 24.24.0 archive against a pinned SHA-256 digest. It uses the client’s pinned pnpm version. On an existing build, you can reuse dependencies or refresh them from the lockfile.
4. If Discord already uses this checkout, answer **N** at the final installer prompt and restart Discord completely. Otherwise, quit all Discord clients and answer **Y** to apply the build. The client installer chooses its target after it opens, so Setup checks all running channels before launching it. Only one setup can connect a build at a time. Use only one client modification per Discord installation.
5. Reopen Discord and enable **StreamWindows** on the client’s **Plugins** page. Keep the active checkout in place.

Use a separate checkout when testing. Existing checkouts retain other user plugins and their current upstream revision. For upgrades from older releases, see [backups and recovery](setup.md#update-repair-or-remove). With the exact current plugin installed and a verified v1.3.0 backup for the selected client, choose **R** to rebuild v1.3.0. Older versions and previews remain upgrade fixtures. Only a failed transaction may restore its original files regardless of version.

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
| [Test runner](../scripts/check.mjs) and [test fixtures](../tests) | Local checks, fictional Discord calls, Electron window tests and the hosted simulator |
| [Release tool](../scripts/release.mjs) and [workflows](../.github/workflows) | Version generation, CI checks, verified downloads, publication and plugin sync |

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

Both commands check the minified module graph for cycles and run 250 open and return rounds with garbage collection enabled. The full suite reads each historical fixture from Git using [release.json](../release.json). It checks upgrades and restores without switching branches or running old setup scripts. A shallow clone may lack the required commits. Use a full clone with tags for these checks.

### Choose a regression tier

On Windows, install PowerShell 7.2 or newer with `pwsh` on PATH for tiers 3 and 4. They also run `node --test tests/cleanup.test.mjs` separately from `--strict`. The cleanup tests create isolated Git repositories and use a historical plugin tree from the full Git history.

| Tier | Command | Coverage |
| --- | --- | --- |
| 1 · Development | `node scripts/check.mjs --quick` | Unit and component tests, static import checks, recent call regressions and the hosted contract. CSS or visual test edits require Chromium. Edits to the call matrix run the matrix. |
| 2 · Feature | `node scripts/check.mjs --feature` | All related call scenarios and integration tests. Plugin edits also run Chromium. |
| 3 · Windows | `node scripts/verify-windows.mjs` | Strict full suite, 250-cycle endurance test, client TypeScript checks, bundle checks and two visible Electron runs per client with independent profiles. |
| 4 · Local release check | `node scripts/verify-windows.mjs --qualify` | Tier 3 plus performance checks and a fresh installer. Runs the EXE alone in a temporary folder and compares SHA-256 with the packaged file. |

Tiers 1 and 2 compare the working tree with HEAD. Supply a base commit after the flag for a branch comparison. The plugin shares state across modules, so selection keeps the renderer group together. New, removed, untracked, shared, unknown or unchanged inputs use the full local suite with the browser. For a specific area, use `--call`, `--plugin`, `--appearance` or `--electron`. Run `node scripts/check.mjs --strict` on Windows to require DOM, Chromium and history without launching client simulations. Local checks with no flag allow optional dependencies to be absent.

For tiers 3 and 4 use a clean commit, complete Git history, [DOM and Chromium tools](#simulated-discord-calls), and [standalone Electron](#windows-electron-placement-check). Set `STREAMWINDOWS_VENCORD_ROOT` and `STREAMWINDOWS_EQUICORD_ROOT` to absolute paths of two freshly built, isolated checkouts containing this exact plugin. Never use the checkout connected to Discord. The runner reads the builds, opens temporary synthetic windows and verifies the revision and cleanup in each JSON report. Source and bundle markers alone cannot establish when a client was built. Always run the [release checklist](#prepare-a-windows-release) separately, including the pinned and latest client matrix, hosted desktop checks, artifact download and live checks.

The installer and migration workers read one batch of manifests and one batch of historical blobs. With enough CPUs they split the same file using complementary filters. Each test writes to its own checkout. Browser tests share Chromium processes by launch options, with a new context per page. The desktop styles each get a fresh copy of the compiled probe. Run tests that change global DOM state serially inside a worker.

For a standalone performance check, set `STREAMWINDOWS_DOM_ROOT` and `STREAMWINDOWS_TEST_ROOT` to the absolute DOM tools directory containing esbuild and run `node --expose-gc tests/performance.mjs`. Use the development build of React for profiling. The JSON in `dist/performance.json` separates simulated milliseconds from actual elapsed and CPU milliseconds. Compare the same Node version, host, client tools and workload. CI checks deterministic operation counts against the observed bounds for three repetitions. Timing and post-GC heap deltas include the fictional host. They are diagnostics, not Discord decoding or GPU measurements.

### Local maintenance

Keep generated packages and test output under `dist/`. The local `.100x/` area can also contain active worktrees, test environments and recovery data. Never delete either directory wholesale. Run these from the root of the checkout you intend to inspect using PowerShell 7.2 or newer on Windows.

```powershell
pwsh -NoProfile -File scripts/cleanup.ps1 -Scope Report
pwsh -NoProfile -File scripts/cleanup.ps1 -Scope Routine -DryRun
pwsh -NoProfile -File scripts/cleanup.ps1 -Scope Full -KeepDays 14 -DryRun
```

| Scope | Eligible outputs |
| --- | --- |
| Report | Logical sizes of checkout directories, including ignored files. Hard links count once per path. |
| Temp | Empty directories left by old installer smoke runs. |
| Browser | Expected images in design differences identical to tracked references. Actual and difference images stay. |
| Routine | Temp and Browser. Preview weekly or after a failed run. |
| Tests | Complete, unedited 17-file copies of the old v1.1.4 mutation fixture. Requires its Git tree. |
| Build | Duplicate source maps from parked, offline upgrade simulations with a matching retained retry copy. |
| Full | All four cleanup categories. Review monthly or before reclaiming space. |

Every cleanup defaults to preview and a 14-day retention period. Stop related builds, tests and applications first. Review the paths and logical byte count, then repeat the chosen command with `-Apply` in place of `-DryRun`. Windows command lines and file locks can indicate use, but cannot prove every program is idle. Close other shells working in those directories. The tool checks for active references and locks, rejects redirects, and leaves tracked files, ordinary untracked work, client backups, installers and dependency caches alone.

Each run saves a manifest with original paths and a compressed, verified copy of each distinct payload under `.100x/quarantine/<run-id>/` before moving any file. The quarantine occupies some of the space recovered. Keep it for recovery. On interruption check for a pending file there and retain it. Preview recovery with `pwsh -NoProfile -File scripts/cleanup.ps1 -Restore RUN_ID`, then append `-Apply` to restore missing entries. Recovery refuses to overwrite other content. There is no automatic purge.

For maintenance script changes run `node --test tests/cleanup.test.mjs` directly as well as the usual fast checks. These tests need full Git history.

### Run simulated calls on GitHub

1. Open [Windows call simulator](https://github.com/FrostByte404/StreamWindows/actions/workflows/simulator.yml). With [write access](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow), choose **Run workflow**, select the branch and start it. GitHub runs both jobs on hosted Windows desktops. Your computer can be offline.
2. Confirm the commit and open **simulate (Vencord)** and **simulate (Equicord)**. Each job tests a fresh build of that client’s current upstream `main`. Read the job summary and download the **simulator-Vencord** and **simulator-Equicord** artifacts. GitHub retains them for 14 days.
3. In each JSON report, match `pluginCommit` to the requested commit and `revision` to `upstream`. Check `status`, both entries under `runs` and `scratchCleanup`. A scratch cleanup warning means temporary files may remain. The plugin’s own shutdown and cleanup check is separate.

Pushes to `main` or `feature/standalone-installers` run the simulator when they change `streamWindows/**`, `tests/**`, `installer.mjs`, `plugin-files.txt` or its workflow file. The workflow has read-only repository access and runs independently of publication.

Each job verifies the renderer and desktop patcher. The simulation bundles that checkout’s plugin entry, native helper, IPC registration and preload bridge into a disposable Electron app. It supplies fictional Discord stores, events and media. It never signs in or loads a Discord profile. The page uses a local response, denies external requests and device access, and routes synthetic audio through offline meters.

Each client runs twice with fresh profiles. The [report checks](../tests/hosted/contract.mjs) require matching call counts and scenario lists, all four frame styles and complete desktop checks. The Electron scenario covers video rendering, snapping, manager priority, Tile, fullscreen and cleanup. It must detect an intentionally exposed seam, a covered manager and a missing share. An unreadable desktop fails the job.

The `controls` check sends synthetic pointer events from both bottom corners and checks Chromium hit targets on the share and camera. The `fresh-split` and `restore-split` checks return and reopen a pair with **Remember each call** off and on. Six seconds after each reopen, the Windows compositor must report two exact halves before any corrective Tile command. With Remember off, the automatic grid may choose rows on a narrow display.

The `card-reopen` check reuses the previous Chromium origin and native size. It opens each card separately twice with **Remember each call** off. The painted halves must stay in place without another Tile command.

The `layout-playback` check samples a changing color patch in the fictional main call and in each Chromium popout after Tile, Side by side and a split reopen. It also verifies that one share and two cameras cover the work area without overlap and all three keep moving. This catches a stalled test feed. Live Discord frame pacing, physical display output and network quality require separate checks.

Visible runs open the call and its popouts with background throttling on, as Discord does. They pass Discord’s Chromium switches and `disable-backgrounding-occluded-windows`, which both clients add by default. The simulator times every frame the popouts present while windows tile, return, reopen and cover the call. A gap above 300 ms fails, as does a popout that Chromium reports hidden while it is open. The error separates a frozen window from a blocked call page. The `freeze-control` check pauses one camera for 600 ms and requires the monitor to report that camera alone. Read the longest gap per stage under `stalls` in the JSON report.

The `reopen-each` check returns and reopens each of three tiled windows from its own card, in order with **Remember each call** off and in reverse with it on. Every other window must keep its painted edges and keep playing. The `camera-call` check ends the share and opens three cameras one at a time. It covers separate pins, Tile, a single reopen, and a camera that its owner switches off and on.

The `covered-pin` check covers one camera with another, then pins it. The camera must keep playing behind the other window and after it comes forward. This matches a client with **Disable Background Optimization** on. With that client setting off, Chromium can pause a fully covered popout, and its video can stay frozen after **Pin** until the window moves or gains focus. The simulator does not test that setting.

The Electron mix scenario starts three shares at 44%, 100% and 137%. It checks each level before Solo, during Solo and after **Restore mix**. The Electron camera check stops before the next move of the share. Run [the simulated calls](#simulated-discord-calls) to check that a detached camera stays put when the share moves again.

Treat this as source-level integration. The built client bundles are verified separately. Keep the [live checklist](../native/TESTING.md) for Discord API changes, actual subscriptions, codec and device behavior, physical drags and mixed-DPI displays.

To repeat the call on Windows, use a **separate client build** with the exact plugin files from your checkout and its dependencies installed. Set `STREAMWINDOWS_TEST_ROOT` to that client, `STREAMWINDOWS_DOM_ROOT` to the [test dependencies](#simulated-discord-calls) and `STREAMWINDOWS_ELECTRON` to the absolute path of Electron 44.13.2. Never use the checkout connected to Discord.

Run `node tests/hosted/run.mjs Vencord --existing` or substitute `Equicord`. The report under `dist/simulator/` says `hidden checks only`. Add `--desktop` after `--existing` to run the visible Windows checks twice on the local build. The temporary windows take focus and move between monitors. Run one client at a time. Using `--desktop` alone fetches and builds the latest client, as in GitHub Actions.

### Simulated Discord calls

From the repository root with Node.js 24, install the test tools once. Skip this step if you already have esbuild and the React DOM test dependencies.

```sh
npm install --prefix dist/dom-tools --ignore-scripts --no-save --package-lock=false esbuild@0.28.2 react@18.3.1 react-dom@18.3.1 jsdom@26.1.0
```

Run the call scenarios offline with no Discord installation, account, participants or capture devices.

```sh
node scripts/check.mjs --call
```

For manager changes, run the design checks on Windows with Playwright `1.65.1` and its Chromium build. Add `playwright@1.65.1` to the same npm install command. Install Chromium with `node dist/dom-tools/node_modules/playwright/cli.js install chromium`. To use a separate Playwright installation, set `STREAMWINDOWS_BROWSER_ROOT` to its project directory. The full local Windows suite includes these checks when Playwright is installed beside the DOM tools or the separate root is set.

```sh
node scripts/check.mjs --appearance
```

The browser mounts the React layout editor to exercise native scrolling, slot changes and cleanup. It clicks the center of each custom slot before and after changing the selection. It also renders snapshots from the simulated call and measures what fits in the manager and popouts. It checks keyboard controls, contrast and click targets on black and white video backgrounds. The call suite tests the React event handlers and changes to the model.

The [design references](../tests/design/) use the fictional call, Windows fonts and one image pixel per CSS pixel. The tests check the Studio and Cinema dimensions with the enlarged 16:9 layout previews and compare 21 complete manager views pixel for pixel. These include a saved split before a call, every Settings category, the empty map, one camera, three popouts, both layout editors, compact views and the light theme. The version label is fixed for the comparison. General also has a separate 730 × 380 reference from the original preview. It covers the title, navigation, rows and switches, omitting the live background and demo-only footer. Only that comparison allows a difference of up to five RGB levels per channel for edge smoothing.

Missing or changed references fail the test. Inspect the expected image, actual image and pink differences in `dist/design-diffs/`. A missing reference produces only an actual image. Check Windows fonts and Chromium versions before diagnosing a mismatch. Keep the original preview reference independent of the plugin. For an approved design change, review each changed view against the new design before replacing its corresponding PNG in `tests/design/`. Neither the check nor the guide screenshot command updates these files. Never use screenshots of a live call as test data.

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

To regenerate the guide screenshots, set `STREAMWINDOWS_SCREENSHOTS=1` for the appearance check. Review `streams.png`, `builtins.png`, `layouts.png` and `audio.png` in `docs/` before committing. The fixture uses invented names and never connects to Discord.

### Windows Electron placement check

For a hardware check, set `STREAMWINDOWS_ELECTRON` to the absolute path of a standalone Windows x64 Electron executable. Use Electron 44.13.2 to match the hosted simulator. Run `node scripts/check.mjs --electron` with the same esbuild setup as the call suite. The test compiles a small frame measurement tool with the Windows .NET Framework compiler.

The test uses a temporary host and two silent popouts. They are hidden by default. A local page supplies the Discord origin and blocks external requests. For each of four styles (framed, frameless, thin and transparent), the test moves the camera from each secondary display into the right half of the primary. It checks the primary again, even with one display. Compare placement results, Electron bounds and painted Windows edges. To reproduce the mixed-DPI setup, use a 100% primary and 175% and 200% secondaries.

The test compares the visible frame edges from Windows Desktop Window Manager with the requested slots. In the frameless case at 100% scaling, the border adds a pixel on the sides and bottom. A 1280 × 1392 slot takes a 1278 × 1391 client rectangle. Adjacent painted edges must meet at the same pixel.

Separate hidden Electron processes test framed and frameless splits at 100%, 125%, 150%, 175% and 200% without changing Windows display settings. They check for premature border resets and verify the accent written after a resize. Use the visible run for foreground order and painted seams.

In each run, the test reapplies the right slot and waits 2.3 seconds. It reduces the window’s width and height by 96 pixels without moving its top-left corner. The manager must withdraw success once and leave the new size alone.

To measure visible gaps, set `STREAMWINDOWS_ELECTRON_VISIBLE=1` for the same command. Silent test windows and a colored background briefly cover the desktop. The test checks that the tiled windows cover the sample strip and that the manager and camera appear above the correct windows. A hidden run cannot establish foreground order. Leave the variable unset to keep the tests hidden.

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
| `STREAMWINDOWS_RELEASE120` | `3a6c88a` | v1.2.0 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_RELEASE121` | `615732c` | v1.2.1 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_RELEASE122` | `2596aeb` | v1.2.2 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_RELEASE123` | `ef493a7` | v1.2.3 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_RELEASE124` | `cc42d74` | v1.2.4 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_RELEASE125` | `d676827` | v1.2.5 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_RELEASE126` | `d8c59a5` | v1.2.6 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_RELEASE127` | `28fbc10` | v1.2.7 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_RELEASE128` | `c1ef2c2` | v1.2.8 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_RELEASE129` | `c6ce425` | v1.2.9 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_RELEASE1210` | `222ed3e` | v1.2.10 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_RELEASE1211` | `f0a4763` | v1.2.11 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_RELEASE1212` | `fa61ba2` | v1.2.12 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_RELEASE130` | `bdb8766` | v1.3.0 Windows upgrade and restore |
| `STREAMWINDOWS_TEST131` | `8c904dc` | First v1.3.1 Windows candidate, before the Settings menu and camera edge fixes |
| `STREAMWINDOWS_TEST131B` | `dfa94bd` | Second v1.3.1 Windows candidate, before the idle monitor map and Settings panel |
| `STREAMWINDOWS_TEST131C` | `596ecc2` | Third v1.3.1 Windows candidate, before the Layouts header lock and saved previews |
| `STREAMWINDOWS_TEST131D` | `f36fc2e` | Fourth v1.3.1 Windows candidate, with saved previews in a separate Layouts panel |
| `STREAMWINDOWS_TEST131E` | `53f8648` | Fifth v1.3.1 Windows candidate, with the first inline Layouts tab |
| `STREAMWINDOWS_TEST131F` | `c3b96e3` | Sixth v1.3.1 Windows candidate, with animated main tabs and immediate manager dismissal |
| `STREAMWINDOWS_TEST131H` | `9ad27a9` | Eighth v1.3.1 Windows candidate, with refined call controls and Settings |
| `STREAMWINDOWS_TEST131I` | `e739f55` | Ninth v1.3.1 Windows candidate, with 30 FPS previews and edge hover |
| `STREAMWINDOWS_TEST131J` | `bc3ea20` | Tenth v1.3.1 Windows candidate, before the mixed-DPI split border fix |
| `STREAMWINDOWS_TEST131G` | `f41aa22` | Seventh v1.3.1 Windows candidate, with animated Settings and compact navigation |
| `STREAMWINDOWS_RELEASE131` | `9b73695` | v1.3.1 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_TEST132` | `e19d6e0` | First v1.3.2 Windows candidate (`1.3.2-rc1`), before support for boosted stream volumes |
| `STREAMWINDOWS_RELEASE132` | `03ae537` | v1.3.2 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_TEST133` | `329d168` | First v1.3.3 Windows candidate (`1.3.3-rc1`), before the Solo and popout reopening fixes |
| `STREAMWINDOWS_TEST133B` | `b4a6cb5` | Second v1.3.3 Windows candidate (`1.3.3-rc2`), before the fixes for repeated Solo volume changes and delayed popout rendering |
| `STREAMWINDOWS_TEST133C` | `d0c3bd0` | Third v1.3.3 Windows candidate (`1.3.3-rc3`), before the fix for restoring remembered splits |
| `STREAMWINDOWS_TEST133D` | `da8deba` | Fourth v1.3.3 Windows candidate (`1.3.3-rc4`), before the fix for drift on repeated split restores |
| `STREAMWINDOWS_TEST133E` | `4e193f2` | Fifth v1.3.3 Windows candidate (`1.3.3-rc5`), before the fixes for individual popout positions and scaled window borders |
| `STREAMWINDOWS_RELEASE133` | `e9b3af1` | v1.3.3 Windows upgrade and failed-update recovery |
| `STREAMWINDOWS_PREVIEW` | `eb6b2df` | Original v1.1.1 test build |

Tests simulate Discord stores, windows, React hooks, button presses and portals. They cannot verify compatibility with a live call.

### Live call checklist

Use the [Windows regression checklist](../native/TESTING.md#windows-and-equicord-regression-checks) for detailed steps. Have the tester join the call and start watching personally. Use silent test shares for mixer checks. Record the client revision, Windows version, display scaling, video counts and settings. Omit names, account identifiers, messages, private paths and call media.

- [ ] Join a call and verify there is no server-list icon. Watch two shares and check the button appears on each video. Open the manager from a popout, move one to another display, resize each edge, pin it and save a layout.
- [ ] Return both shares, apply the layout and check their positions. Test fullscreen and Escape, the taskbar and both drag handles. Check the controls with Discord minimized and with the server list hidden.
- [ ] Design a two-display layout. Swap streams, edit a custom slot, save and apply. Disconnect one screen and reconnect it at a different scale. Check the restored positions, then export and reimport the layout.
- [ ] Enable recovery, interrupt a stream and resume watching. Confirm that manually returning a stream keeps its popout closed.
- [ ] Try Focus mode, switch the main stream, then restore windows. Check a portrait screen and a second display.
- [ ] If isolated audio is available, change one slider, switch Solo, mute all and restore. Confirm voice chat is unaffected. Save a level and reconnect the stream. Check that manually muted streams stay silent.
- [ ] Sleep and wake the computer. Verify that a reconnecting share recovers in the original call and that disabling the plugin restores temporary levels.
- [ ] Disable the plugin while popouts are open. Confirm shortcuts, drag handles and floating controls disappear. Re-enable it and check that each control appears once. Leave the call and verify that the icon disappears.
