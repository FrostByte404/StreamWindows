[← StreamWindows](../README.md) · [Downloads](../README.md#download) · [Stream Manager](manager.md)

# Setup and troubleshooting

Each [download](../README.md#download) includes the installer and plugin. You don’t need to download the GitHub source archives to use it. If you want to compile the installer yourself, follow the [source guide](development.md).

## Before you start

- Install Discord desktop and open it once so it can finish updating.
- Use one client modification per Discord installation. If you’re switching between Vencord and Equicord, remove the old one with its own installer first. Settings don’t transfer between clients.
- If Git is missing, click **Install Tools** on macOS or **Get Git** on Windows. Finish installing Git, then reopen the installer.
- Use a source folder you trust. Setup checks the project structure and Git remote, downloads tools and dependencies as needed, and runs the client’s build scripts with your user permissions. Connecting the build can modify Discord’s application files.

If your operating system blocks the download, check the file against its SHA-256 digest under [release assets](https://github.com/FrostByte404/StreamWindows/releases/latest) and review the source before proceeding. Keep system protections enabled.

## Vencord user plugins

If you use a regular Vencord installation, choose the [Windows or Mac installer](../README.md#download). For an existing [Vencord source build](https://docs.vencord.dev/installing/custom-plugins/), choose one of the methods below. Skip this step if StreamWindows is already installed.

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

This option is for an existing [Equicord development build](https://docs.equicord.org/installing/custom-plugin/#installing-plugins-via-userplugininstaller) on Discord desktop with Git and pnpm available. If you use a regular Equicord build, choose a [standalone installer](../README.md#download). If StreamWindows is already installed, avoid adding a duplicate copy.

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

Before opening the installer, open [SHA256SUMS.txt](https://github.com/FrostByte404/StreamWindows/releases/download/v1.1.5/SHA256SUMS.txt) for v1.1.5. Find the line for your exact file. These commands assume the installer is in **Downloads** with its original name.

**Windows** · Open PowerShell and run

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath "$HOME\Downloads\StreamWindows-1.1.5-Windows.exe" | Select-Object -ExpandProperty Hash
```

**macOS** · Open Terminal and run the command for your Mac before unzipping the download.

```sh
# Apple silicon
shasum -a 256 ~/Downloads/StreamWindows-1.1.5-macOS-arm64.zip

# Intel
shasum -a 256 ~/Downloads/StreamWindows-1.1.5-macOS-x86_64.zip
```

Compare all 64 characters of the result with the value next to the same filename. Uppercase and lowercase letters are equivalent. If the values differ, leave the installer closed and download it again from the [release page](https://github.com/FrostByte404/StreamWindows/releases/tag/v1.1.5).

## Updating StreamWindows

Choose **Check for updates** in either installer to query GitHub for the latest stable version. You can also [open Releases](https://github.com/FrostByte404/StreamWindows/releases/latest) directly. Download the matching installer. In **Standard**, unchanged v0.5.0, v0.7.0, v0.8.0, v0.9.0, v1.0.0, v1.1.0, v1.1.1, v1.1.2, v1.1.3 and v1.1.4 builds can be upgraded in place. The v1.1.5 installer also recognizes unchanged v1.1.1 Windows previews through Test Build 6 and both v1.1.2 test builds, along with the first v1.1.2 release candidate. If setup detects edited source files, keep those edits and choose a separate source folder under **Advanced**.

## Using the v1.2.0 source build

The [download verification commands](#verify-your-download) above are for the published v1.1.5 files. The v1.2.0 source build recognizes an unchanged v1.1.5 installation and earlier supported releases. It verifies the renderer and desktop helper together.

- **Standard** compares the installed plugin with the copy included in the installer. **Detected** means the scan identified the client in the Discord loader. Use **Show path** to check or copy a folder. **Check for updates** is a separate GitHub lookup.
- When Discord is running, choose **Quit Discord** in the Windows tray or press Command-Q in Discord on Mac. **Check again** checks the same selection. Review the paths and confirm separately to start setup.
- **Choose source…** opens Advanced for the detected client when more than one build matches. **Locate Discord…** opens the installation picker. For **Repair connection**, **Remove plugin**, client updates and both restore actions, choose an existing source first.
- **Build only** hides the Discord location. It can still change a connected checkout. Quit Discord before rebuilding the copy it uses. Switch back to **Standard** for a fresh check.
- Setup names the current operation. Wait for the result before reopening Discord. **Details** shows the exact detected build and opens automatically after a failed operation. Use **Open full log** on Windows or **Show full log** on Mac for the last setup log. Review private paths before sharing logs.
- **Repair connection** reuses a verified v1.2.0 build. If verification failed, use **Rebuild and repair**. **Restore 0.3.0** requires an unchanged v1.2.0 installation and a verified backup.
- Once connected, choose **Open Discord** and enable StreamWindows under **Settings → Vencord or Equicord → Plugins**. The default manager shortcut is **Ctrl+Alt+M** on Windows or **Control+Command+M** on Mac.

## Standard setup in v1.1.5

New managed copies start with a fixed client revision. [Update and recovery guide](compatibility.md)

The installer opens in **Standard**. It checks Git, Node.js, npm, and the detected Discord application. When the tools are available it also inspects managed client folders, verifies the source and build, and checks whether Discord loads the right client. Opening the installer won’t download dependencies, run a client build or modify Discord.

1. Check the selected client and Discord channel. Choose Vencord or Equicord if this is your first installation. On Windows, Standard also detects Equicord when Discord uses an unpacked loader. If Discord is missing, launch it once and click **Rescan**.
2. If prompted, use **Install Tools** on Mac or **Get Git** on Windows. If Node.js is missing, **Prepare and install** downloads a verified runtime after confirmation, then checks the selected source.
3. Quit Discord completely before applying changes. Use the recommended action and review the paths. Changes to the selected build between checks can require another scan.
4. **Open Discord** and enable StreamWindows under your client’s **Plugins**. After a Discord update, open the installer again. **Repair connection** reuses a complete 1.1.5 build. A missing or incomplete build needs a rebuild.

Use **Advanced** for a custom source, multiple matching builds, manual Discord selection, removal or rollback. After a failed setup, check the suggested next step above the progress bar. Review logs for private paths before sharing them.

## Which folder goes where?

| Field | What to select |
| --- | --- |
| **Source** | The Vencord or Equicord project. Keep **New managed copy** when offered for a first install. To reuse a build, select the existing source folder containing `package.json` and `src`. |
| **Discord** on macOS | The actual **Discord.app** for your channel. The copy in Applications can be a launcher. For standard Discord, look under `~/Library/Application Support/discord/app-<version>/Discord.app`. |
| **Discord** on Windows | The parent folder containing the `app-<version>` folders, usually `%LOCALAPPDATA%\Discord`. |

**Invalid Discord install or empty list?** Start Discord, click **Rescan** while it’s running, then select the detected copy and quit Discord completely. Use **Locate** for a manual selection. On a Mac, press **Command + Shift + G** in the file picker and enter `~/Library/Application Support/discord/`. Open the current version folder and choose **Discord.app**. Version numbers change after updates.

Follow the [installation steps](../README.md#install-or-update). Keep the selected client folder in place afterward. Discord loads your build from there.

## macOS says “Operation not permitted”

If the log shows a failed rename of `app.asar` or `_app.asar`, quit Discord with **Command + Q** before retrying.

1. Click **Privacy Settings** in the installer. In **System Settings → Privacy & Security**, review **App Management** for the app named in the macOS prompt. For a blocked folder read, check **Files & Folders** instead. Allow only the access needed for the operation.
2. Quit and reopen that same installer. Check the client, source and Discord app again.
3. If the build succeeded and only the connection failed, choose **Repair connection** with the existing source. If the build never finished, use **Install or update**.

If setup reports incomplete or missing Discord files, repair Discord before retrying. Leave the `app.asar` files in place and run the installer as your normal user without `sudo`.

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
| **Restore 0.3.0** | Rebuilds from a verified 0.3.0 plugin backup for the same client. Requires an unchanged 1.1.5 plugin. The client version and Discord settings stay in place. |

If another modification is detected, use its own installer to remove it before reconnecting. If setup refuses to overwrite edited plugin files, keep a copy of your changes and use a separate trusted checkout.

## The manager is missing or empty

- **No plugin entry** — Verify Discord is using the build you selected. Check the installer log, run **Repair connection** if needed, and fully restart Discord.
- **No split-window icon** — Enable StreamWindows, fully restart Discord and watch a screen share or join a call with a live camera. Move the pointer over the video or popout to reveal the button in the upper left. It fades after 2.5 seconds of inactivity. Your own preview, disabled cameras and unwatched shares do not show the button. Right-click the share or use **Open Stream Manager** in the plugin’s settings. Under **General**, check **Show Stream Manager button**.
- **No shares listed** — Start watching someone else’s screen share in the current call. Your own share is excluded.
- **Window off-screen** — Leave fullscreen and choose **Bring here**. See the [window controls](manager.md) for more options.

## Logs and backups

| System | StreamWindows folder |
| --- | --- |
| macOS | `~/Library/Application Support/StreamWindows` |
| Windows | `%LOCALAPPDATA%\StreamWindows` |

Look in `clients` for managed source copies, `tools` for build tools, `logs` for graphical installer logs and `backups` for previous plugin and build files when available. A failed build attempts to restore the previous plugin and bundle.

When [reporting an issue](https://github.com/FrostByte404/StreamWindows/issues), include your operating system, client, installer version, task and first error. Remove usernames, private paths and other personal details from log excerpts.
