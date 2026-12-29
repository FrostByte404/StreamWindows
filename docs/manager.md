[← StreamWindows](../README.md) · [Setup and troubleshooting](setup.md)

# Stream Manager

Join a call with a live camera or start watching someone else’s screen share. Move the pointer over a video or its popout and click the split-window icon at the upper left. It fades after 2.5 seconds of inactivity or when you move away. Move over the video again or tab to the button to reveal it. You can also right-click a watched share and choose **Stream Manager**, or use **Open Stream Manager** in the plugin’s settings.

Before joining a call, open **Streams** and choose **Design a layout** or **Find displays**. The empty view also shows your manager shortcut when shortcuts are enabled. On a narrow panel, use **Settings** beside Streams, Layouts and Audio to reach the other six pages. **Advanced** shows the plugin version.

## Default shortcuts

Click outside chat and other text fields first. To change a shortcut, open **Shortcuts**, click its binding and press the new combination. **Escape** cancels the change. Updates preserve custom bindings.

| Action | Windows |
| --- | --- |
| Stream Manager | Ctrl + Alt + M |
| Pop out all watched shares and live cameras | Ctrl + Alt + P |
| Tile windows on each display | Ctrl + Alt + G |
| Bring windows to Discord’s display | Ctrl + Alt + H |
| Return all videos to the call | Ctrl + Alt + R |
| Toggle fullscreen in a focused popout with Borderless enabled | F11 |
| Exit fullscreen or dismiss the manager | Escape |

## Organize your windows

Opening Stream Manager brings Discord forward, even if a pinned video covers it. Discord gives up this temporary priority when you close the manager or switch windows. Your video pins stay in place.

**Streams** lists the screen shares you’re watching and other participants’ live cameras. It excludes your own previews, locally disabled cameras and people with audio only. Each person’s camera and screen share have separate cards, pins, saved positions and layout assignments.

Choose **Pop out** on one card or **Pop out all** to open both kinds of video. Stream Manager also recognizes popouts opened by Discord. Cameras use Discord voice chat, so the mixer only adjusts screen shares.

When all videos are still in the call, **Pop out all** arranges two or more new windows on the same display once. It skips this step if **Remember each call** is on or a matching streamer default is enabled. **Auto-tile** continues to rearrange windows as you open and close them.

- Choose **More → Bring forward** to focus a window. **Pin** keeps it above other windows. **Return** puts that video back in the call.
- **Fullscreen** switches the selected desktop window in or out of fullscreen. Escape also exits. If the desktop helper is unavailable, Discord may require a click on **Enter fullscreen** in the popout. **Restore window** or Escape cancels that prompt.
- The display menu shows the window’s current display. Choose a different display to center the window there. **Find displays** refreshes the list, including screens with no windows. Menu numbers reflect list order. Check the resolution and coordinates when Windows numbers differ. If the helper is unavailable and display access is denied, only screens currently occupied by Discord or a stream can be listed.
- **Tile windows** arranges two or more windowed streams on each display. If you return one window while another opens, the remaining windows still tile. Exit fullscreen first. Windows may limit window sizes and positions.
- To keep a webcam over a share, turn **Auto-tile** off and enable **Windows → Snap to edges**. Drag the camera popout until two of its edges line up within 32 logical pixels of the same corner of a stream popout, then release. The camera stays above that stream and follows it when you move or resize the stream. Large cameras shrink to fit. Dragging the camera away or resizing the camera itself detaches it. If the share is pinned, the attached webcam stays above it until you detach it. Your webcam’s own **Pin** setting is preserved. This requires the desktop helper.
- **Bring here** moves windowed shares to Discord’s monitor. Use it after disconnecting a display.

## Save a layout or a streamer default

For a repeatable setup, arrange the windows and pins, then open **Layouts**, enter a name and click **Save current**. You can store up to 24 layouts. Use **Update** to replace a saved arrangement.

Next time, watch the shares you want and choose **Apply**. StreamWindows matches each camera and screen share first and fills unused slots with other available videos. Extra shares stay where they are. Applying a layout turns off auto-tiling and never starts watching a new stream.

To remember one person’s window across calls, choose **More → Set default** on their open stream. Use **Update default** to change it or **Forget** under **Layouts** to remove it. Up to 50 streamer defaults are saved. Use the manager’s **Pin** control to save the pin state consistently.

## Focus mode and the stream mixer

**Focus mode** enlarges one window and arranges the others beside it. On a portrait display, the smaller windows go below. Open two or more windowed streams on the same monitor, then choose **Focus mode** on a stream card. Switch focus by choosing another stream. **Restore windows** returns the windows to their previous sizes and positions. Other monitors and audio levels stay unchanged.

In **Audio**, turn on **Enable stream volume**. This experimental mixer works only when Discord exposes an independent connection for the watched stream. It excludes voice connections. If controls are unavailable, try **Refresh audio** or use Discord’s own stream volume.

![Audio panel with separate volume, mute and solo controls for two sample screen shares](audio.png)

- Move a slider from 0% to 200%. **Reset** sets it to 100%. **Mute** silences one share and **Restore** recalls the last positive level for that share.
- **Auto · Discord** uses Discord’s stream volume setting. Moving a slider follows the same volume curve as Discord and can persist in Discord’s settings. **Auto · Connection** uses the individual stream connection when that setting is unavailable. For an incorrect connection reading, **Gain (0–2)** treats 1 as normal and **Percent (0–200)** treats 100 as normal. The override resets on reconnect or when you disable the mixer.
- **Solo** temporarily silences other available streams. **Mute all streams** silences all available shares. **Restore mix** brings back the previous levels. Adjusting a slider ends the temporary mix. Levels changed outside the plugin and replacement connections keep their own values.
- **Save level** stores a local preference for that streamer. The next time their share connects, the mixer applies it once if the stream is audible. **Update level** replaces the preference. **Forget level** removes it. Up to 50 streamer levels are stored per signed-in account.
- The **Stream Manager** button in a popout opens the manager in the main Discord window. It works with Floating controls off. Hide it on all videos in **General → Show Stream Manager button**. The keyboard shortcut stays available.
- Turn on **Appearance → Floating controls**, then move the pointer near the bottom center of a popout or tab to its controls. The percentage tracks the same share as the mixer. The bar keeps a dark backing at low opacity. Clicks in empty space reach the video.
- With **Compact bar** on, drag the handle at the top center to move a window. It hides after 1.5 seconds without pointer movement. Move the pointer anywhere in the window to bring it back, even with **Floating controls** off.
- Click a setting’s name or press Space on its switch. **Compact bar** requires **Borderless fullscreen**. **Control opacity** requires **Floating controls**. Turning a parent off keeps your preference for next time.

## Design a layout

1. Open **Layouts → Design layout**. Choose **Find displays** to let Discord report all monitors. If your client cannot list them, drag a popout to each display first.
2. Pick a template for each screen. Try **One large + two small** for a main stream with two side views, or **Ultrawide** for a centered stream. Other choices include a single window, side by side, vertical stack and four-grid.
3. Drag a watched stream onto a slot. Dropping an assigned stream swaps the assignments. You can also select a slot and choose a stream from **Assign stream**. Leave **Any stream** for a guest. Use **Pin** for windows that should stay on top.
4. Check the slot number, display and assigned video above the controls. Use **Change template…** to replace a display’s layout. For a custom arrangement, add or remove slots, change the display, or open **Position and size** to enter the left, top, width and height in pixels. Press Enter after editing a value. Select overlapping windows from the slot list.
5. Name the layout and choose **Save layout**. Saving leaves live windows unchanged. **Apply now** moves watched streams immediately and turns off auto-tile. **Cancel** discards edits and leaves any applied changes in place.

Use **Edit / rename** to change an existing layout, **Duplicate** to create a new one, or **Update** to replace it with the current windows. To share a layout, choose **Export** and copy the selected text. It includes relative positions, display order and pins. It omits names and Discord IDs. On the other computer, select **Import**, paste the text and choose **Preview import**. Check display assignments, then give it a name and save.

![Sample layout with Alex’s share on display 1 and Sam’s share above Alex’s camera on display 2](layouts.png)

### Keep streams on the right display

Use the display menu and **More → Set default** on a popped-out stream to remember a person's display, size, position and pin. On a resolution or scaling change, StreamWindows fits the saved placement to the new work area. It identifies displays by their desktop positions, so rearranging monitors may require editing the layout.

With the desktop helper or a successful **Find displays** scan, StreamWindows checks for changes while windows are open. If you unplug a monitor, its windows move to Discord’s display. When the monitor returns, the windows move back unless you repositioned them. Fullscreen and minimized windows wait until they are movable. If Discord cannot report connected displays, use **Bring here** to recover missing windows and reapply the layout after reconnecting.

## Customize behavior

| Page | Options |
| --- | --- |
| **General** | Show the button on watched videos and popouts, pin new popouts or apply streamer defaults. Defaults take priority over call history. |
| **Appearance** | Enable **Borderless fullscreen**, then double-click the video or use the fullscreen shortcut. **Compact bar** adds a smaller drag handle. Hover near the bottom center for **Floating controls** and adjust their opacity. |
| **Windows** | Snap edges within 12 pixels, match the video’s shape after resizing, or remember up to 50 call-specific positions per account. The initial aspect ratio is 16∶9 until video dimensions load. |
| **Automation** | Use **Auto-open** for watched screen shares. **Auto-open cameras** is separate and off by default. It opens cameras as they become available. **Auto-tile** overrides saved positions and sizes. |
| **Audio** | Experimental volume and mute controls are off by default. They require a separate stream connection. If unavailable, use Discord’s stream volume. Voice chat stays separate. |
| **Advanced** | Reduce the frequency of background checks or enable **Local diagnostics** for up to 30 events in memory. Slower checks can delay snapping and recovery. |

**Restore after interruption** under **Automation** can reopen a window if viewing resumes in the same call within two minutes. If a stream ended, click **Watch** again.

After an upgrade, quit Discord completely and relaunch it so the desktop helper loads. If fullscreen still won’t start, focus the popout first. In windowed mode the title bar stays available for dragging. Alt-click Maximize for normal maximization.

Preferences and layouts stay in the client’s local settings and data store. Saved layouts include streamer IDs, window sizes, positions and pin states. Saved volume preferences include streamer IDs and levels. Discord handles video decoding and playback.

## Updates and diagnostics

Choose **Advanced → Check for updates** to compare your plugin with the latest stable release on GitHub. If the check fails, use **Releases** to check manually. Download the Windows installer and review its recommendation. StreamWindows never installs a new version in the background.

For troubleshooting, enable **Local diagnostics**, reproduce the problem, then choose **Preview report**. Review the contents before clicking **Save JSON** or copying the text. The report includes the platform, version, feature flags, counts and up to 30 recent diagnostic events. It omits streamer IDs, names, layout coordinates, audio levels, raw setup logs and file paths. Nothing is sent automatically. Turning off diagnostics clears the recorded events from memory.
