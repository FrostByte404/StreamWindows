// SPDX-License-Identifier: GPL-3.0-or-later

import * as DataStore from "@api/DataStore";

import { health, trace } from "./diagnostics";
import { activeDisplayList, awaitingFirstMeasurement, currentDisplay, delayedWindows, displaced, domOwned, expanded, focusView, frameToSave, fullScreen, isPinned, monitors, movable, moves, moveToDisplay, pendingSizes, place, placements, placeTile, positions, positionSlot, putSlot, resizeFrame, restoreWindow, scanDesktop, setPin } from "./displays";
import { attachBorderless, fullscreen, releaseFullscreen } from "./fullscreen";
import { type Area, focusAreas, grid, sameArea, type Slot, slotOwner, templateSplit, type Tile, valid } from "./layout";
import { account, currentAccount, deviceStore, generation, profile, readDevice, ready, settings } from "./profiles";
import { cancelLater, enabled, failures, feedback, invalidate, later, managerKey, notify, resetPulse, safely, scheduleSync } from "./runtime";
import { voiceChannel, watched } from "./video";
import { bounds, desktop, detached, dispatch, firstBounds, getWindow, initialized, type LayoutRequest, liveDocument, nativeWindows, type Opening, participant, pending, pinned, planned, poppedOut, rendererBounds, returning, stalePopouts, storedWindow, titleVisible, tracked, windowArea, type WindowMeasurement, workArea } from "./windowState";

let layoutTimer: number | undefined;
let tilingSerial = 0;
const openingPoll = 150, openingTimeout = 5000;
// An arrived window can still need a full mount interval after a lookup fault.
const lookupTimeout = openingTimeout * 2;

// Every window shares one timer, including position history.
export const historySaves = new Set<() => void>();
// The opening poll can finish before the document mounts.
type DisplayOpening = { opening: Opening; rejected?: boolean; restore?: () => void; };
const displayOpenings = new Map<string, DisplayOpening>();

// A new Electron popout can briefly report (0, 0) or its opener's bounds.
function provisional(area: Area) {
    return (area.left === 0 && area.top === 0) || sameArea(area, rendererBounds(window));
}

function openingPlaceholder(area: Area) {
    // With the opener on a display to the left, the requested width can
    // initially be clamped against the primary origin.
    return provisional(area) || (area.left === -area.width && workArea(window.screen).left < 0);
}

// A height-only resize can arrive between the last scan and Apply.
// The bottom resize margin should match the side margin.
function publishedFrame(state: WindowMeasurement, now: Area) {
    if (!state.area) return false;
    const side = state.area.left - now.left;
    const bottom = now.height - state.area.height;
    return now.top === state.area.top && Math.abs(bottom - side) <= 2 && resizeFrame({ ...state, observed: now });
}

// Discord may reopen a frameless split at its old Chromium outer origin,
// with the native size. Its painted border extends one DIP on three sides.
function reusedSplit(state: WindowMeasurement) {
    const { area, observed } = state;
    if (!area || state.splitBorder || !publishedFrame(state, observed)) return;
    const side = area.left - observed.left;
    return { left: area.left + side - 1, top: area.top, width: area.width + 2, height: area.height + 1 };
}

// Require two native samples to agree on the exact one-margin offset.
// A manual position needs a matching history entry. Without history only
// the painted edges of a known template can establish the original slot.
function shiftedOpening(w: Window, requested: Area, saved?: Area) {
    const first = firstBounds.get(w)?.native, state = nativeWindows.get(w);
    if (!first?.area || !state?.area || !state.screen || first === state || first.id !== state.id || first.screen !== state.screen
        || !sameArea(first.area, state.area) || !sameArea(state.observed, rendererBounds(w))) return;
    if (!openingPlaceholder(first.observed) && !sameArea(first.observed, state.observed)) return;
    const { area, screen } = state;
    const cell = reusedSplit(state);
    if (!cell) return;
    // At the primary origin, a clamped renderer can report window.open's
    // default size while both native samples already show the restored size.
    if (requested.top !== 0 && requested.top !== area.top) return;
    if (saved && !sameArea(saved, { ...area, left: cell.left + 1 })) return;
    // A gesture can retire the opening even before its bounds change.
    if (state.openingToken == null || state.openingToken !== first.openingToken) return;
    const target = templateSplit(screen, cell, !!desktop()?.dockCamera) ? cell : saved;
    if (target && titleVisible(target, [screen]))
        return { screen, state, target, margin: cell.left + 1 - area.left };
}

function confirmedOpener(w: Window, requested: Area, saved: Area) {
    const first = firstBounds.get(w)?.native, state = nativeWindows.get(w);
    if (!first?.area || !state?.area || first.id !== state.id || !sameArea(first.area, state.area)) return false;
    if (!sameArea(state.observed, rendererBounds(w))) return false;
    const cell = reusedSplit(state);
    if (cell && first !== state && sameArea(first.observed, state.observed) && sameArea(cell, saved)) return true;
    // Two matching native samples across publication also confirm a restored,
    // off-center frame. A covered renderer may stay provisional until placement.
    if (first !== state && openingPlaceholder(first.observed)) {
        if (sameArea(state.observed, requested) || sameArea(state.observed, rendererBounds(window))) return true;
    } else {
        if (!centeredOpening(w)) return false;
        // The opener's dimensions belong to the main window. Only compare
        // sizes when Chromium reported the requested popout rectangle.
        if (!sameArea(requested, rendererBounds(window)) && (Math.abs(state.area.width - requested.width) > 2
            || Math.abs(state.area.height - requested.height) > 2)) return false;
    }
    // Never pair an older native reading with a drag or resize at reply time.
    return sameArea(state.area, state.observed) || publishedFrame(state, state.observed);
}

function unchangedOpening(w: Window, before: Area, moveOnly = false) {
    const now = rendererBounds(w);
    // A restored frame can be off center. Require a native sample while
    // Chromium was still provisional, then verify that the same Electron
    // frame survived publication. A drag or resize changes that baseline.
    const first = firstBounds.get(w)?.native;
    if (first?.area && openingPlaceholder(before) && openingPlaceholder(first.observed)) {
        const state = nativeWindows.get(w);
        if (state?.area && state.id === first.id && sameArea(first.area, state.area)) {
            if (openingPlaceholder(now)) return true;
            if (publishedFrame(state, now)) return true;
        } else if (!moveOnly) return false;
    }
    // An explicit display choice preserves the current size. A grid or
    // history restore would overwrite a resize, so allow only frame rounding.
    if (before.left === now.left && before.top === now.top)
        return moveOnly || (Math.abs(before.width - now.width) <= 2 && Math.abs(before.height - now.height) <= 2);
    return provisional(before) && centeredOpening(w);
}

function centeredOpening(w: Window) {
    const screen = windowArea(w), frame = bounds(w);
    const centered = (height: number) => Math.abs(2 * (frame.top - screen.top) + height - screen.height) <= 1;
    return Math.abs(2 * (frame.left - screen.left) + frame.width - screen.width) <= 1
        && (centered(frame.height) || centered(w.innerHeight));
}

type MeasurementMode = "layout" | "display" | "history" | "opener" | "reuse" | "slot";

// Chromium can publish its real frame after the first native snapshot.
// Pair it with a fresh sample before deriving the invisible resize margins.
function refreshingFrame(w: Window, mode?: MeasurementMode) {
    const state = nativeWindows.get(w);
    if (!state?.supportsStreamWindowSplit || !state.area) return false;
    // An established window may be mid-resize when Apply captures Undo.
    // Only delay an explicit layout for a provisional opening measurement.
    if (mode === "layout" && !provisional(state.observed)) return false;
    const now = rendererBounds(w);
    const placeholder = openingPlaceholder(now) && !sameArea(now, state.area);
    // A covered popout can take longer to publish than the layout grace
    // period. Wait within the opening deadline without repeating native IPC
    // while the renderer still shows the same provisional rectangle.
    if (mode === "reuse" && placeholder && sameArea(now, state.observed)) return true;
    // Require two distinct samples, even if a native request spans several polls.
    const sampled = mode === "opener" || mode === "reuse";
    if (sameArea(now, state.observed) && (!sampled || firstBounds.get(w)?.native !== state)
        && (mode === "opener" || !placeholder)) return false;
    void scanDesktop(true);
    return true;
}

// A late store entry may first be seen at mount or by the opening poll.
function captureOpening(opening: Opening, w: Window) {
    if (firstBounds.has(w)) return;
    const { arrival } = opening;
    if (arrival && (arrival.w !== w || arrival.doc !== liveDocument(w))) return;
    firstBounds.set(w, { ...rendererBounds(w), repairOrigin: opening.repairOrigin });
}

function watchWindow(tile: Tile, w: Window) {
    const doc = w.document;
    const original = firstBounds.get(w) ?? rendererBounds(w);
    firstBounds.set(w, original);
    const removeBorderless = settings.store.borderless ? attachBorderless(w) : undefined;
    const db = "StreamWindows:v1:" + account;
    const custom = planned.get(tile.key);
    const directed = !custom && displayOpenings.get(tile.key);
    const first = !initialized.has(w);
    let alive = true, historyReady = false, restoringSplit = false;
    if (ready) initialized.add(w);
    const friend = profile.options.profiles ? profile.friends.find(x => x.owner === slotOwner(tile)) : undefined;
    if (custom || (first && friend)) {
        planned.delete(tile.key);
        const slot = custom?.slot ?? friend!;
        const apply = (position = !directed) => {
            // Explicit pinning may arrive before or after the popout document mounts.
            const target = !custom && pinned.has(tile.key) ? { ...slot, pin: pinned.get(tile.key)! } : slot;
            putSlot(tile, target, position && !settings.store.autoTile, custom?.request);
        };
        if (directed) directed.restore = () => { if (alive) apply(true); };
        if ((custom?.waiting && custom.waiting !== w) || (custom?.mounted && custom.mounted !== doc))
            custom.request?.complete(false);
        else if (custom?.request && desktop()?.split) {
            // A second popout can supersede the scan started for this one.
            // Wait for the current scan, including both sets of margins.
            const cancel = () => custom.request?.complete(false);
            afterFirstMeasurement([tile], () => alive && doc.getElementById("app-mount") ? apply() : cancel(), cancel);
        } else if (!directed && !settings.store.autoTile && desktop()?.split) {
            // Without the margins a split would fill its cell and lose the
            // border it was saved with. Pin now, then place the measured frame.
            apply(false);
            afterFirstMeasurement([tile], () => {
                const entry = tracked.get(tile.key);
                if (entry?.w === w && !entry.historyCancelled && !settings.store.autoTile && movable(w)) positionSlot(w, slot);
            }, undefined, "slot");
        } else apply();
    }
    const remember = settings.store.remember && !settings.store.autoTile && !friend;
    let last = frameToSave(w), candidate: Area | undefined, written = false;
    type Layout = Record<string, Area>;
    let initialLayout: Layout | undefined;
    const save = (force = false) => {
        if (!remember || !historyReady || restoringSplit || displayOpenings.has(tile.key) || w.closed || settings.store.autoTile || !movable(w)
            || displaced.has(w) || delayedWindows.has(w) || focusView?.originals.has(w)) return;
        const area = frameToSave(w);
        if (!valid(area) || area.left <= -30000 || area.top <= -30000) return;
        if ((!force || written) && sameArea(area, last)) {
            candidate = undefined;
            return;
        }
        // Save the first move immediately. During a continuous drag, skip
        // intermediate rectangles and flush on the first stable poll or close.
        if (!force && candidate && !sameArea(candidate, area)) {
            candidate = area;
            return;
        }
        candidate = candidate ? undefined : area;
        written = true;
        last = area;
        DataStore.update<Layout>(db, old => {
            const entries = Object.entries(old ?? initialLayout ?? {}).filter(([k]) => k !== tile.key).slice(-49);
            return { ...Object.fromEntries(entries), [tile.key]: area };
        }, deviceStore()).catch(() => { written = false; trace("Window history save failed"); });
    };
    const closing = () => save(true);
    const canRestore = () => alive && !tracked.get(tile.key)?.historyCancelled && !settings.store.autoTile;
    const repairOpening = (saved?: Area) => {
        if (!firstBounds.get(w)?.repairOrigin || !first || custom || friend || directed || !canRestore()
            || !desktop()?.split || !openingPlaceholder(original) || sameArea(original, rendererBounds(window))) return;
        restoringSplit = true;
        const finish = () => { restoringSplit = false; };
        afterFirstMeasurement([tile], ready => {
            finish();
            if (!canRestore() || !ready.length || focusView || displaced.has(w) || placements.has(w) || moves.has(w)) return;
            // A centered default can replace a clamped placeholder before
            // history resolves. Confirm both native samples before resizing.
            const token = nativeWindows.get(w)?.openingToken;
            if (saved && token != null && token === firstBounds.get(w)?.native?.openingToken
                && centeredOpening(w) && confirmedOpener(w, original, saved)) {
                const screen = monitors().find(s => titleVisible(saved, [s]));
                if (screen) return void placeTile(w, saved, screen);
            }
            const opening = shiftedOpening(w, original, saved);
            if (!opening) return;
            const destination = currentDisplay(opening.screen);
            if (!destination || !movable(w)) return;
            const { state, margin } = opening;
            const restore = desktop()?.restoreStreamWindowOrigin;
            if (!restore || state.display == null || state.openingToken == null) return;
            // A stale or rejected native correction must never fall through
            // to moveTo, which would forward the invisible margins again.
            placements.set(w, opening.target);
            void restore(state.key, state.id, state.display, state.openingToken, margin).catch(() => trace("Opening correction declined"));
        }, finish, "reuse");
    };
    if (remember) {
        const restore = (layout?: Layout) => {
            if (!canRestore() || w.closed || fullScreen(w)) return;
            if (custom || !first || focusView?.originals.has(w)) return;
            const area = layout?.[tile.key];
            if (displaced.has(w) || placements.has(w) || moves.has(w)) return;
            if (!valid(area)) return repairOpening();
            const unchanged = unchangedOpening(w, original);
            // A saved template is a painted rectangle. Restoring it through
            // resizeTo/moveTo would add Chromium's invisible margins twice.
            const api = desktop();
            const screen = api?.split && monitors().find(s => templateSplit(s, area, !!api.dockCamera));
            if (screen) {
                // The renderer can publish the opener or the restored frame
                // before history resolves. Validate it against Electron at reply.
                const confirmOpening = openingPlaceholder(original) && (!unchanged || !firstBounds.get(w)?.native);
                if (!unchanged && !confirmOpening) return;
                // Neither a poll nor a close should replace the saved split
                // with the opening frame while its measurement is pending.
                restoringSplit = true;
                const finish = () => { restoringSplit = false; };
                afterFirstMeasurement([tile], ready => {
                    finish();
                    if (!canRestore() || !ready.length || focusView || displaced.has(w)) return;
                    if (confirmOpening && !confirmedOpener(w, original, area)) return;
                    const destination = currentDisplay(screen);
                    if (destination) placeTile(w, area, destination);
                }, finish, confirmOpening ? "opener" : "history");
                return;
            }
            const native = nativeWindows.get(w)?.area;
            // A late Chromium publication can leave the clamped request
            // unchanged even after Electron has exposed the shifted frame.
            if (!unchanged || (native && openingPlaceholder(original) && native.width === area.width
                && native.height === area.height && native.top === area.top && area.left > native.left
                && area.left - native.left <= 16)) return repairOpening(area);
            if (activeDisplayList() && !titleVisible(area, monitors()))
                moveToDisplay(w, workArea(window.screen));
            else {
                const target = api?.split && monitors().find(s => titleVisible(area, [s]));
                if (target) placeTile(w, area, target);
                else place(w, area);
            }
        };
        readDevice<Layout>(db).then(layout => {
            initialLayout = layout;
            // The history read and a rejected destination can finish in either order.
            if (directed && !directed.rejected) directed.restore = () => restore(layout);
            else restore(layout);
        }).then(() => {
            if (!alive || w.closed) return;
            historyReady = true;
            last = frameToSave(w);
            // Chromium provides no reliable move event. Poll only while open.
            historySaves.add(save);
            resetPulse();
            w.addEventListener("beforeunload", closing);
        }).catch(() => trace("Window history read failed"));
    } else repairOpening();
    const exitNative = (event: KeyboardEvent) => {
        if (event.key !== "Escape" || !nativeWindows.get(w)?.full || doc.fullscreenElement || !desktop()?.fullscreen) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        void fullscreen(w);
    };
    const syncFullscreen = () => {
        if (doc.fullscreenElement !== domOwned.get(w)) domOwned.delete(w);
        if (desktop() && !doc.fullscreenElement) void scanDesktop(true);
        if (doc.fullscreenElement && expanded.has(w)) restoreWindow(w);
        scheduleSync();
    };
    const visibility = () => { void scanDesktop(true); };
    if (desktop()) {
        w.addEventListener("keydown", exitNative, true);
        doc.addEventListener("visibilitychange", visibility);
    }
    if (desktop() || settings.store.borderless || domOwned.has(w)) doc.addEventListener("fullscreenchange", syncFullscreen);
    tracked.set(tile.key, {
        tile, w, doc, syncFullscreen,
        dispose(refresh = false) {
            alive = false;
            historySaves.delete(save);
            if (!refresh && expanded.has(w)) restoreWindow(w, false);
            if (!w.closed) {
                save(!refresh);
                w.removeEventListener("beforeunload", closing);
            }
            removeBorderless?.(refresh);
            w.removeEventListener("keydown", exitNative, true);
            doc.removeEventListener("visibilitychange", visibility);
            doc.removeEventListener("fullscreenchange", syncFullscreen);
            if (!refresh) releaseFullscreen(w, doc);
        }
    });
}

export function untrack(key: string) {
    const entry = tracked.get(key);
    pinned.delete(key);
    tracked.delete(key);
    if (entry) {
        firstBounds.delete(entry.w);
        moves.delete(entry.w);
        placements.delete(entry.w);
        pendingSizes.delete(entry.w);
        positions.delete(entry.w);
        try { entry.dispose(); } catch { trace("Window closed during cleanup"); }
    }
}

// Participant, window and React mount events arrive independently. Keep
// return ownership separate from the lifetime of overlays and listeners.
type WindowIdentity = { tile: Tile; w: Window; doc: Document; };
export const unmountedWindows = new Map<string, WindowIdentity>();

// A window can arrive before Discord mounts its video. Bind Apply to the
// first window we see, even if the store and the opening poll disagree.
export function waitForMount(tile: Tile, w: Window, slot: Slot, request: LayoutRequest) {
    const plan = { slot, request, waiting: w };
    planned.set(tile.key, plan);
    later(() => {
        if (planned.get(tile.key) !== plan) return;
        planned.delete(tile.key);
        request.complete(false);
    }, failures.has("getWindow") ? lookupTimeout : openingTimeout);
}

function recordArrival(tile: Tile, w: Window, doc: Document) {
    unmountedWindows.set(tile.key, { tile, w, doc });
    const plan = planned.get(tile.key);
    if (plan?.request && !plan.waiting && !plan.mounted)
        waitForMount(tile, w, plan.slot, plan.request);
}

function originalWindow({ tile, w, doc }: WindowIdentity, channel: string | undefined) {
    return tile.channelId === channel && getWindow(tile) === w && liveDocument(w) === doc;
}

export function returnTargets(tiles: Tile[]) {
    if (!account || currentAccount() !== account) return [];
    const channel = voiceChannel();
    const targets = new Map(tiles.map(t => [t.key, t]));
    for (const { tile } of pending.values()) if (tile.channelId === channel) targets.set(tile.key, tile);
    for (const entry of [...tracked.values(), ...unmountedWindows.values()]) {
        if (!targets.has(entry.tile.key) && originalWindow(entry, channel)) targets.set(entry.tile.key, entry.tile);
    }
    return [...targets.values()];
}

// Discord sometimes leaves the RTC popout flag set after an external
// close. Never return a pending opening, a replacement or a different call.
export const closedShares = new Map<string, WindowIdentity & { after: number; missingUntil?: number; watchEnded?: boolean; }>();
let rewatched = new WeakMap<Document, number>();

export function onStreamWatch(streamKey: string) {
    // The old popout can disappear either side of STREAM_WATCH. Protect
    // just its document during the handoff, never a replacement window.
    const until = Date.now() + openingTimeout;
    for (const { tile, doc } of [...tracked.values(), ...unmountedWindows.values(), ...closedShares.values()]) {
        if (tile.camera || tile.participantId !== streamKey) continue;
        rewatched.set(doc, until);
        const closing = closedShares.get(tile.key);
        if (closing) closing.watchEnded = true;
    }
}

export function previousWatchClosing(key: string) {
    const entry = tracked.get(key) ?? unmountedWindows.get(key);
    return closedShares.get(key)?.watchEnded || (entry && (rewatched.get(entry.doc) ?? 0) > Date.now());
}

function recoverClosedShares(windows: Map<string, Window | undefined>, channel: string | undefined) {
    const now = Date.now();
    for (const [key, tile] of stalePopouts) {
        if (tile.channelId !== channel || pending.has(key) || windows.get(key) || !poppedOut(tile))
            stalePopouts.delete(key);
    }
    for (const [key, entry] of closedShares) {
        const { tile, w, after } = entry;
        const current = storedWindow(tile);
        if (tile.channelId !== channel || currentAccount() !== account || pending.has(key) ||
            (current && current !== w) || windows.get(key) || !poppedOut(tile)) {
            closedShares.delete(key);
            continue;
        }
        // Allow a short gap in stream data, but never return an unwatched share.
        if (!windows.has(key)) {
            entry.missingUntil ??= now + openingTimeout;
            if (now < entry.missingUntil) continue;
            entry.watchEnded = true;
        } else entry.missingUntil = undefined;
        // The store can drop a live window well before its actual close.
        // Use the normal status pulse to recheck after the opening grace period.
        if (!w.closed || (!entry.watchEnded && now < after)) continue;
        closedShares.delete(key);
        // A long gap can end before the old window closes. Allow a manual
        // reopen without dispatching Return on a potentially new connection.
        if (entry.watchEnded) stalePopouts.set(key, tile);
        else dispatch("CHANNEL_RTC_RETURN_PARTICIPANT", participant(tile));
        scheduleSync();
    }
}

export function trackWindows(tiles: Tile[]) {
    if (!enabled || !account) return;
    let changed = false;
    closeLateWindows();
    const windows = new Map(tiles.map(t => [t.key, getWindow(t)] as const));
    const channel = voiceChannel();
    for (const [key, entry] of unmountedWindows) {
        if (!originalWindow(entry, channel)) {
            unmountedWindows.delete(key);
            changed = true;
        }
    }
    for (const [key, entry] of tracked) {
        if (windows.get(key) === entry.w && entry.doc === liveDocument(entry.w)) continue;
        if (!entry.tile.camera && !windows.get(key) && poppedOut(entry.tile) && !pending.has(key)) {
            const { tile, w, doc } = entry;
            const now = Date.now();
            closedShares.set(key, { tile, w, doc, after: now + openingTimeout, watchEnded: (rewatched.get(doc) ?? 0) > now });
        }
        if (!windows.has(key) && originalWindow(entry, channel))
            unmountedWindows.set(key, { tile: entry.tile, w: entry.w, doc: entry.doc });
        changed = true;
        untrack(key);
    }
    recoverClosedShares(windows, channel);
    for (const t of tiles) {
        const w = windows.get(t.key);
        if (!w || tracked.has(t.key)) continue;
        const doc = liveDocument(w);
        if (!doc) continue;
        // The previous window can still be closing under this same key.
        const opening = pending.get(t.key);
        if (opening) {
            opening.arrival ??= { w, doc };
            captureOpening(opening, w);
        }
        if (!doc.getElementById("app-mount")) {
            recordArrival(t, w, doc);
            continue;
        }
        unmountedWindows.delete(t.key);
        watchWindow(t, w);
        changed = true;
    }
    if (changed) {
        trace("Open windows: " + tracked.size);
        queueTile();
    }
    if (desktop() && (changed || managerKey || tracked.size)) void scanDesktop(changed);
    return { windows, changed };
}

export function releaseWindows() {
    displayOpenings.clear();
    rewatched = new WeakMap();
    closedShares.clear();
    stalePopouts.clear();
    unmountedWindows.clear();
    for (const item of tracked.values()) {
        positions.delete(item.w);
        safely(item.dispose);
    }
    tracked.clear();
}

export function refreshWindows() {
    if (!enabled) return;
    // Rebind options on the same live window without closing its fullscreen
    // session, dropping its React root or scheduling automatic tiling.
    for (const [key, entry] of [...tracked]) {
        if (liveDocument(entry.w) !== entry.doc || getWindow(entry.tile) !== entry.w) continue;
        safely(() => entry.dispose(true));
        tracked.delete(key);
        safely(() => watchWindow(entry.tile, entry.w));
    }
    // Applying a layout turns off Auto-tile and replaces the tracked entries.
    // A first scan tied to the old entries can no longer supply their margins.
    if (awaitingFirstMeasurement()) void scanDesktop(true);
    invalidate();
    scheduleSync();
}

// Store changes can precede reconciliation by 120 ms. Capture arrival now,
// but never dispatch a close from inside Discord's store notification.
type Cancellation = {
    tile: Tile;
    until: number;
    returned: boolean;
    arrival?: { w: Window; doc: Document; };
};
export const cancelledOpens = new Map<string, Cancellation>();
export function cancelOpening(tile: Tile) {
    planned.get(tile.key)?.request?.complete(false);
    const request = pending.get(tile.key);
    const cancel = request && !getWindow(tile);
    if (cancel) request.cancelled = true;
    undoPending(tile);
    if (cancel && tile.channelId === voiceChannel() && currentAccount() === account) {
        // Allow a full return grace period even after a long Discord queue.
        const until = Math.max(Date.now(), request.deadline ?? 0) + openingTimeout;
        cancelledOpens.set(tile.key, { tile, until, returned: !poppedOut(tile) });
        scheduleSync();
    }
}

function observeCancellations() {
    if (!cancelledOpens.size) return;
    const channel = voiceChannel(), now = Date.now();
    for (const [key, item] of cancelledOpens) {
        const { tile, until, arrival } = item;
        // A fresh popout following a confirmed return belongs to the user.
        const outside = poppedOut(tile);
        if (account !== currentAccount() || channel !== tile.channelId || (!arrival && now > until)
            || (item.returned && outside)) {
            cancelledOpens.delete(key);
            continue;
        }
        if (!outside) item.returned = true;
        const w = getWindow(tile);
        if (w && !arrival) item.arrival = { w, doc: liveDocument(w)! };
    }
}
export function onWindowChange() {
    // The store can publish a new popout and its real origin within a
    // single reconciliation interval. Capture the provisional frame now.
    for (const opening of pending.values()) {
        if (!opening.repairOrigin || opening.arrival) continue;
        const w = getWindow(opening.tile);
        if (w) captureOpening(opening, w);
    }
    observeCancellations();
    scheduleSync();
}
export function onPopoutRequest(channelId: string, participantId: string) {
    const key = "DISCORD_CALL_TILE_POPOUT_" + channelId + "_" + participantId;
    const request = pending.get(key);
    if (request) request.deadline = Date.now() + openingTimeout;
    const previous = tracked.get(key) ?? unmountedWindows.get(key) ?? closedShares.get(key);
    if (previous) rewatched.delete(previous.doc);
    closedShares.delete(key);
    stalePopouts.delete(key);
    cancelledOpens.delete(key);
}
function closeLateWindows() {
    observeCancellations();
    for (const [key, { tile, arrival }] of cancelledOpens) {
        if (!arrival) continue;
        cancelledOpens.delete(key);
        if (getWindow(tile) === arrival.w && liveDocument(arrival.w) === arrival.doc)
            dispatch("POPOUT_WINDOW_CLOSE", { key });
    }
}
export function undoPending(tile: Tile) {
    planned.delete(tile.key);
    if (!pending.delete(tile.key) || getWindow(tile)) return;
    if (poppedOut(tile))
        dispatch("CHANNEL_RTC_RETURN_PARTICIPANT", participant(tile));
}

export function applyToWindow(tile: Tile, w: Window, slot: Slot, request: LayoutRequest) {
    if (!movable(w)) return request.complete(false);
    const doc = liveDocument(w);
    initialized.add(w);
    afterFirstMeasurement([tile], () => {
        if (doc !== liveDocument(w) || !doc?.getElementById("app-mount")) return request.complete(false);
        putSlot(tile, slot, true, request);
    }, () => request.complete(false));
}

// One command shares a timer and a fresh call snapshot. A later open gets
// its own deadline, even if it replaces a cancelled request for the same key.
export function createOpener(pin = false, opened?: (tile: Tile, w: Window) => void) {
    let waiting: Set<Opening>;
    return function open(tile: Tile, slot?: Slot, request?: LayoutRequest) {
        // Apply can update an existing opening even if another lookup failed.
        // Only a new popout needs to dispatch actions to Discord.
        const existing = pending.get(tile.key);
        if (!existing && (detached(tile) || health().length)) return request?.complete(false);
        if (slot) {
            const arrival = existing?.arrival;
            if (arrival && request && tracked.get(tile.key)?.doc !== arrival.doc)
                waitForMount(tile, arrival.w, slot, request);
            else planned.set(tile.key, { slot, request, mounted: arrival?.doc });
        }
        if (existing) return;
        cancelledOpens.delete(tile.key);
        stalePopouts.delete(tile.key);
        const opening = { tile, hasPlan: !!slot, repairOrigin: !settings.store.autoTile && (!opened || settings.store.remember) };
        pending.set(tile.key, opening);
        try {
            dispatch("CHANNEL_RTC_POPOUT_PARTICIPANT", participant(tile));
            dispatch("CALL_TILE_POPOUT_WINDOW_OPEN", participant(tile));
            if (opened || !settings.store.autoTile) {
                // Discord may populate the store on the next turn. Capture
                // the opening frame before a drag can precede reconciliation.
                const capture = () => {
                    if (pending.get(tile.key) !== opening) return;
                    const w = getWindow(tile);
                    if (w) captureOpening(opening, w);
                    return w;
                };
                if (!capture()) later(capture, 0);
            }
            waiting ??= new Set();
            waiting.add(opening);
            if (waiting.size === 1) later(() => verify(openingPoll), openingPoll);
        } catch (error) {
            cancelOpening(tile);
            throw error;
        }
    };
    function verify(elapsed: number) {
        // An opening poll can beat the account refresh. Give it time to
        // clear old requests, or resume if the store was briefly unavailable.
        if (currentAccount() !== account) {
            scheduleSync();
            later(() => verify(elapsed), openingPoll);
            return;
        }
        let live: Set<string> | undefined;
        for (const opening of waiting) {
            const { tile } = opening;
            const { key } = tile;
            if (pending.get(key) !== opening) {
                waiting.delete(opening);
                continue;
            }
            live ??= new Set(watched().map(t => t.key));
            const w = getWindow(tile);
            const gone = !live.has(key);
            // During a lookup fault watched() is empty even for a live video.
            // Bind a late arrival to this Apply, but let watchWindow wait
            // for its mount. A missing window keeps its original deadline.
            const interrupted = gone && failures.has("getWindow");
            if (interrupted && displayOpenings.get(key)?.opening === opening) {
                if (w) opening.arrival ??= { w, doc: liveDocument(w)! };
                if (elapsed < (w ? lookupTimeout : openingTimeout)) continue;
                displayOpenings.delete(key);
                feedback("Could not move the popout. Check again and choose a display.");
            }
            const paused = interrupted ? planned.get(key) : undefined;
            if (paused?.request?.current() && elapsed < (w ? lookupTimeout : openingTimeout)) {
                if (w && !paused.waiting && !paused.mounted) waitForMount(tile, w, paused.slot, paused.request);
                continue;
            }
            if (!w && !gone && elapsed < openingTimeout) continue;
            waiting.delete(opening);
            safely(() => {
                if (w && !tracked.has(key) && tile.channelId === voiceChannel())
                    recordArrival(tile, w, liveDocument(w)!);
                if (gone || !w) {
                    cancelOpening(tile);
                    if (gone) scheduleSync();
                    else notify("A window did not open. Try the stream's built-in popout.");
                    return;
                }
                captureOpening(opening, w);
                pending.delete(key);
                scheduleSync();
                opened?.(tile, w);
                // A failed lookup can queue Apply after watchWindow already
                // ran. Consume that slot only on the same live document.
                const plan = planned.get(key);
                if (plan?.mounted && plan.request) {
                    planned.delete(key);
                    if (liveDocument(w) === plan.mounted)
                        applyToWindow(tile, w, plan.slot, plan.request);
                    else plan.request.complete(false);
                }
                if (!opening.hasPlan) {
                    const pinNew = profile.options.pinNew && !pinned.has(key) &&
                        !(profile.options.profiles && profile.friends.some(s => s.owner === slotOwner(tile)));
                    if (pin || pinNew) setPin(tile, true);
                }
                queueTile();
            });
        }
        if (waiting.size) {
            const deadline = elapsed < openingTimeout ? openingTimeout : lookupTimeout;
            const delay = Math.min(openingPoll, deadline - elapsed);
            later(() => verify(elapsed + delay), delay);
        }
    }
}

function windowGroups(open: (Window | undefined)[]) {
    const groups = new Map<string, { area: Area; windows: Window[]; }>();
    for (const w of open) {
        if (!w || !movable(w)) continue;
        const area = windowArea(w);
        const id = [area.left, area.top, area.width, area.height].join(",");
        if (!groups.has(id)) groups.set(id, { area, windows: [] });
        groups.get(id)!.windows.push(w);
    }
    return groups.values();
}

function tileCells(area: Area, count: number) {
    if (count < 2) return [];
    const cells = grid(area, count);
    return cells.every(valid) ? cells : [];
}

// One synchronous read for the cards and group actions. Commands still
// look up the live window again when the user acts.
export function windowActions(tiles: Tile[]) {
    const outside = new Set<Tile>();
    let count = 0;
    const windows = tiles.map(tile => {
        const w = getWindow(tile);
        if (w) count++;
        if (detached(tile, w ?? null)) outside.add(tile);
        return w;
    });
    // A pending or temporarily missing video can still belong to this call.
    const canReturn = count ? !!account && currentAccount() === account : returnTargets([]).length > 0;
    let canTile = false;
    let movableCount = 0;
    const focusable = new Set<Window>();
    for (const { area, windows: group } of windowGroups(windows)) {
        movableCount += group.length;
        if (tileCells(area, group.length).length) canTile = true;
        if (focusAreas(area, group.length).length) {
            for (const w of group) focusable.add(w);
        }
    }
    return { windows, count, outside, canOpen: outside.size < tiles.length, canReturn, canTile, movableCount, focusable };
}

export function tileWindows(tiles: Tile[], quiet = false) {
    let moved = 0;
    const byWindow = new Map(tiles.map(t => [getWindow(t), t]));
    for (const { area, windows } of windowGroups([...byWindow.keys()])) {
        tileCells(area, windows.length).forEach((cell, i) => {
            const w = windows[i];
            const tile = byWindow.get(w)!;
            const keepPin = isPinned(tile, w);
            if (placeTile(w, cell, area, undefined, { count: windows.length, index: i })) {
                moved++;
                if (keepPin) setPin(tile, true);
            }
        });
    }
    if (!moved && !quiet) notify("Open at least two non-fullscreen stream windows on one monitor.");
}

// A display choice owns only this opening. Keep default pins, but defer
// automatic placement until the popout has moved or the choice is cancelled.
export function openOnDisplay(tile: Tile, move: (w: Window, restore: () => void) => void) {
    createOpener()(tile);
    const opening = pending.get(tile.key);
    if (!opening) return;
    const choice: DisplayOpening = { opening };
    displayOpenings.set(tile.key, choice);
    function finish(ready?: Tile[]) {
        if (displayOpenings.get(tile.key) !== choice) return;
        displayOpenings.delete(tile.key);
        const entry = tracked.get(tile.key);
        if (entry && ready?.length && !moves.has(entry.w)) {
            move(entry.w, () => {
                choice.rejected = true;
                choice.restore?.();
            });
        }
        if (entry) queueTile();
    }
    afterFirstMeasurement([tile], finish, finish, "display");
}

// Discord can expose a popout before tracking starts. Guard each window
// from its arrival, so a late member can join but a drag cancels the grid.
export function afterFirstMeasurement(tiles: Tile[], arrange: (ready: Tile[], partial: boolean) => void,
    cancelled?: () => void, mode: MeasurementMode = "layout") {
    const openingMove = mode === "display";
    const session = generation, serial = tilingSerial;
    const members = new Map(tiles.map(tile => [tile, pending.get(tile.key)]));
    const observed = new Map<Tile, { w: Window; unchanged: () => boolean; }>();
    let frameRetries = 3;
    // Allow the full opening timeout. Don't spend the first
    // measurement timeout while a member of the group is still opening.
    const openDeadline = Date.now() + (openingMove ? lookupTimeout : openingTimeout);
    function check(remaining: number) {
        // A newer layout replaces the previous layout as a group. Explicit
        // destinations and remembered positions belong to individual windows.
        if (!enabled || generation !== session || (mode === "layout" && serial !== tilingSerial)) return cancelled?.();
        let opening = false;
        const ready: Tile[] = [];
        for (const [tile, request] of members) {
            const current = observed.get(tile);
            // Drop only the returned window or cancelled opening. A late
            // arrival or a replacement must not inherit the old request.
            if ((current && returning.has(current.w)) || request?.cancelled) {
                members.delete(tile);
                observed.delete(tile);
                continue;
            }
            const w = getWindow(tile);
            if (openingMove && request) {
                if (request.arrival && w && (w !== request.arrival.w || liveDocument(w) !== request.arrival.doc)) return cancelled?.();
                if (pending.get(tile.key) === request && failures.has("getWindow") && Date.now() < openDeadline) {
                    opening = true;
                    continue;
                }
            }
            if (current && (current.w !== w || !current.unchanged())) return cancelled?.();
            if (!w) {
                if (pending.has(tile.key)) opening = true;
                continue;
            }
            if (!current) {
                const doc = liveDocument(w), before = rendererBounds(w);
                const placement = placements.get(w), move = moves.get(w);
                const unchangedFrame = () => {
                    if (mode === "layout" && !provisional(before)) return sameArea(before, rendererBounds(w));
                    // confirmedOpener validates both native samples and the live
                    // renderer together, even if publication beat the first scan.
                    // A default replaces whatever frame Discord opens with.
                    if (mode === "opener" || mode === "reuse" || mode === "slot") return true;
                    return unchangedOpening(w, before, openingMove);
                };
                observed.set(tile, { w, unchanged: () => liveDocument(w) === doc && unchangedFrame()
                    && placements.get(w) === placement && moves.get(w) === move });
            }
            const entry = tracked.get(tile.key);
            if ((!openingMove && !desktop()?.split) || (entry?.w === w && entry.doc === liveDocument(w))) ready.push(tile);
        }
        if (opening && Date.now() < openDeadline) later(() => check(remaining), 100);
        else if (remaining && (ready.length < observed.size || awaitingFirstMeasurement()
            || ((mode === "opener" || mode === "reuse" || frameRetries-- > 0) && ready.some(tile => refreshingFrame(observed.get(tile)!.w, mode)))))
            later(() => check(remaining - 1), 100);
        // Never move an unmounted document. A single-slot Apply must fail,
        // but a manual grid can still arrange the other ready windows.
        else if (!ready.length && cancelled) cancelled();
        else arrange(ready, ready.length < members.size);
    }
    check(40);
}

// A popout can mount before Electron reports its frame margins. Give the
// first scan time to settle, with a bounded fallback if the helper stalls.
function scheduleGrid(arrange: () => void, mounted = () => true) {
    cancelTiling();
    function check(remaining: number) {
        layoutTimer = undefined;
        const ready = mounted();
        if (remaining && (!ready || awaitingFirstMeasurement()))
            layoutTimer = later(() => check(remaining - 1), 200);
        else if (ready) arrange();
    }
    layoutTimer = later(() => check(20), 500);
}

// Chromium can publish the restored bounds before the first snapshot.
// Each reopen can reuse the previous outer origin with the native size.
// Require the entire grid to be shifted by the same whole frame margins.
function restoredGrid(windows: Window[]) {
    if (windows.length < 2 || workArea(window.screen).left >= 0) return false;
    const reference = nativeWindows.get(windows[0]);
    if (!reference?.screen || !currentDisplay(reference.screen)) return false;
    const { screen, display } = reference;
    const cells = tileCells(screen, windows.length);
    if (!cells.length) return false;
    let shift: number | undefined;
    return windows.every((w, i) => {
        const before = firstBounds.get(w), first = before?.native;
        const state = nativeWindows.get(w);
        if (!before || before.left !== -before.width || !first?.area || !first.screen || !state?.area) return false;
        if (state.id !== first.id || state.display !== display || first.display !== display ||
            !sameArea(first.screen, screen) || !sameArea(first.area, state.area)) return false;

        const { area, observed } = state;
        if (state.splitBorder || !resizeFrame(state) || !sameArea(observed, rendererBounds(w))) return false;
        if (!openingPlaceholder(first.observed) && !sameArea(first.observed, observed)) return false;
        const side = area.left - observed.left;
        const cell = cells[i];
        // A frameless split paints one DIP outside each side and the bottom.
        const offset = cell.left - (area.left - 1);
        shift ??= offset;
        return before.top === area.top && before.width === area.width && before.height === area.height &&
            observed.top === area.top && observed.height === area.height + side &&
            offset === shift && offset > 0 && offset % side === 0 && area.top === cell.top &&
            area.width + 2 === cell.width && area.height + 1 === cell.height;
    });
}

// Only a fresh batch gets an initial grid. Existing windows, personal
// defaults, restored positions and explicit layout actions take precedence.
export function initialGrid(tiles: Tile[]) {
    const session = generation, serial = tilingSerial;
    const opened = new Map<Tile, Window>();
    let frameRetries = 3;
    function arrange() {
        if (session !== generation || settings.store.autoTile || settings.store.remember || focusView) return;
        if (profile.options.profiles && tiles.some(t => profile.friends.some(s => s.owner === slotOwner(t)))) return;
        let changed = false;
        for (const [tile, w] of opened) {
            if (getWindow(tile) !== w || placements.has(w) || moves.has(w)) return;
            // Opening size corrections alone are not a manual move.
            const original = firstBounds.get(w);
            if (original && !unchangedOpening(w, original)) changed = true;
        }
        if (changed && !restoredGrid(tiles.map(t => opened.get(t)!))) return;
        tileWindows(tiles, true);
    }
    return (tile: Tile, w: Window) => {
        if (!firstBounds.has(w)) firstBounds.set(w, rendererBounds(w));
        opened.set(tile, w);
        // Apply can cancel the batch before the last window even opens.
        if (opened.size === tiles.length && serial === tilingSerial && !settings.store.remember)
            scheduleGrid(arrange, () => tiles.every(t => tracked.get(t.key)?.w === opened.get(t))
                && (frameRetries-- <= 0 || ![...opened.values()].some(w => refreshingFrame(w))));
    };
}
export function queueTile() {
    if (!settings.store.autoTile || focusView) return;
    scheduleGrid(() => {
        if (settings.store.autoTile && !focusView) tileWindows(watched().filter(t => !displayOpenings.has(t.key)), true);
    });
}

export function cancelTiling(claimed?: Iterable<Tile>) {
    if (claimed) for (const tile of claimed) {
        displayOpenings.delete(tile.key);
        const entry = tracked.get(tile.key);
        if (entry) entry.historyCancelled = true;
    }
    tilingSerial++;
    cancelLater(layoutTimer);
    layoutTimer = undefined;
}
export function resetWindows() {
    releaseWindows();
    cancelTiling();
    for (const { tile } of pending.values()) safely(() => undoPending(tile));
    pending.clear();
    cancelledOpens.clear();
}
