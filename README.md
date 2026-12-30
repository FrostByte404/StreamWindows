<h1 align="center"><img src="docs/stream-layout.svg" alt="StreamWindows — watch Discord screen shares and cameras side by side" width="100%"></h1>

<p align="center">
  <strong><a href="#download">Download</a></strong> ·
  <a href="#install-or-update">Install</a> ·
  <a href="docs/manager.md">Guide</a> ·
  <a href="docs/setup.md">Help</a> ·
  <a href="https://github.com/FrostByte404/StreamWindows/releases/tag/v1.2.12">v1.2.12</a>
</p>

[![Windows installer](https://github.com/FrostByte404/StreamWindows/actions/workflows/native.yml/badge.svg?branch=feature%2Fstandalone-installers)](https://github.com/FrostByte404/StreamWindows/actions/workflows/native.yml) [![Client compatibility](https://github.com/FrostByte404/StreamWindows/actions/workflows/compatibility.yml/badge.svg?branch=main)](https://github.com/FrostByte404/StreamWindows/actions/workflows/compatibility.yml) [![Windows call simulator](https://github.com/FrostByte404/StreamWindows/actions/workflows/simulator.yml/badge.svg?branch=main)](https://github.com/FrostByte404/StreamWindows/actions/workflows/simulator.yml) [![Plugin sync](https://github.com/FrostByte404/StreamWindows-Plugin/actions/workflows/sync.yml/badge.svg?branch=main)](https://github.com/FrostByte404/StreamWindows-Plugin/actions/workflows/sync.yml)

**StreamWindows** opens the Discord screen shares you’re watching and other participants’ cameras in separate windows. Snap a webcam to a corner of a share, tile videos across monitors or save a layout for the next call.

This independent plugin works with [Vencord](https://github.com/Vendicated/Vencord) and [Equicord](https://github.com/Equicord/Equicord) on **Discord desktop (Electron) for Windows**. Web, mobile and Phoenix are unsupported.

## Download

| Download v1.2.12 | Requirements |
| --- | --- |
| **[Download StreamWindows for Windows (.exe)](https://github.com/FrostByte404/StreamWindows/releases/download/v1.2.12/StreamWindows-1.2.12-Windows.exe)** | Windows 10 or 11 with .NET Framework 4.8 |

[What’s new in v1.2.12](https://github.com/FrostByte404/StreamWindows/releases/tag/v1.2.12) · [Verified builds and known limitations](docs/compatibility.md#what-the-checks-cover)

> [!IMPORTANT]
> Setup downloads and builds your chosen client and can modify Discord’s app files. The Windows installer is unsigned. [Verify your download](docs/setup.md#verify-your-download) using the [published SHA-256 checksum](https://github.com/FrostByte404/StreamWindows/releases/download/v1.2.12/SHA256SUMS.txt).

**Windows-only since v1.2.4.** The installer includes the plugin and builds your chosen client. You’ll need internet access and Git. Setup can help you get Git. [Earlier releases](https://github.com/FrostByte404/StreamWindows/releases) remain available.

**Already building your client from source?** Use the [plugin-only repository](https://github.com/FrostByte404/StreamWindows-Plugin) with [Vencord](docs/setup.md#vencord-user-plugins) or [Equicord UserPluginInstaller](docs/setup.md#equicord-userplugininstaller). Install StreamWindows only once.

> **How AI was used**
>
> The project maintainer used ChatGPT and OpenAI Codex to build StreamWindows. Codex wrote substantial portions of the plugin, the installer, the automated tests and the documentation. Claude Code also reviewed changes. The maintainer chose the features, tested builds in Discord, reported bugs and approved releases.
>
> StreamWindows itself runs without AI and doesn’t send your video or audio to AI services.

## Install or update

Open Discord desktop once and let it finish updating. If you installed the plugin through **UserPlugins** or a Git clone, [update it the same way](docs/setup.md#updating-streamwindows).

1. [Verify the download](docs/setup.md#verify-your-download), then open the EXE. If Git is missing, choose **Get Git**, complete setup and reopen the installer.
2. **Choose Standard** in the installer. Select the client you already use, or pick Vencord or Equicord for a new installation. Use **Show path** to confirm the folders. Use one client per Discord installation.
3. **Quit Discord completely** using **Quit Discord** in the Windows system tray. If prompted, choose **Check again**. Review the recommended action and folders, then confirm. Keep the installed client folder in place.
4. **Reopen Discord** and enable **StreamWindows** under **User Settings → Plugins** in your client.

Already using StreamWindows? The same installer can [upgrade an existing installation](docs/setup.md#updating-streamwindows). If you manage your own client source, use [Advanced setup](docs/setup.md#which-folder-goes-where).

## Your first call

Join a call with someone else’s camera on, or start watching a screen share. Move your pointer over the video and click the **split-window icon** in the upper left. It fades after 2.5 seconds of inactivity. Move over the video or tab to the button to reveal it again.

Outside text fields, press <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>M</kbd> to open Stream Manager.

Choose **Pop out** on a card or **Pop out all** for the group. The display menu moves a video to another monitor. **Tile windows** arranges two or more windowed videos on each display. **Return all** brings them back to the call and cancels pending openings.

**In the development build**, select a video and choose a monitor on the map. Each card shows the window size separately from the video resolution and playback FPS. The example uses fictional participants and fallback artwork. The download above is still the published release.

![Stream Manager showing two shares and a camera on three displays with separate playback readings](docs/streams.png)

*Stream Manager with two fictional participants. [See all keyboard shortcuts](docs/manager.md#default-shortcuts).*

### Make the layout yours

- **[Snap a webcam to a share](docs/manager.md#snap-a-webcam-to-a-share).** With **Auto-tile** off and **Snap to edges** on, drag the webcam near an inside corner. It follows the share. Use Stream Manager’s **Pin** control while attached.
- **Keep a video in view.** Use **Pin** to keep a window on top. [Focus mode](docs/manager.md#focus-mode-and-the-stream-mixer) enlarges one stream and arranges the others alongside it.
- **Reuse a setup.** Open **Layouts**, name your arrangement and select **Save current**. You can also [design a layout](docs/manager.md#design-a-layout) before the call.
- **Balance stream audio.** Under **Audio**, turn on **Enable stream volume** to adjust or solo individual shares. The [experimental mixer](docs/manager.md#focus-mode-and-the-stream-mixer) needs separate audio connections. Camera audio stays in Discord voice chat.

## Help and privacy

| What happened? | Try this |
| --- | --- |
| The button or a video is missing | [Check the plugin and video settings](docs/setup.md#the-manager-is-missing-or-empty). |
| A webcam slips behind a pinned share | [Change the webcam pin in Stream Manager](docs/manager.md#snap-a-webcam-to-a-share). |
| A window is on a disconnected monitor | Exit fullscreen and choose **Bring here**. [Recover a layout](docs/manager.md#keep-streams-on-the-right-display). |
| Discord updated and the plugin disappeared | Reopen the installer, **Rescan**, then use [Repair connection](docs/compatibility.md) if recommended. |
| I want to switch clients or uninstall | [Review the repair, restore and removal options](docs/setup.md#update-repair-or-remove). |

StreamWindows saves preferences locally, including streamer IDs for saved positions and levels. It doesn’t record video, join calls or start watching shares for you. **Check for updates** contacts GitHub on request. [Preview diagnostics](docs/manager.md#updates-and-diagnostics) before sharing them.

[Report a problem](https://github.com/FrostByte404/StreamWindows/issues/new/choose) · [Setup guide](docs/setup.md) · [Build from source](docs/development.md) · [Client compatibility](docs/compatibility.md) · [Run the simulator](docs/development.md#run-simulated-calls-on-github)
