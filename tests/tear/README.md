# StreamWindows Tear models

These small [Tear](https://raw.githubusercontent.com/anomalyco/tear/dev/skills/tear/SKILL.md) models use the real window, layout, audio, video and profile modules. The host uses the repo’s fictional Discord stores. Each trial starts fresh. No live Discord session is needed.

## Run on Windows x64

From this directory, with Node 24 and npm available, install the pinned test dependencies once and run the ten models. The npm script puts the local Bun binary on PATH for Tear.

```powershell
npm ci --ignore-scripts
npm run test:tear -- --runs 200 --seed 42
```

All ten models should pass. For a longer search, run `npm run test:tear -- --runs 1000 --max-steps 20 --seed 2137`. The two additional regressions reproduced on `329d168`. The original unpatched revisions `03ae537` and `f41aa22` failed three models with seed 42. The cases below describe the original failures. The earlier replays for the original seven models should exit 0, including the five-step case found while testing the fix.

## Tiling and unassigned windows

[split-reopen.tear.ts](split-reopen.tear.ts) reopens individual cards with **Remember each call** off and a third camera outside a remembered split with it on. Both shifted eight pixels per reopen on `4e193f2`. The model varies the delay before creation and before Chromium publishes a position. It also checks that a manual eight-pixel drag survives. After a manual drag the extra camera must retain its size and position through both a reused origin and a centered default opening.

[playback.tear.ts](playback.tear.ts) switches among Tile, Side by side, Settings and store updates. It checks that all three fictional video elements stay mounted, placement writes stop and visible previews continue sampling within their frame budgets. Settings must suspend preview draws. The last replay below also caught a deliberately blocked third preview. Use the Windows simulator for Chromium output and a live call for actual playback timing.

```powershell
npm run test:tear -- split-reopen.tear.ts --replay tpbt1_VFBCVAEBsxiADk5zZUMDAAECAAAAAAAAAQAAAAAAAAMAAAAAF5x7mg --twice
npm run test:tear -- split-reopen.tear.ts --replay tpbt1_VFBCVAEBsxiADk5zZUMDAAACAAAAAAAAAQAAAAAAAAMAAAAAIN-MJw --twice
npm run test:tear -- split-reopen.tear.ts --replay tpbt1_VFBCVAEBF5wjsGWDy3sDAAACAAAAAAAAAQAAAAAAAwUAAAAAFjt3mg --twice
npm run test:tear -- split-reopen.tear.ts --replay tpbt1_VFBCVAEBKF0RD4F5daIDAAECAAAAAAAAAQAAAAAAAgYAAAAA5ykmbA --twice
npm run test:tear -- playback.tear.ts --replay tpbt1_VFBCVAEBKF0RD4F5daIBAAAEAAAAAJPlWsg --twice
```

## Remembered split on reopening

[remember-split.tear.ts](remember-split.tear.ts) uses a share and camera from the same fictional participant. It applies **Side by side** with **Remember each call** on, returns the pair, then reopens it. After six simulated seconds, `remembered-pair-flush` checks both painted halves of a 1024 × 720 work area.

The default model uses the fixture’s immediate desktop reply. Run `test:remember` as well when changing window placement. It delays the desktop reply until after the saved positions arrive. The share can still show the opener or already show its centered frame when that reply arrives. All three replays should restore two 512 × 720 halves. The delays control event order and do not measure Discord latency.

The same command runs `remember-origin` in [restore-origin.tear.ts](restore-origin.tear.ts). It tiles two shares once, then returns and reopens them twice with the main window on the left display. Each reopen can publish the restored frame early or late. On `da8deba`, early publication shifted both painted halves eight pixels left. Check the left edges at 0 and 1280 after each reopen, without tiling again.

On `b4a6cb5` and `d0c3bd0`, the share briefly reported the off-center main window’s bounds between its initial origin and its centered frame. StreamWindows skipped the left half and left the share at (251, 190), sized 522 × 341, matching the [hosted Vencord failure](https://github.com/FrostByte404/StreamWindows/actions/runs/53232405612/job/164848303186). The camera restored to the right half. The control skips that intermediate reading.

```powershell
npm run test:remember -- --runs 200 --seed 42
# Reuse the previous outer origin and publish the native frame early
npm run test:remember -- --test remember-origin --replay tpbt1_VFBCVAEBKF0RD4F5daIDAAABAAAAAAAAAQAAAAAAAAIAAAAAJQJseg --twice
# Off-center opener reading, then centered frame
npm run test:remember -- --test remember-split --replay tpbt1_VFBCVAEBF5wjsGWDy3sDAAABAAAAAAAAAQAAAAAAAAIAAAAARFAR3A --twice
# Centered frame published before the desktop reply
npm run test:remember -- --test remember-split --replay tpbt1_VFBCVAEDKF0RD4F5daIDAAABAAAAAAAAAQAAAAAAAgMAAAAAN9FiDw --twice
# Direct transition to the centered frame
npm run test:remember -- --test remember-split --replay tpbt1_VFBCVAEDAAAAAAAAACoDAAABAAAAAAAAAQAAAAAAAQIAAAAAOPjl7w --twice
```

## Live event replays for b4a6cb5

The standard suite above runs ten default models. Also run the following command when changing Solo or window placement. It selects two additional scenarios in the same hosts. Both reproduced on `b4a6cb5`. The capture suite and all four individual replays below should now pass.

```powershell
npm run test:captures -- --runs 20 --seed 42
```

- **Solo** · Both 70% and 44% reach the store and connection before Solo. The peer reports zero. Then the store reports the 44% amplitude at float precision and the connection reports nonzero gain again. On `b4a6cb5`, `solo-persists-after-own-slider` failed at step 6. The peer must stay silent and keep its saved 44% setting. The control delivers that repeat update before Solo. The host advances a virtual clock between observations. It makes no claim about which Discord component issued the update.
- **Reopen** · Both windows initially report x = −1278 with width 1278. In the early case, Chromium publishes the restored frame before the first native scan. On `b4a6cb5`, `reopened-pair-flush` failed at step 3 with left edges −8 and 1272. Both orders must produce edges at 0 and 1280. The control delays publication until after that scan. The fixture uses 40 and 250 ms to select the order. These delays are specific to the simulator.

Run the captured sequences and their controls individually from this directory. Keep `SW_CAPTURE` set only for these replays.

```powershell
$env:SW_CAPTURE = "1"
# Solo, then the repeat update
npm run test:tear -- solo-live.tear.ts --test solo-after-confirmation --replay tpbt1_VFBCVAEBF5wjsGWDy3sGAAABAAAAAAAAAQAAAAAAAAEAAAAAAAABAAAAAAAAAgAAAAAAAAEAAAAABIJjwQ --twice
# Repeat update, then Solo
npm run test:tear -- solo-live.tear.ts --test solo-after-confirmation --replay tpbt1_VFBCVAEDAAAAAAAAACoGAAABAAAAAAAAAQAAAAAAAAEAAAAAAAABAAAAAAABAgAAAAAAAAEAAAAA2-UXtA --twice
# Publication before the first native scan
npm run test:tear -- restore-origin.tear.ts --test clamped-reopen --replay tpbt1_VFBCVAEBKF0RD4F5daIDAAABAAAAAAABAgAAAAAAAAIAAAAARkIoTw --twice
# Publication after the first native scan
npm run test:tear -- restore-origin.tear.ts --test clamped-reopen --replay tpbt1_VFBCVAEDAAAAAAAAAAEDAAABAAAAAAABAgAAAAAAAQIAAAAA7BMt7w --twice
Remove-Item Env:SW_CAPTURE
```

## Delayed volume reading

[delayed.tear.ts](delayed.tear.ts) · `no-orphaned-solo-mute` · 5 steps shrank to 3.

Set the peer to 44%, Solo the first stream, then expose the new Discord volume reading. The connection has already applied the slider change before Solo. When the store catches up, [the mixer](../../streamWindows/audio.ts) discards the temporary mute and shows 44% while the connection remains at zero. A separate simulated card drag and Solo click also left it at zero after plugin shutdown. With immediate reads the same shutdown restored the peer. The model deliberately delays the settings read. Live timing remains unverified.

```powershell
npm run test:tear -- delayed.tear.ts --replay tpbt1_VFBCVAEBKF0RD4F5daIDAAECAAAAAAAAAgAAAAAAAQIAAAAAYEIvVg --twice
```

This second sequence ends and restarts Solo before Discord catches up. The peer should stay muted during Solo and regain the adjusted volume when the mix ends.

```powershell
npm run test:tear -- delayed.tear.ts --replay tpbt1_VFBCVAEBKF0RD4F5daIFAAECAAAAAAAAAgAAAAAAAAIAAAAAAAACAAAAAAABAgAAAAAvTLG_ --twice
```

## Solo while a connection catches up

[solo-live.tear.ts](solo-live.tear.ts) checks `solo-persists-after-own-slider` and `solo-keeps-peer-silent`. The settings store changes before the connection. Adjust the second share, Solo the first, then deliver the pending connection update. The second replay uses the 70% and 44% sequence from the live check. The host controls delivery order, so the model does not establish the timing of a particular Discord session.

```powershell
npm run test:tear -- solo-live.tear.ts --replay tpbt1_VFBCVAEBOXzfkTRZYa0DAAEDAAAAAAADBAAAAAAAAQIAAAAAhOxYTg --twice
$env:SOLO_CONTROL = "live"
npm run test:tear -- solo-live.tear.ts --replay tpbt1_VFBCVAEBF5wjsGWDy3sEAAECAAAAAAABAgAAAAAAAQIAAAAAAAECAAAAALaOxWA --twice
Remove-Item Env:SOLO_CONTROL
```

## Reopening adjacent popouts

[restore-origin.tear.ts](restore-origin.tear.ts) checks `reopened-pair-flush` in a fictional call. The host reuses Chromium’s previous horizontal coordinate with Electron’s native size. Return both windows and reopen them while the renderer still reports provisional bounds. The painted halves should share an edge at 1280 and cover the 2560 × 1392 work area. The fixed eight-pixel margin belongs to the simulated Windows frame.

```powershell
npm run test:tear -- restore-origin.tear.ts --replay tpbt1_VFBCVAEBx32qYJzE-7wDAAABAAAAAAABAgAAAAAAAQIAAAAAXTULaA --twice
```

## Single-display layout

[layout.tear.ts](layout.tear.ts) · `one-monitor-round-trip` · 7 steps shrank to 2.

Start with Side by side. Resize the display from 1920 × 1080 to 2560 × 1440 and edit the first slot’s width. Both slots still resolve to the same display. [Export](../../streamWindows/layout.ts) assigns them indices 0 and 1 because their saved display rectangles differ. Import throws `Missing display.` With a second monitor attached, a separate check moved the unedited slot to that monitor.

```powershell
npm run test:tear -- layout.tear.ts --replay tpbt1_VFBCVAEBKF0RD4F5daICAAADAAAAAAACAwAAAADh2Fyf --twice
```

## Cold login after a failed write

[profile.tear.ts](profile.tear.ts) · `new-account-stays-manual` · 6 steps shrank to 2.

Enable Auto-open for A with a failed first write of `StreamWindows:accountOptions` but a successful profile write. Cold-start as B with the same host settings and no existing B profile. [Profile loading](../../streamWindows/profiles.ts) treats the mirrored value as a legacy preference and saves Auto-open for B. This opens popouts for already watched shares. It does not start watching a share.

```powershell
npm run test:tear -- profile.tear.ts --replay tpbt1_VFBCVAEBOXzfkTRZYa0CAAMEAAAAAAABBAAAAABsENiM --twice
```

## Audio boundaries

[boundaries.tear.ts](boundaries.tear.ts) · `stream-only`

Two people share their screens and the first also has a camera on. Switch Solo between shares, try camera audio actions, or stop and resync the mixer. Only the two watched share connections may receive writes. Camera actions must preserve the mix, voice and unrelated audio must keep their levels, and stopping must restore both shares.

## Passing controls

- [mixer.tear.ts](mixer.tear.ts) exercised Solo, switching, restoring and refreshing. `solo-selection`, `solo-leaves-discord-levels` and `only-solo-mutes-peer` passed 200 runs (2,000 steps).
- The original login model without write failures passed 100 runs. The layout model before adding slot edits passed 100 runs. In a disposable copy, forcing the exported pin to false broke `pins-survive` on the first pin action. `tear test probe.tear.ts --test portable-layout --replay tpbt1_VFBCVAEBKF0RD4F5daIBAAECAAAAAOyyUDk --twice` reproduced that control failure. The copy passed 100 runs after restoring the original code. This token belongs to the temporary two-action probe.
