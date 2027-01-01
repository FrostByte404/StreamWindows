# StreamWindows Tear models

These small [Tear](https://raw.githubusercontent.com/anomalyco/tear/dev/skills/tear/SKILL.md) models use the real layout, audio, video and profile modules. The host uses the repo’s fictional Discord stores. Each trial starts fresh. No live Discord session is needed.

## Run on Windows x64

From this directory, with Node 24 and npm available, install the pinned test dependencies once and run the five models. The npm script puts the local Bun binary on PATH for Tear.

```powershell
npm ci --ignore-scripts
npm run test:tear -- --runs 200 --seed 42
```

All five models should pass. For a longer search, run `npm run test:tear -- --runs 1000 --max-steps 20 --seed 2137`. The original unpatched revisions `03ae537` and `f41aa22` failed three models with seed 42. The cases below describe the original failures. Each replay should now exit 0, including the five-step case found while testing the fix.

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
