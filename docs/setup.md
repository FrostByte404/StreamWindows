[← StreamWindows](../README.md) · [Downloads](../README.md#download) · [Stream Manager](manager.md)

# Setup and troubleshooting

Each [download](../README.md#download) includes the installer and plugin. You don’t need to download the GitHub source archives to use it. If you want to compile the installer yourself, follow the [source guide](development.md).

## Before you start

- Install Discord desktop and open it once so it can finish updating.
- Use one client modification per Discord installation. If you’re switching between Vencord and Equicord, remove the old one with its own installer first. Settings don’t transfer between clients.
- If Git is missing, click **Install Tools** on macOS or **Get Git** on Windows. Finish installing Git, then reopen the installer.
- Use a source folder you trust. Setup checks the project structure and Git remote, downloads tools and dependencies as needed, and runs the client’s build scripts with your user permissions. Connecting the build can modify Discord’s application files.

If your operating system blocks the download, check the file against its SHA-256 digest under [release assets](https://github.com/FrostByte404/StreamWindows/releases/tag/v0.6.2) and review the source before proceeding. Keep system protections enabled.

## Which folder goes where?

| Field | What to select |
| --- | --- |
| **Source** | The Vencord or Equicord project. Keep **New managed copy** when offered for a first install. To reuse a build, select the existing source folder containing `package.json` and `src`. |
| **Discord** on macOS | The actual **Discord.app** for your channel. The copy in Applications can be a launcher. For standard Discord, look under `~/Library/Application Support/discord/app-<version>/Discord.app`. |
| **Discord** on Windows | The parent folder containing the `app-<version>` folders, usually `%LOCALAPPDATA%\Discord`. |

**Invalid Discord install or empty list?** Start Discord, click **Rescan** while it’s running, then select the detected copy and quit Discord completely. Use **Locate** for a manual selection. On a Mac, press **Command + Shift + G** in the file picker and enter `~/Library/Application Support/discord/`. Open the current version folder and choose **Discord.app**. Version numbers change after updates.

Follow the [installation steps](../README.md#install-and-enable). Keep the selected client folder in place afterward. Discord loads your build from there.

## macOS says “Operation not permitted”

If the log shows a failed rename of `app.asar` or `_app.asar`, quit Discord with **Command + Q** before retrying.

1. Click **Privacy Settings** in the installer. In **System Settings → Privacy & Security**, review **App Management** for the app named in the macOS prompt. For a blocked folder read, check **Files & Folders** instead. Allow only the access needed for the operation.
2. Quit and reopen that same installer. Check the client, source and Discord app again.
3. If the build succeeded and only the connection failed, choose **Repair connection** with the existing source. If the build never finished, use **Install or update**.

If setup reports incomplete or missing Discord files, repair Discord before retrying. Leave the `app.asar` files in place and run the installer as your normal user without `sudo`.

## Update, repair or remove

Quit Discord first. Select the same client and source folder you used before, then choose the task you need.

| Task | What it does |
| --- | --- |
| **Install or update** | Builds the client with the bundled plugin. Skips reconnecting if Discord already uses that build. Existing checkouts keep their current upstream revision. |
| **Repair connection** | Verifies and reconnects a completed build without rebuilding. If Discord updated, use **Rescan** first. |
| **Build only** | Rebuilds the selected source without changing Discord’s files. An already connected client loads the result on restart. Use a separate checkout for isolated testing. |
| **Remove plugin** | Removes recognized StreamWindows files and rebuilds. Keeps the client and other plugins installed. |
| **Restore 0.3.0** | Rebuilds from a verified 0.3.0 plugin backup for the same client. Requires an unchanged 0.5.0 plugin. The client version and Discord settings stay in place. |

If another modification is detected, use its own installer to remove it before reconnecting. If setup refuses to overwrite edited plugin files, keep a copy of your changes and use a separate trusted checkout.

## The manager is missing or empty

- **No plugin entry** — Verify Discord is using the build you selected. Check the installer log, run **Repair connection** if needed, and fully restart Discord.
- **No split-window icon** — Enable StreamWindows, restart if prompted for ServerListAPI, and join a call. You can also choose **Open Stream Manager** in the plugin’s settings. Under **General**, check **Show Streams button**.
- **No shares listed** — Start watching someone else’s screen share in the current call. Your own share is excluded.
- **Window off-screen** — Leave fullscreen and choose **Bring here**. See the [window controls](manager.md) for more options.

## Logs and backups

| System | StreamWindows folder |
| --- | --- |
| macOS | `~/Library/Application Support/StreamWindows` |
| Windows | `%LOCALAPPDATA%\StreamWindows` |

Look in `clients` for managed source copies, `tools` for build tools, `logs` for graphical installer logs and `backups` for previous plugin and build files when available. A failed build attempts to restore the previous plugin and bundle.

When [reporting an issue](https://github.com/FrostByte404/StreamWindows/issues), include your operating system, client, installer version, task and first error. Remove usernames, private paths and other personal details from log excerpts.
