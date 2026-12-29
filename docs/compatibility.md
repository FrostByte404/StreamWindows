# Updates and recovery in v1.2.8

## Choose the right action

| What changed | What to do |
| --- | --- |
| Discord updated and the client settings disappeared | Quit Discord completely. Open **Standard**, rescan, and use **Repair connection** if recommended. This reconnects the existing build. |
| You want a newer StreamWindows plugin | Use the newer installer. **Install or update** keeps the revision of an existing client checkout. |
| You want a newer Vencord or Equicord | Quit Discord. Choose **Advanced → Update client**, select the managed source and review the exact Git commits before confirming. |
| The new client broke a feature | Quit Discord. Choose **Advanced → Restore previous** with the same client and source. Reopen Discord. If the client settings are missing, rescan in Standard. |
| Stream controls are paused | Open StreamWindows, wait for Discord to finish loading and choose **Check again**. If the warning persists, save the diagnostic report and check for a compatible release. |

**Update client** checks the official main branch and runs the selected project's build scripts. If the proposed commit differs from the installer baseline, the installer shows an unverified warning. Cancel to keep your current version. A build check cannot confirm that a particular Discord rollout works.

Setup builds a fresh copy alongside the current folder and copies other user plugins. Allow enough free space for both copies and dependencies. Any other local changes to the old checkout remain in its backup. Only managed folders are eligible. Update custom checkouts yourself. A failed build leaves the current folder active. A failed switch attempts to move the old folder back.

**Restore previous** checks the saved revision, StreamWindows source, generated files and user plugins. It restores the complete prior client at the original path and keeps the replaced folder. It does not downgrade Discord, restore account settings or undo a separate client updater. This action requires a snapshot made by **Update client**. It cannot prove a saved build worked in a call. **Restore 0.3.0** is a separate legacy plugin action.

Each update uses a hidden `.sw-<client>-…` folder under the StreamWindows clients directory. Previous builds, replaced folders and incomplete staging files can consume space. The setup log records the location. Preserve it while you need recovery. If the computer loses power during the switch, check for a preserved `previous` directory before creating another build.

## What the checks cover

The [client compatibility workflow](https://github.com/FrostByte404/StreamWindows/actions/workflows/compatibility.yml) builds against each baseline and the current upstream main commit, deduplicating identical commits. It uses each project's pinned pnpm, a frozen lockfile, the desktop build and plugin tests. It verifies the renderer and patcher and records the revision in the job summary. It runs every Monday at 10:17 UTC, on pull requests targeting `main` and on pushes to `main`, `feature/standalone-installers` and `feature/v1.2.8`. Documentation-only updates can skip the build. The release notes still trigger the main build. Passing a run does not automatically change the installer baseline.

For Equicord builds using pnpm 12, setup verifies the exact pnpm version in `package.json` and manages that version itself. An older pnpm entry in `pnpm-lock.yaml` can stay in place. Dependency mismatches still stop the frozen install. The workflow checks that the build leaves the manifest, lockfile and workspace settings unchanged on both clients.

| Client | Baseline for new managed installs |
| --- | --- |
| Vencord | [a27255465f](https://github.com/Vendicated/Vencord/commit/a27255465f7c22389c6347a666dce4d70153e520) |
| Equicord | [3237f6c6ee](https://github.com/Equicord/Equicord/commit/3237f6c6ee13ee1bd836b38a003d9d58a26276f3) |

Starting with v1.2.4, the supported platform is Windows. The installer workflow checks the Windows EXE in isolation and verifies the downloaded file against the startup check’s SHA-256. Both client builds remain required.

### v1.2.8 results

The [client compatibility run](https://github.com/FrostByte404/StreamWindows/actions/runs/52424079970) built both clients at the baselines above and at the upstream revisions of [Vencord](https://github.com/Vendicated/Vencord/commit/39263b01c71bc93d0c31dab5df4d28dfc99f29aa) and [Equicord](https://github.com/Equicord/Equicord/commit/3da8577e4f10acaf1a170c0e4b2bcac9771b7f47). Each revision passed 318 tests, including TypeScript, with no skips.

The [Windows installer run](https://github.com/FrostByte404/StreamWindows/actions/runs/52424080085) passed all 448 tests, including 166 simulated call tests and upgrades and restores from v1.2.7. The local Windows run added a TypeScript check against the staged client. All 449 tests passed. Neither run skipped a test. Both GitHub workflows tested [the same source commit](https://github.com/FrostByte404/StreamWindows/commit/c6e88e98ded816f48e82cef7372ff12ee6fb28cc).

The EXE started without companion files. A second job downloaded the package and verified the extracted installer against the startup checksum. To [verify your download](setup.md#verify-your-download), compare the SHA-256 of `StreamWindows-1.2.8-Windows.exe` with this value.

```text
84cf97cffaeaf48df72a4d6f3b64a86250ad506881db7a381a45a7832d268f5e
```

On Windows, isolated Electron 44.13.2 tests checked 40 window positions across 15 arrangements at 100% scaling. On a 2560 × 1392 work area, the four windows met at x = 1280 and y = 696. In three trials, applying a saved layout while two popouts were loading produced equal halves. Reapplying it kept the same edges. Simulated calls covered a third popout arriving 4.45 seconds late, a camera opening after a share and a grid saved at 175% scaling and applied at 100%. Live calls and Discord’s minimum popout sizes still need testing.

The Windows installer keeps the main actions visible while you scroll through setup and history. At 1280 × 672 and 200% scaling, Advanced, Rescan and Open full log fit without horizontal scrolling. The tests also check that you can reach every action on narrower displays, including 1024 × 672 and 800 × 600.

The v1.2.8 installer checks that the desktop build includes both the Stream Manager and its matching Electron helper. Fully quit and reopen Discord after upgrading so it loads both parts. The helper lists connected displays and moves, pins and toggles fullscreen for call popouts.

The plugin checks for required stream, account and window functions at startup and pauses stream actions when it detects an incompatibility. Diagnostics list affected functions without raw Discord errors. Independent audio still depends on Discord exposing a usable connection for a stream. Test a real voice call after updating, including opening and returning a stream, moving windows, and changing stream volume.

## Discord Phoenix

The Windows installer targets Electron Discord. Phoenix needs separate support from the client projects and a compatible plugin API. See [Vencord's support discussion](https://github.com/Vendicated/Vencord/issues/4890) and [Equicord's Phoenix update](https://equicord.org/news/phoenix-status-update). If setup cannot find the expected Discord resources, do not force a repair.
