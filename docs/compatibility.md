[← StreamWindows](../README.md) · [Setup](setup.md) · [Manager guide](manager.md)

# Updates and recovery in v1.2.10

[Windows installer and checksum](https://github.com/FrostByte404/StreamWindows/releases/tag/v1.2.10) · [Build results](#what-the-checks-cover) · [Known limitations](#known-limitations)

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

**Restore previous** checks the saved revision, StreamWindows source, generated files and user plugins. It restores the complete prior client at the original path and keeps the replaced folder. It does not downgrade Discord, restore account settings or undo a separate client updater. This action requires a snapshot made by **Update client**. It cannot prove a saved build worked in a call. **Restore 0.3.0** is a separate legacy plugin action.

Each update uses a hidden `.sw-<client>-…` folder under the StreamWindows clients directory. Previous builds, replaced folders and incomplete staging files can consume space. The setup log records the location. Preserve it while you need recovery. If the computer loses power during the switch, check for a preserved `previous` directory before creating another build.

## What the checks cover

The [client compatibility workflow](https://github.com/FrostByte404/StreamWindows/actions/workflows/compatibility.yml) builds each baseline and the current upstream main commit. It tests identical revisions once. It uses each project's pinned pnpm and a frozen lockfile, verifies the renderer and desktop patcher, runs plugin tests and records the revision in the job summary. Passing a run does not automatically change the installer baseline.

The workflow runs every Monday at 10:17 UTC, on pull requests targeting `main` and on pushes to `main`, `feature/standalone-installers` and `feature/v1.2.10`. For pull requests and pushes to `main`, changes limited to root Markdown files, `docs/` and issue forms can skip client builds. Metadata checks still run. Changes to `START-HERE.txt`, `native/TESTING.md` or release notes trigger both builds.

For Equicord builds using pnpm 12, setup verifies the exact pnpm version in `package.json` and manages that version itself. An older pnpm entry in `pnpm-lock.yaml` can stay in place. Dependency mismatches still stop the frozen install. The workflow checks that the build leaves the manifest, lockfile and workspace settings unchanged on both clients.

| Client | Baseline for new managed installs |
| --- | --- |
| Vencord | [a27255465f](https://github.com/Vendicated/Vencord/commit/a27255465f7c22389c6347a666dce4d70153e520) |
| Equicord | [3237f6c6ee](https://github.com/Equicord/Equicord/commit/3237f6c6ee13ee1bd836b38a003d9d58a26276f3) |

Starting with v1.2.4, the supported platform is Windows. The installer workflow checks the Windows EXE in isolation and verifies the downloaded file against the startup check’s SHA-256. Both client builds remain required.

### v1.2.10 results

The three candidate workflows tested [the same source commit](https://github.com/FrostByte404/StreamWindows/commit/01e369637f2f73c05b8de8f2585bbdee6d6e92e0). The [release commit](https://github.com/FrostByte404/StreamWindows/commit/222ed3e7e7a5f4494cddf9effa4fcf4929a38653) added the publication details and documentation. The plugin and installer sources are identical.

The [client compatibility run](https://github.com/FrostByte404/StreamWindows/actions/runs/52544247688) built both clients at the baselines above and at the upstream revisions of [Vencord](https://github.com/Vendicated/Vencord/commit/39263b01c71bc93d0c31dab5df4d28dfc99f29aa) and [Equicord](https://github.com/Equicord/Equicord/commit/3da8577e4f10acaf1a170c0e4b2bcac9771b7f47). Each revision passed 443 tests, including TypeScript, with no skips.

The [Windows installer run](https://github.com/FrostByte404/StreamWindows/actions/runs/52544247740) and the local Windows run each passed all 622 tests with no skips. They included 280 simulated call tests and checked upgrades and restores from v1.2.9 for both clients.

The EXE started without companion files. A second job downloaded the package and verified the extracted installer against the startup checksum. To [verify your download](setup.md#verify-your-download), compare the SHA-256 of `StreamWindows-1.2.10-Windows.exe` with this value.

```text
c5c96967f13006a005d7ce2b870681bcd11984f231a95fb0375171a1d9a47f0c
```

The [Windows call simulator](https://github.com/FrostByte404/StreamWindows/actions/runs/52544247580) ran twice per upstream client. Each pass ran 280 simulated call tests and checked four Electron window styles at 1024 × 720 and 100% scaling with Electron 44.13.2. All four passes verified video rendering, webcam snapping, window priority, tiling, fullscreen and cleanup.

### Published downloads and plugin files

| Verification | Result |
| --- | --- |
| [Publish v1.2.10](https://github.com/FrostByte404/StreamWindows/actions/runs/52548886614) | The public EXE matched the 665,600-byte tested installer and the published checksum. It started on its own and all 21 embedded files matched the source. |
| [Compatibility](https://github.com/FrostByte404/StreamWindows/actions/runs/52548886207) and [simulator](https://github.com/FrostByte404/StreamWindows/actions/runs/52548886423) on the release commit | Both clients passed again at the revisions above. The simulator completed two runs per client with fresh profiles. |
| [Plugin repository sync](https://github.com/FrostByte404/StreamWindows-Plugin/actions/runs/52548992620) | Six sync tests and all three installation paths passed. All 17 files in the [tagged plugin](https://github.com/FrostByte404/StreamWindows-Plugin/tree/v1.2.10) matched the [recorded source](https://github.com/FrostByte404/StreamWindows-Plugin/blob/v1.2.10/.github/release.json). |

### What still needs a live check

The [simulator](development.md#run-simulated-calls-on-github) uses each client’s plugin bridge with simulated Discord events, media and connections. Desktop bundles are built and verified separately. Real playback during a missing participant update, app switching and dragging between monitors at different scales still need [manual testing](../native/TESTING.md#windows-and-equicord-regression-checks).

In the published v1.2.10 run, the hosted Electron scenario started all shares at the same volume and checked a detached camera before moving the share again. Separate simulated call tests checked restoring different levels and moving the share after detachment.

The Windows installer keeps the main actions visible while you scroll through setup and history. At 1280 × 672 and 200% scaling, Advanced, Rescan and Open full log fit without horizontal scrolling. The tests also check that you can reach every action on narrower displays, including 1024 × 672 and 800 × 600.

## Known limitations

- **Webcam pins.** In a simulated call, changing a snapped camera’s pin outside StreamWindows could leave it behind a pinned share or lose the change on detach. Use the [camera card in Stream Manager](manager.md#snap-a-webcam-to-a-share) to pin or unpin it. This has not been confirmed in a live call.
- **App switching.** The manager released temporary priority in tests. If Discord still covers another app, report whether you switched by clicking or using Alt+Tab and which videos were pinned.

The v1.2.10 installer checks that the desktop build includes both Stream Manager and its matching Electron helper. Fully quit and reopen Discord after upgrading so it loads both parts. The helper lists displays and handles movement, webcam snapping, pinning and fullscreen for call popouts.

The plugin checks for required stream, account and window functions at startup and pauses stream actions when it detects an incompatibility. Diagnostics list affected functions without raw Discord errors. Independent audio still depends on Discord exposing a usable connection for a stream. Test a real voice call after updating, including opening and returning a stream, moving windows, and changing stream volume.

## Discord Phoenix

The Windows installer targets Electron Discord. Phoenix needs separate support from the client projects and a compatible plugin API. See [Vencord's support discussion](https://github.com/Vendicated/Vencord/issues/4890) and [Equicord's Phoenix update](https://equicord.org/news/phoenix-status-update). If setup cannot find the expected Discord resources, do not force a repair.
