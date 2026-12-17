# StreamWindows

Watch Discord screen shares and live cameras in separate windows. Keep one stream large, tile the others on a second monitor, and save the arrangement for your next call.

**[Download v1.1.2](#download)** · [Setup help](docs/setup.md) · [Stream Manager guide](docs/manager.md) · [Release notes](https://github.com/FrostByte404/StreamWindows/releases/tag/v1.1.2)

![Stream Manager showing two popped-out streams with separate window and audio controls](docs/streams.png)

StreamWindows is an independent desktop plugin for [Vencord](https://github.com/Vendicated/Vencord) and [Equicord](https://github.com/Equicord/Equicord). Discord handles playback. You choose which shares to watch. Screenshots show the manager with sample stream data and the full scrollable content expanded.

## Download

Choose **one** installer for your computer. Each includes the plugin and setup tools for both clients.

| Platform | Download | How to open |
| --- | --- | --- |
| Windows 10 or 11 | [Windows EXE](https://github.com/FrostByte404/StreamWindows/releases/download/v1.1.2/StreamWindows-1.1.2-Windows.exe) | Run the EXE with .NET Framework 4.8 installed. |
| macOS 12+ · Apple silicon | [Apple silicon ZIP](https://github.com/FrostByte404/StreamWindows/releases/download/v1.1.2/StreamWindows-1.1.2-macOS-arm64.zip) | Unzip and open **StreamWindows Installer.app**. |
| macOS 12+ · Intel | [Intel ZIP](https://github.com/FrostByte404/StreamWindows/releases/download/v1.1.2/StreamWindows-1.1.2-macOS-x86_64.zip) | Unzip and open **StreamWindows Installer.app**. |

**Which Mac?** Open the Apple menu and select **About This Mac**. Choose Apple silicon for an Apple M-series chip or Intel for an Intel processor.

> [!IMPORTANT]
> Setup needs **Git and internet access** to build your chosen client and connect it to Discord. The Windows installer is unsigned. The Mac apps are ad hoc signed and have not been notarized. [Check the SHA-256 digests](https://github.com/FrostByte404/StreamWindows/releases/download/v1.1.2/SHA256SUMS.txt) before running the installer.

## Install or update

1. Open the installer. **Standard** checks your current setup and recommends an action. Choose **Vencord** or **Equicord** if prompted. Use **Advanced** if you keep your own client source folder.
2. Quit Discord completely with **Command + Q** on Mac or **Quit Discord** in the Windows system tray. Review the selected folders and confirm the action.
3. Reopen Discord, go to **User Settings → Plugins** for your client and enable **StreamWindows**. Restart if prompted.

If a Discord update disconnects the plugin, reopen the installer and choose **Repair connection**. [Missing Git, invalid Discord install or macOS permission error?](docs/setup.md)

### Update Vencord or Equicord

In **Advanced**, choose **Update client** to review the latest client revision. Setup warns you if that revision hasn't been verified for this installer. It builds a separate copy and keeps the previous one. If something breaks, quit Discord and choose **Restore previous** for the same managed folder.

[When to repair, update or restore](docs/compatibility.md) · [Client build checks](https://github.com/FrostByte404/StreamWindows/actions/workflows/compatibility.yml)

## Try it in a call

Join a call with a live camera or watch a friend’s screen share. Move your pointer over the video to reveal the controls. Click the split-window icon at the upper left of the video or its popout, or press **Ctrl + Alt + M** on Windows or **Control + Command + M** on Mac outside the chat box.

- **Arrange windows.** Choose **Pop out all**, then **Tile windows**. Use **Move to…** for another display or **Pin** to stay on top.
- **Focus on one stream.** Select **Focus mode** to enlarge one window and shrink the others on that monitor. **Restore windows** returns to the previous arrangement.
- **Recover a window.** Choose **Bring here** to move popouts to Discord’s display. **Return all** puts the videos back into the call.

### Save a layout

Open **Layouts → Design layout**. Pick a template for each display, drag streams into slots and save. You can rename, duplicate and share layouts. [Learn about display recovery](docs/manager.md#keep-streams-on-the-right-display).

![Layout editor with one large window on the first display and two stacked slots on the second](docs/layouts.png)

### Mix stream audio

Under **Audio**, enable stream volume to adjust individual shares, save levels or solo a stream. Cameras use Discord voice chat and have no mixer controls. Audio controls are experimental and require separate stream connections. If a connection is unavailable, use Discord’s own stream volume.

![Stream mixer showing two independent sliders and controls for Solo, Mute and Reset](docs/audio.png)

## Privacy and support

Preferences are stored locally, including streamer IDs for saved placements and levels. StreamWindows doesn’t record streams or join calls for you. **Check for updates** contacts GitHub on request. Under **Advanced**, you can [preview a diagnostic report](docs/manager.md#updates-and-diagnostics) before sharing it.

[Setup and recovery](docs/setup.md) · [Shortcuts and settings](docs/manager.md) · [Build from source](docs/development.md) · [Report a problem](https://github.com/FrostByte404/StreamWindows/issues)
