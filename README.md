<p align="center">
  <img src="docs/stream-layout.svg" width="100%" alt="StreamWindows for Discord. Two screen shares and a webcam arranged across monitors.">
</p>

<a name="download"></a>
<p align="center">
  Open Discord screen shares and webcams in their own windows.<br>
  A Windows-only plugin for <a href="https://github.com/Vendicated/Vencord">Vencord</a> and <a href="https://github.com/Equicord/Equicord">Equicord</a>.
</p>

<div align="center">

[<img src="docs/download-windows.svg" width="276" alt="Download the Windows installer (.exe)">](https://github.com/FrostByte404/StreamWindows/releases/download/v1.3.3/StreamWindows-1.3.3-Windows.exe)<br>
<a href="https://github.com/FrostByte404/StreamWindows/releases/tag/v1.3.3">v1.3.3</a> · Windows 10 or 11 · Discord desktop · .NET Framework 4.8

</div>

<p align="center">
  <a href="#install-or-update">Install or update</a> ·
  <a href="#whats-new">What’s new</a> ·
  <a href="https://github.com/FrostByte404/StreamWindows-Plugin">Plugin only</a> ·
  <a href="docs/manager.md">Manager guide</a> ·
  <a href="docs/compatibility.md#what-the-checks-cover">Verified builds</a> ·
  <a href="#help-and-privacy">Help</a>
</p>

The installer is unsigned. [Verify your download](docs/setup.md#verify-your-download) against [SHA256SUMS.txt](https://github.com/FrostByte404/StreamWindows/releases/download/v1.3.3/SHA256SUMS.txt) before opening it. Setup downloads and builds your client and can change Discord’s app files.

## What’s new

- **Solo** stays on when Discord repeats an earlier volume change.
- **Side by side** windows return to the same halves when you reopen them, and arranged popouts no longer drift.
- **Layouts and stream levels** save in a separate store on this device. v1.3.0 and v1.3.2 can’t read them. [Export your layouts before going back](docs/setup.md#before-you-restore-v130).
- **Upgrading from v1.3.2?** [Update your existing installation](docs/setup.md#updating-streamwindows) in place.

[Read the v1.3.3 release notes](https://github.com/FrostByte404/StreamWindows/releases/tag/v1.3.3) · [Known issue with tiled videos](docs/compatibility.md#known-limitations)

## Your first call

Start watching a share or join a call with someone else’s camera on. Move over the video and click the split-window icon in the upper left. You can also press <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>M</kbd> outside a text field in Discord.

[![Streams with a monitor map, two screen shares and a webcam. Each card shows its display, video resolution and playback FPS.](docs/streams.png)](docs/manager.md)

Choose **Pop out** on one card or **Pop out all** for the group. Click a name, then a monitor on the map to move that video. **Return all** brings the videos back to the call and cancels pending openings.

### Make the layout yours

| What you want | Where to start |
| --- | --- |
| Two videos on one screen | **Layouts → Side by side**. Choose a display and which video goes on each side. |
| A webcam on a share | **Layouts → Camera over stream**. Choose any corner or [drag the camera into place](docs/manager.md#snap-a-webcam-to-a-share). |
| Your usual setup | Use **Layouts → Custom layouts → Save current** or [design a layout](docs/manager.md#design-a-layout) before the call. **Undo placement** restores the previous arrangement while those windows are still available. |
| One stream front and center | **More → Focus mode**. Use **Pin** to keep a window above other apps. |
| Different volumes per share | Turn on **Settings → Audio → Enable stream volume**, then use the [mixer on Streams](docs/manager.md#focus-mode-and-the-stream-mixer). Camera audio stays in voice chat. |

<details>
<summary><b>See the layout editor</b> · Assign videos to custom slots</summary>

![Game night layout with a screen share on one monitor and two stacked videos on another](docs/layouts.png)

The screenshots use fictional participants. During a call, the previews use video already playing in Discord.

</details>

## Install or update

Already using **UserPlugins** or a Git clone? [Update that copy](docs/setup.md#updating-streamwindows). Install StreamWindows only once.

1. Open Discord desktop once and let it finish updating. [Download the Windows EXE](#download), verify it and open it. Setup needs internet access and Git. If needed, choose **Get Git**, install it and reopen the installer.
2. Choose **Standard** and select one client for this Discord installation. Use **Show path** to check the folders, or use [Advanced setup](docs/setup.md#which-folder-goes-where) for your own checkout.
3. Choose **Quit Discord** in the Windows tray. Click **Check again** if prompted. Review the action and confirm. Keep the installed client folder in place.
4. Reopen Discord and enable **StreamWindows** in **User Settings → Plugins**.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/installer-dark.png">
    <img src="docs/installer-light.png" width="712" alt="StreamWindows installer showing an update for a managed Equicord build">
  </picture>
</p>

[Release notes](https://github.com/FrostByte404/StreamWindows/releases/tag/v1.3.3) · [Earlier releases](https://github.com/FrostByte404/StreamWindows/releases) · [Setup and recovery](docs/setup.md) · [Verified builds](docs/compatibility.md#what-the-checks-cover)

## Help and privacy

| What happened? | Try this |
| --- | --- |
| The button or a video is missing | [Check the plugin and video settings](docs/setup.md#the-manager-is-missing-or-empty). |
| Other shares come back during **Solo** | [Check the stream levels](docs/compatibility.md#known-limitations) and select **Solo** again if needed. |
| A webcam slips behind a pinned share | [Change the webcam pin in Stream Manager](docs/manager.md#snap-a-webcam-to-a-share). |
| A window is on a disconnected monitor | Exit fullscreen and choose **Bring here**. [Recover a layout](docs/manager.md#keep-streams-on-the-right-display). |
| Discord updated and the plugin disappeared | Reopen the installer, **Rescan**, then use [Repair connection](docs/compatibility.md) if recommended. |
| I want to switch clients or uninstall | [Review the repair, restore and removal options](docs/setup.md#update-repair-or-remove). |

StreamWindows saves new layouts, positions and stream levels on this device. Optional client sync can still include older saved data and plugin settings. [See what stays on this device](docs/manager.md#customize-behavior). It doesn’t record video, join calls or start watching shares for you. **Check for updates** contacts GitHub on request. [Preview diagnostics](docs/manager.md#updates-and-diagnostics) before sharing them.

StreamWindows works with Windows desktop Discord. Web, mobile and Phoenix are unsupported.

[Report a problem](https://github.com/FrostByte404/StreamWindows/issues/new/choose) · [Keyboard shortcuts](docs/manager.md#default-shortcuts) · [Build from source](docs/development.md) · [Run the simulator](docs/development.md#run-simulated-calls-on-github)

<details>
<summary>How AI was used</summary>

The project maintainer used ChatGPT and OpenAI Codex to build StreamWindows. Codex wrote substantial portions of the plugin, the installer, the automated tests and the documentation. Claude Code also reviewed changes. The maintainer chose the features, tested builds in Discord, reported bugs and approved releases.

StreamWindows itself runs without AI and doesn’t send your video or audio to AI services.

</details>

---

[![Windows installer](https://github.com/FrostByte404/StreamWindows/actions/workflows/native.yml/badge.svg?branch=feature%2Fstandalone-installers)](https://github.com/FrostByte404/StreamWindows/actions/workflows/native.yml) [![Client compatibility](https://github.com/FrostByte404/StreamWindows/actions/workflows/compatibility.yml/badge.svg?branch=main)](https://github.com/FrostByte404/StreamWindows/actions/workflows/compatibility.yml) [![Windows call simulator](https://github.com/FrostByte404/StreamWindows/actions/workflows/simulator.yml/badge.svg?branch=main)](https://github.com/FrostByte404/StreamWindows/actions/workflows/simulator.yml) [![Plugin sync](https://github.com/FrostByte404/StreamWindows-Plugin/actions/workflows/sync.yml/badge.svg?branch=main)](https://github.com/FrostByte404/StreamWindows-Plugin/actions/workflows/sync.yml)
