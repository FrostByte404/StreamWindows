# StreamWindows

**Watch Discord screen shares in separate windows.** Keep one stream large on your main screen, tile the others on a second monitor, and save the arrangement for your next call.

![Three shares in one Discord call arranged across two monitors, with one large stream on the left and two stacked on the right.](docs/stream-layout.svg)

StreamWindows is an independent plugin for **[Vencord](https://github.com/Vendicated/Vencord)** and **[Equicord](https://github.com/Equicord/Equicord)** on Discord desktop. These clients let you add custom plugins to Discord. StreamWindows arranges the shares you’re already watching while Discord handles playback.

## Download

**Testing v0.8.0 from this branch?** Open **Stream Manager → Layouts → Design layout** to try the [visual editor](docs/manager.md#design-a-layout-in-v080). Upgrade from an unchanged v0.7.0 build using the matching v0.8.0 installer. [Standard setup](docs/setup.md#standard-setup-in-v080) recommends an action after checking your existing build. Use **Advanced** to choose paths and tasks manually. The downloads below are the previous published release.

Choose **one** graphical installer. [Release v0.6.2](https://github.com/FrostByte404/StreamWindows/releases/tag/v0.6.2) bundles **plugin v0.5.0**. If that plugin already works for you, you can keep using it.

| Your computer | Download | Open |
| --- | --- | --- |
| Windows 10 or 11 | [Windows EXE](https://github.com/FrostByte404/StreamWindows/releases/download/v0.6.2/StreamWindows-0.6.2-Windows.exe) | Run the EXE with .NET Framework 4.8 installed. |
| macOS 12+ · Apple silicon | [Mac ZIP · arm64](https://github.com/FrostByte404/StreamWindows/releases/download/v0.6.2/StreamWindows-0.6.2-macOS-arm64.zip) | Unzip and open **StreamWindows Installer.app**. |
| macOS 12+ · Intel | [Mac ZIP · x86_64](https://github.com/FrostByte404/StreamWindows/releases/download/v0.6.2/StreamWindows-0.6.2-macOS-x86_64.zip) | Unzip and open **StreamWindows Installer.app**. |

**Which Mac?** Open the Apple menu and choose **About This Mac**. Choose Apple silicon if you see an Apple M-series chip, or Intel if you see an Intel processor.

> [!IMPORTANT]
> Setup needs **Git and internet access** to build your chosen client and connect it to Discord. The Windows installer is unsigned. The Mac apps are ad hoc signed and haven’t been notarized by Apple. All three passed [launch checks](https://github.com/FrostByte404/StreamWindows/actions/runs/49862659828). End-to-end installation with Discord still needs testing.

## Install and enable

For the published **v0.6.2** installers, follow these steps.

1. Open the installer and choose **Vencord** or **Equicord**. If you already use one, select that client. If Git is missing, click **Install Tools** on Mac or **Get Git** on Windows, finish setup and reopen the installer.
2. Under **Source**, keep **New managed copy** for a first install. For an update, select your existing client source folder. Under **Discord**, check that the installer found the copy you use.
3. Quit Discord completely with **Command + Q** on Mac or **Quit Discord** in the Windows system tray. Choose **Install or update** and click **Continue**. Review the paths before confirming.
4. Once the installer reports **Connected**, reopen Discord. In **User Settings**, open your client’s **Plugins** page and enable **StreamWindows**. Restart Discord if prompted.

[Missing Git, invalid Discord install, or permission error?](docs/setup.md) · [Updating or removing the plugin](docs/setup.md#update-repair-or-remove)

## Try it in a call

Start watching a friend’s screen share. Click the **split-window icon** in the server list to open **Stream Manager**. You can also press **Ctrl + Alt + M** on Windows or **Control + Command + M** on Mac. Click outside the chat box first.

- **Move one stream** — Click **Pop out**, then drag the window to a monitor or use **Move to…**. Choose **Pin** to keep it on top.
- **Arrange several streams** — Choose **Pop out all**, then **Tile windows** to arrange the windows on each display.
- **Save your setup** — Open **Layouts**, name the arrangement and click **Save current**. Next time, start watching those shares and click **Apply**.
- **Bring everything back** — **Bring here** moves the windows to Discord’s monitor. **Return all** puts the streams back in the call.

StreamWindows stores layouts and preferences locally, including streamer IDs and window positions. It doesn’t record streams or join calls for you.

## Guides

- [Setup and troubleshooting](docs/setup.md) covers folder selection, macOS permissions, backups and removal.
- [Stream Manager guide](docs/manager.md) covers keyboard shortcuts, per-streamer defaults, fullscreen and recovery.
- [Building from source](docs/development.md) covers the command-line installer, project files and testing.
