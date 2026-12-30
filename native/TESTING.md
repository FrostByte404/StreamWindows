# Native installer checks

Installer v1.3.1 includes the matching plugin. [Check the published build](../docs/compatibility.md#what-the-checks-cover) or use the steps below for a candidate. Record installer checks, simulated calls and [live tests](../docs/development.md#live-call-checklist) separately.

[Package](#build-and-verify) · [Preview and scaling](#windows-installer-previews) · [Manual setup](#manual-windows-checks) · [Call regression checklist](#windows-and-equicord-regression-checks)

## Build and verify

- From the repository root on Windows, run `native\windows\package.cmd`. It compiles a WinForms executable with the .NET Framework compiler, then constructs the form in smoke-test mode. The unsigned `dist/StreamWindows-1.3.1-Windows.exe` runs alone. It embeds 21 resources, including the 17 files in [plugin-files.txt](../plugin-files.txt). Setup extracts them under the current user’s StreamWindows runtime folder.
- Run `node scripts/check.mjs` on Windows with the [test dependencies](../docs/development.md#local-development-with-codex). This includes historical upgrade checks, the Windows launcher, simulated calls and both clients’ installer paths.
- The read-only installer workflow builds `StreamWindows-1.3.1-Windows.exe` on `feature/standalone-installers` and `feature/v1.3.1`. It checks the EXE without companion files and compares the downloaded artifact to the SHA-256 of the file that passed startup. Use the exact candidate commit and successful run IDs for the Windows installer and both clients before publishing. The release contains the EXE and `SHA256SUMS.txt`.
- For release verification, extract the EXE from the **StreamWindows-Windows** Actions archive. Hash the EXE itself. Check that the public EXE, the release workflow’s `WINDOWS_SHA256` and the [downloaded checksum](../docs/setup.md#verify-your-download) agree. Confirm startup in a folder containing only the verified EXE.

## Windows installer previews

The app icon comes from [StreamWindows.svg](icons/StreamWindows.svg). After changing the artwork, run `node native/icons/build.mjs` with the browser test tools to rebuild all ten sizes in the Windows icon. Check the title bar and logo on both themes.

Run `node native/windows/preview.mjs` from the root on a Windows desktop with Node 24, .NET Framework 4.8 and Windows SDK 10.0.19041 or newer. The command generates light and dark previews of the update, expanded repair and collapsed repair screens under `dist/previews/`. It builds a temporary copy of the form with a sample Equicord update and leaves the installed client and Windows theme alone.

Run `node native/windows/preview.mjs --displays` to check the scales currently in use on connected monitors. Each distinct scale gets a folder such as `dist/previews/125/`. The command leaves Windows display settings unchanged. For full coverage, repeat with displays set to 100%, 125%, 150%, 175% and 200%. Check the scales reported by each run because folders from earlier runs remain on disk.

The preview and packaged EXE use the same per-monitor DPI manifest. The preview checks that the monitor, window and layout agree on DPI, that one rendered pixel maps to one physical pixel, and that the heading uses the correct font size. At 100% the action divider moves from client row 370 to 371 during expanded repair and returns to 370 on collapse. At each scale these coordinates round to the nearest physical row, with halves rounded up. The line must stay one pixel thick. The package smoke test also cycles the repair form through all five sizes and checks the text, controls, selections and setup history on the return to 100%.

The preview uses Windows Graphics Capture on the offscreen form. It preserves the native title bar and rounded corners, checks the PNG dimensions against the visible window bounds, and rejects black strips along the sides or bottom. The SDK and capture code are only needed for previews.

## Installer icons

The compiler embeds [StreamWindows.ico](icons/StreamWindows.ico) in the EXE. Check the icon in Explorer, the title bar and the taskbar at small and large sizes on light and dark backgrounds.

## Interface regression checks

- Start with two client folders and check **Choose source…** opens the right client in Advanced. Cancel the picker and verify no changes. Try a missing Discord folder, missing Git and a generic scan failure. Each offers one relevant action.
- In light and dark appearances, compare a new install, upgrade and connected client. Check the installed and bundled versions, channel, **Show path** and exact build in **Details**. Only a recognized Discord loader should show **Detected**. Verify that **Open Discord** names the right settings path and labels the default manager shortcut.
- Leave Discord open, then quit and choose **Check again**. Check that the same client and installation stay selected. No install should start without a separate confirmation. A separate **Build only** checkout should still work.
- In Advanced, start with no source. Check Repair, Remove, Update client and both restore actions ask for a source first. Install and Build only must still allow a new copy. Keyboard-select two long paths, including same-named folders under different parents. Compare the visible names, copied paths and confirmation. Cancel and verify no changes.
- Check Install, Build only, Repair and Restore show the current operation without a step count. Repair skips building. Build only and Restore skip connecting. A worker exit of 21 should preserve the verified build and open **Details** for a connection retry. Exit 20 should offer a rebuild. Only show tool or permission help for the corresponding problem.
- Run `node scripts/check.mjs --appearance` with the [browser dependencies](../docs/development.md#simulated-discord-calls) for layout, keyboard, contrast and click-through checks.

## Manual Windows checks

1. Launch from an extracted directory with spaces. Verify Standard checks both clients without installing anything. Switch to Advanced and confirm all seven tasks appear. Close the installer before confirming and verify the existing setup is unchanged.
2. In Advanced, use a test checkout and **Build only**. Verify the expected renderer under dist for Vencord or dist/desktop for Equicord. Confirm a log appears and the client installer stays closed.
3. Check detection while Discord is open and after quitting. Select the parent of the app-version folders. With Equicord, check that Standard detects both archive and directory loaders. Verify that Build only blocks the running build but permits a separate checkout.
4. Use **Install or update** after quitting Discord. Check that the chosen source and application are visible before starting. Decline a system permission request to check failure reporting. If the build completed, retry with **Repair connection** and check that the log has no build step.
5. Repeat using the same connected source. Confirm the log reports no changes to Discord. Launch Discord and test the manager on a call.
6. On a separate test checkout, try removal with another user plugin present. Verify that removal deletes only the StreamWindows files listed in [plugin-files.txt](../plugin-files.txt) and leaves the other plugin intact. Confirm edited sources and unrecognized files are refused. Rollback requires a known 0.3.0 backup and the current plugin.
7. Verify both normal and high-DPI layouts, log scrolling, source selection and keyboard controls. Test on Windows x64 and ARM64 before claiming architecture support.

    On Windows, try a 1280 × 672 work area at 175% and 200%. Advanced and Rescan should be fully visible. Scroll down to the folder pickers and open setup history after a repair. Check that Choose, Locate and Open full log fit without scrolling sideways. The primary action, Details and Check for updates should stay in view. Collapse Details and move the window back to a larger display. Check that the normal layout returns. Move between two monitors at the same scaling, then back to a different scale. Confirm the buttons still repaint in both themes.

## Windows and Equicord regression checks

For Stream Manager changes, run `node scripts/check.mjs --appearance` on Windows and review any [design differences](../docs/development.md#simulated-discord-calls). With two open popouts, choose **Layouts → Design layout**. Check the percentages and pins. Edit a field on a secondary display, switch to **Templates and slots** and back, then save. Verify the windows only move when you apply a layout.

Switch between **Streams** and **Layouts** using the same header. Check that **Custom layouts** starts closed even with saved layouts and defaults. Expand it, check the spacing on all four sides, then open and close **Settings**. The list should stay open. Use **Streams** or **Escape** to go back and check that a fresh visit starts closed. Before a call, verify the two large previews and compare a saved split and camera overlay with their miniature window positions and pins.

Switch tabs quickly in both directions. Check that the purple highlight settles over the selected tab, the panel resizes smoothly and the smaller previews keep their 16:9 proportions. Repeat with Windows animation effects disabled. Tab changes should be immediate.

Open **Settings** from both tabs. Check that the background dims and the panel settles without a scrollbar flash. Switch between **General** and **Shortcuts** with the mouse and arrow keys. In a narrow window, check that the category buttons stay in their columns. Press **Escape** during opening and reopen immediately. Check that focus returns to the gear and your draft survives. With Windows animations off, categories and switches should change immediately.

With two videos, narrow the manager and check that each display selector stays beside its window controls. Open **More** on the last card using **↓**. Verify that the menu stays on screen, the rows stay put and **Escape** returns focus to the same button. Move a window to another display and check the hint when **Tile windows** becomes unavailable. With the mixer off, open **Audio settings** directly from **Streams**. Check that this leaves the mixer off. In **Shortcuts**, click **Reset shortcuts** once and press **Escape**. Verify that the bindings stay unchanged.

In the percentage editor, check that the blurred header ignores clicks and that Tab and Shift+Tab stay in the active controls. Check **Undo placement**, then use **×** or **Escape** to return to Layouts and try Settings again.

From **Streams**, dismiss the manager by clicking the dimmed background, using **×** and pressing **Escape**. It should disappear immediately and stay open if you reopen it during Discord’s exit animation. Check that the first dismissal closes Settings and that an unfinished design still prompts before discard.

Before joining a call, check that the map shows each detected display and its usable dimensions. Choose **Find displays** and verify the order. The screens should have no placement actions until video is available. Start a layout draft, open **Settings** and check that **General** opens beside the seven categories. Try the arrow keys and a switch. Press **Escape** and verify the draft survives, focus returns to the cog and the switch keeps its new value. Restore the original value.

Check the monitor map with a watched share and a camera from the same person. Choose **Open on…** for the camera, select the share by name and click a different monitor. Verify the video frames, window sizes, independent playback readings and pins. Resize a window and confirm the video dimensions reflect playback. Return a video while its popout opens, then switch pages and close the manager. Confirm no old frame or FPS value remains. Test narrow panels, light and dark themes and a display that has no windows.

Run `node scripts/check.mjs --call` for the [offline scenarios and coverage map](../docs/development.md#simulated-discord-calls). The [hosted Windows simulator](../docs/development.md#run-simulated-calls-on-github) builds and verifies Vencord and Equicord. A separate Electron app tests the plugin and each checkout’s bridge with simulated Discord events, video and audio. Check both attempts in each client report. Step 9 belongs to the separate installer suite.

For isolated placement checks, set `STREAMWINDOWS_ELECTRON` to the absolute path of a standalone Windows x64 Electron executable and run `node scripts/check.mjs --electron`. It checks framed, frameless, thin and transparent windows. Compare [painted edges, window rectangles and visible seams](../docs/development.md#windows-electron-placement-check) separately. Hidden windows cannot prove that nothing shows through a seam.

For live checks, have the tester join the call and start watching each share. Use three silent shares if possible, including a webcam from one of the same participants. Skip volume changes on audible or unapproved material. If a scenario is unavailable, record it as untested.

Record the source tag or candidate commit, client revision, Windows version, display scaling, video counts and relevant settings. Leave names, account identifiers, messages, private paths and media out of results. Use a verified release EXE for a published version and the matching package for a candidate. An installation from `eb6b2df` should appear as `1.1.1-test` and offer an update.

1. On a scaled display, watch three streams with no saved defaults, Remember each call off and Auto-tile off. Choose Pop out all. Check the seams and outside edges before and after Tile windows. Repeat with Auto-tile on, including a display left of the primary. Check that saved defaults still win with Auto-tile off.

    - With two windows open, pop out a third. Choose **Tile windows** before it appears. Wait up to nine seconds. Check all three slots, including a popout that takes four to five seconds to arrive.
    - Repeat with both a quick and a four-to-five-second opening. Return one open window while the third loads. The returned video must stay in the call and the remaining pair must form equal halves on the first **Tile windows** request. Check for an incorrect skip notice. A second request should leave the seam in place.
    - Start with both windows visible and unpinned, **Auto-tile** off and **Snap to edges** on. Drag the webcam to each inside corner of the share. Release with both edges within 32 logical pixels. Click the share, then move and resize it while keeping it large enough for the webcam. The camera should stay above the share in the same corner.
    - Drag the camera away, note its bounds and move and resize the share again. The camera should stay put. Repeat with the webcam pinned. Test three other ways to detach it, snapping it back before each one. Choose **Tile windows**, disable snapping or return the share. Each action should detach the camera and preserve its own pin.
    - With Discord itself unpinned, pin the share over part of Discord. Open Stream Manager and confirm it rises above the share. Close the manager without switching apps. The pinned share should return above Discord.
    - Reopen the manager and click another app that overlaps Discord. Check that Discord gives up priority and the other app keeps focus. Refocus Discord without reopening the manager. Verify that the manager rises above both pins. Repeat with Alt+Tab, then close the manager and confirm the same two popouts are visible with their pins unchanged.
    - With the camera attached to a pinned share, pin it on its Stream Manager card and detach it. It should remain pinned. Reattach it, unpin it on the card and confirm it stays above the share until detached. Repeat separately with Discord’s own pin control if available. Record any difference as an [external pin issue](../docs/compatibility.md#known-limitations).
    - Drag the camera across the share. Both cards should remain available. Close the share popout without stopping playback and pop it out again without restarting the watch.
    - Check the shared edge against a contrasting background. A matching size in Stream Manager alone does not rule out a translucent border.
    - With the camera snapped, enter and exit fullscreen on the share. The camera should follow the same corner both ways. Turn on **Match video shape** and drag one edge of the camera. It should detach and settle at the video’s aspect ratio on the first resize.
    - Apply a saved split while a watched share and the same person’s camera are still opening. Check their separate assignments and pins, then Apply again. The shared edge should stay put.
    - Save **Four-grid** on a display at 175%, switch that display to 100% and apply it to four windows. Check the outer edges and both seams for misplaced rows, gaps or overlap. Restore the previous scale.
2. Enable floating controls. Tile, return all, and close the manager. Immediately reopen from a watched video. Close and reopen with Ctrl+Alt+M outside text inputs. Repeat while one popout is closing and with floating controls disabled.
3. Open **Advanced** and verify that **StreamWindows 1.3.1** appears without a test label. Choose **Preview report** and check that `version` is `1.3.1`. Check that `build` is `SW_RENDERER_131_RELEASE`. Choose **Windows → Find displays** and check the footer for the display count or an access message.

    Open and close the manager several times from the in-call and popout buttons on a camera and a share. Keep a second video open. Confirm both buttons still work after each close, after switching focus and after fullscreen. With **Floating controls** on, hover at the bottom and test Pin, Return and volume on the share. With it off, the launcher should still appear on pointer movement. In both views, wait 2.5 seconds and verify it fades, ignores clicks while hidden and reappears on movement or keyboard focus. Repeat in fullscreen.

    Enable **Borderless fullscreen** and **Compact bar**. In windowed mode, move the pointer anywhere over the video. The top-center handle should appear immediately, stay visible while dragging and hide 1.5 seconds after the last pointer movement. Verify clicks reach the video while the handle is hidden. Pause for two seconds mid-drag and resume without releasing the mouse. The handle should reappear on movement. Repeat with **Floating controls** off and on. Check that entering fullscreen hides the handle.

    Check that only Streams and Layouts are top-level tabs. Open all seven pages through Settings. Check that Settings → Audio has no duplicate sliders and offers no camera controls. On Streams, use a test participant without an existing saved level to check More → Save level before and after popping out a share. Check Update level, then forget the test level from Settings → Audio. Verify Mute all streams and Restore mix on Streams.

    Record whether Audio shows Auto · Discord or Auto · Connection. Compare the mixer, floating sliders and Discord stream volume at 1%, 2%, 44%, 100% and 137%. Wait for several refreshes. Try a manual change in Discord, mute, solo, restore and reconnect. Verify voice volume stays the same. Record whether a unit override was needed.
4. Turn Auto-tile off, enable Match video shape, and open one stream. Wait 15 seconds, resize it once by hand and check it settles for another 15 seconds. Repeat after minimizing and leaving fullscreen, with Reduce background checks on and off.

    While minimized, check that the card says **Minimized** and disables Move. Try Fullscreen, exit and check that the size and display picker recover. Minimize again and confirm Return still works.
5. With Floating controls and Borderless off, enter, exit and re-enter fullscreen from the manager. Repeat with Escape, then enable Borderless and repeat. Only the selected window should change. Disable the plugin and verify a manager-owned session exits while an externally started one stays open.
6. Start with three extended displays, leaving one empty. Check Find displays, then Move to… in both directions with mixed scale factors and negative origins. Disconnect a display and check the list refreshes. In Advanced diagnostics, verify desktopHelper is true after restarting Discord.
7. With Floating controls on, allow the controls to hide. Hover at the bottom center without clicking and verify all buttons are visible. Repeat after focusing the manager, pressing Tab, dragging the volume slider and switching monitors. Verify hidden controls do not accept clicks.
8. On silent test shares, set three different levels (44%, 100% and 137%). Choose **Solo** on the first share, then **Restore mix**. Check that each original level returns. During a second Solo, let a muted stream reconnect. Disable audio immediately after it reconnects. Confirm the original level returns and voice is unchanged. Test Auto-open followed immediately by Return all and an unpinned layout with Pin new enabled.
9. Test upgrades from v1.3.0, v1.2.12, v1.2.11, v1.2.10, v1.2.9, v1.2.8, v1.2.7, v1.2.6, v1.2.5, v1.2.4, v1.2.3, v1.2.2, v1.2.1, v1.2.0, v1.1.5, v1.1.4, v1.1.3, the v1.1.2 release, its first release candidate and Test Builds 1 and 2, v1.1.1 and its Test Builds 3 through 6 and a failed first install. Switch from Advanced → Build only back to Standard with Discord running. Verify that Standard still requires quitting Discord before applying a build.
10. Watch someone's screen and camera together. Check for one split-window button at the upper left of each video in grid, focused and fullscreen views. Switch views without restarting playback and click the button in each view. If a button is missing, record inlineTargets and inlineButtons from Advanced diagnostics. Check that your own preview and disabled cameras have none. Open its popout and click the same button with Floating controls off, then in fullscreen. Confirm the manager opens in Discord. Turn the button off in General and verify the keyboard shortcut and stream context menu still work.
11. Pop out one person’s camera and screen share. Tile, move, pin and save each one independently. Return them and apply the saved layout. Only the share should have a volume slider. Confirm voice is unchanged. Test a camera-only call and turn Auto-open cameras on and off separately from Auto-open.

    Pin the camera from the floating controls and the share from its card. Wait for the next refresh and check that both cards and both popouts offer Unpin. Choose **Layouts → Custom layouts → Save current → Export** and verify both pin flags are true. Unpin one video and check the other stays pinned.

    With a watched share and webcam, open **Layouts** and select a display. Check **Side by side** and **Camera over stream** are available before you save anything. Try each corner with **Snap to edges** off. Verify the preview and the actual camera agree, the camera stays above the share as it moves and resizes, and dragging the camera away detaches it. Reapply the overlay, then switch the pair to **Side by side**. Verify an automatic camera pin clears and a manual pin survives. Check that a third window stays in place.

    In **Layouts → Design layout**, add four custom slots to an empty display. Click each one and check that each occupies its own quarter. Try adding a fifth. Check the no-room message, remove the first slot and verify the next slot fills the gap. Switch to Streams and back. Check the slots, then cancel. Start another draft, apply a two-slot template, change the selected slot and save. Verify the editor stays usable throughout and the saved layout has both slots.

    In **Layouts**, use Tab and Space to pick each camera corner. Check that the menu follows the preview and no window moves before Apply. Put a third popout on the destination display. Confirm the warning names it and clears when you select an empty display. Apply **Side by side** over a resized camera overlay, then choose **Undo placement**. Check the size, corner and pin. Repeat with a manually unpinned camera and with a maximized video. Repeat with the camera in the call and confirm Undo returns just the camera. Return and reopen a video after applying a layout and verify Undo cannot close its replacement.

    Resize the camera after a split, unpin it and focus another window. Its outer border should follow Windows accent settings. Check that live previews have neutral letterboxing, switch back to artwork when playback stops and remain distinct when one person shares both videos. Disconnect the selected display and confirm that both layout actions wait for a new destination.

    Save **Side by side** on the primary display. Move the camera to the right monitor, then apply the layout. Repeat from the left monitor and after Return all. Wait for the result and check both physical locations, display labels and outside edges. On a 2560 × 1392 work area each window should settle at 1280 × 1392. Verify Tile windows is enabled. Recheck the edges and success message after six seconds. If a move fails, check that the manager reports the failure. Try Move and Return all during placement and check that no delayed adjustment overrides them.

    Repeat from 175% and 200% displays onto a 100% primary. Check for gaps or overlap after the destination scale settles. If a window shrinks automatically, confirm the result reflects the final size. Repeat with one window covered, then minimized. A covered window should move. A minimized window should stay minimized and keep its position.

    After a successful split, shrink each window in turn from its bottom-right corner. Keep both origins fixed. Check that the failure count updates from one to two and neither window resizes again. Repeat in the opposite order. Using **Find displays** between shrinks should keep its newer message in the footer.

    After a fifth slot triggers **No room**, make space by resizing or removing a slot. The warning should clear. Repeat with Cancel and with a page switch. Save a temporary layout, cancel deletion once, then confirm deletion. Verify the list and the footer both reflect the deletion.
12. Open a camera and share, then briefly interrupt the camera connection. Confirm that an unavailable camera listing leaves its controls and fullscreen intact for up to five seconds. Confirm that switching calls or actually turning the camera off clears the old controls.
13. Choose two Move to destinations quickly. Verify the last choice wins. Repeat with a layout after the first move. Immediately use Return all during Pop out all, wait five seconds and check for late windows. Try an explicit reopen during that wait.
14. Drag both volume sliders to zero, then change the volume in Discord. Repeat while a share reconnects. Start a fresh drag after a connection change. Verify the previous connection and other streams stay untouched.

## Record the result

For each scenario, note the step, environment, expected result, observed result and whether it passed, failed or was skipped. For a placement failure include the display scales and visible edges. For a pin failure include the control used and whether the webcam was attached. Restore temporary test settings and leave any pre-existing layouts intact.
