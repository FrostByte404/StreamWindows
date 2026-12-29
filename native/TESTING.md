# Native installer checks

Installer v1.2.10 includes the matching plugin. The workflow checks the Windows EXE in isolation and verifies the downloaded copy. Live installation and call behavior require separate [manual checks](../docs/development.md#live-call-checklist).

## Build and verify

- On Windows, run `native\windows\package.cmd` from the project root. It compiles a WinForms executable with the .NET Framework compiler and constructs the form in smoke-test mode. Distribute just dist/StreamWindows-1.2.10-Windows.exe. All 21 resources are embedded and unpacked under the current user’s StreamWindows runtime folder while the installer is open. The local build has no Authenticode signature.
- Run `node scripts/check.mjs` on Windows with the [test dependencies](../docs/development.md#local-development-with-codex). This includes historical upgrade checks, the Windows launcher, simulated calls and both clients’ installer paths.
- The read-only installer workflow builds `StreamWindows-1.2.10-Windows.exe` on `feature/standalone-installers` and `feature/v1.2.10`. It checks the EXE without companion files and compares the downloaded artifact to the SHA-256 of the file that passed startup. Use the exact candidate commit and successful run IDs for the Windows installer and both clients before publishing. The release contains the EXE and `SHA256SUMS.txt`.

## Windows installer previews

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

Run `node scripts/check.mjs --call` for the [offline call scenarios and coverage map](../docs/development.md#simulated-discord-calls). Record simulated and live results separately. Step 9 belongs to the installer suite.

For an isolated window test, set `STREAMWINDOWS_ELECTRON` to the absolute path of a Windows x64 Electron executable and run `node scripts/check.mjs --electron`. Record the scale of each display. The test checks framed and frameless splits from each connected display without opening Discord. For frameless splits it checks the [visible edges reported by Windows](../docs/development.md#windows-electron-placement-check) separately from the Electron client rectangles.

Record the client commit, Windows version, display scaling, stream count and enabled settings. Omit names, identifiers and private media. Use the installer from the working tree. An installation from `eb6b2df` should appear as `1.1.1-test` and offer an update.

1. On a scaled display, watch three streams with no saved defaults, Remember each call off and Auto-tile off. Choose Pop out all. Check the seams and outside edges before and after Tile windows. Repeat with Auto-tile on, including a display left of the primary. Check that saved defaults still win with Auto-tile off.

    - With two windows open, pop out a third. Choose **Tile windows** before it appears. Wait up to nine seconds. Check all three slots, including a popout that takes four to five seconds to arrive.
    - Repeat with both a quick and a four-to-five-second opening. Return one open window while the third loads. The returned video must stay in the call and the remaining pair must form equal halves on the first **Tile windows** request. Check for an incorrect skip notice. A second request should leave the seam in place.
    - With **Auto-tile** off and **Snap to edges** on, drag a camera within 32 pixels of each inside corner of a share. Click the share and move and resize it. The camera should stay above it in that corner. Drag the camera away and check that it moves independently. Repeat with the camera pinned. Check that **Tile windows**, disabling snapping and returning the share release the camera without changing its pin.
    - Pin the share and open Stream Manager on the same display. Confirm the manager comes forward and gives up priority after closing or switching windows. Pin and unpin the attached camera, then detach it. Check its original pin setting.
    - Drag the camera across the share. Both cards should remain available. Close the share popout without stopping playback and pop it out again without restarting the watch.
    - Check the shared edge against a contrasting background. A matching size in Stream Manager alone does not rule out a translucent border.
    - With the camera snapped, enter and exit fullscreen on the share. The camera should follow the same corner both ways. Turn on **Match video shape** and drag one edge of the camera. It should detach and settle at the video’s aspect ratio on the first resize.
    - Apply a saved split while a watched share and the same person’s camera are still opening. Check their separate assignments and pins, then Apply again. The shared edge should stay put.
    - Save **Four-grid** on a display at 175%, switch that display to 100% and apply it to four windows. Check the outer edges and both seams for misplaced rows, gaps or overlap. Restore the previous scale.
2. Enable floating controls. Tile, return all, and close the manager. Immediately reopen from a watched video. Close and reopen with Ctrl+Alt+M outside text inputs. Repeat while one popout is closing and with floating controls disabled.
3. Open **Advanced** and verify that **StreamWindows 1.2.10** appears without a test label. Choose **Preview report** and check that `version` is `1.2.10`. Check that `build` is `SW_RENDERER_1210_RELEASE`. Choose **Windows → Find displays** and check the footer for the display count or an access message.

    Open and close the manager several times from the in-call and popout buttons on a camera and a share. Keep a second video open. Confirm both buttons still work after each close, after switching focus and after fullscreen. With **Floating controls** on, hover at the bottom and test Pin, Return and volume on the share. With it off, the launcher should still appear on pointer movement. In both views, wait 2.5 seconds and verify it fades, ignores clicks while hidden and reappears on movement or keyboard focus. Repeat in fullscreen.

    Enable **Borderless fullscreen** and **Compact bar**. In windowed mode, move the pointer anywhere over the video. The top-center handle should appear immediately, stay visible while dragging and hide 1.5 seconds after the last pointer movement. Verify clicks reach the video while the handle is hidden. Repeat with **Floating controls** off and on. Check that entering fullscreen hides the handle.

    Record whether Audio shows Auto · Discord or Auto · Connection. Compare the mixer, floating sliders and Discord stream volume at 1%, 2%, 44%, 100% and 137%. Wait for several refreshes. Try a manual change in Discord, mute, solo, restore and reconnect. Verify voice volume stays the same. Record whether a unit override was needed.
4. Turn Auto-tile off, enable Match video shape, and open one stream. Wait 15 seconds, resize it once by hand and check it settles for another 15 seconds. Repeat after minimizing and leaving fullscreen, with Reduce background checks on and off.

    While minimized, check that the card says **Minimized** and disables Move. Try Fullscreen, exit and check that the size and display picker recover. Minimize again and confirm Return still works.
5. With Floating controls and Borderless off, enter, exit and re-enter fullscreen from the manager. Repeat with Escape, then enable Borderless and repeat. Only the selected window should change. Disable the plugin and verify a manager-owned session exits while an externally started one stays open.
6. Start with three extended displays, leaving one empty. Check Find displays, then Move to… in both directions with mixed scale factors and negative origins. Disconnect a display and check the list refreshes. In Advanced diagnostics, verify desktopHelper is true after restarting Discord.
7. With Floating controls on, allow the controls to hide. Hover at the bottom center without clicking and verify all buttons are visible. Repeat after focusing the manager, pressing Tab, dragging the volume slider and switching monitors. Verify hidden controls do not accept clicks.
8. During Solo, let a muted stream reconnect. Disable audio immediately after it reconnects. Confirm the original level returns and voice is unchanged. Test Auto-open followed immediately by Return all and an unpinned layout with Pin new enabled.
9. Test upgrades from v1.2.9, v1.2.8, v1.2.7, v1.2.6, v1.2.5, v1.2.4, v1.2.3, v1.2.2, v1.2.1, v1.2.0, v1.1.5, v1.1.4, v1.1.3, the v1.1.2 release, its first release candidate and Test Builds 1 and 2, v1.1.1 and its Test Builds 3 through 6 and a failed first install. Switch from Advanced → Build only back to Standard with Discord running. Verify that Standard still requires quitting Discord before applying a build.
10. Watch someone's screen and camera together. Check for one split-window button at the upper left of each video in grid, focused and fullscreen views. Switch views without restarting playback and click the button in each view. If a button is missing, record inlineTargets and inlineButtons from Advanced diagnostics. Check that your own preview and disabled cameras have none. Open its popout and click the same button with Floating controls off, then in fullscreen. Confirm the manager opens in Discord. Turn the button off in General and verify the keyboard shortcut and stream context menu still work.
11. Pop out one person’s camera and screen share. Tile, move, pin and save each one independently. Return them and apply the saved layout. Only the share should have a volume slider. Confirm voice is unchanged. Test a camera-only call and turn Auto-open cameras on and off separately from Auto-open.

    Pin the camera from the floating controls and the share from its card. Wait for the next refresh and check that both cards and both popouts offer Unpin. Choose **Save current → Export** and verify both pin flags are true. Unpin one video and check the other stays pinned.

    In **Layouts → Design layout**, add four custom slots to an empty display. Click each one and check that each occupies its own quarter. Try adding a fifth. Check the no-room message, remove the first slot and verify the next slot fills the gap. Switch to Streams and back. Check the slots, then cancel. Start another draft, apply a two-slot template, change the selected slot and save. Verify the editor stays usable throughout and the saved layout has both slots.

    Save **Side by side** on the primary display. Move the camera to the right monitor, then apply the layout. Repeat from the left monitor and after Return all. Wait for the result and check both physical locations, display labels and outside edges. On a 2560 × 1392 work area each window should settle at 1280 × 1392. Verify Tile windows is enabled. Recheck the edges and success message after six seconds. If a move fails, check that the manager reports the failure. Try Move and Return all during placement and check that no delayed adjustment overrides them.

    Repeat from 175% and 200% displays onto a 100% primary. Check for gaps or overlap after the destination scale settles. If a window shrinks automatically, confirm the result reflects the final size. Repeat with one window covered, then minimized. A covered window should move. A minimized window should stay minimized and keep its position.

    After a successful split, shrink each window in turn from its bottom-right corner. Keep both origins fixed. Check that the failure count updates from one to two and neither window resizes again. Repeat in the opposite order. Using **Find displays** between shrinks should keep its newer message in the footer.

    After a fifth slot triggers **No room**, make space by resizing or removing a slot. The warning should clear. Repeat with Cancel and with a page switch. Save a temporary layout, cancel deletion once, then confirm deletion. Verify the list and the footer both reflect the deletion.
12. Open a camera and share, then briefly interrupt the camera connection. Confirm that an unavailable camera listing leaves its controls and fullscreen intact for up to five seconds. Confirm that switching calls or actually turning the camera off clears the old controls.
13. Choose two Move to destinations quickly. Verify the last choice wins. Repeat with a layout after the first move. Immediately use Return all during Pop out all, wait five seconds and check for late windows. Try an explicit reopen during that wait.
14. Drag both volume sliders to zero, then change the volume in Discord. Repeat while a share reconnects. Start a fresh drag after a connection change. Verify the previous connection and other streams stay untouched.
