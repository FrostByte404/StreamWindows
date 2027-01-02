[← StreamWindows](../README.md) · [Setup](setup.md) · [Manager guide](manager.md)

<a id="updates-and-recovery-in-v131"></a>

<a id="updates-and-recovery-in-v132"></a>

# Updates and recovery in v1.3.3

[Windows installer and checksum](https://github.com/FrostByte404/StreamWindows/releases/tag/v1.3.3) · [Build results](#what-the-checks-cover) · [Known limitations](#known-limitations)

## Choose the right action

| What changed | What to do |
| --- | --- |
| Discord updated and the client settings disappeared | Quit Discord completely. Open **Standard**, rescan, and use **Repair connection** if recommended. This reconnects the existing build. |
| You want a newer StreamWindows plugin | [Update the same way you installed it](setup.md#updating-streamwindows). Updating the plugin keeps an existing checkout’s client revision. |
| You want a newer Vencord or Equicord | Quit Discord. Choose **Advanced → Update client**, select the managed source and review the exact Git commits before confirming. |
| The new client broke a feature | Quit Discord. Choose **Advanced → Restore previous** with the same client and source. Reopen Discord. If the client settings are missing, rescan in Standard. |
| A notice says stream controls are paused | Open Stream Manager, wait for Discord to finish loading and choose **Check again**. If the warning persists, save the diagnostic report and check for a compatible release. |

**Update client** checks the official main branch and runs the selected project's build scripts. If the proposed commit differs from the installer baseline, the installer shows an unverified warning. Cancel to keep your current version. A build check cannot confirm that a particular Discord rollout works.

Setup builds a fresh copy alongside the current folder and copies other user plugins. Allow enough free space for both copies and dependencies. Any other local changes to the old checkout remain in its backup. Only managed folders are eligible. Update custom checkouts yourself. A failed build leaves the current folder active. A failed switch attempts to move the old folder back. If another program briefly holds a file open, setup retries the move for a few seconds first.

**Restore previous** checks the saved revision, StreamWindows source, generated files and user plugins. It selects the most recent eligible snapshot containing v1.3.0 or the exact current plugin, restores the complete client at the original path and keeps the replaced folder. It does not downgrade Discord, restore account settings or undo a separate client updater. This action requires a snapshot made by **Update client**. It cannot prove a saved build worked in a call. **Restore 1.3.0** rebuilds just the plugin from a verified same-client source backup. v1.3.0 can’t read settings saved in v1.3.3, so [export your layouts first](setup.md#before-you-restore-v130).

Each update uses a hidden `.sw-<client>-…` folder under the StreamWindows clients directory. Previous builds, replaced folders and incomplete staging files can consume space. The setup log records the location. Preserve it while you need recovery. If the computer loses power during the switch, check for a preserved `previous` or `retired` directory before creating another build. The `retired` folder preserves the original files for interrupted updates. **Restore previous** skips it.

## What the checks cover

The [client compatibility workflow](https://github.com/FrostByte404/StreamWindows/actions/workflows/compatibility.yml) builds each baseline and the current upstream main commit. It tests identical revisions once. It uses each project's pinned pnpm and a frozen lockfile, verifies the renderer and desktop patcher, runs plugin tests and records the revision in the job summary. Passing a run does not automatically change the installer baseline.

The workflow runs every Monday at 10:17 UTC, on pull requests targeting `main` and on pushes to `main`, `feature/standalone-installers` and `feature/v1.3.3`. For pull requests and pushes to `main`, changes limited to root Markdown files, `docs/` and issue forms can skip client builds. Metadata checks still run. Changes to `START-HERE.txt`, `native/TESTING.md` or release notes trigger both builds.

For Equicord builds using pnpm 12, setup verifies the exact pnpm version in `package.json` and manages that version itself. An older pnpm entry in `pnpm-lock.yaml` can stay in place. Dependency mismatches still stop the frozen install. The workflow checks that the build leaves the manifest, lockfile and workspace settings unchanged on both clients.

| Client | Baseline for new managed installs |
| --- | --- |
| Vencord | [a27255465f](https://github.com/Vendicated/Vencord/commit/a27255465f7c22389c6347a666dce4d70153e520) |
| Equicord | [3237f6c6ee](https://github.com/Equicord/Equicord/commit/3237f6c6ee13ee1bd836b38a003d9d58a26276f3) |

Starting with v1.2.4, the supported platform is Windows. The installer workflow checks the Windows EXE in isolation and verifies the downloaded file against the startup check’s SHA-256. Both client builds remain required.

### v1.3.3 results

The installer and client workflows tested [the same source commit](https://github.com/FrostByte404/StreamWindows/commit/24e22d461a01a771a18c9b86acb1fca7d04a1bd5). The release commit changes only the README, this guide, the release notes and the four publication pins.

The [client compatibility run](https://github.com/FrostByte404/StreamWindows/actions/runs/53329777089) built both revisions of each client on Ubuntu. All four builds passed, including TypeScript checks for the staged plugin and the plugin tests. The upstream column shows the revision at the time of testing.

| Client | Installer baseline | Upstream |
| --- | --- | --- |
| Vencord | [`a27255465f`](https://github.com/Vendicated/Vencord/commit/a27255465f7c22389c6347a666dce4d70153e520) | [`39263b01c7`](https://github.com/Vendicated/Vencord/commit/39263b01c71bc93d0c31dab5df4d28dfc99f29aa) |
| Equicord | [`3237f6c6ee`](https://github.com/Equicord/Equicord/commit/3237f6c6ee13ee1bd836b38a003d9d58a26276f3) | [`47f43a596c`](https://github.com/Equicord/Equicord/commit/47f43a596c07a44da8d99e457960f0e705c2e516) |

The [Windows installer run](https://github.com/FrostByte404/StreamWindows/actions/runs/53329777026) passed the installer, plugin and cleanup tests. The local Windows suite passed 1,438 tests without skips on the [last commit that changed code](https://github.com/FrostByte404/StreamWindows/commit/706719f0d857b3549f1ab179364e157805b50457). The two commits after it change only the guides. Installer tests covered in-place upgrades from v1.3.2 and the last v1.3.3 test build on both clients, recovery after failed updates and rejection of mismatched renderer and helper builds.

The [Windows call simulator](https://github.com/FrostByte404/StreamWindows/actions/runs/53328003339) tested the [commit just before the source commit](https://github.com/FrostByte404/StreamWindows/commit/b9eda97497d5ad22e4824ddc9091ed508821f76c). Only one sentence in the setup guide differs. Both upstream clients passed in fresh profiles. These tests exercise each client’s plugin bridge with fictional events, media and connections.

<a id="v132-results"></a>

[Results for v1.3.2](https://github.com/FrostByte404/StreamWindows/blob/v1.3.2/docs/compatibility.md#what-the-checks-cover)

<a id="v131-results"></a>

[Results for v1.3.1](https://github.com/FrostByte404/StreamWindows/blob/v1.3.1/docs/compatibility.md#what-the-checks-cover)

<a id="v130-results"></a>

[Results for v1.3.0](https://github.com/FrostByte404/StreamWindows/blob/v1.3.0/docs/compatibility.md#what-the-checks-cover)

### Published downloads and plugin files

The unsigned [Windows installer](https://github.com/FrostByte404/StreamWindows/releases/download/v1.3.3/StreamWindows-1.3.3-Windows.exe) is 744,960 bytes. It started in an empty folder on the Windows runner. A second job downloaded and checked the packaged EXE. All 21 embedded files in the downloaded installer matched the tested source.

To [verify your download](setup.md#verify-your-download), compare the SHA-256 of `StreamWindows-1.3.3-Windows.exe` with [SHA256SUMS.txt](https://github.com/FrostByte404/StreamWindows/releases/download/v1.3.3/SHA256SUMS.txt) and the value below.

```text
5dfdb80e98e914e26cf6e3e895878724cf247632396e675cd82de102d960751b
```

The [plugin sync workflow](https://github.com/FrostByte404/StreamWindows-Plugin/actions/workflows/sync.yml) checks the latest stable release after publication. Its [release mapping](https://github.com/FrostByte404/StreamWindows-Plugin/blob/main/.github/release.json) identifies the tag, source commit and plugin directory tree for the 17 files in the companion repository.

### Live results

We upgraded StreamWindows in place from the last v1.3.3 test build to the v1.3.3 plugin code on Windows 11 build 26300 with Equicord [`47f43a596c`](https://github.com/Equicord/Equicord/commit/47f43a596c07a44da8d99e457960f0e705c2e516). The test used two silent shares, three displays at 100% and no camera. Both shares stayed muted in Discord.

| Check | Observed result |
| --- | --- |
| **Solo** | Held through one volume change, three rapid changes and the same test on the other share. Opening and closing Discord’s volume menu, which ended Solo in v1.3.2, no longer did. Changing the soloed share’s volume in Discord ended Solo, as designed. |
| **Remember each call** off | After **Pop out all**, each share was returned and reopened twice. All four reopens opened 8 pixels to the left and settled on the exact half in under a second. |
| **Remember each call** on | With the pair swapped, four single reopens, then **Return all** and **Pop out all**, kept each share on its own half with the exact size. |
| Playback | Both tiled videos kept advancing during the test and the manager showed about 30 FPS. We didn’t measure brief stalls. |

### What still needs a live check

The silent, muted shares allowed us to compare control values only. Audible output, **Auto · Connection**, live Vencord use, cameras and three simultaneous videos still need a live check on this build. Scaled displays were checked with local test windows, not in this call. We also haven’t verified painted seams in Discord, a physical monitor disconnect, native dragging and resize settling, app switching or plugin shutdown during a call. See the [live checklist](../native/TESTING.md#windows-and-equicord-regression-checks).

The Windows installer keeps the main actions visible while you scroll through setup and history. At 1280 × 672 and 200% scaling, Advanced, Rescan and Open full log fit without horizontal scrolling. The tests also check that you can reach every action on narrower displays, including 1024 × 672 and 800 × 600.

## Known limitations

- **Tiled videos can freeze.** In a live call with an earlier v1.3.3 test build, all videos froze in **Side by side** and in a three-window grid, then recovered after leaving the layout. It didn’t happen in the two-share test above. The cause is unknown and the three-window test hasn’t been repeated. If it happens, choose **Return all**. Some choppiness also appeared with the plugin turned off.
- **Temporary mixes.** Changing a stream volume yourself, in StreamWindows or in Discord, ends **Solo** by design. Check the levels and select **Solo** again if needed.
- **Opening.** If Discord closes a popout between window checks, its card can show **Opening** for up to five seconds. To retry sooner, choose **Cancel**, wait for **In call** and select **Pop out**.
- **Webcam pins.** Simulated calls checked that a snapped webcam keeps its own pin when you minimize the share or detach the camera. Confirm changes from Discord’s pin control in a live call. If the camera falls behind, set its pin from the [camera card in Stream Manager](manager.md#snap-a-webcam-to-a-share).
- **Taskbar.** Pinned videos and a temporarily raised manager can cover the Windows taskbar. Move or unpin the video, or close the manager.
- **App switching.** The manager released temporary priority in tests. If Discord still covers another app, report whether you switched by clicking or using Alt+Tab and which videos were pinned.

The v1.3.3 installer checks that the desktop build includes both Stream Manager and its matching Electron helper. Fully quit and reopen Discord after upgrading so it loads both parts. The helper lists displays and handles movement, webcam snapping, pinning and fullscreen for call popouts.

The plugin checks for required stream, account and window functions at startup and pauses stream actions when it detects an incompatibility. Diagnostics list affected functions without raw Discord errors. Independent audio still depends on Discord exposing a usable connection for a stream. Test a real voice call after updating, including opening and returning a stream, moving windows, and changing stream volume.

## Discord Phoenix

The Windows installer targets Electron Discord. Phoenix needs separate support from the client projects and a compatible plugin API. See [Vencord's support discussion](https://github.com/Vendicated/Vencord/issues/4890) and [Equicord's Phoenix update](https://equicord.org/news/phoenix-status-update). If setup cannot find the expected Discord resources, do not force a repair.
