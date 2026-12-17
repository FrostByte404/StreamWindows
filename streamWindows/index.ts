// SPDX-License-Identifier: GPL-3.0-or-later
// StreamWindows 1.1.2 for Vencord and Equicord. Userplugin for the Electron Discord desktop client.

import { findGroupChildrenByChildId, type NavContextMenuPatchCallback } from "@api/ContextMenu";
import * as DataStore from "@api/DataStore";
import { showNotification } from "@api/Notifications";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { findByProps } from "@webpack";
import { ApplicationStreamingStore, ChannelRTCStore, closeModal, FluxDispatcher, MediaEngineStore, Menu, openModal, PopoutWindowStore, React, ReactDOM, SelectedChannelStore, UserStore } from "@webpack/common";

import { type AudioActions, type AudioTarget, type Connection, createTarget, indexConnections, type SliderWrite, type VolumeUnits } from "./audio";
import { type Area, constrain, correctedSize, displayFor, exportLayout, focusAreas, grid, importLayout, matchSlots, sameArea, scaleArea, type Slot, slotOwner, snapArea, template, type Tile, valid } from "./layout";
import { checkLayers, clearLayers, layerCounts, syncLayers } from "./overlays";
import { type Action, type Behavior, behaviorDefaults, behaviorKeys, type Command, defaults, freshProfile, isMac, keyLabel, labels, migrationKey, options, type Preset, type Profile, readProfile } from "./profiles";
import { Manager } from "./ui";
import { incompleteCameras, readTiles, reconnecting } from "./video";
import { bar, borderlessCSS, bounds, desktop, type DesktopWindow, grip, measureScreens, sameValues, titleVisible, workArea } from "./windows";

const settings = definePluginSettings({
    borderless: {
        type: OptionType.BOOLEAN,
        description: "Keep the title bar visible until fullscreen. Double-click the video or use the fullscreen shortcut.",
        default: false,
        onChange: hostChanged
    },
    compactBar: {
        type: OptionType.BOOLEAN,
        description: "With Borderless enabled, replace the windowed title bar with a small drag handle at the top center.",
        default: false,
        onChange: hostChanged
    },
    remember: {
        type: OptionType.BOOLEAN,
        description: "Remember the last window size and position for each stream in this call across sessions.",
        default: false,
        onChange: hostChanged
    },
    shortcuts: {
        type: OptionType.BOOLEAN,
        description: "Use your configured shortcuts. The manager opens by default with " + (isMac ? "Control+Command+M." : "Ctrl+Alt+M."),
        default: true,
        onChange: hostChanged
    },
    autoOpen: {
        type: OptionType.BOOLEAN,
        description: "Open a window when you start watching a new stream. Leave this off to open streams manually.",
        default: false,
        onChange: hostChanged
    },
    autoTile: {
        type: OptionType.BOOLEAN,
        description: "Tile windows on each monitor when popouts open or close. This overrides saved positions.",
        default: false,
        onChange: hostChanged
    }
});

const pending = new Map<string, Tile>();
const timers = new Set<number>();
let enabled = false;
let layoutTimer: number | undefined;

// Limit the stylesheet to a watched stream's own document. The outer
// native frame, if supplied by the OS, is intentionally left alone.
const tracked = new Map<string, { tile: Tile; w: Window; doc: Document; syncFullscreen: () => void; dispose: (refresh?: boolean) => void; }>();
let refreshTimer: number | undefined;
let waitingForMount = false;

function attachBorderless(w: Window) {
    const doc = w.document;
    let mount = doc.getElementById("app-mount");
    let changing = false, active = true, ownsFullscreen = false;
    function fullscreenChanged() {
        if (doc.fullscreenElement !== mount) ownsFullscreen = false;
        scheduleSync();
    }
    async function toggleFullscreen() {
        if (changing || !active) return;
        if (nativeWindows.get(w)?.full) return fullscreen(w);
        changing = true;
        try {
            if (doc.fullscreenElement) await doc.exitFullscreen();
            else {
                // Discord's popout store uses this element to detect fullscreen.
                mount = doc.getElementById("app-mount");
                if (!mount) return;
                await mount.requestFullscreen({ navigationUI: "hide" });
                ownsFullscreen = doc.fullscreenElement === mount;
                if (!active && ownsFullscreen && !w.closed) await doc.exitFullscreen();
            }
        } catch (error) {
            console.warn("[StreamWindows] Fullscreen unavailable", error);
            if (active) notify("Fullscreen was blocked. Focus the stream window and press " + keyLabel(profile.keys.fullscreen) + ".");
        } finally {
            changing = false;
        }
    }
    function handleToggle(e: Event) {
        e.preventDefault();
        e.stopImmediatePropagation();
        void toggleFullscreen();
    }
    const keys = (e: KeyboardEvent) => {
        if (e.repeat || e.isComposing || (e.target as HTMLElement | null)?.closest?.("input,textarea,select,[contenteditable=true]")) return;
        if (chord(e) === profile.keys.fullscreen || (e.key === "Escape" && doc.fullscreenElement && doc.fullscreenElement === doc.getElementById("app-mount"))) handleToggle(e);
    };
    const doubleClick = (e: MouseEvent) => {
        const target = e.target as Element | null;
        if (e.button !== 0 || !target?.closest?.("[data-popout-root]") || target.closest(bar)) return;
        if (target.closest('button, a, input, textarea, select, [contenteditable=true], [role=menu], [role=slider], [class*="controls_"]')) return;
        if (!target.closest("video,canvas") && target.closest('[role="button"]')) return;
        handleToggle(e);
    };
    const maximize = (e: MouseEvent) => {
        if (isMac || e.button !== 0 || e.altKey) return;
        const target = e.target as Element | null;
        const button = target?.closest?.('[class*="winButtonMinMax_"]');
        if (!button?.closest(bar)) return;
        // Discord gives Minimize and Maximize the same class. Only Maximize
        // is adjacent to Close, even when the button order is reversed.
        const close = '[class*="winButtonClose_"]';
        if (button.nextElementSibling?.matches(close) || button.previousElementSibling?.matches(close))
            handleToggle(e);
    };
    doc.addEventListener("fullscreenchange", fullscreenChanged);
    w.addEventListener("keydown", keys, true);
    w.addEventListener("dblclick", doubleClick, true);
    if (!isMac) w.addEventListener("click", maximize, true);
    return (refresh = false) => {
        active = false;
        doc.removeEventListener("fullscreenchange", fullscreenChanged);
        w.removeEventListener("keydown", keys, true);
        w.removeEventListener("dblclick", doubleClick, true);
        if (!isMac) w.removeEventListener("click", maximize, true);
        if (!w.closed && ownsFullscreen && mount && doc.fullscreenElement === mount) {
            if (refresh) domOwned.set(w, mount);
            else void doc.exitFullscreen().catch(() => {});
        }
    };
}

// Every window shares one timer, including position history.
const historySaves = new Set<() => void>();
function watchWindow(tile: Tile, w: Window) {
    const doc = w.document;
    if (!firstBounds.has(w)) firstBounds.set(w, bounds(w));
    const removeBorderless = settings.store.borderless ? attachBorderless(w) : undefined;
    const db = "StreamWindows:v1:" + account;
    const custom = planned.get(tile.key);
    const first = !initialized.has(w);
    if (ready) initialized.add(w);
    const friend = profile.options.profiles ? profile.friends.find(x => x.owner === slotOwner(tile)) : undefined;
    if (custom || (first && friend)) {
        planned.delete(tile.key);
        const slot = custom ?? friend!;
        // Explicit pinning may arrive before or after the popout document mounts.
        putSlot(tile, !custom && pinned.has(tile.key) ? { ...slot, pin: pinned.get(tile.key)! } : slot, !settings.store.autoTile);
    }
    const remember = settings.store.remember && !settings.store.autoTile && !friend;
    let alive = true, historyReady = false;
    let last = bounds(w), written = false;
    type Layout = Record<string, Area>;
    const save = (force = false) => {
        if (!remember || !historyReady || w.closed || doc.hidden || settings.store.autoTile || !movable(w)
            || displaced.has(w) || delayedWindows.has(w) || focusView?.originals.has(w)) return;
        const area = bounds(w);
        if (!valid(area) || area.left <= -30000 || area.top <= -30000) return;
        if ((!force || written) && sameArea(area, last)) return;
        written = true;
        last = area;
        DataStore.update<Layout>(db, old => {
            const entries = Object.entries(old ?? {}).filter(([k]) => k !== tile.key).slice(-49);
            return { ...Object.fromEntries(entries), [tile.key]: area };
        }).catch(e => { written = false; console.error("[StreamWindows] Save failed", e); });
    };
    const closing = () => save(true);
    if (remember) {
        const original = last;
        DataStore.get<Layout>(db).then(layout => {
            if (!alive || w.closed || fullScreen(w) || settings.store.autoTile) return;
            if (custom || !first || focusView?.originals.has(w)) return;
            const area = layout?.[tile.key];
            if (!valid(area) || !sameArea(bounds(w), original)) return;
            if (displaced.has(w)) return;
            if (activeDisplayList() && !titleVisible(area, monitors()))
                moveToDisplay(w, workArea(window.screen));
            else place(w, area);
        }).catch(e => console.error("[StreamWindows] Restore failed", e)).finally(() => {
            if (!alive || w.closed) return;
            historyReady = true;
            last = bounds(w);
            // Chromium provides no reliable move event. Poll only while open.
            historySaves.add(save);
            resetPulse();
            w.addEventListener("beforeunload", closing);
        });
    }
    const exitNative = (event: KeyboardEvent) => {
        if (event.key !== "Escape" || !nativeWindows.get(w)?.full || doc.fullscreenElement) return;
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
    if (desktop()) w.addEventListener("keydown", exitNative, true);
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
            doc.removeEventListener("fullscreenchange", syncFullscreen);
            if (!refresh) releaseFullscreen(w, doc);
        }
    });
}

function untrack(key: string) {
    const entry = tracked.get(key);
    pinned.delete(key);
    tracked.delete(key);
    if (entry) {
        moves.delete(entry.w);
        placements.delete(entry.w);
        pendingSizes.delete(entry.w);
        positions.delete(entry.w);
        try { entry.dispose(); } catch { trace("Window closed during cleanup"); }
    }
}

function syncWindows(tiles = watched()) {
    if (!enabled || !account) return;
    let changed = false;
    closeLateWindows();
    const windows = new Map(tiles.map(t => [t.key, getWindow(t)] as const));
    for (const [key, entry] of tracked) {
        if (windows.get(key) === entry.w && entry.doc === liveDocument(entry.w)) continue;
        changed = true;
        untrack(key);
    }
    waitingForMount = false;
    for (const t of tiles) {
        const w = windows.get(t.key);
        if (!w || tracked.has(t.key)) continue;
        if (!liveDocument(w)?.getElementById("app-mount")) {
            waitingForMount = true;
            continue;
        }
        watchWindow(t, w);
        changed = true;
    }
    if (changed) {
        trace("Open windows: " + tracked.size);
        queueTile();
    }
    if (desktop() && (changed || managerKey || tracked.size)) void scanDesktop(changed);
    publish(tiles, windows, changed);
}

function scheduleSync() {
    if (!enabled || refreshTimer != null) return;
    refreshTimer = later(() => {
        refreshTimer = undefined;
        reconcile();
    }, 120);
}

function releaseWindows() {
    for (const item of tracked.values()) safely(item.dispose);
    tracked.clear();
}

function refreshWindows() {
    if (!enabled) return;
    // Rebind options on the same live window without closing its fullscreen
    // session, dropping its React root or scheduling automatic tiling.
    for (const [key, entry] of [...tracked]) {
        if (liveDocument(entry.w) !== entry.doc || getWindow(entry.tile) !== entry.w) continue;
        safely(() => entry.dispose(true));
        tracked.delete(key);
        safely(() => watchWindow(entry.tile, entry.w));
    }
    invalidate();
    scheduleSync();
}

function notify(text: string) {
    void showNotification({ title: "StreamWindows", body: text, noPersist: true }).catch(error => console.warn("[StreamWindows]", error));
}

function safely(fn: () => void) {
    try { fn(); }
    catch (error) {
        console.error("[StreamWindows]", error);
        notify("Discord's window controls are unavailable. Try the built-in tile menu.");
    }
}

function later(fn: () => void, delay: number) {
    const id = window.setTimeout(() => {
        timers.delete(id);
        if (enabled) safely(fn);
    }, delay);
    timers.add(id);
    return id;
}

// These actions come from Discord's own call-tile menu. Never dispatch
// STREAM_WATCH or request a second connection to a stream.
function dispatch(type: string, data: Record<string, unknown>) {
    if (typeof FluxDispatcher?.dispatch !== "function") return;
    try { return FluxDispatcher.dispatch({ type, ...data } as Parameters<typeof FluxDispatcher.dispatch>[0]); }
    catch (error) { fault("dispatch"); throw error; }
}

function participant(tile: Tile) {
    return { channelId: tile.channelId, participantId: tile.participantId };
}

// Report only fixed API names. Exception text can include account and channel data.
const failures = new Set<string>();
function fault(name: string) {
    if (failures.has(name)) return;
    failures.add(name);
    scheduleSync();
}
function missing() {
    const required = {
        getCurrentUser: UserStore?.getCurrentUser,
        getVoiceChannelId: SelectedChannelStore?.getVoiceChannelId,
        getStreamParticipants: ChannelRTCStore?.getStreamParticipants,
        isParticipantPoppedOut: ChannelRTCStore?.isParticipantPoppedOut,
        getActiveStreamForStreamKey: ApplicationStreamingStore?.getActiveStreamForStreamKey,
        getWindow: PopoutWindowStore?.getWindow,
        dispatch: FluxDispatcher?.dispatch
    };
    return Object.entries(required).filter(([, fn]) => typeof fn !== "function").map(([name]) => name);
}
function health() {
    return [...new Set([...missing(), ...failures])];
}
function voiceChannel() {
    try { return SelectedChannelStore?.getVoiceChannelId?.(); }
    catch { fault("getVoiceChannelId"); return undefined; }
}
let cameraGapUntil = 0;
function watched(): Tile[] {
    if (health().length) return [];
    try {
        const channel = voiceChannel(), self = currentAccount();
        const tiles = readTiles(channel, self);
        if (!incompleteCameras.has(tiles)) cameraGapUntil = 0;
        else if (self === account && channel && tracked.size) {
            // Keep existing camera windows during short lookup failures.
            for (const { tile, w, doc } of tracked.values()) {
                if (!tile.camera || tile.channelId !== channel || getWindow(tile) !== w || liveDocument(w) !== doc) continue;
                cameraGapUntil ||= Date.now() + 5000;
                if (Date.now() < cameraGapUntil && !tiles.some(t => t.key === tile.key)) tiles.push(tile);
            }
        }
        return tiles;
    }
    catch { fault("stream data"); return []; }
}
function liveDocument(w: Window) {
    try { return w.closed ? undefined : w.document ?? undefined; }
    catch { return undefined; } // Electron may detach the window before its store updates.
}

// Discord may keep a closing window in its store for several renders.
// A new window with the same stream key must still be usable immediately.
let returning = new WeakSet<Window>();
function storedWindow(tile: Tile) {
    try {
        return PopoutWindowStore?.getWindow?.(tile.key);
    } catch { fault("getWindow"); return undefined; }
}
function getWindow(tile: Tile) {
    const w = storedWindow(tile);
    return w && !returning.has(w) && liveDocument(w) ? w : undefined;
}

function poppedOut(tile: Tile) {
    try { return ChannelRTCStore?.isParticipantPoppedOut?.(tile.channelId, tile.participantId); }
    catch { fault("isParticipantPoppedOut"); return false; }
}

function detached(tile: Tile) {
    return pending.has(tile.key) || !!getWindow(tile)
        || poppedOut(tile);
}

// Discord may deliver an open after Return. Ignore expired cancellations
// and clear them immediately on an explicit reopen or a change of call.
const cancelledOpens = new Map<string, { tile: Tile; until: number; }>();
function cancelOpening(tile: Tile) {
    if (pending.has(tile.key) && !getWindow(tile))
        cancelledOpens.set(tile.key, { tile, until: Date.now() + 5000 });
    undoPending(tile);
}
function closeLateWindows() {
    if (!cancelledOpens.size) return;
    const channel = voiceChannel();
    for (const [key, { tile, until }] of cancelledOpens) {
        if (channel !== tile.channelId || Date.now() >= until) { cancelledOpens.delete(key); continue; }
        if (!getWindow(tile)) continue;
        cancelledOpens.delete(key);
        dispatch("POPOUT_WINDOW_CLOSE", { key });
    }
}
function undoPending(tile: Tile) {
    planned.delete(tile.key);
    if (!pending.delete(tile.key) || getWindow(tile)) return;
    if (poppedOut(tile))
        dispatch("CHANNEL_RTC_RETURN_PARTICIPANT", participant(tile));
}

const firstBounds = new WeakMap<Window, Area>();
function open(tile: Tile, pin: boolean, opened?: (tile: Tile, w: Window) => void) {
    if (detached(tile) || health().length) return;
    cancelledOpens.delete(tile.key);
    const plannedPin = planned.get(tile.key)?.pin;
    pending.set(tile.key, tile);
    const failed = () => {
        if (pending.get(tile.key) !== tile) return;
        undoPending(tile);
        notify("A window did not open. Try the stream's built-in popout.");
    };
    function verify(attempt: number) {
        if (pending.get(tile.key) !== tile) return;
        if (!watched().some(t => t.key === tile.key)) { undoPending(tile); return; }
        const w = getWindow(tile);
        if (w) {
            pending.delete(tile.key);
            scheduleSync();
            opened?.(tile, w);
            const hasDefault = profile.options.profiles && profile.friends.some(s => s.owner === slotOwner(tile));
            const useDefault = profile.options.pinNew && !planned.has(tile.key) && !pinned.has(tile.key) && !hasDefault;
            if (plannedPin == null && (pin || useDefault)) setPin(tile, true);
            queueTile();
        } else if (attempt < 30) later(() => verify(attempt + 1), 150);
        else failed();
    }
    try {
        dispatch("CHANNEL_RTC_POPOUT_PARTICIPANT", participant(tile));
        dispatch("CALL_TILE_POPOUT_WINDOW_OPEN", participant(tile));
        const w = opened && getWindow(tile);
        if (w) firstBounds.set(w, bounds(w));
        later(() => verify(0), 150);
    } catch (error) {
        undoPending(tile);
        throw error;
    }
}

// Focus mode is a temporary arrangement of the existing windows on one
// display. Keep identities as well as keys so a replacement window never
// inherits an old session's position.
type FocusView = {
    key: string;
    screen: Area;
    originals: Map<Window, Area>;
};
let focusView: FocusView | undefined;
const delayedWindows = new Map<Window, Placement>();
function endFocus() {
    const previous = focusView;
    if (!previous) return;
    focusView = undefined;
    const screens = monitors();
    for (const [w, area] of previous.originals) {
        const original = { screen: previous.screen, area };
        if (!movable(w)) {
            if (!w.closed && enabled) delayedWindows.set(w, original);
            continue;
        }
        safely(() => positionOnDisplay(w, original, screens));
    }
    invalidate();
}
function focusMode(tile: Tile) {
    if (focusView?.key === tile.key) return endFocus();
    const main = getWindow(tile);
    if (!main || !movable(main)) return feedback("Open a window and leave fullscreen first.");
    const screen = workArea(main.screen);
    const windows = [main];
    for (const t of watched()) {
        const w = getWindow(t);
        if (w && w !== main && movable(w) && sameArea(screen, workArea(w.screen))) windows.push(w);
    }
    const areas = focusAreas(screen, windows.length);
    if (!areas.length) return feedback("Focus mode needs room for at least two windowed streams on this display.");
    endFocus();
    const originals = new Map(windows.map(w => [w, bounds(w)]));
    focusView = { key: tile.key, originals, screen };
    try {
        windows.forEach((w, i) => place(w, areas[i]));
        main.focus?.();
    } catch {
        endFocus();
        feedback("Discord could not arrange these windows.");
    }
}
function checkFocus(tiles: Tile[]) {
    if (!focusView && !delayedWindows.size) return;
    const available = new Set(tiles.map(getWindow));
    for (const [w, original] of delayedWindows) {
        if (!available.has(w)) delayedWindows.delete(w);
        else if (movable(w)) {
            delayedWindows.delete(w);
            positionOnDisplay(w, original, monitors());
        }
    }
    if (!focusView) return;
    for (const w of focusView.originals.keys()) {
        if (!available.has(w) || (movable(w) && !sameArea(workArea(w.screen), focusView.screen))) {
            endFocus();
            break;
        }
    }
}

function placeTile(w: Window, cell: Area, screen: Area) {
    const before = bounds(w);
    if (!place(w, cell)) return false;
    // resizeTo and moveTo can commit independently. Wait for a stable
    // measurement, then compensate once. Never chase a subsequent drag.
    let last = bounds(w);
    function check(remaining: number) {
        if (placements.get(w) !== cell || !movable(w) || !sameArea(screen, workArea(w.screen))) return;
        const actual = bounds(w);
        if (sameArea(cell, actual)) return;
        const unchangedSize = actual.width === before.width && actual.height === before.height;
        const unchangedOrigin = actual.left === before.left && actual.top === before.top;
        if ((unchangedSize && (actual.width !== cell.width || actual.height !== cell.height))
            || (unchangedOrigin && (actual.left !== cell.left || actual.top !== cell.top))
            || !sameArea(last, actual)) {
            if (last.left === cell.left && last.top === cell.top && (actual.left !== cell.left || actual.top !== cell.top)) return;
            if (last.width === cell.width && last.height === cell.height && (actual.width !== cell.width || actual.height !== cell.height)) return;
            last = actual;
            if (remaining) later(() => check(remaining - 1), 150);
            return;
        }
        const dx = cell.left - actual.left, dy = cell.top - actual.top;
        const dw = cell.width - actual.width, dh = cell.height - actual.height;
        if (Math.abs(dx) > 24 || Math.abs(dy) > 48 || Math.abs(dw) > 32 || Math.abs(dh) > 64) return;
        place(w, { left: cell.left + dx, top: cell.top + dy, width: cell.width + dw, height: cell.height + dh });
    }
    later(() => check(6), 200);
    return true;
}

function tileWindows(tiles: Tile[], quiet = false) {
    const groups = new Map<string, { area: Area; windows: Window[]; }>();
    for (const tile of tiles) {
        const w = getWindow(tile);
        if (!w || !movable(w)) continue;
        const area = workArea(w.screen);
        const id = [area.left, area.top, area.width, area.height].join(",");
        if (!groups.has(id)) groups.set(id, { area, windows: [] });
        groups.get(id)!.windows.push(w);
    }
    let moved = 0;
    for (const { area, windows } of groups.values()) {
        if (windows.length < 2) continue;
        const cells = grid(area, windows.length);
        cells.forEach((cell, i) => {
            if (placeTile(windows[i], cell, area)) moved++;
        });
    }
    if (!moved && !quiet) notify("Open at least two non-fullscreen stream windows on one monitor.");
}

function run(command: Command, selected?: Tile) {
    if (!enabled) return;
    safely(() => {
        if (!IS_DISCORD_DESKTOP) return notify("Use the Electron desktop app with Equicord or Vencord.");
        if (command === "return") {
            if (selected) {
                automatic.delete(selected.participantId);
                recovery.delete(slotOwner(selected));
            } else {
                automatic.clear();
                recovery.clear();
                planned.clear();
                for (const tile of [...pending.values()]) if (!getWindow(tile)) cancelOpening(tile);
            }
        }
        const tiles = watched().filter(t => !selected || selected.key === t.key);
        if (!tiles.length) return notify("Join a call with a live camera or watch a screen share first.");
        if (command === "grid" || command === "home" || command === "return") endFocus();
        if (command === "grid") return tileWindows(tiles);
        if (command === "home") {
            const screen = window.screen as Screen & { availLeft?: number; availTop?: number; };
            let i = 0;
            for (const tile of tiles) {
                const w = getWindow(tile);
                if (!w || !movable(w)) continue;
                const offset = 16 + (i++ % 6) * 20;
                place(w, { width: Math.min(854, screen.availWidth - 128), height: Math.min(480, screen.availHeight - 128),
                    left: (screen.availLeft ?? 0) + offset, top: (screen.availTop ?? 0) + offset });
            }
            if (!i) notify("No open stream windows to move. Exit fullscreen first.");
            return;
        }
        if (command === "return") {
            // Remove React portals while their host documents still exist.
            // Otherwise one torn-down popout can unmount the other overlays.
            const session = generation;
            const closing: { tile: Tile; w: Window; doc: Document; }[] = [];
            const portals = tiles.some(t => {
                const entry = tracked.get(t.key);
                return entry && (profile.options.button || settings.store.borderless || profile.options.floating || expanded.has(entry.w) || fullScreen(entry.w));
            });
            for (const t of tiles) {
                if (t.camera && profile.options.autoCameras) liveCameras.add(t.key);
                recovery.delete(slotOwner(t));
                planned.delete(t.key);
                const w = getWindow(t);
                untrack(t.key);
                if (w) {
                    pending.delete(t.key);
                    returning.add(w);
                    closing.push({ tile: t, w, doc: liveDocument(w)! });
                } else cancelOpening(t);
            }
            const finish = () => {
                if (generation !== session) return;
                for (const { tile, w, doc } of closing) safely(() => {
                    if (storedWindow(tile) !== w || liveDocument(w) !== doc) { returning.delete(w); return; }
                    try { dispatch("POPOUT_WINDOW_CLOSE", { key: tile.key }); }
                    catch (error) { returning.delete(w); throw error; }
                    if (storedWindow(tile) === w && liveDocument(w)) later(() => {
                        if (generation !== session || !returning.delete(w)) return;
                        if (storedWindow(tile) === w && liveDocument(w)) {
                            syncWindows();
                            if (liveDocument(w) === doc) feedback("Discord kept a stream open. Try Return again.");
                        }
                    }, 1200);
                });
                scheduleSync();
                queueTile();
            };
            if (portals && typeof ReactDOM !== "undefined" && typeof ReactDOM.flushSync === "function") {
                try { ReactDOM.flushSync(invalidate); }
                catch { trace("Deferred window close"); later(finish, 0); return; }
            } else {
                invalidate();
                if (portals) { later(finish, 0); return; }
            }
            finish();
            return;
        }
        const available = tiles.filter(t => !detached(t));
        if (!available.length) return notify("Those streams are already popped out.");
        const batch = !selected && available.length > 1 && available.length === tiles.length && !settings.store.autoTile;
        const opened = batch ? initialGrid(available) : undefined;
        for (const tile of available) open(tile, command === "pin", opened);
    });
}

const patch: NavContextMenuPatchCallback = (children, props) => {
    const stream = props?.stream;
    if (!enabled || !IS_DISCORD_DESKTOP) return;
    // User menus also appear in chat and the member list. Only extend
    // menus containing Discord's native call-tile popout action.
    if (!stream && (!props?.user?.id || !findGroupChildrenByChildId("call-tile-popout", children))) return;
    const tiles = watched();
    const current = stream
        ? tiles.find(t => !t.camera && t.channelId === stream.channelId && t.ownerId === stream.ownerId)
        : tiles.find(t => t.camera && t.ownerId === props.user.id);
    if (!current) return;
    const item = (id: string, label: string, command: Command, target?: Tile) =>
        React.createElement(Menu.MenuItem, { id: "vc-stream-windows-" + id, label, action: () => run(command, target) });
    children.push(React.createElement(Menu.MenuSeparator, null));
    children.push(React.createElement(Menu.MenuItem, {
        id: "vc-stream-windows-manager", label: "Stream Manager", action: () => openManager()
    }));
    if (detached(current)) {
        if (getWindow(current)) children.push(item("back", current.camera ? "Return This Camera" : "Return This Stream", "return", current));
    } else {
        if (!findGroupChildrenByChildId("call-tile-popout", children))
            children.push(item("one", current.camera ? "Pop Out This Camera" : "Pop Out This Stream", "open", current));
        children.push(item("pin", "Pop Out and Pin", "pin", current));
    }
    if (tiles.length > 1 && tiles.some(t => !detached(t)))
        children.push(item("all", "Pop Out All Watched", "open"));
    if (tiles.filter(t => getWindow(t)).length >= 2)
        children.push(item("grid", "Tile Stream Windows", "grid"));
    if (tiles.some(t => getWindow(t)))
        children.push(item("return", "Return All Watched", "return"));
};

function onKey(e: KeyboardEvent) {
    if (!settings.store.shortcuts || e.defaultPrevented || e.repeat || e.isComposing || e.getModifierState?.("AltGraph")) return;
    if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest("input,textarea,select,[role=textbox]"))) return;
    const keys = chord(e);
    const command = (Object.keys(defaults) as Action[]).find(k => profile.keys[k] === keys);
    if (managerKey && command !== "manager") return;
    if (!keys || !command || command === "fullscreen" || (command !== "manager" && !voiceChannel())) return;
    e.preventDefault();
    e.stopPropagation();
    if (command === "manager") openManager();
    else run(command);
}

// Cameras start without a STREAM_WATCH action. Track live keys so a manual
// Return, a settings change, or a regular refresh cannot re-open one.
let liveCameras = new Set<string>();
function syncCameras(tiles: Tile[]) {
    if (!profile.options.autoCameras || incompleteCameras.has(tiles) || health().length) return;
    const next = new Set<string>();
    for (const tile of tiles) {
        if (!tile.camera) continue;
        next.add(tile.key);
        if (ready && !liveCameras.has(tile.key) && !detached(tile))
            open(tile, false);
    }
    liveCameras = next;
}
const automatic = new Map<string, object>();
function queueAutoOpen(streamKey: string) {
    const session = generation, channel = voiceChannel(), token = {};
    automatic.set(streamKey, token);
    function attempt(tries: number) {
        if (automatic.get(streamKey) !== token) return;
        automatic.delete(streamKey);
        if (session !== generation || account !== currentAccount() || channel !== voiceChannel()
            || !settings.store.autoOpen || !IS_DISCORD_DESKTOP) return;
        const tiles = watched();
        const tile = tiles.find(t => t.participantId === streamKey);
        if (tile) {
            if (profile.options.restore && recovery.get(slotOwner(tile))?.interrupted) recover(tiles, Date.now());
            if (!detached(tile)) open(tile, false);
        } else if (tries < 20) {
            automatic.set(streamKey, token);
            later(() => attempt(tries + 1), 400);
        }
    }
    later(() => attempt(0), 400);
}

let syncingOptions = false, migrated = false;
function behavior() {
    const result = { ...behaviorDefaults };
    for (const key of behaviorKeys) result[key] = settings.store[key];
    return result;
}
function hostChanged() {
    if (syncingOptions || !enabled || !ready || account !== currentAccount()) return;
    persist();
    refreshWindows();
}
function applyBehavior(values: Behavior) {
    syncingOptions = true;
    try {
        for (const key of behaviorKeys) {
            if (settings.store[key] !== values[key]) settings.store[key] = values[key];
        }
    } finally { syncingOptions = false; }
}
let profile = freshProfile(), account = "", ready = false, generation = 0, readOnly = false;
let tickId: number | undefined, period = 0;
const pinned = new Map<string, boolean>();
const log: string[] = [];
function trace(text: string) {
    if (!profile.options.debug) return;
    log.push(new Date().toLocaleTimeString() + "  " + text);
    if (log.length > 30) log.shift();
}
function currentAccount() {
    try { return UserStore?.getCurrentUser?.()?.id ?? ""; }
    catch { fault("getCurrentUser"); return ""; }
}
function loadProfile() {
    cameraGapUntil = 0;
    cancelledOpens.clear();
    visibleTiles = [];
    const id = account = currentAccount(), version = ++generation;
    ready = readOnly = false;
    profile = freshProfile();
    // Mirror the host settings UI into each account's existing profile.
    // Import legacy global values once, before another account can use them.
    const legacy = behavior();
    const hasLegacy = behaviorKeys.some(key => legacy[key] !== behaviorDefaults[key]);
    if (hasLegacy) applyBehavior(behaviorDefaults);
    if (!id) return;
    Promise.all([DataStore.get<Profile>("StreamWindows:manager:" + id),
        DataStore.get<boolean>(migrationKey)]).then(([data, marker]) => {
        if (version !== generation || !enabled) return;
        if (data) profile = readProfile(data);
        migrated = migrated || !!marker;
        const importing = !data?.behavior && !migrated && hasLegacy;
        if (data?.behavior) applyBehavior(profile.behavior);
        else if (importing) applyBehavior(legacy);
        ready = true;
        if (importing) persist();
        if (data || importing) refreshWindows();
        resetPulse();
        invalidate();
    }).catch(() => {
        if (version !== generation || !enabled) return;
        ready = readOnly = true;
        invalidate();
        feedback("Could not load local settings. Manager changes are temporary until restart.");
    });
}
let opacityTimer: number | undefined;
function flushOpacity() {
    if (opacityTimer == null) return;
    window.clearTimeout(opacityTimer);
    timers.delete(opacityTimer);
    opacityTimer = undefined;
    saveProfile();
}
function persist() {
    if (account !== currentAccount()) return;
    if (opacityTimer != null) return flushOpacity();
    saveProfile();
}
function saveProfile() {
    if (!ready || !account) return;
    if (readOnly) return feedback("Manager changes are temporary until restart.");
    invalidate();
    profile.behavior = behavior();
    if (!migrated) {
        migrated = true;
        void DataStore.update<boolean>(migrationKey, () => true).catch(() => { migrated = false; });
    }
    const snapshot = JSON.parse(JSON.stringify(profile)) as Profile;
    void DataStore.update<Profile>("StreamWindows:manager:" + account, () => snapshot)
        .catch(() => feedback("Could not save these settings. Check local storage."));
}
function chord(e: KeyboardEvent) {
    const code = e.code || e.key;
    if (!code || !/^(Key[A-Z]|Digit[0-9]|Enter|F([1-9]|1[0-9]|2[0-4]))$/.test(code)) return "";
    return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Meta",
        code.replace(/^(Key|Digit)/, "")].filter(Boolean).join("+");
}
function binding(action: Action, e: KeyboardEvent) {
    const value = chord(e);
    if (!value || (!e.ctrlKey && !e.altKey && !e.metaKey && !/^F\d+$/.test(value)))
        return isMac ? "Use Control, Command or Option with a letter, number or Return, or use a function key." : "Use Ctrl or Alt with a letter, number or Enter, or use a function key.";
    if (Object.entries(profile.keys).some(([key, v]) => key !== action && v === value))
        return "That shortcut is already assigned.";
    profile.keys[action] = value;
    persist();
    return "";
}
function titleFor(id: string) {
    if (id.startsWith("camera:")) {
        const userId = id.slice(7), user = UserStore?.getUser?.(userId);
        return user ? (user.globalName || user.username) + " · Camera" : "Camera " + userId.slice(-4);
    }
    const u = UserStore?.getUser?.(id);
    return u?.globalName || u?.username || "Stream " + id.slice(-4);
}
function isPinned(t: Tile) {
    const store = PopoutWindowStore as unknown as { isAlwaysOnTop?(key: string): boolean; };
    return PopoutWindowStore.getIsAlwaysOnTop?.(t.key) ?? store.isAlwaysOnTop?.(t.key) ?? pinned.get(t.key) ?? false;
}
function setPin(t: Tile, value: boolean) {
    if (!getWindow(t)) return;
    dispatch("POPOUT_WINDOW_SET_ALWAYS_ON_TOP", { key: t.key, alwaysOnTop: value });
    pinned.set(t.key, value);
    invalidate();
}
const displayIds = new WeakMap<Area, number>();
const nativeWindows = new WeakMap<Window, DesktopWindow>();
const nativeOwned = new WeakSet<Window>();
const transitioning = new WeakSet<Window>();
const domOwned = new WeakMap<Window, Element>();
let desktopAreas: Area[] | undefined;
let scan = 0, nextScan = 0;
function fullScreen(w: Window) {
    return !!liveDocument(w)?.fullscreenElement || !!nativeWindows.get(w)?.full;
}
function activeDisplayList() {
    return !!desktopAreas || !!displays?.screens.length;
}
let scanning: { serial: number; session: number; entries: typeof tracked; promise: Promise<boolean>; } | undefined;
function scanDesktop(force = false) {
    if (scanning && scanning.serial === scan && scanning.session === generation
        && scanning.entries.size === tracked.size && [...tracked].every(([key, entry]) => scanning!.entries.get(key) === entry))
        return scanning.promise;
    const api = desktop();
    if (!api || !enabled || (!force && Date.now() < nextScan)) return Promise.resolve(false);
    nextScan = Date.now() + 1000;
    const serial = ++scan, session = generation;
    const entries = new Map(tracked);
    const promise = readDesktop(api, serial, session, entries).finally(() => {
        if (scanning?.serial === serial) scanning = undefined;
    });
    scanning = { serial, session, entries, promise };
    return promise;
}
async function readDesktop(api: NonNullable<ReturnType<typeof desktop>>, serial: number, session: number, entries: typeof tracked) {
    try {
        const result = await api.snapshot([...entries.keys()]);
        if (serial !== scan || session !== generation || !enabled) return false;
        const areas = result.displays.filter(valid);
        if (!areas.length) throw Error("Empty desktop");
        const previous = desktopAreas;
        let changed = !previous || areas.length !== previous.length ||
            areas.some((a, i) => a.id !== displayIds.get(previous[i]) || !sameArea(a, previous[i]));
        if (changed) {
            desktopAreas = areas.map(({ id, left, top, width, height }) => {
                const area = { left, top, width, height };
                displayIds.set(area, id);
                return area;
            });
            displays = undefined;
        }
        const states = new Map(result.windows.map(state => [state.key, state]));
        for (const [key, entry] of entries) {
            const { w } = entry;
            if (tracked.get(key) !== entry || transitioning.has(w)) continue;
            const before = nativeWindows.get(w), after = states.get(key);
            if (before?.full !== after?.full) changed = true;
            if (after) nativeWindows.set(w, { ...after });
            else nativeWindows.delete(w);
            if (!after?.full || before?.id !== after.id) nativeOwned.delete(w);
            if (after?.full && expanded.has(w)) restoreWindow(w, false);
        }
        if (changed) { updateDisplays(); invalidate(); }
        resetPulse();
        return true;
    } catch {
        if (serial === scan && session === generation && enabled) {
            desktopAreas = undefined;
            trace("Desktop window access unavailable");
            invalidate();
        }
        return false;
    }
}
async function desktopMove(w: Window, id: number, current: () => boolean) {
    const api = desktop();
    if (!api) return false;
    if (!nativeWindows.has(w)) await scanDesktop(true);
    const target = nativeWindows.get(w);
    if (!target || !current() || !movable(w)) return false;
    try {
        if (!await api.move(target.key, target.id, id)) return false;
        if (current()) {
            const actual = bounds(w);
            placements.set(w, actual);
            positions.set(w, { last: actual, settleUntil: Date.now() + 600 });
            displaced.delete(w);
            pendingSizes.delete(w);
            feedback("Moved stream to the selected display.");
        }
        return true;
    } catch { return false; }
}
function releaseFullscreen(w: Window, doc: Document) {
    const target = nativeWindows.get(w);
    if (nativeOwned.delete(w) && target?.full)
        void desktop()?.fullscreen(target.key, target.id, false).catch(() => {});
    nativeWindows.delete(w);
    if (domOwned.has(w) && liveDocument(w) === doc && domOwned.get(w) === doc.fullscreenElement)
        void doc.exitFullscreen().catch(() => {});
    domOwned.delete(w);
}
type ExtendedWindow = Window & { getScreenDetails?(): Promise<{ screens: Screen[]; }>; };
let displays: { screens: Screen[]; } | undefined;
let fallbackDisplays: Area[] = [];
function monitors(windows?: (Window | undefined)[]) {
    if (desktopAreas) return desktopAreas;
    const sources = displays?.screens.length ? displays.screens : [window.screen,
        ...(windows ?? watched().map(getWindow)).map(w => w?.screen).filter((s): s is Screen => !!s)];
    const areas = sources.map(workArea).filter(valid);
    const next = areas.filter((area, i) => areas.findIndex(other => sameArea(other, area)) === i);
    if (next.length !== fallbackDisplays.length || next.some((area, i) => !sameArea(area, fallbackDisplays[i])))
        fallbackDisplays = next;
    return fallbackDisplays;
}
async function detectDisplays() {
    const session = generation;
    if (desktop() && await scanDesktop(true)) return feedback("Detected " + monitors().length + " desktop display(s).");
    if (!enabled || session !== generation) return;
    try {
        const details = await (window as ExtendedWindow).getScreenDetails?.();
        if (!enabled || session !== generation) return;
        if (details?.screens.length) {
            displays = details;
            updateDisplays();
            resetPulse();
            invalidate();
            return feedback("Detected " + monitors().length + " display(s).");
        }
    } catch { /* A permission denial is normal in some Electron builds. */ }
    if (!enabled || session !== generation) return;
    displays = undefined;
    invalidate();
    feedback("Only screens currently in use are visible. Drag a popout to another screen or restart Discord after rebuilding.");
}
function movable(w: Window) {
    const doc = liveDocument(w);
    return !!doc && !fullScreen(w) && !transitioning.has(w) && !expanded.has(w) && !doc.hidden && w.screenX > -30000 && w.screenY > -30000;
}
// A resize can be asynchronous. The OS may also add a frame or round the
// request to physical pixels, so the observed bounds need not equal a.
// A newer move, layout or return supersedes every pending native response
// and renderer retry, including repeated moves to the same display.
const moves = new WeakMap<Window, object>();
const placements = new WeakMap<Window, Area>();
const pendingSizes = new WeakMap<Window, Area>();
function place(w: Window, a: Area) {
    if (!movable(w) || !valid(a)) return false;
    displaced.delete(w);
    moves.delete(w);
    placements.set(w, a);
    pendingSizes.delete(w);
    if (w.outerWidth !== a.width || w.outerHeight !== a.height) {
        const before = bounds(w);
        w.resizeTo(a.width, a.height);
        if (w.outerWidth === before.width && w.outerHeight === before.height) pendingSizes.set(w, before);
    }
    w.moveTo(a.left, a.top);
    positions.set(w, { last: bounds(w), settleUntil: Date.now() + 600 });
    return true;
}
function moveToDisplay(w: Window, screen: Area, interactive = false) {
    if (focusView?.originals.has(w)) endFocus();
    const doc = liveDocument(w);
    if (!doc) return;
    const session = generation, token = {};
    const current = () => moves.get(w) === token && enabled && session === generation && liveDocument(w) === doc && !returning.has(w);
    if (!interactive) return center();
    moves.set(w, token);
    placements.delete(w);
    pendingSizes.delete(w);
    const id = displayIds.get(screen);
    if (id != null && movable(w)) {
        void desktopMove(w, id, current).then(moved => {
            if (moved || !current()) return;
            if (!desktopAreas?.includes(screen)) return feedback("Displays changed. Choose the destination again.");
            center();
        });
        return;
    }
    try { w.focus?.(); } catch { /* The OS may decline focus. */ }
    if (movable(w)) center();
    else later(center, 200);

    function center() {
        if (interactive && !current()) return;
        if (!movable(w)) {
            if (interactive) feedback("Restore the popout and exit fullscreen before moving it.");
            return;
        }
        const before = bounds(w);
        const target = constrain({ ...before, left: screen.left + Math.round((screen.width - before.width) / 2),
            top: screen.top + Math.round((screen.height - before.height) / 2) }, screen);
        if (!interactive) { place(w, target); return; }
        try { if (!place(w, target)) return feedback("Choose a valid display."); }
        catch { /* Verify the result and try a relative move below. */ }
        function check(retry: boolean) {
            if (!enabled || generation !== session || placements.get(w) !== target || liveDocument(w) !== doc || !movable(w)) return;
            const a = bounds(w);
            const onScreen = (area: Area) => area.left + area.width / 2 >= screen.left
                && area.left + area.width / 2 < screen.left + screen.width
                && area.top + area.height / 2 >= screen.top && area.top + area.height / 2 < screen.top + screen.height;
            if (onScreen(a) && (!onScreen(before) || (Math.abs(a.left - target.left) <= 24 && Math.abs(a.top - target.top) <= 48)))
                return feedback("Moved stream to the selected display.");
            if (retry && typeof w.moveBy === "function") {
                try { w.moveBy(target.left - a.left, target.top - a.top); } catch { /* Check once more. */ }
                later(() => check(false), 450);
                return;
            }
            feedback("Could not move this popout. Use Find displays to check access or drag it to the display.");
        }
        later(() => check(true), 450);
    }
}
function snapshot(t: Tile): Slot | undefined {
    const w = getWindow(t);
    if (!w || !movable(w) || !valid(bounds(w))) return;
    return { owner: slotOwner(t), area: bounds(w), pin: isPinned(t), screen: workArea(w.screen) };
}
function putSlot(t: Tile, slot: Slot, position = true) {
    const w = getWindow(t);
    if (!w || !valid(slot.area)) return;
    if (position && movable(w)) {
        if (valid(slot.screen)) positionOnDisplay(w, slot, monitors());
        else place(w, slot.area);
    }
    setPin(t, slot.pin);
}
// Keep temporary fallback positions separate from the preferred display.
type Placement = Pick<Slot, "screen" | "area">;
const displaced = new WeakMap<Window, { original: Placement; fallback: Area; }>();
const recent = new WeakMap<Window, Placement & { topology: Area[]; }>();
let topology: Area[] | undefined;

function positionOnDisplay(w: Window, original: Placement, screens: Area[]) {
    const { area, screen } = original;
    const target = displayFor(screen, screens);
    if (target && sameArea(screen, target) && (!activeDisplayList() || titleVisible(area, screens))) place(w, area);
    else if (target) place(w, scaleArea(area, screen, target));
    else if (!activeDisplayList() || !screens.length) place(w, area); // Only screens in use are known without permission.
    else {
        const home = workArea(window.screen);
        const fallback = scaleArea(area, screen, displayFor(home, screens) ?? screens[0]);
        if (place(w, fallback)) displaced.set(w, { original, fallback });
    }
}

// ScreenDetails is live. Sample it with the existing status timer so a Dock,
// scaling or cable change is handled even while the manager is closed.
function updateDisplays() {
    if (!activeDisplayList()) return;
    const screens = monitors();
    if (!screens.length) return;
    const next = screens;
    const changed = topology !== next;
    topology = next;
    for (const { w } of tracked.values()) {
        if (!movable(w)) continue;
        const last = recent.get(w), missing = displaced.get(w);
        const area = bounds(w), screen = workArea(w.screen);
        if (!valid(area) || !valid(screen)) continue;
        const changedWhileOpen = last && last.topology !== next;
        if (missing) {
            if (changedWhileOpen || displayFor(missing.original.screen, screens)) positionOnDisplay(w, missing.original, screens);
            else if (!sameArea(area, missing.fallback)) displaced.delete(w);
        } else if (changedWhileOpen || !displayFor(screen, screens)) {
            const previous = last ?? { screen, area };
            const target = displayFor(previous.screen, screens);
            if (!target || !sameArea(target, previous.screen)) positionOnDisplay(w, previous, screens);
        }
        recent.set(w, { screen: workArea(w.screen), area: bounds(w), topology: next });
    }
    if (changed) invalidate();
}

function currentSlots() {
    return watched().map(snapshot).filter((x): x is Slot => !!x);
}
function savePreset(name: string, overwrite = false, slots = currentSlots(), editing?: Preset) {
    name = name.trim().slice(0, 36);
    if (!name) return "Enter a layout name.";
    if (!slots.length) return "Open a window and leave fullscreen first.";
    if (slots.length > 50 || slots.some(s => !valid(s.area) || !valid(s.screen))) return "Use up to 50 windows at least 180 × 100 pixels each.";
    const existing = profile.presets.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (editing && !profile.presets.includes(editing)) return "Layout no longer exists.";
    if (editing && existing && editing !== existing) return "That name is in use.";
    if (existing && !overwrite && existing !== editing) return "That layout exists. Choose Update to replace it.";
    if (editing) Object.assign(editing, { name, slots });
    else if (existing) existing.slots = slots;
    else if (profile.presets.length >= 24) return "Remove a layout before adding another.";
    else profile.presets.push({ name, slots });
    persist();
    return "";
}
const planned = new Map<string, Slot>();
const initialized = new WeakSet<Window>();
function applyPreset(p: Preset) {
    const matches = matchSlots(watched(), p.slots);
    if (!matches.size) return feedback("Join a call with a live camera or watch a screen share first.");
    endFocus();
    if (settings.store.autoTile) changeSetting("autoTile", false);
    if (layoutTimer != null) { window.clearTimeout(layoutTimer); timers.delete(layoutTimer); layoutTimer = undefined; }
    let skipped = 0;
    for (const [t, slot] of matches) {
        const w = getWindow(t);
        if (w && movable(w)) {
            initialized.add(w);
            putSlot(t, slot);
        }
        else if (!w && (!detached(t) || pending.has(t.key))) {
            planned.set(t.key, slot);
            if (!pending.has(t.key)) open(t, slot.pin);
        } else skipped++;
    }
    feedback("Applied " + p.name + ". Auto-tile is off." + (skipped ? " Skipped " + skipped + " unavailable window(s)." : ""));
}
// Wait for movement to settle. Never fight a drag, a tile operation or fullscreen.
const positions = new WeakMap<Window, { last: Area; before?: Area; settleUntil?: number; }>();
function adjust(w: Window, areas: Map<Window, Area>) {
    if (focusView?.originals.has(w)) { positions.delete(w); return; }
    const a = areas.get(w)!, s = workArea(w.screen), prev = positions.get(w);
    const same = (b?: Area) => b && b.left === a.left && b.top === a.top && b.width === a.width && b.height === a.height;
    // A new or programmatically positioned window must settle before we
    // listen for a manual resize. Absorb OS adjustments as the new baseline.
    const now = Date.now();
    // A throttled popout can acknowledge resizeTo long after the quiet
    // interval. Consume the response before looking for another user drag.
    const waiting = pendingSizes.get(w);
    const requested = placements.get(w);
    // Some builds report the outer size immediately and only add the OS
    // frame later. The requested dimensions then match the content exactly.
    if (requested && prev && (a.width !== prev.last.width || a.height !== prev.last.height)
        && requested.width === w.innerWidth && requested.height === w.innerHeight) {
        pendingSizes.delete(w);
        positions.set(w, { last: a, settleUntil: now + 350 });
        return;
    }
    if (waiting && (a.width !== waiting.width || a.height !== waiting.height)) {
        pendingSizes.delete(w);
        if (requested && Math.abs(a.width - requested.width) <= 32 && Math.abs(a.height - requested.height) <= 64) {
            positions.set(w, { last: a, settleUntil: now + 350 });
            return;
        }
    }
    if (!prev || (a.width >= s.width && a.height >= s.height)) {
        positions.set(w, { last: a, settleUntil: now + 600 });
        return;
    }
    if (prev.settleUntil != null) {
        if (!same(prev.last)) prev.settleUntil = now + 350;
        else if (now >= prev.settleUntil) prev.settleUntil = undefined;
        prev.last = a;
        return;
    }
    if (!same(prev.last)) {
        positions.set(w, { last: a, before: prev.before ?? prev.last });
        return;
    }
    const old = prev.before;
    if (!old) return;
    prev.before = undefined;
    let target = a;
    if (profile.options.aspect && (old.width !== a.width || old.height !== a.height)) {
        // Read geometry only. Discord owns the video and its playback.
        const video = w.document.querySelector("video");
        const ratio = video?.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9;
        const chrome = Math.max(0, w.outerHeight - w.innerHeight) + (w.document.querySelector<HTMLElement>(bar)?.offsetHeight ?? 0);
        const side = Math.max(0, w.outerWidth - w.innerWidth);
        if (a.width > side && a.height > chrome) {
            const fit = correctedSize(a, old, ratio, chrome, side);
            if (fit.width > s.width || fit.height > s.height) {
                const width = Math.min(s.width - side, (s.height - chrome) * ratio);
                fit.width = Math.round(width) + side;
                fit.height = Math.round(width / ratio) + chrome;
            }
            target = constrain(fit, s);
        }
    }
    if (profile.options.snap) {
        const peers = [...areas].filter(([other]) => other !== w).map(([, area]) => area);
        target = snapArea(target, s, peers);
    }
    if (!same(target)) place(w, target);
}
// Only a fresh batch gets an initial grid. Existing windows, personal
// defaults, restored positions and explicit layout actions take precedence.
function initialGrid(tiles: Tile[]) {
    const session = generation;
    const opened = new Map<Tile, Window>();
    function arrange(remaining: number) {
        if (session !== generation || settings.store.autoTile || settings.store.remember || focusView) return;
        if (profile.options.profiles && tiles.some(t => profile.friends.some(s => s.owner === slotOwner(t)))) return;
        for (const [tile, w] of opened) {
            if (getWindow(tile) !== w || placements.has(w)) return;
            const original = firstBounds.get(w);
            if (original && !sameArea(original, bounds(w))) return;
        }
        if (tiles.some(t => tracked.get(t.key)?.w !== opened.get(t))) {
            if (remaining) later(() => arrange(remaining - 1), 200);
            return;
        }
        tileWindows(tiles, true);
    }
    return (tile: Tile, w: Window) => {
        if (!firstBounds.has(w)) firstBounds.set(w, bounds(w));
        opened.set(tile, w);
        if (opened.size === tiles.length) later(() => arrange(20), 500);
    };
}
function queueTile() {
    if (!settings.store.autoTile || focusView) return;
    if (layoutTimer != null) { window.clearTimeout(layoutTimer); timers.delete(layoutTimer); }
    layoutTimer = later(() => {
        layoutTimer = undefined;
        if (settings.store.autoTile && !focusView) tileWindows(watched(), true);
    }, 500);
}

// Recovery only reopens a popout after Discord resumes the watched share.
// Never initiate a stream subscription or follow someone to another call.
const recovery = new Map<string, { slot: Slot; channel: string; last: number; interrupted: boolean; }>();
function recover(tiles: Tile[], now: number) {
    if (!profile.options.restore || health().length) return recovery.clear();
    const channel = voiceChannel();
    for (const [owner, item] of recovery) {
        if (item.channel !== channel || now - item.last > 120000) { recovery.delete(owner); continue; }
        if (incompleteCameras.has(tiles) && owner.startsWith("camera:")) continue;
        const t = tiles.find(x => slotOwner(x) === owner);
        if (!t || reconnecting(t)) {
            item.interrupted = true;
        } else if (!getWindow(t) && !detached(t)) {
            if (item.interrupted && !pending.has(t.key)) {
                recovery.delete(owner);
                planned.set(t.key, item.slot);
                trace("Restoring a resumed stream");
                open(t, item.slot.pin);
            } else if (now - item.last > 1500) recovery.delete(owner);
        }
    }
    for (const t of tiles) {
        const slot = snapshot(t);
        const w = getWindow(t);
        const original = w && focusView?.originals.get(w);
        if (original && slot) slot.area = original;
        if (slot && !reconnecting(t))
            recovery.set(slotOwner(t), { slot, channel: t.channelId, last: now, interrupted: false });
    }
}

const listeners = new Set<() => void>();
let revision = 0;
let signature: unknown[] = [];
// UI reads share the most recent participant snapshot. Commands still
// resolve live store data before changing a window or audio connection.
let visibleTiles: Tile[] = [];
// Discord can replace the entire call layout without changing the RTC
// participants. Follow media mounts independently of the store updates.
const callTile = "[data-call-tile],[data-selenium-video-tile]";
const callView = '[class*="callContainer_"],[class*="videoGrid_"],[class*="pictureInPictureVideo_"]';
const videoFrame = '[class*="tile_"],[class*="tileSizer_"],[class*="videoWrapper_"]';
let inlineIds = new Set<string>();
let inlineHosts: HTMLElement[] = [];
let inlineObserver: MutationObserver | undefined;
let inlineTimer: number | undefined;

function scanInline() {
    const hosts = new Set<HTMLElement>();
    const full = document.fullscreenElement;
    for (const media of document.querySelectorAll("video,canvas")) {
        let host = media.closest<HTMLElement>(callTile);
        if (!host) {
            // Focused views can omit the tile attributes. Keep this fallback
            // inside call UI so a chat attachment cannot gain controls.
            const scope = media.closest(callView);
            if (!scope || media.tagName !== "VIDEO") continue;
            host = media.closest<HTMLElement>(videoFrame);
            if (!host || !scope.contains(host)) host = media.parentElement;
        }
        if (!host) continue;
        const owner = host.getAttribute("data-selenium-video-tile");
        if (owner && !inlineIds.has(owner)) continue;
        // The browser only paints descendants of the fullscreen element.
        if (full && full !== media && full.contains(media) && !full.contains(host) && full instanceof HTMLElement)
            host = full;
        hosts.add(host);
    }
    if (hosts.size === inlineHosts.length && inlineHosts.every(host => hosts.has(host))) return;
    inlineHosts = [...hosts];
    invalidate();
}

function queueInline() {
    if (inlineTimer != null) return;
    inlineTimer = later(() => {
        inlineTimer = undefined;
        scanInline();
    }, 40);
}

function stopInline() {
    if (inlineObserver) {
        inlineObserver.disconnect();
        inlineObserver = undefined;
        document.removeEventListener("fullscreenchange", queueInline);
    }
    if (inlineTimer != null) {
        window.clearTimeout(inlineTimer);
        timers.delete(inlineTimer);
        inlineTimer = undefined;
    }
    inlineIds.clear();
    inlineHosts = [];
}

function syncInline(ids: Set<string>) {
    if (!ids.size || !profile.options.button || !IS_DISCORD_DESKTOP || typeof MutationObserver === "undefined")
        return stopInline();
    if (inlineObserver && ids.size === inlineIds.size && [...ids].every(id => inlineIds.has(id))) return;
    inlineIds = ids;
    if (!inlineObserver) {
        const hasMedia = (node: Node) => node instanceof Element && (node.matches("video,canvas") ||
            (node.childElementCount && !node.matches(".vc-sw-layer") && node.querySelector("video,canvas")));
        inlineObserver = new MutationObserver(records => {
            if (inlineTimer != null) return;
            for (const record of records) {
                if (record.type === "attributes" || Array.from(record.addedNodes).some(hasMedia) || Array.from(record.removedNodes).some(hasMedia))
                    return queueInline();
            }
        });
        inlineObserver.observe(document.documentElement, {
            subtree: true, childList: true, attributeFilter: ["data-call-tile", "data-selenium-video-tile"]
        });
        document.addEventListener("fullscreenchange", queueInline);
    }
    scanInline();
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

function renderLayers() {
    syncLayers(model, inlineHosts, tracked.values(), scheduleSync);
}

function invalidate() {
    renderLayers();
    revision++;
    for (const listener of listeners) listener();
}

function publish(tiles: Tile[], windows: Map<string, Window | undefined>, force = false) {
    const ids = new Set<string>();
    visibleTiles = tiles;
    const next: unknown[] = [health().join(","), voiceChannel()];
    for (const t of tiles) {
        const w = windows.get(t.key);
        const outside = !!w || pending.has(t.key) || poppedOut(t);
        if (!outside) {
            ids.add(t.participantId);
            ids.add(t.ownerId);
        }
        next.push(t.key, !!w, outside, w && isPinned(t), !!(w && fullScreen(w)),
            w?.outerWidth, w?.outerHeight, w?.screenX, w?.screenY);
    }
    syncInline(ids);
    if (force || !sameValues(signature, next)) {
        signature = next;
        invalidate();
    } else renderLayers();
}

let lastPulse = 0;
function reconcile() {
    if (enabled) measureScreens(refreshState);
}
function refreshState() {
    if (currentAccount() !== account) {
        flushOpacity();
        automatic.clear();
        liveCameras.clear();
        returning = new WeakSet();
        closeManager();
        recovery.clear();
        planned.clear();
        pinned.clear();
        clearAudio();
        endFocus();
        delayedWindows.clear();
        log.length = 0;
        releaseWindows();
        stopInline();
        for (const t of pending.values()) safely(() => undoPending(t));
        loadProfile();
        invalidate();
    }
    if (!account) return resetPulse();
    const tiles = watched();
    const now = Date.now();
    // After a long sleep, give previously live streams one recovery window.
    // Already interrupted shares retain their original timeout.
    if (lastPulse && now - lastPulse > 30000) {
        for (const item of recovery.values()) if (!item.interrupted) item.last = now;
        nextLookup = 0;
        mediaStore = undefined;
    }
    lastPulse = now;
    checkFocus(tiles);
    recover(tiles, now);
    syncCameras(tiles);
    syncWindows(tiles);
    updateDisplays();
    syncAudio(tiles);
    resetPulse();
    if (!settings.store.autoTile && (profile.options.snap || profile.options.aspect)) {
        const windows = tiles.map(getWindow).filter((w): w is Window => !!w);
        const areas = new Map<Window, Area>();
        for (const w of windows) {
            if (movable(w)) areas.set(w, bounds(w));
            else positions.delete(w);
        }
        for (const w of areas.keys()) adjust(w, areas);
    }
}

// Store events drive the UI. Only poll for changes that the stores cannot
// report, such as cross-display dragging and a delayed popout mount.
function resetPulse() {
    const moving = !settings.store.autoTile && (profile.options.snap || profile.options.aspect);
    const audio = temporary || waitingForAudio || deferredLevels.size || (profile.options.audio && profile.options.floating && tracked.size);
    const statusNeeded = waitingForMount || cancelledOpens.size || (cameraGapUntil > Date.now() && tracked.size) || (moving || activeDisplayList() || desktop() || profile.options.restore) && tracked.size
        || recovery.size || pending.size || managerKey || focusView || delayedWindows.size || audio;
    const needed = enabled && account && IS_DISCORD_DESKTOP && (statusNeeded || historySaves.size);
    const ms = !needed ? 0 : !statusNeeded ? (profile.options.eco ? 2400 : 900)
        : profile.options.eco ? 1500 : moving && tracked.size ? 260 : 750;
    if (ms === period) return;
    if (tickId != null) window.clearInterval(tickId);
    period = ms;
    tickId = ms ? window.setInterval(() => {
        try {
            if (statusNeeded) reconcile();
            for (const save of historySaves) save();
        } catch { trace("Window status unavailable"); }
    }, ms) : undefined;
}
function onChange() { scheduleSync(); }
function resume() {
    endDrag();
    mediaStore = undefined;
    nextLookup = 0;
    scheduleSync();
}

let audioActions: AudioActions | undefined;
let nextActionLookup = 0;
let silent = new WeakMap<Connection, { raw: number; amplitude: number; }>();

let audioUnits = new WeakMap<Connection, number>();
let unitOverrides = new WeakMap<Connection, VolumeUnits>();
let sliderWrites = new WeakMap<Connection, SliderWrite>();
function scopedAudio(t: Tile, connections: Connection[] | Map<string, Connection | null>) {
    return createTarget(t, connections, { mediaStore, audioActions, audioUnits, unitOverrides, silent, sliderWrites });
}

type Channel = AudioTarget & { level: number; };
type Mix = Map<string, Channel>;
const levels = new Map<string, number>();
let defaultsApplied = new WeakSet<Connection>();
// Allow a short setup delay after STREAM_WATCH without keeping an idle poll.
const audioWait = new Map<string, number>();
let waitingForAudio = false;
const deferredLevels = new Map<string, { saved: Channel; until: number; }>();
let mixer: Mix = new Map();
let temporary: { solo?: string; muted: Mix; } | undefined;
let mediaStore: {
    getMediaEngine(): any;
    getLocalVolume?(owner: string, context: "stream"): number;
    getSettings?(context: "stream"): { localVolumes?: Record<string, number>; };
} | undefined;
let nextLookup = 0;

function connectionIndex() {
    const engine = mediaStore?.getMediaEngine();
    const connections: Connection[] = [];
    if (typeof engine?.eachConnection === "function") engine.eachConnection((c: Connection) => { connections.push(c); }, "stream");
    else if (engine?.connections instanceof Map) connections.push(...engine.connections.values());
    else if (engine?.connections) connections.push(...Object.values(engine.connections) as Connection[]);
    return indexConnections(connections);
}

// One engine enumeration per refresh or teardown, including deferred
// restores. Never reuse this index across separate volume writes.
function audioSnapshot() {
    let index: ReturnType<typeof connectionIndex> | undefined;
    return () => index ??= connectionIndex();
}
function readMix(tiles: Tile[], connections = connectionIndex): Mix {
    const result: Mix = new Map();
    // Cameras share voice-chat audio. Never resolve a camera via the
    // owner's screen-share connection, even if they are sharing too.
    if (!profile.options.audio || !tiles.some(tile => !tile.camera)) return result;
    try {
        if (!mediaStore && Date.now() >= nextLookup) {
            nextLookup = Date.now() + 5000;
            mediaStore = typeof MediaEngineStore !== "undefined" && MediaEngineStore
                || findByProps("getMediaEngine", "getLocalVolume");
        }
        if (!audioActions && mediaStore?.getLocalVolume && Date.now() >= nextActionLookup) {
            nextActionLookup = Date.now() + 5000;
            try {
                const actions = findByProps("setLocalVolume", "toggleLocalMute");
                if (typeof actions?.setLocalVolume === "function") audioActions = actions;
            } catch { /* The isolated connection remains available. */ }
            // Some builds expose the settings store and Flux event but
            // hide the action creators. Require a scoped volume map first.
            if (!audioActions && typeof FluxDispatcher?.dispatch === "function") {
                try {
                    if (mediaStore.getSettings?.("stream")?.localVolumes) audioActions = {
                        setLocalVolume(userId, volume, context) {
                            FluxDispatcher.dispatch({ type: "AUDIO_SET_LOCAL_VOLUME", userId, volume, context } as Parameters<typeof FluxDispatcher.dispatch>[0]);
                        }
                    };
                } catch { /* Keep direct connection controls on older clients. */ }
            }
        }
        const indexed = connections();
        for (const tile of tiles) {
            if (tile.camera) continue;
            try {
                const state = ApplicationStreamingStore.getActiveStreamForStreamKey(tile.participantId);
                if (!state || !("state" in state) || state.state === "RECONNECTING") continue;
                const target = scopedAudio(tile, indexed);
                if (!target) continue;
                const level = target.read();
                if (Number.isFinite(level) && level >= 0 && level <= 200) result.set(tile.key, { ...target, level });
            } catch { /* A single closing connection must not break the other sliders. */ }
        }
    } catch {
        mediaStore = undefined;
        trace("Stream-only audio unavailable");
    }
    return result;
}

function writeLevel(channel: Channel, value: number, transient = false) {
    if (!channel.set(value, transient)) return false;
    channel.level = Math.min(200, Math.max(0, value));
    return true;
}

// Undo only our own zeros. A manual change in Discord, or a new connection
// with the same streamer ID, takes precedence over the remembered mix.
function restoreMix(current = readMix(watched())) {
    let failed = 0;
    if (temporary) for (const [key, saved] of temporary.muted) {
        const live = current.get(key);
        if (!live && !saved.connection.destroyed) {
            deferredLevels.set(key, { saved, until: Date.now() + 10000 });
        } else if (live?.connection === saved.connection && live.level === 0 && !writeLevel(live, saved.level, true)) failed++;
    }
    temporary = undefined;
    mixer = current;
    if (failed) feedback("Some levels could not be restored. Check Discord’s stream volume.");
}

function mixMode(solo?: Tile) {
    if (solo?.camera) return;
    const tiles = watched().filter(t => !t.camera), current = readMix(tiles);
    const exit = temporary && temporary.solo === solo?.key;
    restoreMix(current);
    if (exit) return;
    if (!current.size) return feedback("No streams with independent audio are available.");
    if (solo && (!current.get(solo.key)?.level || current.size < 2))
        return feedback("Choose an audible stream and at least one other available share.");
    const muted: Mix = new Map();
    for (const [key, channel] of current) {
        if (key === solo?.key || !channel.level) continue;
        muted.set(key, { ...channel });
        if (!writeLevel(channel, 0, true)) {
            temporary = { muted };
            restoreMix(current);
            return feedback("Could not change the mix. Check Discord’s stream volume.");
        }
    }
    if (muted.size) temporary = { solo: solo?.key, muted };
    else feedback("The other available streams are already silent.");
    if (current.size < tiles.length) feedback("Only streams with independent audio controls were changed.");
}

type Drag = { tile: Tile; connection?: Connection; level?: number; timer?: number; };
let drag: Drag | undefined;
function endDrag() {
    if (drag?.timer != null) {
        window.clearTimeout(drag.timer);
        timers.delete(drag.timer);
    }
    drag = undefined;
}
function beginDrag(t: Tile) {
    endDrag();
    if (!t.camera) drag = { tile: t, connection: mixer.get(t.key)?.connection };
}
function flushDrag() {
    if (!drag || drag.level == null) return;
    const { tile, level } = drag;
    drag.level = undefined;
    if (enabled && account === currentAccount()) changeLevel(tile, level);
    invalidate();
}
function finishDrag() {
    try { flushDrag(); } finally { endDrag(); }
}
function slideLevel(t: Tile, value: number): void {
    if (!enabled || account !== currentAccount() || t.camera || !Number.isFinite(value)) return;
    if (!drag || drag.tile.key !== t.key) return model.act(() => changeLevel(t, value));
    // Show each input immediately. Coalesce the writes, not the identity checks.
    drag.level = value;
    if (drag.timer == null) drag.timer = later(() => {
        if (!drag) return;
        drag.timer = undefined;
        flushDrag();
    }, 16);
    invalidate();
}
function changeLevel(t: Tile, value?: number) {
    if (t.camera) return;
    const current = readMix(watched());
    if (drag?.tile.key === t.key && (!drag.connection || current.get(t.key)?.connection !== drag.connection)) {
        drag.connection = undefined;
        mixer = current;
        return feedback("The stream connection changed. Release the slider and try again.");
    }
    restoreMix(current);
    const channel = mixer.get(t.key);
    if (!channel) return feedback("Use Discord’s stream volume control for this share.");
    const next = value ?? (channel.level > 0 ? 0 : (levels.get(t.key) ?? 100));
    deferredLevels.delete(t.key);
    const before = channel.level;
    const previous = sliderWrites.get(channel.connection);
    if (!writeLevel(channel, next)) return feedback("Could not adjust this stream. Try refreshing audio.");
    // Ignore only the unchanged pre-drag reading, briefly. A different
    // reading, a mute, a reconnect or the deadline ends the grace period.
    if (value != null && before !== channel.level) {
        const stale = previous && previous.until > Date.now() ? previous.stale : new Set<number>();
        stale.add(before);
        stale.delete(channel.level);
        sliderWrites.set(channel.connection, { stale, level: channel.level, until: Date.now() + 650 });
    }
    if (before > 0 && channel.level === 0) levels.set(t.key, before);
    defaultsApplied.add(channel.connection);
    trace("Stream level changed");
}
function mute(t: Tile) { changeLevel(t); }

function saveLevel(t: Tile) {
    if (t.camera) return;
    const channel = readMix(watched()).get(t.key);
    if (!channel || temporary) return feedback("Restore the mix and choose an available stream first.");
    defaultsApplied.add(channel.connection);
    profile.volumes = [{ owner: t.ownerId, level: channel.level }, ...profile.volumes.filter(v => v.owner !== t.ownerId)].slice(0, 50);
    persist();
}
function syncAudio(tiles: Tile[], force = false) {
    waitingForAudio = false;
    if (!profile.options.audio) return;
    tiles = tiles.filter(t => !t.camera);
    const live = new Set(tiles.map(t => t.key));
    const now = Date.now();
    for (const key of audioWait.keys()) if (!live.has(key)) audioWait.delete(key);
    const connections = audioSnapshot();
    for (const [key, item] of deferredLevels) {
        if (item.saved.connection.destroyed) deferredLevels.delete(key);
        else if (now >= item.until) {
            deferredLevels.delete(key);
            if (!restoreDetached(item.saved, connections)) feedback("A stream could not be restored. Check its volume in Discord.");
        }
    }
    for (const key of levels.keys()) if (!live.has(key)) levels.delete(key);
    const visible = managerKey || (profile.options.floating && tracked.size);
    if (!visible && !temporary && !deferredLevels.size && !force && !tiles.some(t => profile.volumes.some(v => v.owner === t.ownerId))) {
        mixer.clear();
        return;
    }
    const current = readMix(tiles, connections);
    for (const [key, item] of deferredLevels) {
        const channel = current.get(key);
        if (!channel) continue;
        deferredLevels.delete(key);
        if (channel.connection === item.saved.connection && channel.level === 0 && !writeLevel(channel, item.saved.level, true))
            feedback("Could not restore a stream. Check its volume in Discord.");
    }
    const changed = mixer.size !== current.size || [...current].some(([k, v]) =>
        mixer.get(k)?.level !== v.level || mixer.get(k)?.connection !== v.connection || mixer.get(k)?.native !== v.native);
    const reset = temporary && ((temporary.solo && !current.get(temporary.solo)?.level)
        || [...temporary.muted].some(([key, old]) => current.get(key)?.connection !== old.connection || current.get(key)?.level !== 0)
        || [...current].some(([key, v]) => key !== temporary?.solo && v.level > 0));
    if (reset) restoreMix(current);
    for (const t of tiles) {
        const channel = current.get(t.key);
        const saved = profile.volumes.find(v => v.owner === t.ownerId);
        if (!channel) {
            if (saved && !audioWait.has(t.key)) audioWait.set(t.key, now + 10000);
            if (saved && now < audioWait.get(t.key)!) waitingForAudio = true;
            continue;
        }
        audioWait.delete(t.key);
        if (defaultsApplied.has(channel.connection) || temporary) continue;
        defaultsApplied.add(channel.connection);
        // Respect existing mutes. Apply preferences once on a new connection.
        if (saved && channel.level > 0 && channel.level !== saved.level) {
            if (saved.level === 0) levels.set(t.key, channel.level);
            writeLevel(channel, saved.level);
        }
    }
    mixer = current;
    if ((changed || reset) && visible) invalidate();
}
// The participant may briefly disappear before its connection is destroyed.
// Restore only our original, still-silent, live connection on timeout or stop.
function restoreDetached(saved: Channel, connections: typeof connectionIndex) {
    try {
        const { connection } = saved;
        if (connection.destroyed) return true;
        // A missing tile can outlive the connection it used to represent.
        // Restore only while the engine still reports that unique connection.
        if (!connection.streamUserId || connections().get(connection.streamUserId) !== connection) return false;
        return saved.read() !== 0 || saved.set(saved.level, true);
    } catch { return false; }
}

function clearAudio() {
    endDrag();
    if (temporary || deferredLevels.size) {
        const connections = audioSnapshot();
        const channels = readMix(watched(), connections);
        if (temporary) safely(() => restoreMix(channels));
        let failed = false;
        for (const [key, { saved }] of deferredLevels) {
            const live = channels.get(key);
            if (saved.connection.destroyed) continue;
            if (!live) { if (!restoreDetached(saved, connections)) failed = true; }
            else if (live.connection === saved.connection && live.level === 0 && !writeLevel(live, saved.level, true)) failed = true;
        }
        if (failed) notify("A reconnecting stream could not be restored. Check its volume in Discord.");
    }
    deferredLevels.clear();
    audioWait.clear();
    waitingForAudio = false;
    defaultsApplied = new WeakSet();
    audioUnits = new WeakMap();
    unitOverrides = new WeakMap();
    sliderWrites = new WeakMap();
    silent = new WeakMap();
    audioActions = undefined;
    nextActionLookup = 0;
    levels.clear();
    mixer.clear();
    mediaStore = undefined;
    nextLookup = 0;
}
// Electron can require user activation in the popout itself. Give the
// manager a reversible fit-to-display action and put the final click in
// the document that actually owns the fullscreen request.
const expanded = new WeakMap<Window, { area: Area; cancel: (e: KeyboardEvent) => void; }>();
function restoreWindow(w: Window, render = true) {
    const previous = expanded.get(w);
    if (!previous) return;
    expanded.delete(w);
    if (liveDocument(w)) {
        w.removeEventListener("keydown", previous.cancel, true);
        if (movable(w) && !returning.has(w)) {
            try { place(w, previous.area); } catch { trace("Could not restore the window size"); }
        }
    }
    if (render) {
        status = "";
        invalidate();
    }
}
async function fullscreen(w: Window, local = false) {
    const doc = liveDocument(w);
    if (!enabled || !doc || transitioning.has(w)) return;
    if (![...tracked.values()].some(entry => entry.w === w && entry.doc === doc)) syncWindows();
    const session = generation;
    const current = () => enabled && generation === session && liveDocument(w) === doc &&
        [...tracked.values()].some(entry => entry.w === w && entry.doc === doc);
    if (!current()) return feedback("Wait for the stream to finish opening.");
    moves.delete(w);
    if (doc.fullscreenElement) {
        domOwned.delete(w);
        try { await doc.exitFullscreen(); }
        catch { if (current()) feedback("Press Escape in the popout to exit fullscreen."); }
        if (current() && desktop()) await scanDesktop(true);
        if (current()) invalidate();
        return;
    }
    if (expanded.has(w)) {
        restoreWindow(w);
        if (!local) return feedback("Window size restored.");
    }
    const api = desktop();
    if (api && (!local || nativeWindows.get(w)?.full)) {
        if (!nativeWindows.has(w)) await scanDesktop(true);
        if (!current() || transitioning.has(w)) return;
        const target = nativeWindows.get(w);
        if (target) {
            const enter = !target.full;
            transitioning.add(w);
            scan++;
            try {
                const result = await api.fullscreen(target.key, target.id, enter);
                // Older preload helpers return only the final boolean.
                const { full, changed } = typeof result === "boolean" ? { full: result, changed: result === enter } : result;
                if (!current()) {
                    if (full && enter && changed) void api.fullscreen(target.key, target.id, false).catch(() => {});
                    return;
                }
                target.full = full;
                if (full && enter && changed) nativeOwned.add(w);
                if (!full) nativeOwned.delete(w);
                if (full === enter) { status = ""; return; }
            } catch { trace("Desktop fullscreen unavailable"); }
            finally {
                transitioning.delete(w);
                if (current()) invalidate();
            }
            if (!current()) return;
            if (!enter) return feedback("Press Escape in the popout to leave fullscreen.");
        }
    }
    try { w.focus?.(); } catch { /* Focus is optional for an in-window click. */ }
    const mount = doc.getElementById("app-mount");
    let entered = false;
    try {
        if (mount) {
            await mount.requestFullscreen({ navigationUI: "hide" });
            entered = doc.fullscreenElement === mount;
        }
    } catch { /* Discord may have entered fullscreen independently. */ }
    if (!current()) {
        if (entered && liveDocument(w) === doc) void doc.exitFullscreen().catch(() => {});
        return;
    }
    if (doc.fullscreenElement) {
        if (entered && mount) domOwned.set(w, mount);
        const entry = [...tracked.values()].find(entry => entry.w === w)!;
        doc.addEventListener("fullscreenchange", entry.syncFullscreen);
        status = "";
        invalidate();
        return;
    }
    if (local) return feedback("Fullscreen was blocked. Use the popout’s own fullscreen control.");
    if (!movable(w)) return feedback("Restore the popout and try fullscreen again.");
    const area = bounds(w);
    const cancel = (e: KeyboardEvent) => {
        if (e.key === "Escape" && !doc.fullscreenElement) restoreWindow(w);
    };
    try { place(w, workArea(w.screen)); } catch { /* Still offer the activation button. */ }
    expanded.set(w, { area, cancel });
    w.addEventListener("keydown", cancel, true);
    invalidate();
    later(() => {
        if (!current() || !expanded.has(w)) return;
        const button = doc.getElementById("vc-sw-enter-fullscreen");
        if (button?.getClientRects().length) return feedback("Click Enter fullscreen in the popout to finish, or press Escape to restore its size.");
        restoreWindow(w);
        feedback(settings.store.borderless ? "Focus the popout and press " + keyLabel(profile.keys.fullscreen) + " for fullscreen."
            : "Use the popout’s own fullscreen control or enable Borderless fullscreen.");
    }, 350);
}
type Setting = keyof typeof options | "autoTile" | "autoOpen" | "shortcuts" | "borderless" | "compactBar" | "remember";
let managerKey: string | undefined;
let managerOpened = 0;
let managerSession = 0;
let status = "";

function feedback(text: string) {
    if (!managerKey) return notify(text);
    status = text;
    invalidate();
}

function closeManager() {
    const key = managerKey;
    managerKey = undefined;
    if (key) closeModal(key);
    resetPulse();
}

function openManager(): void {
    if (!enabled) return;
    if (managerKey) {
        // A Discord remount can discard the modal without its close callback.
        // Allow time for the opening animation before treating it as stale.
        if (typeof document === "undefined" || document.getElementById("vc-stream-windows-manager")) return;
        const remaining = 1000 - (Date.now() - managerOpened);
        if (remaining > 0) {
            const session = managerSession;
            later(() => {
                if (managerKey && session === managerSession && !document.getElementById("vc-stream-windows-manager"))
                    showManager();
            }, remaining);
            return;
        }
    }
    showManager();
}
function recoverLayers() {
    if (!enabled || (!tracked.size && !inlineHosts.length)) return;
    const session = generation;
    later(() => {
        if (session !== generation) return;
        checkLayers();
        if (inlineObserver) scanInline();
        renderLayers();
    }, 250);
}
function showManager() {
    if (managerKey) {
        try { closeManager(); } catch { trace("Cleared a stale manager"); }
    }
    if (!IS_DISCORD_DESKTOP) return notify("Use StreamWindows in desktop Discord.");
    status = "";
    visibleTiles = watched();
    syncAudio(visibleTiles, true);
    const session = ++managerSession;
    const key: string = openModal(props => React.createElement(Manager, { modalProps: props, model }), {
        onCloseCallback() {
            if (managerSession !== session) return;
            managerKey = undefined;
            endDrag();
            resetPulse();
            recoverLayers();
        }
    });
    managerKey = key;
    managerOpened = Date.now();
    recoverLayers();
    resetPulse();
}

function changeSetting(key: Setting, value: boolean) {
    if (key === "audio" && !value) clearAudio();
    if (key === "autoTile") endFocus();
    if (key === "autoCameras") liveCameras = new Set(value ? watched().filter(t => t.camera).map(t => t.key) : []);
    if (Object.hasOwn(options, key)) {
        profile.options[key as keyof typeof options] = value;
        persist();
    } else {
        applyBehavior({ ...behavior(), [key]: value });
        if (key === "autoOpen" && !value) automatic.clear();
        persist();
        if (key === "borderless" || key === "remember" || key === "autoTile") refreshWindows();
    }
    if (key === "autoTile" || key === "snap" || key === "aspect") {
        for (const { w } of tracked.values()) positions.delete(w);
    }
    if (key === "autoTile") queueTile();
    if (key === "audio" && value) syncAudio(watched(), true);
    if (key === "restore" && !value) recovery.clear();
    if (key === "debug" && !value) log.length = 0;
    if (key === "profiles") refreshWindows();
    resetPulse();
    scheduleSync();
    invalidate();
}

function saveDefault(t: Tile) {
    const slot = snapshot(t);
    if (!slot) return feedback("Restore this window and leave fullscreen first.");
    profile.friends = [slot, ...profile.friends.filter(s => s.owner !== slotOwner(t))].slice(0, 50);
    persist();
    feedback("Saved display, position, size and pin for this video.");
}

const version = "1.1.2";
const releasePage = "https://github.com/FrostByte404/StreamWindows/releases/latest";
let checking: AbortController | undefined;
let updateStatus = "";

function releaseStatus(tag: unknown) {
    if (typeof tag !== "string" || !/^v\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(tag)) throw Error("Unexpected version");
    const local = version.split(".").map(Number);
    const remote = tag.slice(1).split(".").map(Number);
    const diff = remote.findIndex((n, i) => n !== local[i]);
    if (diff < 0) return "You have the latest stable version.";
    return remote[diff] > local[diff] ? "Update available · " + tag : "Latest stable release · " + tag;
}

async function checkUpdates() {
    if (checking || !enabled) return;
    const controller = checking = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    updateStatus = "Checking GitHub…";
    invalidate();
    let result: string;
    try {
        const response = await fetch("https://api.github.com/repos/FrostByte404/StreamWindows/releases/latest", {
            credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", signal: controller.signal
        });
        if (!response.ok) throw Error("Release unavailable");
        result = releaseStatus((await response.json()).tag_name);
    } catch {
        result = "Could not check GitHub. Open Releases to check manually.";
    } finally {
        window.clearTimeout(timeout);
    }
    if (controller !== checking || !enabled) return;
    checking = undefined;
    updateStatus = result;
    invalidate();
}

// Export counts and feature flags only. Layouts, identifiers, file paths,
// keyboard bindings and free-form logs never enter this report.
function diagnosticReport() {
    const tiles = watched();
    return JSON.stringify({
        compatibility: { unavailable: health() },
        version, testBuild: 2, build: "SW_RENDERER_112_TEST2", platform: isMac ? "macOS" : /^Win/.test(navigator.platform) ? "Windows" : "Other",
        displays: monitors(tiles.map(getWindow)).length, enumerated: activeDisplayList(), desktopHelper: !!desktopAreas,
        streams: tiles.filter(t => !t.camera).length, cameras: tiles.filter(t => t.camera).length, windows: tiles.filter(t => getWindow(t)).length,
        inlineTargets: inlineHosts.length, popoutTargets: tracked.size, ...layerCounts(),
        button: profile.options.button, floating: profile.options.floating,
        opening: pending.size, layouts: profile.presets.length, streamerDefaults: profile.friends.length,
        focus: !!focusView, audio: profile.options.audio, independentStreams: mixer.size,
        discordVolumeStreams: [...mixer.values()].filter(channel => channel.native).length,
        savedLevels: profile.volumes.length, temporaryMix: !!temporary,
        autoTile: settings.store.autoTile, recovery: profile.options.restore,
        storage: readOnly ? "unavailable" : "ready", economy: profile.options.eco,
        events: profile.options.debug ? log.slice(-30) : []
    }, null, 2);
}

const model = {
    releasePage, checkUpdates, diagnosticReport, beginDrag, endDrag, finishDrag, slideLevel,
    get visibleTiles() { return visibleTiles; },
    get health() { return health(); },
    recheck() {
        failures.clear();
        invalidate();
        scheduleSync();
    },
    get checking() { return !!checking; },
    get updateStatus() { return updateStatus; },
    subscribe, revision: () => revision,
    get active() { return enabled && IS_DISCORD_DESKTOP; },
    get ready() { return ready; },
    get inlineHosts() { return inlineHosts; },
    openFromPopout() {
        try { window.focus(); } catch { /* Discord may decline a focus request. */ }
        openManager();
    },
    get options() { return profile.options; },
    get config() {
        const { autoOpen, autoTile, borderless, compactBar, remember, shortcuts } = settings.store;
        return { autoOpen, autoTile, borderless, compactBar, remember, shortcuts, ...profile.options };
    },
    get profile() { return profile; },
    get status() { return readOnly ? "Local storage unavailable. Changes are temporary." : status; },
    get overlays() { return Array.from(tracked.values()); },
    get log() { return log; },
    labels, defaults, keyLabel, binding, changeSetting, notify: feedback, openManager,
    watched, detached, getWindow, liveDocument, titleFor, slotOwner, movable, isPinned, setPin, fullscreen, fullScreen,
    expanded: (w: Window) => expanded.has(w),
    borderlessCSS, fullscreenCSS: bar + " { display: none !important; }", grip, monitors, detectDisplays, moveToDisplay, changeLevel, mute, saveLevel, mixMode,
    focusMode, endFocus,
    get focused() { return focusView?.key; },
    get solo() { return temporary?.solo; },
    get mixing() { return !!temporary; },
    get channelCount() { return mixer.size; },
    level(t: Tile) { return drag?.tile.key === t.key && drag.level != null ? drag.level : mixer.get(t.key)?.level; },
    discordVolume(t: Tile) { return mixer.get(t.key)?.native; },
    volumeUnits(t: Tile) {
        const channel = mixer.get(t.key);
        return channel && (unitOverrides.get(channel.connection) ?? "auto");
    },
    setVolumeUnits(t: Tile, units: string) {
        const channel = mixer.get(t.key);
        if (!channel || temporary || (units !== "auto" && units !== "gain" && units !== "percent")) return;
        const c = channel.connection;
        audioUnits.delete(c);
        sliderWrites.delete(c);
        unitOverrides.set(c, units);
        mixer = readMix(watched());
    },
    refreshAudio() { endDrag(); nextLookup = nextActionLookup = 0; mediaStore = undefined; syncAudio(watched(), true); },
    restoreMix: () => restoreMix(),
    forgetLevel(owner: string) {
        profile.volumes = profile.volumes.filter(v => v.owner !== owner);
        persist();
    },
    saveDefault, savePreset, applyPreset, run, currentSlots, template, sameArea, scaleArea, displayFor, exportLayout, importLayout,
    act(action: () => void) {
        if (!enabled || currentAccount() !== account) return;
        safely(action);
        invalidate();
        scheduleSync();
    },
    forget(owner: string) {
        profile.friends = profile.friends.filter(x => x.owner !== owner);
        persist();
    },
    remove(preset: Preset) {
        profile.presets = profile.presets.filter(p => p !== preset);
        persist();
    },
    resetKeys() {
        profile.keys = { ...defaults };
        persist();
    },
    flushOpacity,
    opacity(value: number) {
        profile.opacity = value;
        invalidate();
        if (opacityTimer != null) {
            window.clearTimeout(opacityTimer);
            timers.delete(opacityTimer);
        }
        opacityTimer = later(flushOpacity, 220);
    }
};

export type Model = typeof model;

export default definePlugin({
    name: "StreamWindows",
    description: "Open screen shares and live cameras in separate windows, pin videos or arrange windows by monitor.",
    authors: [{ name: "StreamWindows", id: 0n }],
    tags: ["Media", "Utility"],
    settings,
    settingsAboutComponent: () => React.createElement("button", {
        type: "button", onClick: openManager,
        style: { padding: "10px 16px", borderRadius: 8, background: "#a8b2ff", color: "#161932", fontWeight: 600, cursor: "pointer" }
    }, "Open Stream Manager"),
    contextMenus: { "stream-context": patch, "user-context": patch },
    flux: {
        STREAM_WATCH({ streamKey }: { streamKey: string; }) {
            if (enabled && settings.store.autoOpen && streamKey) queueAutoOpen(streamKey);
        }
    },
    start() {
        enabled = true;
        failures.clear();
        if (missing().length) notify("Discord functions are unavailable. Stream controls are paused. Open StreamWindows for details.");
        loadProfile();
        if (desktop()) void scanDesktop(true);
        UserStore?.addChangeListener?.(onChange);
        ChannelRTCStore?.addChangeListener?.(onChange);
        ApplicationStreamingStore?.addChangeListener?.(onChange);
        SelectedChannelStore?.addChangeListener?.(onChange);
        PopoutWindowStore?.addChangeListener?.(scheduleSync);
        scheduleSync();
        window.addEventListener("keydown", onKey, true);
        window.addEventListener("online", resume);
        window.addEventListener("pageshow", resume);
    },
    stop() {
        flushOpacity();
        automatic.clear();
        liveCameras.clear();
        clearAudio();
        endFocus();
        delayedWindows.clear();
        enabled = false;
        returning = new WeakSet();
        checking?.abort(); checking = undefined; updateStatus = "";
        generation++;
        resetPulse();
        closeManager();
        clearLayers();
        UserStore?.removeChangeListener?.(onChange);
        ChannelRTCStore?.removeChangeListener?.(onChange);
        invalidate();
        void desktop()?.detach?.().catch(() => {});
        displays = desktopAreas = undefined;
        scan++;
        scanning = undefined;
        nextScan = 0;
        topology = undefined;
        fallbackDisplays = [];
        ready = false;
        recovery.clear(); planned.clear(); pinned.clear(); levels.clear(); log.length = 0;
        ApplicationStreamingStore?.removeChangeListener?.(onChange);
        SelectedChannelStore?.removeChangeListener?.(onChange);
        PopoutWindowStore?.removeChangeListener?.(scheduleSync);
        refreshTimer = undefined;
        releaseWindows();
        waitingForMount = false;
        signature = [];
        visibleTiles = [];
        stopInline();
        window.removeEventListener("keydown", onKey, true);
        window.removeEventListener("online", resume);
        window.removeEventListener("pageshow", resume);
        lastPulse = 0;
        for (const id of timers) window.clearTimeout(id);
        timers.clear();
        layoutTimer = undefined;
        for (const tile of pending.values()) safely(() => undoPending(tile));
        pending.clear();
        cancelledOpens.clear();
        cameraGapUntil = 0;
    }
});
