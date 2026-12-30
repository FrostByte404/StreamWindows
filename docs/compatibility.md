[← StreamWindows](../README.md) · [Setup](setup.md) · [Manager guide](manager.md)

# Updates and recovery in v1.3.0

[Windows installer and checksum](https://github.com/FrostByte404/StreamWindows/releases/tag/v1.3.0) · [Build results](#what-the-checks-cover) · [Known limitations](#known-limitations)

## Choose the right action

| What changed | What to do |
| --- | --- |
| Discord updated and the client settings disappeared | Quit Discord completely. Open **Standard**, rescan, and use **Repair connection** if recommended. This reconnects the existing build. |
| You want a newer StreamWindows plugin | [Update the same way you installed it](setup.md#updating-streamwindows). **Install or update** keeps an existing checkout’s client revision. |
| You want a newer Vencord or Equicord | Quit Discord. Choose **Advanced → Update client**, select the managed source and review the exact Git commits before confirming. |
| The new client broke a feature | Quit Discord. Choose **Advanced → Restore previous** with the same client and source. Reopen Discord. If the client settings are missing, rescan in Standard. |
| Stream controls are paused | Open StreamWindows, wait for Discord to finish loading and choose **Check again**. If the warning persists, save the diagnostic report and check for a compatible release. |

**Update client** checks the official main branch and runs the selected project's build scripts. If the proposed commit differs from the installer baseline, the installer shows an unverified warning. Cancel to keep your current version. A build check cannot confirm that a particular Discord rollout works.

Setup builds a fresh copy alongside the current folder and copies other user plugins. Allow enough free space for both copies and dependencies. Any other local changes to the old checkout remain in its backup. Only managed folders are eligible. Update custom checkouts yourself. A failed build leaves the current folder active. A failed switch attempts to move the old folder back.

**Restore previous** checks the saved revision, StreamWindows source, generated files and user plugins. It selects the most recent eligible snapshot containing v1.3.0 or the exact current plugin, restores the complete client at the original path and keeps the replaced folder. It does not downgrade Discord, restore account settings or undo a separate client updater. This action requires a snapshot made by **Update client**. It cannot prove a saved build worked in a call. **Restore 1.3.0** rebuilds just the plugin from a verified same-client source backup.

Each update uses a hidden `.sw-<client>-…` folder under the StreamWindows clients directory. Previous builds, replaced folders and incomplete staging files can consume space. The setup log records the location. Preserve it while you need recovery. If the computer loses power during the switch, check for a preserved `previous` or `retired` directory before creating another build. The `retired` folder preserves the original files for interrupted updates. **Restore previous** skips it.

## What the checks cover

The [client compatibility workflow](https://github.com/FrostByte404/StreamWindows/actions/workflows/compatibility.yml) builds each baseline and the current upstream main commit. It tests identical revisions once. It uses each project's pinned pnpm and a frozen lockfile, verifies the renderer and desktop patcher, runs plugin tests and records the revision in the job summary. Passing a run does not automatically change the installer baseline.

The workflow runs every Monday at 10:17 UTC, on pull requests targeting `main` and on pushes to `main`, `feature/standalone-installers` and `feature/v1.3.0`. For pull requests and pushes to `main`, changes limited to root Markdown files, `docs/` and issue forms can skip client builds. Metadata checks still run. Changes to `START-HERE.txt`, `native/TESTING.md` or release notes trigger both builds.

For Equicord builds using pnpm 12, setup verifies the exact pnpm version in `package.json` and manages that version itself. An older pnpm entry in `pnpm-lock.yaml` can stay in place. Dependency mismatches still stop the frozen install. The workflow checks that the build leaves the manifest, lockfile and workspace settings unchanged on both clients.

| Client | Baseline for new managed installs |
| --- | --- |
| Vencord | [a27255465f](https://github.com/Vendicated/Vencord/commit/a27255465f7c22389c6347a666dce4d70153e520) |
| Equicord | [3237f6c6ee](https://github.com/Equicord/Equicord/commit/3237f6c6ee13ee1bd836b38a003d9d58a26276f3) |

Starting with v1.2.4, the supported platform is Windows. The installer workflow checks the Windows EXE in isolation and verifies the downloaded file against the startup check’s SHA-256. Both client builds remain required.

### v1.3.0 results

All three workflows ran on [the same candidate](https://github.com/FrostByte404/StreamWindows/commit/c8cdd71045c4b0920bca1a9da382395373084a9c). The release commit changes only the download links, notes, verification details and publication workflow.

The [client compatibility run](https://github.com/FrostByte404/StreamWindows/actions/runs/52666117322) built both revisions of each client on Ubuntu. All four builds passed TypeScript checks for the staged plugin, with no skipped tests. The upstream column shows the revision at the time of testing.

| Client | Installer baseline | Upstream | Tests per revision |
| --- | --- | --- | --- |
| Vencord | [`a27255465f`](https://github.com/Vendicated/Vencord/commit/a27255465f7c22389c6347a666dce4d70153e520) | [`39263b01c7`](https://github.com/Vendicated/Vencord/commit/39263b01c71bc93d0c31dab5df4d28dfc99f29aa) | 835 passed |
| Equicord | [`3237f6c6ee`](https://github.com/Equicord/Equicord/commit/3237f6c6ee13ee1bd836b38a003d9d58a26276f3) | [`3da8577e4f`](https://github.com/Equicord/Equicord/commit/3da8577e4f10acaf1a170c0e4b2bcac9771b7f47) | 835 passed |

The [Windows installer run](https://github.com/FrostByte404/StreamWindows/actions/runs/52666117476) and local Windows suite each passed 1,025 tests without skips, including 666 simulated call tests. Both clients passed the upgrade and restore tests from v1.2.12.

The [Windows call simulator](https://github.com/FrostByte404/StreamWindows/actions/runs/52666117362) ran twice per upstream client with fresh profiles. All four runs passed 666 call tests, seven desktop stages and four window styles on Electron 44.13.2. The hosted Windows desktop used a 1024 × 720 work area at 100% scaling. The checks covered synthetic video, snapping, window priority, tiling, fullscreen and cleanup. The local browser tests also checked the new controls and layout editor.

[Results for v1.2.12](https://github.com/FrostByte404/StreamWindows/blob/v1.2.12/docs/compatibility.md#what-the-checks-cover)

### Published downloads and plugin files

The unsigned [Windows installer](https://github.com/FrostByte404/StreamWindows/releases/download/v1.3.0/StreamWindows-1.3.0-Windows.exe) is 586,240 bytes. It started in an empty folder. A second job downloaded and checked the packaged EXE. The downloaded copy passed the same startup check locally, and all 21 embedded files matched the tested source.

To [verify your download](setup.md#verify-your-download), compare the SHA-256 of `StreamWindows-1.3.0-Windows.exe` with [SHA256SUMS.txt](https://github.com/FrostByte404/StreamWindows/releases/download/v1.3.0/SHA256SUMS.txt) and the value below.

```text
02b05cba416b0475646b8ee3e0366caab7bd48e205f23914a9a3bef943ced3ec
```

The [plugin sync workflow](https://github.com/FrostByte404/StreamWindows-Plugin/actions/workflows/sync.yml) checks the latest stable release after publication. Its [release mapping](https://github.com/FrostByte404/StreamWindows-Plugin/blob/main/.github/release.json) identifies the tag, source commit and plugin directory tree for the 17 files in the companion repository.

### What still needs a live check

The [simulator](development.md#run-simulated-calls-on-github) uses each client’s plugin bridge with simulated Discord events, media and connections. Desktop bundles are built and verified separately. The release checks used simulated calls. Check the monitor map, playback readings, audio sliders, app switching and a manual cross-display drag during [live testing](../native/TESTING.md#windows-and-equicord-regression-checks).

Simulated calls checked a single **Move to…** request in both directions between 100% scaling and either 175% or 200%. Verify a single physical drag separately on displays with different scaling. Check that the share keeps its size when it fits and the webcam follows to the same corner.

The Windows installer keeps the main actions visible while you scroll through setup and history. At 1280 × 672 and 200% scaling, Advanced, Rescan and Open full log fit without horizontal scrolling. The tests also check that you can reach every action on narrower displays, including 1024 × 672 and 800 × 600.

## Known limitations

- **Opening.** If Discord closes a popout between window checks, its card can show **Opening** for up to five seconds. To retry sooner, choose **Cancel**, wait for **In call** and select **Pop out**.
- **Webcam pins.** Simulated calls checked that a snapped webcam keeps its own pin when you minimize the share or detach the camera. Confirm changes from Discord’s pin control in a live call. If the camera falls behind, set its pin from the [camera card in Stream Manager](manager.md#snap-a-webcam-to-a-share).
- **Taskbar.** Pinned videos and a temporarily raised manager can cover the Windows taskbar. Move or unpin the video, or close the manager.
- **App switching.** The manager released temporary priority in tests. If Discord still covers another app, report whether you switched by clicking or using Alt+Tab and which videos were pinned.

The v1.3.0 installer checks that the desktop build includes both Stream Manager and its matching Electron helper. Fully quit and reopen Discord after upgrading so it loads both parts. The helper lists displays and handles movement, webcam snapping, pinning and fullscreen for call popouts.

The plugin checks for required stream, account and window functions at startup and pauses stream actions when it detects an incompatibility. Diagnostics list affected functions without raw Discord errors. Independent audio still depends on Discord exposing a usable connection for a stream. Test a real voice call after updating, including opening and returning a stream, moving windows, and changing stream volume.

## Discord Phoenix

The Windows installer targets Electron Discord. Phoenix needs separate support from the client projects and a compatible plugin API. See [Vencord's support discussion](https://github.com/Vendicated/Vencord/issues/4890) and [Equicord's Phoenix update](https://equicord.org/news/phoenix-status-update). If setup cannot find the expected Discord resources, do not force a repair.
