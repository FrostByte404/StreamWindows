[← StreamWindows](../README.md) · [Downloads](../README.md#download) · [Stream Manager](manager.md)

# Setup and troubleshooting

The [Windows installer](../README.md#download) includes the plugin. You don’t need to download the GitHub source archives to use it. If you want to compile the installer yourself, follow the [source guide](development.md).

[Verify the EXE](#verify-your-download) · [Update an existing copy](#updating-streamwindows) · [Choose folders](#which-folder-goes-where) · [Repair or remove](#update-repair-or-remove) · [Troubleshoot popouts](#the-manager-is-missing-or-empty)

## Before you start

- Use Windows 10 or 11 with .NET Framework 4.8 and Discord desktop (Electron). Open Discord once so it can finish updating. Phoenix, web and mobile clients are unsupported.
- Use one client modification per Discord installation. If you’re switching between Vencord and Equicord, remove the old one with its own installer first. Settings don’t transfer between clients.
- If Git is missing, click **Get Git**. Finish installing Git, then reopen the installer.
- Use a source folder you trust. Setup checks the project structure and Git remote, downloads tools and dependencies as needed, and runs the client’s build scripts with your user permissions. Connecting the build can modify Discord’s application files.

If your operating system blocks the download, check the file against its SHA-256 digest under [release assets](https://github.com/FrostByte404/StreamWindows/releases/latest) and review the source before proceeding. Keep system protections enabled.

## Verify your download

Save the Windows EXE and `SHA256SUMS.txt` from the [same release](https://github.com/FrostByte404/StreamWindows/releases/latest) in **Downloads**. Keep the original filenames. In the PowerShell example below, change `$folder` if you saved the files elsewhere. For a different release, set `$file` to the exact EXE filename on that release page. Run the command before opening the installer.

```powershell
& {
    $folder = Join-Path $HOME 'Downloads'
    $file = 'StreamWindows-1.3.4-Windows.exe'
    $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $folder $file) -ErrorAction Stop).Hash
    $expected = Get-Content -LiteralPath (Join-Path $folder 'SHA256SUMS.txt') -ErrorAction Stop
    if ($expected -contains "$actual  $file") {
        "Checksum matches $file"
    } else {
        throw 'Checksum mismatch. Leave the installer closed.'
    }
}
```

PowerShell compares all 64 hash characters and the filename, ignoring letter case. If you see an error, leave the EXE closed. Check the folder, version and filenames, then download both files again. You can also compare the hash with the [published result](compatibility.md#what-the-checks-cover) if the versions match.

## Vencord user plugins

If you use a regular Vencord installation, choose the [Windows installer](../README.md#download). For an existing [Vencord source build](https://docs.vencord.dev/installing/custom-plugins/), choose one of the methods below. Skip this step if StreamWindows is already installed.

### With UserpluginInstaller

Vencord users can install [nin0’s UserpluginInstaller](https://git.nin0.dev/userplugins/userplugininstaller) separately. If you already have it, enable it under **Settings → Plugins**. Open **Settings → UserPlugins** and paste the following URL into **Install Plugin**.

```text
https://github.com/FrostByte404/StreamWindows-Plugin
```

Select **Install** and review the source and native helper warning. The [helper](https://github.com/FrostByte404/StreamWindows-Plugin/blob/main/native.ts) lists displays and controls popout placement and fullscreen. After the rebuild, fully restart Discord and enable **StreamWindows** under **Plugins**. Review future updates in **UserPlugins**.

### Directly from source

Quit Discord before changing its active build. Open a terminal in your existing Vencord source folder and run both commands.

```sh
git clone https://github.com/FrostByte404/StreamWindows-Plugin src/userplugins/StreamWindows-Plugin
pnpm build
```

Reopen Discord and enable **StreamWindows** under **Plugins**. For future updates, quit Discord, run both commands below from the same Vencord source folder and then reopen Discord.

```sh
git -C src/userplugins/StreamWindows-Plugin pull --ff-only
pnpm build
```

## Equicord UserPluginInstaller

This option is for an existing [Equicord development build](https://docs.equicord.org/installing/custom-plugin/#installing-plugins-via-userplugininstaller) on Discord desktop with Git and pnpm available. If you use a regular Equicord build, choose the [Windows installer](../README.md#download). If StreamWindows is already installed, avoid adding a duplicate copy.

1. In **Settings → Plugins**, enable **UserPluginInstaller**.
2. Open **Settings → UserPlugins** and paste the following repository URL into **Install Plugin**.

   ```text
   https://github.com/FrostByte404/StreamWindows-Plugin
   ```

3. Choose **Install**. Review the repository owner, source code and native helper warning before confirming. The [native helper](https://github.com/FrostByte404/StreamWindows-Plugin/blob/main/native.ts) lists displays and moves stream windows or toggles fullscreen.
4. Wait for Equicord to rebuild. Fully restart Discord and enable **StreamWindows** in **Plugins**.
5. Join a call, watch a share or someone else's camera and [open Stream Manager](manager.md).

Use **UserPlugins** to review and apply future updates. After each release, the [plugin repository](https://github.com/FrostByte404/StreamWindows-Plugin) receives a sync request. It also checks hourly. A repository update leaves your installed copy unchanged until you update it.

## Updating StreamWindows

Use the method that installed your current copy. Installing twice can put two copies in the same client build.

| Installed with | Update steps |
| --- | --- |
| Windows EXE | Choose **Check for updates** or [open Releases](https://github.com/FrostByte404/StreamWindows/releases/latest). Download both files, [verify the EXE](#verify-your-download), and fully quit Discord from the tray. In **Standard**, confirm the existing client and source path, then approve the recommended update. |
| UserPluginInstaller | Open **Settings → UserPlugins**. Review the StreamWindows update and let the client rebuild. |
| Direct Vencord clone | From the same client checkout, [pull the plugin and rebuild Vencord](#directly-from-source). |

Fully quit and reopen Discord so it loads the new desktop helper. Check the version under **Stream Manager → Advanced**. **Update client** is a separate operation that changes your managed Vencord or Equicord revision.

**Standard** can upgrade unchanged builds of v0.5.0, v0.7.0, v0.8.0, v0.9.0, v1.0.0, v1.1.0, v1.1.1, v1.1.2, v1.1.3, v1.1.4, v1.1.5, v1.2.0, v1.2.1, v1.2.2, v1.2.3, v1.2.4, v1.2.5, v1.2.6, v1.2.7, v1.2.8, v1.2.9, v1.2.10, v1.2.11, v1.2.12, v1.3.0, v1.3.1, v1.3.2 and v1.3.3 in place. The v1.3.4 installer also recognizes unchanged v1.1.1 Windows previews through Test Build 6, both v1.1.2 test builds and the first v1.1.2 release candidate. If setup detects edited source files, keep those edits and choose a separate source folder under **Advanced**.

In **Standard**, an unchanged published v1.3.3 installation appears as **1.3.3 → 1.3.4**. Setup identifies test builds by their files. The build from `4e193f2` appears as **1.3.3-rc5 → 1.3.4**. Setup also recognizes `329d168` as **1.3.3-rc1**, `b4a6cb5` as **1.3.3-rc2**, `d0c3bd0` as **1.3.3-rc3** and `da8deba` as **1.3.3-rc4**. The earlier `bc3ea20` (`1.3.1-rc10`) and `e19d6e0` (`1.3.2-rc1`) builds can also update in place. Choose **Update to 1.3.4**, then fully restart Discord and check **Advanced → Preview report** for `SW_RENDERER_134_RELEASE`.

<a id="standard-setup-in-v131"></a>
<a id="standard-setup-in-v132"></a>
<a id="standard-setup-in-v133"></a>

## Standard setup in v1.3.4

New managed copies start with a [tested client revision](compatibility.md#what-the-checks-cover). Existing checkouts keep their client revision when you update only StreamWindows.

The installer opens in **Standard**. It checks Git, Node.js, npm, and the detected Discord application. When the tools are available it also inspects managed client folders, verifies the source and build, and checks whether Discord loads the right client. Opening the installer won’t download dependencies, run a client build or modify Discord.

1. Check the client and Discord channel. **Detected** means setup identified the client in the Discord loader. Windows also recognizes an unpacked Equicord loader. For a first install, choose Vencord or Equicord. If Discord is missing, launch it once and click **Rescan**.
2. If prompted, use **Get Git**. If Node.js is missing, **Prepare and install** downloads a verified runtime after confirmation, then checks the selected source. If setup then finds Discord using the other client, it stops and asks you to rescan.
3. Compare the installed plugin with the version included in the installer. Use **Show path** to check or copy a folder. If several builds match, **Choose source…** opens **Advanced** for the detected client. **Locate Discord…** opens the installation picker.
4. Quit Discord completely before applying changes. Choose **Quit Discord** in the Windows tray. **Check again** rechecks the same selection. Review the paths and confirm separately to start setup. Changes to the selected build can require another scan.
5. Wait for setup to verify the plugin and its desktop helper. Choose **Open Discord** and enable StreamWindows under **Settings → Vencord or Equicord → Plugins**. Open Stream Manager with **Ctrl+Alt+M**.

**Details** shows the detected build and opens automatically after a failed operation. Choose **Open full log**. Review private paths before sharing logs.

Setup downloads dependencies before it replaces the plugin or build. If that download fails, your current build stays as it was. If a first client download is interrupted, rescan and start again. Setup begins with a fresh copy. You can delete leftover `.sw-download-…` and `.sw-unfinished-…` folders from `clients` while setup is closed.

If you’re told another setup is running, wait for it to finish. Setup clears the lock itself after an earlier run was closed or the computer restarted. If the message stays and no other setup is open, delete the `.lock` or `.recover` file named in the log, then rescan.

After a Discord update, **Repair connection** reuses a verified v1.3.4 build. If verification failed, choose **Rebuild and repair**. In **Advanced**, select an existing source first for repair, removal, client updates or either restore action.

**Build only** hides the Discord location. It can still change a connected checkout. Quit Discord before rebuilding the copy it uses. Switch back to **Standard** for a fresh check.

## Which folder goes where?

| Field | What to select |
| --- | --- |
| **Source** | The Vencord or Equicord project. Keep **New managed copy** when offered for a first install. To reuse a build, select the existing source folder containing `package.json` and `src`. |
| **Discord** | The parent folder containing the `app-<version>` folders, usually `%LOCALAPPDATA%\Discord`. |

**Invalid Discord install or empty list?** Start Discord, click **Rescan** while it’s running, then select the detected copy and quit Discord completely. Use **Locate Discord…** to select the parent folder manually.

Follow the [installation steps](../README.md#install-or-update). Keep the selected client folder in place afterward. Discord loads your build from there.

## Update, repair or remove

Quit Discord first. In Advanced, select the same client and source folder you used before, then choose the task you need.

| Task | What it does |
| --- | --- |
| **Install or update** | Builds the client with the bundled plugin. Skips reconnecting if Discord already uses that build. Existing checkouts keep their current upstream revision. |
| **Repair connection** | Verifies and reconnects a completed build without rebuilding. If Discord updated, use **Rescan** first. |
| **Build only** | Rebuilds the selected source without changing Discord’s files. An already connected client loads the result on restart. Use a separate checkout for isolated testing. |
| **Remove plugin** | Removes recognized StreamWindows files and rebuilds. Keeps the client and other plugins installed. |
| **Update client** | Review the latest upstream revision and build a new managed copy with the bundled StreamWindows plugin. Quit Discord first. |
| **Restore previous** | Restore the most recent eligible **Update client** snapshot offline. It must contain verified v1.3.0 or the exact current build. |
| **Restore 1.3.0** | Rebuild from all 17 verified v1.3.0 source files for the same client. Requires an unchanged 1.3.4 plugin. The client version and Discord settings stay in place. [Changes saved since v1.3.3 won’t appear](#before-you-restore-v130). |

### Before you restore v1.3.0

Since v1.3.3, StreamWindows saves layouts, streamer defaults, stream levels, window positions and manager settings in a new place on this device. v1.3.0 can’t read it. After **Restore 1.3.0**, or **Restore previous** with a v1.3.0 snapshot, you see the copies from before you updated to v1.3.3 or later. If you started with v1.3.3 or later, you see the defaults. v1.3.0 ignores saved stream levels above 200%.

1. Before restoring, open **Layouts → Custom layouts** and choose **Export** on each layout you want to keep. Save the text in a file.
2. Note your stream levels, streamer defaults and shortcuts. They can’t be exported.
3. After restoring, use **Custom layouts → Import** to add each layout. Exports leave out names, so assign streamers to the slots again.

Restoring v1.3.0 doesn’t delete what newer versions saved. It returns when you update again with the same client. Changes you made in v1.3.0 in the meantime won’t carry over if a newer copy already exists, so export those layouts before updating.

If another modification is detected, use its own installer to remove it before reconnecting. If setup refuses to overwrite edited plugin files, keep a copy of your changes and use a separate trusted checkout.

## The manager is missing or empty

- **No plugin entry** — Verify Discord is using the build you selected. Check the installer log, run **Repair connection** if needed, and fully restart Discord.
- **No split-window icon** — Enable StreamWindows, fully restart Discord and watch a screen share or join a call with a live camera. Move the pointer over the video or popout to reveal the button in the upper left. It fades after 2.5 seconds of inactivity. Your own preview, disabled cameras and unwatched shares do not show the button. Right-click the share or use **Open Stream Manager** in the plugin’s settings. Under **General**, check **Show Stream Manager button**.
- **No shares listed** — Start watching someone else’s screen share in the current call. Your own share is excluded. A camera and screen share from the same person appear on separate cards.
- **A share stays on Opening** — Check that the share is still playing in Discord. If the card shows **Cancel**, choose it and wait for **In call** before trying **Pop out** again. If the card stays stuck, include the [diagnostic counts](manager.md#updates-and-diagnostics) in your bug report and describe how you last closed the window.
- **No webcam snapping** — Open **Advanced → Preview report** and check `desktopHelper`. If false, fully quit Discord and restart the matching build. Exit Focus mode and fullscreen. Check **Automation → Auto-tile** is off and **Windows → Snap to edges** is on. [Drag the webcam to an inside corner](manager.md#snap-a-webcam-to-a-share).
- **Camera drops behind a pinned share** — Drag it away, set the webcam’s pin from its own Stream Manager card and snap it back. Changing the pin outside StreamWindows while attached can lose that choice.
- **Window off-screen** — Restore minimized windows, leave fullscreen and choose **Bring here**. See the [display recovery steps](manager.md#keep-streams-on-the-right-display).

## Logs and backups

Keep the `backups` folder on a regular local path. Setup refuses to write recovery files through a junction or symbolic link. If you relocated this folder, preserve its contents and restore a regular directory at the original location before running setup.

Open `%LOCALAPPDATA%\StreamWindows` in File Explorer. Look in `clients` for managed source copies, `tools` for build tools, `logs` for graphical installer logs and `backups` for previous plugin and build files when available. A failed build attempts to restore the files that were in place before setup, even during an upgrade from an older version. Older releases and previews are excluded from manual restore. Setup keeps their recovery files under `retired-` backup names or in a `retired` client folder.

When [reporting an issue](https://github.com/FrostByte404/StreamWindows/issues/new/choose), include your Windows version, client revision if known, plugin version, installation method and first error. For popouts, add the video counts, scaling on each display and steps to reproduce. Omit names, IDs, private paths, tokens and call media. Review any diagnostic excerpt before posting.
