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

- **Focus** brings a window forward. **Pin** keeps it above other windows. **Return** puts that share back in the call.
- **Move to…** sends a window to another display. If a monitor is missing, use **Find displays** or drag a window there to make the display appear in the list.
- **Tile windows** arranges two or more windowed streams on each display. Exit fullscreen first. On macOS, keep the windows on the same Space. Your operating system may limit sizes and positioning.
- **Bring here** moves windowed shares to Discord’s monitor. Use it after disconnecting a display.

## Save a layout or a streamer default

For a repeatable setup, arrange the windows and pins, then open **Layouts**, enter a name and click **Save current**. You can store up to 24 layouts. Use **Update** to replace a saved arrangement.

Next time, watch the shares you want and choose **Apply**. StreamWindows matches streamers first and fills unused slots with other watched shares. Extra shares stay where they are. Applying a layout turns off auto-tiling and never starts watching a new stream.

To remember one person’s window across calls, choose **Set default** on their open stream. Use **Update default** to change it or **Forget** under **Layouts** to remove it. Up to 50 streamer defaults are saved. Use the manager’s **Pin** control to save the pin state consistently.

## Design a layout in v0.8.0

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

Preferences and layouts stay in the client’s local settings and data store. Saved layouts include streamer IDs, window sizes, positions and pin states. Discord handles video decoding and playback.
