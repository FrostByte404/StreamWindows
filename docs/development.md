[← StreamWindows](../README.md) · [Installer troubleshooting](setup.md) · [Native packaging checks](../native/TESTING.md)

# Building from source

For a ready-to-open installer, use the [release downloads](../README.md#download). To work on the project, clone this repository or extract the entire source archive into a writable folder. Keep the folder structure and line endings intact. Installer version checks depend on file contents.

See [Client compatibility](compatibility.md) for the build matrix, baseline revisions and runtime checks.

## Build the graphical installer

| Platform | Open from the project root | Requirements |
| --- | --- | --- |
| macOS 12+ | **Build Mac Installer.command** | Apple Command Line Tools. The default build targets the local Mac processor, including Apple silicon under Rosetta. |
| Windows 10 or 11 | **Build Windows Installer.cmd** | .NET Framework 4.8 with the C# compiler. |

Each launcher builds and opens the installer. Find the packaged ZIP or EXE in `dist`. For Intel and Apple silicon distribution, build each architecture separately. See [native checks](../native/TESTING.md) for toolchain requirements, smoke tests and signing limitations.

## Command-line setup

Run these commands from the project root as your normal user. The command-line setup builds a client with StreamWindows directly. It can also prepare the tools separately.

| Task | macOS Terminal | Windows Command Prompt |
| --- | --- | --- |
| Check tools | `bash Setup.command --check` | `Setup.cmd --check` |
| Prepare tools only | `bash Setup.command --tools-only` | `Setup.cmd --tools-only` |
| Start setup | `bash Setup.command` | `Setup.cmd` |

1. Choose **1** for Vencord or **2** for Equicord. If Git is missing, complete the Apple Command Line Tools installation or install [Git for Windows](https://git-scm.com/install/windows). The Windows launcher can use winget.
2. Choose **N** for a separate build, a number to reuse a listed checkout, or **P** to paste the path to an existing source folder. Include spaces as written, without shell escapes. The folder should contain `package.json` and `src`.
3. Review the source and confirm the build. Setup reuses compatible Node.js and npm when available. Otherwise it verifies the downloaded Node.js 24.24.0 archive against a pinned SHA-256 digest. It uses the client’s pinned pnpm version. On an existing build, you can reuse dependencies or refresh them from the lockfile.
4. If Discord already uses this checkout, answer **N** at the final installer prompt and restart Discord completely. Otherwise, quit Discord and answer **Y** to apply the build. Use only one client modification per Discord installation.
5. Reopen Discord and enable **StreamWindows** on the client’s **Plugins** page. Keep the active checkout in place.

Use a separate checkout when testing. Existing checkouts retain other user plugins and their current upstream revision. For upgrades from older releases, see [backups and recovery](setup.md#update-repair-or-remove). If a verified 0.3.0 backup is available for the selected client and plugin 1.1.1 is installed, choose **R** when offered to rebuild the older plugin.

## Project map

| Path | Purpose |
| --- | --- |
| [streamWindows/index.ts](../streamWindows/index.ts) | Window actions, Discord integration and settings |
| [streamWindows/layout.ts](../streamWindows/layout.ts) | Placement and layout calculations |
| [streamWindows/ui.tsx](../streamWindows/ui.tsx) and [style.css](../streamWindows/style.css) | React manager, popout controls and styles |
| [installer.mjs](../installer.mjs) | Client selection, build tools, backups and plugin changes |
| [native](../native) | macOS and Windows interfaces, worker and packaging scripts |

Keep client checkouts, builds, logs, personal settings and release archives out of version control. See the [submission checklist](../SUBMISSION.md) for considerations before proposing upstream inclusion. StreamWindows is an independent user plugin outside the official client catalogs.

## Test the plugin

Run the offline suite from the project root with Node.js 24.

```sh
node --test test.mjs native/test.mjs
```

To check the v0.5.0 and v0.7.0 upgrades, set `STREAMWINDOWS_LEGACY` to the `streamWindows` folder from commit `2a10208`. Set `STREAMWINDOWS_PREVIOUS` to the corresponding folder from `ef936c1` for v0.8.0. Set `STREAMWINDOWS_RECENT` to the folder from `27d8d27` for v0.9.0. CI checks all three folders. To include the optional UI tests, set `STREAMWINDOWS_TEST_ROOT` to the absolute path of a client checkout with esbuild installed. Tests simulate Discord stores, windows, React hooks, button presses and portals. They cannot verify compatibility with a live call.

### Live call checklist

Test both clients on macOS and Windows. Record client versions and operating system details.

- [ ] Join a call and check that the server-list icon appears. Watch two shares, move one to another display, resize each edge, pin it and save a layout.
- [ ] Return both shares, apply the layout and check their positions. Test fullscreen and Escape, the taskbar or Dock, both drag handles, and macOS Spaces. Check the controls with Discord minimized and with the server list hidden.
- [ ] Design a two-display layout. Swap streams, edit a custom slot, save and apply. Disconnect one screen and reconnect it at a different scale. Check the restored positions, then export and reimport the layout.
- [ ] Enable recovery, interrupt a stream and resume watching. Confirm that manually returning a stream keeps its popout closed.
- [ ] Try Focus mode, switch the main stream, then restore windows. Check a portrait screen and a second display.
- [ ] If isolated audio is available, change one slider, switch Solo, mute all and restore. Confirm voice chat is unaffected. Save a level and reconnect the stream. Check that manually muted streams stay silent.
- [ ] Sleep and wake the computer. Verify that a reconnecting share recovers in the original call and that disabling the plugin restores temporary levels.
- [ ] Disable the plugin while popouts are open. Confirm shortcuts, drag handles and floating controls disappear. Re-enable it and check that each control appears once. Leave the call and verify that the icon disappears.
