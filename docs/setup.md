[← StreamWindows](../README.md) · [Downloads](../README.md#download) · [Stream Manager](manager.md)

# Setup and troubleshooting

The [Windows installer](../README.md#download) includes the plugin. You don’t need to download the GitHub source archives to use it. If you want to compile the installer yourself, follow the [source guide](development.md).

## Before you start

- Install Discord desktop and open it once so it can finish updating.
- Use one client modification per Discord installation. If you’re switching between Vencord and Equicord, remove the old one with its own installer first. Settings don’t transfer between clients.
- If Git is missing, click **Get Git**. Finish installing Git, then reopen the installer.
- Use a source folder you trust. Setup checks the project structure and Git remote, downloads tools and dependencies as needed, and runs the client’s build scripts with your user permissions. Connecting the build can modify Discord’s application files.

If your operating system blocks the download, check the file against its SHA-256 digest under [release assets](https://github.com/FrostByte404/StreamWindows/releases/latest) and review the source before proceeding. Keep system protections enabled.

## Vencord user plugins

If you use a regular Vencord installation, choose the [Windows installer](../README.md#download). For an existing [Vencord source build](https://docs.vencord.dev/installing/custom-plugins/), choose one of the methods below. Skip this step if StreamWindows is already installed.

### With UserpluginInstaller

Vencord users can install [nin0’s UserpluginInstaller](https://git.nin0.dev/userplugins/userplugininstaller) separately. If you already have it, enable it under **Settings → Plugins**. Open **Settings → UserPlugins** and paste the following URL into **Install Plugin**.

```text
https://github.com/FrostByte404/StreamWindows-Plugin
```

Select **Install** and review the source and native helper warning. The [helper](https://github.com/FrostByte404/StreamWindows-Plugin/blob/main/native.ts) lists displays and controls popout placement and fullscreen. After the rebuild, fully restart Discord and enable **StreamWindows** under **Plugins**. Review future updates in **UserPlugins**.

### Directly from source

Without a plugin manager, open a terminal in your existing Vencord source folder and run

```sh
git clone https://github.com/FrostByte404/StreamWindows-Plugin src/userplugins/StreamWindows-Plugin
pnpm build
```

Fully restart Discord and enable **StreamWindows** under **Plugins**. For future updates, run the following commands in the same Vencord source folder, then restart Discord.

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

Use **UserPlugins** to review and apply future updates. The plugin repository checks for stable releases hourly. Updates to the repository do not automatically change your installed copy.

## Verify your download

Download `SHA256SUMS.txt` from the [same release](https://github.com/FrostByte404/StreamWindows/releases) as the EXE. Before opening the installer, run the following command in PowerShell. The example assumes v1.2.10 is in **Downloads**. Substitute the filename of your version if different.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath "$HOME\Downloads\StreamWindows-1.2.10-Windows.exe" | Select-Object -ExpandProperty Hash
```

Compare all 64 characters of the result with the value next to the same filename. Uppercase and lowercase letters are equivalent. If the values differ, leave the installer closed and download it again from the same release.

## Updating StreamWindows

Choose **Check for updates** in the installer to look up the latest stable release on GitHub. You can also [open Releases](https://github.com/FrostByte404/StreamWindows/releases/latest) directly. Download the Windows installer and [verify its checksum](#verify-your-download).

**Standard** can upgrade unchanged builds of v0.5.0, v0.7.0, v0.8.0, v0.9.0, v1.0.0, v1.1.0, v1.1.1, v1.1.2, v1.1.3, v1.1.4, v1.1.5, v1.2.0, v1.2.1, v1.2.2, v1.2.3, v1.2.4, v1.2.5, v1.2.6, v1.2.7, v1.2.8 and v1.2.9 in place. The v1.2.10 installer also recognizes unchanged v1.1.1 Windows previews through Test Build 6, both v1.1.2 test builds and the first v1.1.2 release candidate. If setup detects edited source files, keep those edits and choose a separate source folder under **Advanced**.

## Standard setup in v1.2.10

New managed copies start with a fixed client revision. [Update and recovery guide](compatibility.md)

The installer opens in **Standard**. It checks Git, Node.js, npm, and the detected Discord application. When the tools are available it also inspects managed client folders, verifies the source and build, and checks whether Discord loads the right client. Opening the installer won’t download dependencies, run a client build or modify Discord.

1. Check the client and Discord channel. **Detected** means setup identified the client in the Discord loader. Windows also recognizes an unpacked Equicord loader. For a first install, choose Vencord or Equicord. If Discord is missing, launch it once and click **Rescan**.
2. If prompted, use **Get Git**. If Node.js is missing, **Prepare and install** downloads a verified runtime after confirmation, then checks the selected source.
3. Compare the installed plugin with the version included in the installer. Use **Show path** to check or copy a folder. If several builds match, **Choose source…** opens **Advanced** for the detected client. **Locate Discord…** opens the installation picker.
4. Quit Discord completely before applying changes. Choose **Quit Discord** in the Windows tray. **Check again** rechecks the same selection. Review the paths and confirm separately to start setup. Changes to the selected build can require another scan.
5. Wait for setup to verify the plugin and its desktop helper. Choose **Open Discord** and enable StreamWindows under **Settings → Vencord or Equicord → Plugins**. Open Stream Manager with **Ctrl+Alt+M**.

**Details** shows the detected build and opens automatically after a failed operation. Choose **Open full log**. Review private paths before sharing logs.

After a Discord update, **Repair connection** reuses a verified v1.2.10 build. If verification failed, choose **Rebuild and repair**. In **Advanced**, select an existing source first for repair, removal, client updates or either restore action.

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
| **Restore previous** | Recover the complete saved build from before an **Update client** operation without downloading or rebuilding the client. |
| **Restore 0.3.0** | Rebuilds from a verified 0.3.0 plugin backup for the same client. Requires an unchanged 1.2.10 plugin. The client version and Discord settings stay in place. |

If another modification is detected, use its own installer to remove it before reconnecting. If setup refuses to overwrite edited plugin files, keep a copy of your changes and use a separate trusted checkout.

## The manager is missing or empty

- **No plugin entry** — Verify Discord is using the build you selected. Check the installer log, run **Repair connection** if needed, and fully restart Discord.
- **No split-window icon** — Enable StreamWindows, fully restart Discord and watch a screen share or join a call with a live camera. Move the pointer over the video or popout to reveal the button in the upper left. It fades after 2.5 seconds of inactivity. Your own preview, disabled cameras and unwatched shares do not show the button. Right-click the share or use **Open Stream Manager** in the plugin’s settings. Under **General**, check **Show Stream Manager button**.
- **No shares listed** — Start watching someone else’s screen share in the current call. Your own share is excluded.
- **Window off-screen** — Leave fullscreen and choose **Bring here**. See the [window controls](manager.md) for more options.

## Logs and backups

Open `%LOCALAPPDATA%\StreamWindows` in File Explorer. Look in `clients` for managed source copies, `tools` for build tools, `logs` for graphical installer logs and `backups` for previous plugin and build files when available. A failed build attempts to restore the previous plugin and bundle.

When [reporting an issue](https://github.com/FrostByte404/StreamWindows/issues), include your operating system, client, installer version, task and first error. Remove usernames, private paths and other personal details from log excerpts.
