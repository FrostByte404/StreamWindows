[← StreamWindows](../README.md) · [Setup and troubleshooting](setup.md)

# Stream Manager

Join a call with a live camera or start watching someone else’s screen share. Move the pointer over a video or its popout and click the split-window icon at the upper left. It fades after 2.5 seconds of inactivity or when you move away. Move over the video again or tab to the button to reveal it. You can also right-click a watched share and choose **Stream Manager**, or use **Open Stream Manager** in the plugin’s settings.

Before joining a call, open **Streams** to see the detected displays. The numbers below each screen show the usable work area in logical pixels, accounting for Windows scaling and the taskbar. Choose **Find displays** to refresh the map or **Design a layout** to plan your windows. When a live camera or watched share appears, you can select a display on the map to open it there.

Stream Manager has two tabs, **Streams** and **Layouts**. The **Settings** cog opens **General** from either tab or the full **Templates and slots** editor. Choose from seven categories on the left, or above the controls in a narrow window. Use the arrow keys to switch categories. Changes apply immediately. Press **Escape** or click the panel’s **×** to return to your previous view, including any unfinished layout. **Advanced** shows the plugin version.

[Shortcuts](#default-shortcuts) · [Webcam snapping](#snap-a-webcam-to-a-share) · [Popout controls](#popout-controls) · [Layouts](#save-a-layout-or-a-streamer-default) · [Audio](#focus-mode-and-the-stream-mixer) · [Diagnostics](#updates-and-diagnostics)

## Default shortcuts

Click outside chat and other text fields first. To change a shortcut, open **Shortcuts**, click its binding and press the new combination. **Escape** cancels the change. Updates preserve custom bindings.

To restore the original bindings, choose **Reset shortcuts** and confirm with **Reset all shortcuts**. Press **Escape** to keep your current bindings.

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

If pinned videos cover Discord, open Stream Manager from a popout or press **Ctrl + Alt + M** with Discord focused. While the manager is open, focusing Discord brings it above overlapping pinned popouts. Discord can also cover the taskbar. Switch to another window or close the manager to release that priority. The videos stay open with their pins unchanged.

**Streams** lists the screen shares you’re watching and other participants’ live cameras. It excludes your own previews, locally disabled cameras and people with audio only. Each person’s camera and screen share have separate cards, pins, saved positions and layout assignments.

Click the name on a card to select it. The highlighted monitor shows where its window is now. Click another monitor to move it there. The map orders monitors from left to right and keeps the display numbers from the menu. For a video still in the call, use the map or **Open on…** to open its window on a specific display.

The monitor map shows up to four previews per display and counts any others. Visible previews on **Streams** and **Layouts** target 30 FPS. Slower feeds keep their own pace. The FPS shown on a card measures the video playing in Discord. When a frame is unavailable, a landscape represents a share and a webcam represents a camera. The manager stops sampling hidden previews. It never saves frames to disk or sends them to reports or other services.

Hover over **Screen share** or **Camera** for the window size. The line below shows the video resolution and frames per second (FPS) played on your computer. The manager updates the average about once a second and excludes dropped frames. This average can hide brief stalls. A dash means the frame rate is still being measured or Discord has no counter. **Video stats unavailable** means the manager could not identify a single ready video. Try grid view or pop out the video.

Choose **Pop out** on one card or **Pop out all** to open both kinds of video. Stream Manager also recognizes popouts opened by Discord. Cameras use Discord voice chat, so the mixer only adjusts screen shares.

While a window opens, choose **Cancel** on its card to stop it. Other cards stay available. For more actions, click the three dots on a card or focus them and press **↓**. Use **↑** and **↓** to move between actions. **Escape** closes the menu first.

**Pop out all** can arrange a fresh group once, even with **Auto-tile** off. It skips that first arrangement if **Remember each call** is on or if a matching streamer default is enabled. **Automation → Auto-tile** keeps rearranging windows as you open and close them.

- Choose **More → Bring forward** to focus a window. **Pin** keeps it above other windows, even after you minimize and restore it. A pinned window can cover the Windows taskbar. Move it clear or choose **Unpin** to reach the taskbar. **Return** puts that video back in the call.
- **Fullscreen** switches the selected desktop window in or out of fullscreen. Escape also exits. If the desktop helper is unavailable, Discord may require a click on **Enter fullscreen** in the popout. **Restore window** or Escape cancels that prompt.
- The display menu shows the window’s current display. Choose a different display to center the window there. **Find displays** refreshes the list, including screens with no windows. Menu numbers reflect list order. Check the resolution and coordinates when Windows numbers differ. If the helper is unavailable and display access is denied, only screens currently occupied by Discord or a stream can be listed.
- **Tile windows** arranges videos on each display separately. It becomes available when two or more windows can fit on the same display. Restore minimized windows and exit fullscreen first. If the grid is too small, move a video to another monitor or return one to the call. If you return one while another opens, the remaining pair can still tile.
- **Bring here** moves windowed videos to Discord’s monitor. Use it after disconnecting a display.

## Snap a webcam to a share

1. Open the webcam and the screen share in separate windows. They can belong to the same person. Exit **Focus mode** and fullscreen. Turn off **Automation → Auto-tile** and enable **Windows → Snap to edges**.
2. Drag the **webcam** over the share. Release when the webcam’s two nearest edges are within **32 logical pixels** of the same inside corner. All four corners work. Ordinary edge snapping uses **12 pixels**.
3. Move or resize the share. The camera stays above the share, follows the corner and shrinks if needed. Drag the camera away or resize it to detach. Returning just the share leaves the camera open.

Snapping requires the desktop helper. If nothing snaps, exit fullscreen, restore both windows and check [desktop helper troubleshooting](setup.md#the-manager-is-missing-or-empty).

**If the share is pinned**, the attached webcam temporarily stays above it. Set the webcam’s own **Pin** or **Unpin** from its Stream Manager card. Changing it outside StreamWindows can drop the camera behind the share or lose the new pin when you detach. If that happens, drag the camera away, set its pin in the manager, then snap it back.

## Popout controls

| Where | How to use it |
| --- | --- |
| Upper left | The split-window button opens Stream Manager in Discord. It fades after 2.5 seconds. Move over the video or tab to the button to show it. **General → Show Stream Manager button** hides or shows it on every video. |
| Top center | Turn on **Appearance → Borderless fullscreen** and **Compact bar**. In windowed mode, drag the handle to move the window. It hides after 1.5 seconds without movement. Move the pointer anywhere in the window to reveal it. |
| Bottom center | Enable **Appearance → Floating controls**. Move the pointer anywhere along the bottom edge or tab to the controls. A brief overshoot keeps the bar visible for 300 ms. Use **Control opacity** to adjust them. The volume slider appears for eligible shares when the mixer is enabled. |

Turning off **Floating controls** leaves the launcher and compact handle available. Hidden controls let clicks through to the video. Click a setting’s name or press Space on its switch. Turning off a parent setting preserves the child setting for next time.

## Save a layout or a streamer default

For a repeatable setup, arrange the windows and pins, then open **Layouts → Custom layouts**, enter a name and click **Save current**. You can store up to 24 layouts. Use **Update** to replace a saved arrangement.

Each saved layout shows a miniature of its window positions across the saved displays. An accent outline marks pinned windows. These previews use illustrations, so they work before a call without storing any video frames.

Next time, start watching the shares you want, then choose **Apply**. StreamWindows matches saved camera and share assignments first. It fills unused slots with other available videos and leaves extras in place. Applying a layout turns off **Auto-tile**. It never starts watching a new share.

To remember one person’s window across calls, choose **More → Set default** on their open stream. Use **Update default** to change it. To remove it, open **Layouts**, choose **Forget** and confirm with **Remove default**. Up to 50 streamer defaults are saved. Use the manager’s **Pin** control to save the pin state consistently.

## Focus mode and the stream mixer

**Focus mode** enlarges one window and arranges the others beside it. On a portrait display, the smaller windows go below. Open two or more windowed streams on the same monitor, then choose **More → Focus mode** on a video card. Switch focus by choosing another stream. **Restore windows** returns the windows to their previous sizes and positions. Other monitors and audio levels stay unchanged.

In **Settings → Audio**, turn on **Enable stream volume**. You can also open **Audio settings** directly from **Streams** when a share is present and no mixer controls are available. This experimental mixer works only when Discord exposes an independent connection for the watched stream. It excludes voice connections. If controls are unavailable, try **Refresh audio** or use Discord’s own stream volume.

![Audio settings with connection units for two shares and a saved volume level](audio.png)

- On **Streams**, the mark on each share’s slider shows 100%. Click the percentage to reset it to 100%. **Mute** silences one share and **Restore** recalls its last positive level.
- The usual range is 0–200%. With **VolumeBooster** enabled, **Auto · Discord** follows the configured multiplier on both the card and the floating slider. A 2× multiplier allows up to 400%. If the multiplier is unavailable, a boosted Discord reading can extend the range for that connection. A saved level above the available range is skipped.
- Lowering the limit leaves a higher Discord volume unchanged. The percentage shows the current volume and the slider stops at the new limit. If you mute a share above that limit, choose a supported level with the slider or raise the limit before using **Restore**.
- **Auto · Discord** uses Discord’s stream volume setting. Moving a slider follows the same volume curve as Discord and can persist in Discord’s settings. **Auto · Connection** uses the individual stream connection when that setting is unavailable. For an incorrect connection reading, **Gain (0–2)** treats 1 as normal and **Percent (0–200)** treats 100 as normal. The override resets on reconnect or when you disable the mixer.
- **Solo** temporarily silences other available streams. **Mute all streams** silences all available shares. **Restore mix** brings back the previous levels. Adjusting a slider ends the temporary mix. It also ends, with a notice, when a share is added, leaves or reconnects. If a muted share drops out, its level returns when it reconnects within two minutes. Levels changed outside the plugin and replacement connections keep their own values. If a notice says a stream may still be silent, move its volume slider in Discord or watch it again.
- On a share, **More → Save level** stores a local preference for that streamer. The next time their share connects, the mixer applies it once if the stream is audible. **Update level** replaces the preference. To remove it, choose **Settings → Audio → Forget level** and confirm with **Remove level**. Each account can store up to 50 levels.

## Choose a built-in layout

Open **Layouts** and choose a display. The two built-in layouts work without a saved layout. Applying either turns off **Auto-tile**.

- **Side by side** gives two videos equal halves of the display. Choose which video goes on the left and which goes on the right.
- **Camera over stream** fills the display’s work area with the share and pins a smaller webcam over it. Choose the share, camera and one of the four inside corners. The default is **Bottom right**. With the desktop helper, the camera follows the share when you move or resize it, even with **Snap to edges** off. Drag the camera away to detach it.

Choose a corner directly in the preview or use the **Camera corner** menu. Use Tab and Enter or Space to choose a corner by keyboard. The previews use video already playing in Discord. If a source is unavailable or ambiguous, its illustration stays visible. Previewing does not move windows. A warning names other popouts this layout may cover.

![The Layouts panel with Side by side and Camera over stream](builtins.png)

If you unplug the selected display, choose a new destination before applying a layout. Choose **Streams** or press **Escape** to leave the **Layouts** tab. In the percentage editor, the header is inactive until you press **Escape** or use the editor’s **×**. **Undo placement** remains available after applying a layout.

Choose **Undo placement** in **Streams** or **Layouts** to restore the last arrangement, including pins, maximized windows and camera attachments. This returns only videos the layout opened. Saved layouts stay intact. Finish opening windows and exit Focus mode before applying if you want to undo a move.

Switching the same camera to **Side by side** removes the automatic pin. A pin you set yourself stays on. For a different arrangement, choose **Design layout**.

## Design a layout

Open **Layouts → Design layout**. With open windows, the editor starts from their current positions and pins when all can be measured. Each row lets you change the display, left and top offsets, width, height and pin. Enter percentages of the display’s usable area and press Enter or move to another field. Values below 0 or above 100 use the nearest limit. Slots stay on their display and at least 180 × 100 pixels. **Save layout** keeps your windows in place. **Apply now** moves them.

Choose **Templates and slots** for pixel controls and additional windows. Before a call, the editor opens these tools directly. **Percentages** returns to the table once you have a slot.

1. Choose **Find displays** to let Discord report all monitors. If your client cannot list them, drag a popout to each display first.
2. Pick a template for each screen. Try **One large + two small** for a main stream with two side views, or **Ultrawide** for a centered stream. Other choices include a single window, side by side, vertical stack and four-grid.
3. Drag a watched stream onto a slot. Dropping an assigned stream swaps the assignments. You can also select a slot and choose a stream from **Assign stream**. Leave **Any stream** for a guest. Use **Pin** for windows that should stay on top.
4. Check the slot number, display and assigned video above the controls. Use **Change template…** to replace a display’s layout. For a custom arrangement, add or remove slots, change the display, or open **Position and size** to enter the left, top, width and height in pixels. Press Enter or move to another field to apply a value. Select overlapping windows from the slot list.
5. Name the layout and choose **Save layout**. Saving leaves live windows unchanged. **Apply now** moves watched streams immediately and turns off auto-tile. **Cancel** discards edits and leaves any applied changes in place.

**Custom layouts** starts closed each time you enter **Layouts**. Expand it to see saved layouts and streamer defaults. Saving a design opens the list automatically.

Use **Edit / rename** to change an existing layout, **Duplicate** to create a new one, or **Update** to replace it with the current windows. To share a layout, choose **Export** and copy the selected text. It includes relative positions, display order and pins. It omits names and Discord IDs. On the other computer, select **Custom layouts → Import**, paste the text and choose **Preview import**. Check display assignments, then give it a name and save.

![Sample layout with Alex’s share on display 1 and Sam’s share above Alex’s camera on display 2](layouts.png)

### Keep streams on the right display

Use the display menu and **More → Set default** on a popped-out stream to remember a person's display, size, position and pin. On a resolution or scaling change, StreamWindows fits the saved placement to the new work area. It identifies displays by their desktop positions, so rearranging monitors may require editing the layout.

With the desktop helper or a successful **Find displays** scan, StreamWindows checks for changes while windows are open. If you unplug a monitor, its windows move to Discord’s display. When the monitor returns, the windows move back unless you repositioned them. If you moved one within a few seconds of disconnecting the monitor, it may still go back. Fullscreen and minimized windows wait until they are movable. If Discord cannot report connected displays, use **Bring here** to recover missing windows and reapply the layout after reconnecting.

## Customize behavior

| Page | Options |
| --- | --- |
| **General** | Show the button on watched videos and popouts, pin new popouts or apply streamer defaults. Defaults take priority over call history. |
| **Appearance** | Enable **Borderless fullscreen**, then double-click the video or use the fullscreen shortcut. **Compact bar** adds a smaller drag handle. Hover along the bottom edge for **Floating controls** and adjust their opacity. |
| **Windows** | Snap edges within 12 pixels, match the video’s shape after resizing, or remember up to 50 call-specific positions per account. The initial aspect ratio is 16∶9 until video dimensions load. |
| **Automation** | Use **Auto-open** for watched screen shares. **Auto-open cameras** is separate and off by default. It opens cameras as they become available. **Auto-tile** overrides saved positions and sizes. |
| **Audio** | Experimental volume and mute controls are off by default. They require a separate stream connection. If unavailable, use Discord’s stream volume. Voice chat stays separate. |
| **Shortcuts** | Change the six key bindings, turn main-window shortcuts on or off, or reset them to their defaults. |
| **Advanced** | Reduce the frequency of background checks or enable **Local diagnostics** for up to 30 events in memory. Slower checks can delay snapping and recovery. |

**Restore after interruption** under **Automation** can reopen a window if viewing resumes in the same call within two minutes. Fullscreen and minimized windows reopen at their last normal size and position. If a stream ended, click **Watch** again.

After an upgrade, quit Discord completely and relaunch it so the desktop helper loads. If fullscreen still won’t start, focus the popout first. In windowed mode the title bar stays available for dragging. Alt-click Maximize for normal maximization.

StreamWindows saves your account profile and window history in a separate database on this device. These records can include participant and call IDs, positions, pins, layout names and stream levels. New records stay out of Equicord’s default settings sync. Discord handles video decoding and playback.

After an upgrade, StreamWindows reads older data until you save a new copy on this device. It keeps the old records for recovery. If you enable client sync, it can include those older records, settings shown by the client and an account ID kept temporarily during settings recovery. Saving or forgetting a level on this device does not erase an older copy from another store or cloud backup. Export any layouts you want to transfer before changing devices. Older versions can’t read the new records, so [export your layouts before restoring v1.3.0](setup.md#before-you-restore-v130).

## Updates and diagnostics

Choose **Advanced → Check for updates** to compare your plugin with the latest stable release on GitHub. If the check fails, use **Releases** to check manually. [Update through your original installation method](setup.md#updating-streamwindows). StreamWindows never installs a new version in the background.

For troubleshooting, enable **Local diagnostics**, reproduce the problem, then choose **Preview report**. Review the contents before clicking **Save JSON** or copying the text. The report includes the platform, version, feature flags, counts and up to 30 recent diagnostic events. It omits streamer IDs, names, layout coordinates, audio levels, raw setup logs and file paths. Nothing is sent automatically. Turning off diagnostics clears the recorded events from memory.

For a missing button, compare `inlineTargets` with `inlineButtons` and `popoutTargets` with `popoutButtons`. With **Floating controls** enabled, check `floatingBars` too. Share only the counts, relevant settings and reproduction steps in a [public issue](https://github.com/FrostByte404/StreamWindows/issues/new/choose).
