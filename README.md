# StreamWindows

**0.5.0 React preview · Windows and macOS desktop · Vencord and Equicord**

Pop out individual Discord screen shares and arrange them across displays. One plugin includes the Stream Manager, named layouts, per-streamer defaults, shortcuts, floating controls and optional window recovery. Each platform has a launcher for the same source-build installer. This is an independent user plugin. It has not been accepted into either client's official catalog.

## Graphical installer preview 0.6.2

For a packaged build, open the Windows EXE or extract the Mac ZIP and open StreamWindows Installer.app. Choose arm64 for Apple Silicon or x86_64 for Intel. Each installer includes the plugin and support files. Git and internet access are needed to build the selected client.

To build from source, start with [START-HERE.txt](START-HERE.txt). Extract the entire package and open **Build Mac Installer.command** or **Build Windows Installer.cmd**. Each launcher compiles and opens a native graphical installer on that computer. The source kit includes the existing command-line setup as a fallback. The GUI uses the same version of the plugin as the 0.5.0 release.

| Action | What changes |
| --- | --- |
| Install or update | Builds the selected client and verifies the active Discord loader. Skips applying it again if the paths match. |
| Repair connection | Verifies an existing build and reconnects it if needed, without rebuilding. |
| Build only | Rebuilds in the selected source folder. Discord’s own files stay unchanged. A connected build will pick up changes when restarted. |
| Remove plugin | Removes recognized StreamWindows files from the selected build and rebuilds. Leaves Vencord or Equicord in place. |
| Restore 0.3.0 | Restores the known 0.3.0 plugin from a matching client backup and rebuilds. |

Use a separate trusted checkout for isolation. The installer verifies the Git remote and expected project structure, but cannot determine whether every local build script is trustworthy. Setup runs those scripts with your user permissions. Existing plugin and dist backups are stored in the StreamWindows backups folder. Logs are in the adjacent logs folder. Review logs for personal paths before sharing.

If a client application update breaks the connection, rescan for the current Discord app, quit Discord and use **Repair connection**. If another client mod is detected, remove it using its own installer first. Loader verification checks which source Discord references. It does not verify live Discord behavior.

See [native test and packaging notes](native/TESTING.md) for the platform build steps and outstanding checks.

## What changed in 0.5.0

Open the manager from the split-window icon in the left server list while connected to a call. The keyboard shortcut, watched-stream menu and plugin settings still work. Restart Discord fully after enabling the plugin if prompted to load ServerListAPI.

React renders the manager as a Discord modal. Portals display floating controls and an optional drag handle in each existing stream window. Discord continues playing the original stream. The plugin still needs to locate the popout, measure the video and title bar, and use input and fullscreen APIs. Discord changes to those elements could affect sizing and dragging.

Keep the complete extracted folder together. This preview uses four source files. To try it separately from your working build, use a separate source checkout. If you use the existing checkout, the installer backs up its previous source and build when available. The automatic downgrade option only targets 0.3.0.

## Command-line fallback on macOS

The Mac preview targets Apple Silicon and 64-bit Intel. It has been tested with simulations only. Keep your known working build until you have tried it in a live call.

1. Extract the ZIP into a local folder. Open Terminal, type `cd ` with a trailing space, drag the extracted folder into Terminal and press Return.
2. Run `bash Setup.command`. Choose **1** for Vencord or **2** for Equicord. Run the launcher as your usual user. To inspect tools first, use `bash Setup.command --check`.
3. If Git is missing, setup offers to launch Apple's Command Line Tools installer. Finish the Apple installer and run setup again. Compatible Node.js and npm are reused. Otherwise, setup downloads the matching [Node.js 24.24.0 archive](https://nodejs.org/en/blog/release/v24.24.0) and verifies it against the pinned SHA-256 checksum before extraction. The installer uses the project's pinned pnpm version.
4. Choose **N** for a fresh build or select a listed source checkout. With **P**, paste a plain folder path including spaces, without shell escapes. Setup uses `~/Library/Application Support/StreamWindows` for managed clients, tools and backups.
5. Confirm the build. For an installation already using this checkout, skip applying again, quit Discord with **Command+Q** and reopen it. Otherwise quit Discord with **Command+Q**, remove any different active mod first, then answer **Y** to run the selected project's installer. You can answer **N** to build without applying.
6. Open Discord, enable StreamWindows on the mod's Plugins page and press **Control+Command+M** outside chat. The right-click menu and plugin settings also open the manager.

Use **Control+Command** with **P**, **G**, **H** or **R** for pop out, tile, bring here or return. With Borderless enabled, use **Control+Command+Return** inside a popout, double-click its video, or press Escape to exit video fullscreen. The plugin leaves macOS traffic-light controls alone. For tiling, exit native fullscreen and use windows on the same Space. The OS may limit positioning between Spaces or displays. Previously customized keys are preserved.

For a portable prerequisite setup without building, run `bash Setup.command --tools-only`. Git and compatible Node.js must be usable on the Mac. No Homebrew dependency or global shell configuration change is required.

## Command-line fallback on Windows

### Update from 0.3.0, 0.4.0 or 0.4.1

1. Extract the whole ZIP and double-click **Setup.cmd**. Choose **1** for Vencord or **2** for Equicord.
2. Choose the number beside your existing source folder. For a default Vencord setup, look for `%LOCALAPPDATA%\StreamWindows\clients\Vencord`. If missing, use **P** to paste the folder that contains package.json and src. **N** downloads another checkout.
3. Confirm the build with **Y**. Press Enter to reuse working dependencies. If dependencies are missing or outdated, repeat with a refresh.
4. If Discord already loads that checkout, choose **N** at the final installer prompt. Fully quit Discord from its system tray icon, then reopen it.
5. Enable **StreamWindows** on your mod's Plugins page. Click outside chat and press **Ctrl+Alt+M**. You can also use the plugin settings, the split-window icon in the server list during a call, or the context menu on a watched stream.

Keep the active source checkout in place. The installer leaves other user plugins in the chosen checkout and does not automatically pull new upstream code. It refuses to overwrite an unrecognized version of StreamWindows.

### First installation

Use desktop Discord on Windows 10 or 11 x64 or ARM64. Fresh installations require internet access. Select **N** at the folder menu for a separate source build from [Vencord](https://github.com/Vendicated/Vencord) or [Equicord](https://github.com/Equicord/Equicord). Setup uses these locations under `%LOCALAPPDATA%\StreamWindows`.

| Folder | Contents |
| --- | --- |
| clients | Fresh client source builds, kept separately |
| tools | Portable Node.js, npm and project-specific pnpm versions |
| backups | Previous plugin source and build files when available |

Setup uses existing tools when compatible. If needed, it installs Git through Windows Package Manager, downloads a SHA-256-checked Node.js 24.24.0 archive with npm, and installs the checkout's pinned pnpm version and lockfile dependencies. If winget is unavailable, install [Git for Windows](https://git-scm.com/install/windows) first. Only build trusted source folders. Run `Setup.cmd --check` to check tools or `Setup.cmd --tools-only` to prepare tools without building.

To apply a new build, quit Discord completely and answer **Y** to the final prompt. Use one mod per Discord installation. When switching, remove the previous mod with its own installer before applying the new one. The plugin does not transfer settings between mods.

## Using the manager

Start watching screen shares in the same call. **Streams** lists watched shares, excluding your own. Use **Pop out**, **Focus**, **Pin**, **Fullscreen**, **Move to** or **Return** for individual windows. **Return all** brings watched streams back into the call. Commands also affect matching native Discord stream popouts.

| Windows default | Action |
| --- | --- |
| Ctrl+Alt+M | Open Stream Manager |
| Ctrl+Alt+P | Pop out all watched shares |
| Ctrl+Alt+G | Tile two or more windowed popouts per display |
| Ctrl+Alt+H | Bring windowed streams to Discord's monitor |
| Ctrl+Alt+R | Return all watched streams to the call |
| F11 | Toggle fullscreen in a focused popout with Borderless enabled |
| Escape | Leave fullscreen or dismiss the manager |

Change bindings under **Shortcuts**. Click a binding and press a new combination. Escape cancels. Main shortcuts require focus in Discord outside text fields.

- **Layouts** saves up to 24 named arrangements of visible, windowed streams. Applying a layout turns off auto-tile, matches streamers first and assigns remaining slots to other watched shares. Extra streams stay where they are. Applying never subscribes you to an unwatched share.
- **Set default** on a popped-out stream saves its size, position and pin for that streamer across calls. Up to 50 defaults are stored. Forget individual defaults on the Layouts page. Use the manager pin for consistent saved pin states.
- **General** controls the server-list shortcut, pinning new windows and whether to apply streamer defaults.
- **Appearance** controls borderless fullscreen, an optional compact drag handle, bottom-center floating controls and their opacity. Borderless keeps a draggable title bar visible in windowed mode. Double-click the picture or use the configured shortcut for video fullscreen. On Windows, Alt-click Maximize to maximize normally. If fullscreen from the manager is blocked, focus the popout first.
- **Windows** enables edge snapping within 12 pixels and fits the video ratio after resizing settles. It uses 16:9 until video dimensions load. Remember stores up to 50 call-specific positions per account. Streamer defaults take priority. Auto-tile overrides saved positioning and sizing.
- **Find displays** requests screen information when supported. If denied or unavailable, drag a popout onto the other monitor to make it appear in the picker. Windows can enforce minimum sizes and positioning limits. Exit fullscreen and use Bring here to recover windows after unplugging a monitor.
- **Automation** can open streams as you start watching, tile on open and close, and restore interrupted popouts. Recovery waits up to two minutes for Discord to resume viewing in the same call. If the stream ended, you may need to click Watch again. The plugin does not join a call or start another viewer.
- **Audio** is experimental and off by default. Volume and mute require a unique stream-only connection for that streamer. If unavailable, use Discord's stream volume control. The plugin never targets the default voice connection.
- **Advanced** reduces polling frequency or displays up to 30 diagnostic events in memory. Slower checks delay snapping and recovery. This does not change video decoding or resolution.

Preferences and layouts are stored locally using the client's settings and data store. Saved layouts include streamer IDs, window sizes, positions and pin states. The plugin does not record streams.

## Testing and recovery

Run `node --test test.mjs` with Node.js 24 for offline tests against simulated Discord stores and windows. To include the two UI tests, set the environment variable `STREAMWINDOWS_TEST_ROOT` to the absolute path of a client checkout with esbuild installed. These tests simulate React hooks, button presses and portals. These tests cannot confirm live client compatibility. This version needs live testing on both clients and operating systems. On a Mac, verify the title buttons, Dock, Spaces and cross-monitor moves while in a call.

1. Check the server-list icon appears in a call and disappears after leaving. Open two watched streams, drag one to a second display, resize from each edge, pin it and save a layout.
2. Return both, reapply the layout and check their positions. Try fullscreen and Escape. Check that the taskbar or Dock hides in fullscreen and the title bar returns on exit. Test both the default bar and compact handle. Check the controls while the main Discord window is minimized and when the server list is hidden.
3. Enable recovery and have a stream restart. Resume viewing if necessary. Check that manual Return keeps it closed.
4. If isolated audio is available, change one share's volume and verify the other share and voice chat are unaffected.
5. Disable the plugin with popouts open. Check the shortcut, drag handle and floating controls disappear. Enable it again and check that each control appears once.

A failed build attempts to restore the previous plugin and bundle. To return to version 0.3.0 after a successful upgrade, run this same setup again, select the same checkout and choose **R** when offered. This option requires an intact 0.3.0 source backup for the selected mod and an unchanged 0.5.0 plugin. It rebuilds the older plugin against the current checkout. It does not downgrade the client or change Discord settings.

## Repository contents

Keep the entire `streamWindows` folder, installer, tests and documentation together. Window actions and settings live in `index.ts`, placement math in `layout.ts`, React components in `ui.tsx` and manager styles in `style.css`. Keep client checkouts, builds, personal settings, logs and release archives outside version control. Preserve the specified line endings to allow installer version checks.

For the project-specific requirements and known blockers to official inclusion, see [the submission checklist](SUBMISSION.md).
