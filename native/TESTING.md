# Native installer checks

Installer 1.1.1 includes plugin 1.1.1. The workflow checks startup for both macOS architectures and Windows. Live installation and call behavior require separate [manual checks](../docs/development.md#live-call-checklist).

## Build and verify

- Run `bash native/mac/test-package.sh` to exercise the build launcher with simulated Apple Silicon, Rosetta and Intel toolchains. This checks target selection without compiling Swift.

- On macOS, run `bash native/mac/package.sh` from the project root with Apple Command Line Tools installed. By default this targets only the local Mac (arm64 on Apple Silicon, x86_64 on Intel). Use `--universal` only with a toolchain that provides Swift libraries for both targets. The script produces an app with a local ad hoc signature, verifies it, constructs the UI in smoke-test mode, then writes `dist/StreamWindows-1.1.1-macOS-<arch>.zip`. The app carries its own worker and plugin source. The v1.1.1 apps use ad hoc signatures and lack Developer ID signing and notarization.
- On Windows, run `native\windows\package.cmd` from the project root. It compiles a WinForms executable with the .NET Framework compiler and constructs the form in smoke-test mode. Distribute just dist/StreamWindows-1.1.1-Windows.exe. All seven resources are embedded and unpacked under the current user’s StreamWindows runtime folder while the installer is open. The local build has no Authenticode signature.
- The native GitHub Actions workflow builds both platforms on the feature/standalone-installers branch or by manual dispatch once installed in the repository. It has read-only repository permissions. The stable release workflow remains pinned to v1.1.0 while these installers are under test.
- Run `node --test test.mjs native/test.mjs` under Node 24. Set STREAMWINDOWS_TEST_ROOT to a client source checkout containing esbuild for both optional plugin component tests. On Linux, run `python3 native/simulate.py` from the root for a simulated Mac launcher and worker run with stub tools, fake Discord files and an isolated home. No real Discord files are used.

## Installer icons

The macOS bundle includes [StreamWindows.icns](icons/StreamWindows.icns) in Resources before code signing. Its launch check loads the file named in Info.plist. Both architectures share the same icon. The Windows compiler embeds [StreamWindows.ico](icons/StreamWindows.ico) in the EXE, and the installer uses that icon for its window. Neither package needs a separate icon download.

Check Finder and the Dock on macOS, and Explorer, the title bar and the taskbar on Windows. Test at small and large icon sizes on light and dark backgrounds.

## Manual checks on both systems

1. Launch from an extracted directory with spaces. Verify Standard checks both clients without installing anything. Switch to Advanced and confirm all five tasks appear. Close the installer before confirming and verify the existing setup is unchanged.
2. In Advanced, use a test checkout and **Build only**. Verify the expected renderer under dist for Vencord or dist/desktop for Equicord. Confirm a log appears and the client installer stays closed.
3. Check detection while Discord is open and after quitting. On macOS verify the selected application contains Contents/Resources/app.asar. On Windows select the parent of app-version folders.
4. Use **Install or update** after quitting Discord. Check that the chosen source and application are visible before starting. Decline a system permission request to check failure reporting. If the build completed, retry with **Repair connection** and check that the log has no build step.
5. Repeat using the same connected source. Confirm the log reports no changes to Discord. Launch Discord and test the manager on a call.
6. On a separate test checkout, try removal with another user plugin present. Verify only the four known StreamWindows files are removed. Confirm edited sources and unrecognized files are refused. Rollback requires a known 0.3.0 backup and the current plugin.
7. Verify both normal and high-DPI layouts, log scrolling, source selection, keyboard controls and the macOS privacy shortcut. Test with Intel and Apple Silicon, and Windows x64 and ARM64 before claiming platform support.

## Windows and Equicord regression checks

1. On a scaled display, watch three streams. Pop out all and tile them. Check the seams and the outside edges. Repeat with Auto-tile on, including a display left of the primary.
2. Enable floating controls. Tile, return all, and close the manager. Open it again from the server list and with Ctrl+Alt+M. Repeat while one popout is closing.
3. Compare the mixer and floating sliders at 44%, 100% and 137%. Wait for several refreshes. Mute and restore, then verify voice volume has stayed the same.
4. Turn Auto-tile off, enable Match video shape, and open a new stream. Wait 15 seconds, resize it once by hand and check it settles without further growth.
