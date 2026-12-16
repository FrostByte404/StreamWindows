[← StreamWindows](../README.md) · [Setup and troubleshooting](setup.md)

# Stream Manager

Join a call and start watching someone else’s screen share. Click the split-window icon in the server list, right-click a watched share and choose **Stream Manager**, or use **Open Stream Manager** in the plugin’s settings.

## Default shortcuts

Click outside chat and other text fields first. To change a shortcut, open **Shortcuts**, click its binding and press the new combination. **Escape** cancels the change. Updates preserve custom bindings.

| Action | Windows | macOS |
| --- | --- | --- |
| Stream Manager | Ctrl + Alt + M | Control + Command + M |
| Pop out all watched shares | Ctrl + Alt + P | Control + Command + P |
| Tile windows on each display | Ctrl + Alt + G | Control + Command + G |
| Bring windows to Discord’s display | Ctrl + Alt + H | Control + Command + H |
| Return all shares to the call | Ctrl + Alt + R | Control + Command + R |
| Toggle fullscreen in a focused popout with Borderless enabled | F11 | Control + Command + Return |
| Exit fullscreen or dismiss the manager | Escape | Escape |

## Organize your windows

**Streams** lists the shares you’re watching in this call, excluding your own. Use **Pop out** on one share or **Pop out all**. Stream Manager also recognizes matching popouts opened by Discord.

- **Bring forward** brings a window forward. **Pin** keeps it above other windows. **Return** puts that share back in the call.
- **Move to…** sends a window to another display. If a monitor is missing, use **Find displays** or drag a window there to make the display appear in the list.
- **Tile windows** arranges two or more windowed streams on each display. Exit fullscreen first. On macOS, keep the windows on the same Space. Your operating system may limit sizes and positioning.
- **Bring here** moves windowed shares to Discord’s monitor. Use it after disconnecting a display.

## Save a layout or a streamer default

For a repeatable setup, arrange the windows and pins, then open **Layouts**, enter a name and click **Save current**. You can store up to 24 layouts. Use **Update** to replace a saved arrangement.

Next time, watch the shares you want and choose **Apply**. StreamWindows matches streamers first and fills unused slots with other watched shares. Extra shares stay where they are. Applying a layout turns off auto-tiling and never starts watching a new stream.

To remember one person’s window across calls, choose **Set default** on their open stream. Use **Update default** to change it or **Forget** under **Layouts** to remove it. Up to 50 streamer defaults are saved. Use the manager’s **Pin** control to save the pin state consistently.

## Focus mode and the stream mixer

**Focus mode** enlarges one window and arranges the others beside it. On a portrait display, the smaller windows go below. Open two or more windowed streams on the same monitor, then choose **Focus mode** on a stream card. Switch focus by choosing another stream. **Restore windows** returns the windows to their previous sizes and positions. Other monitors and audio levels stay unchanged.

In **Audio**, turn on **Enable stream volume**. This experimental mixer works only when Discord exposes an independent connection for the watched stream. It excludes voice connections. If controls are unavailable, try **Refresh audio** or use Discord’s own stream volume.

- Move a slider from 0% to 200%. **Reset** sets it to 100%. **Mute** silences one share and **Restore** recalls the last positive level for that share.
- **Solo** temporarily silences other available streams. **Mute all streams** silences all available shares. **Restore mix** brings back the previous levels. Adjusting a slider ends the temporary mix. Levels changed outside the plugin and replacement connections keep their own values.
- **Save level** stores a local preference for that streamer. The next time their share connects, the mixer applies it once if the stream is audible. **Update level** replaces the preference. **Forget level** removes it. Up to 50 streamer levels are stored per signed-in account.
- Turn on **Appearance → Floating controls** to adjust supported streams directly in each popout.

## Design a layout

1. Open **Layouts → Design layout**. Choose **Find displays** to let Discord report all monitors. If your client cannot list them, drag a popout to each display first.
2. Pick a template for each screen. Try **One large + two small** for a main stream with two side views, or **Ultrawide** for a centered stream. Other choices include a single window, side by side, vertical stack and four-grid.
3. Drag a watched stream onto a slot. Dropping an assigned stream swaps the assignments. You can also select a slot and choose a stream from **Assign stream**. Leave **Any stream** for a guest. Use **Pin** for windows that should stay on top.
4. For a custom arrangement, add or remove slots, change the display, or enter the left, top, width and height in pixels. Press Enter after editing a value. Select overlapping windows from the slot list.
5. Name the layout and choose **Save layout**. Saving leaves live windows unchanged. **Apply now** moves watched streams immediately and turns off auto-tile. **Cancel** discards edits and leaves any applied changes in place.

Use **Edit / rename** to change an existing layout, **Duplicate** to create a new one, or **Update** to replace it with the current windows. To share a layout, choose **Export** and copy the selected text. It includes relative positions, display order and pins. It omits names and Discord IDs. On the other computer, select **Import**, paste the text and choose **Preview import**. Check display assignments, then give it a name and save.

### Keep streams on the right display

Use **Move to…** and **Set default** on a popped-out stream to remember a person's display, size, position and pin. On a resolution or scaling change, StreamWindows fits the saved placement to the new work area. It identifies displays by their desktop positions, so rearranging monitors may require editing the layout.

With **Find displays** enabled for this session, StreamWindows checks for changes while windows are open. If you unplug a monitor, its windows move to Discord’s display. When the monitor returns, the windows move back unless you repositioned them. Fullscreen and minimized windows wait until they are movable. If Discord cannot report connected displays, use **Bring here** to recover missing windows and reapply the layout after reconnecting.

## Customize behavior

| Page | Options |
| --- | --- |
| **General** | Show the server-list button, pin new popouts or apply streamer defaults. Defaults take priority over call history. |
| **Appearance** | Enable **Borderless fullscreen**, then double-click the video or use the fullscreen shortcut. **Compact bar** adds a smaller drag handle. Hover near the bottom center for **Floating controls** and adjust their opacity. |
| **Windows** | Snap edges within 12 pixels, match the video’s shape after resizing, or remember up to 50 call-specific positions per account. The initial aspect ratio is 16∶9 until video dimensions load. |
| **Automation** | Open shares when you start watching or tile them as windows open and close. **Auto-tile** overrides saved positions and sizes. |
| **Audio** | Experimental volume and mute controls are off by default. They require a separate stream connection. If unavailable, use Discord’s stream volume. Voice chat stays separate. |
| **Advanced** | Reduce the frequency of background checks or enable **Local diagnostics** for up to 30 events in memory. Slower checks can delay snapping and recovery. |

**Restore after interruption** under **Automation** can reopen a window if viewing resumes in the same call within two minutes. If a stream ended, click **Watch** again.

If fullscreen won’t start, focus the popout first. In windowed mode the title bar stays available for dragging. On Windows, Alt-click Maximize for normal maximization. On macOS, the standard window buttons keep their usual behavior.

Preferences and layouts stay in the client’s local settings and data store. Saved layouts include streamer IDs, window sizes, positions and pin states. Saved volume preferences include streamer IDs and levels. Discord handles video decoding and playback.

## Updates and diagnostics

Choose **Advanced → Check for updates** to compare your plugin with the latest stable release on GitHub. If the check fails, use **Releases** to check manually. Download the installer for your system and review its recommendation. StreamWindows never installs a new version in the background.

For troubleshooting, enable **Local diagnostics**, reproduce the problem, then choose **Preview report**. Review the contents before clicking **Save JSON** or copying the text. The report includes the platform, version, feature flags, counts and up to 30 recent diagnostic events. It omits streamer IDs, names, layout coordinates, audio levels, raw setup logs and file paths. Nothing is sent automatically. Turning off diagnostics clears the recorded events from memory.
