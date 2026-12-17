// SPDX-License-Identifier: GPL-3.0-or-later
// StreamWindows 1.1.1 for Vencord and Equicord. Userplugin for the Electron Discord desktop client.

import { addServerListElement, removeServerListElement, ServerListRenderPosition } from "@api/ServerList";
import { findGroupChildrenByChildId, type NavContextMenuPatchCallback } from "@api/ContextMenu";
import * as DataStore from "@api/DataStore";
import { showNotification } from "@api/Notifications";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { findByProps } from "@webpack";
import { ApplicationStreamingStore, ChannelRTCStore, closeModal, FluxDispatcher, MediaEngineStore, Menu, openModal, PopoutWindowStore, React, ReactDOM, SelectedChannelStore, UserStore } from "@webpack/common";

import { type Area, constrain, correctedSize, displayFor, exportLayout, focusAreas, grid, importLayout, matchSlots, sameArea, scaleArea, type Slot, snapArea, template, type Tile, valid } from "./layout";
import { Manager, StreamSurface } from "./ui";

const isMac = typeof navigator !== "undefined" && /^Mac/i.test(navigator.platform);
function keyLabel(value: string) {
    return isMac ? value.replace("Ctrl+", "Control+").replace("Meta+", "Command+").replace("Alt+", "Option+").replace("Enter", "Return") : value;
}
const settings = definePluginSettings({
    borderless: {
        type: OptionType.BOOLEAN,
        description: "Keep the title bar visible until fullscreen. Double-click the video or use the fullscreen shortcut.",
        default: false,
        onChange: refreshWindows
    },
    compactBar: {
        type: OptionType.BOOLEAN,
        description: "With Borderless enabled, replace the windowed title bar with a small drag handle at the top center.",
        default: false,
        onChange: refreshWindows
    },
    remember: {
        type: OptionType.BOOLEAN,
        description: "Remember the last window size and position for each stream in this call across sessions.",
        default: false,
        onChange: refreshWindows
    },
    shortcuts: {
        type: OptionType.BOOLEAN,
        description: "Use your configured shortcuts. The manager opens by default with " + (isMac ? "Control+Command+M." : "Ctrl+Alt+M."),
        default: true
    },
    autoOpen: {
        type: OptionType.BOOLEAN,
        description: "Open a window when you start watching a new stream. Leave this off to open streams manually.",
        default: false
    },
    autoTile: {
        type: OptionType.BOOLEAN,
        description: "Tile windows on each monitor when popouts open or close. This overrides saved positions.",
        default: false,
        onChange: refreshWindows
    }
});

export type Command = "open" | "pin" | "grid" | "return" | "home";
const pending = new Map<string, Tile>();
const timers = new Set<number>();
let enabled = false;
let layoutTimer: number | undefined;

// Limit the stylesheet to a watched stream's own document. The outer
// native frame, if supplied by the OS, is intentionally left alone.
const bar = '[data-popout-root] :is([class^="popout_"],[class*=" popout_"]) > :is([class^="titleBar_"],[class*=" titleBar_"])';
const grip = "vc-stream-windows-grip";
function borderlessCSS(compact: boolean) {
    // A native drag region can stop delivering mouse events. Its visibility
    // must not depend on a hover timer or mouseleave.
    return `
        ${bar} {
            display: ${compact ? "none" : "flex"} !important;
            flex-shrink: 0 !important; min-height: 28px !important;
            margin: 8px 8px 0 !important; width: auto !important;
            -webkit-app-region: drag !important; app-region: drag !important;
        }
        ${bar} :is(button, a, input, [role="button"], [class*="winButton"]) {
            -webkit-app-region: no-drag !important; app-region: no-drag !important;
        }
        #${grip} {
            position: fixed; top: 12px; left: 50%; transform: translateX(-50%);
            width: min(144px, 48vw); height: 22px; border-radius: 11px;
            background: rgb(20 22 28 / 75%); z-index: 2147483646;
            display: grid; place-items: center; user-select: none;
            -webkit-app-region: drag; app-region: drag;
        }
        #${grip}::before {
            content: ""; width: 45%; height: 4px; border-radius: 2px;
            background: rgb(255 255 255 / 80%);
        }
        ${compact ? "" : `html:has(${bar}) #${grip} { display: none !important; }`}
        html:has(:fullscreen) ${bar}, html:has(:fullscreen) #${grip} { display: none !important; }
    `;
}
const tracked = new Map<string, { tile: Tile; w: Window; doc: Document; dispose: () => void; }>();
let refreshTimer: number | undefined;
let waitingForMount = false;

function bounds(w: Window): Area {
    return { left: w.screenX, top: w.screenY, width: w.outerWidth, height: w.outerHeight };
}

function attachBorderless(w: Window) {
    const doc = w.document;
    const mount = doc.getElementById("app-mount")!;
    let changing = false, active = true, ownsFullscreen = false;
    function fullscreenChanged() {
        if (doc.fullscreenElement !== mount) ownsFullscreen = false;
        scheduleSync();
    }
    async function toggleFullscreen() {
        if (changing || !active) return;
        changing = true;
        try {
            if (doc.fullscreenElement) await doc.exitFullscreen();
            else {
                // Discord's popout store uses this element to detect fullscreen.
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
        if (chord(e) === profile.keys.fullscreen || (e.key === "Escape" && doc.fullscreenElement === mount)) handleToggle(e);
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
    return () => {
        active = false;
        doc.removeEventListener("fullscreenchange", fullscreenChanged);
        w.removeEventListener("keydown", keys, true);
        w.removeEventListener("dblclick", doubleClick, true);
        if (!isMac) w.removeEventListener("click", maximize, true);
        if (!w.closed && ownsFullscreen && doc.fullscreenElement === mount)
            void doc.exitFullscreen().catch(() => {});
    };
}

// Every window shares one timer, including position history.
const historySaves = new Set<() => void>();
function watchWindow(tile: Tile, w: Window) {
    const doc = w.document;
    const removeBorderless = settings.store.borderless ? attachBorderless(w) : undefined;
    const db = "StreamWindows:v1:" + account;
    const custom = planned.get(tile.key);
    const first = !initialized.has(w);
    if (ready) initialized.add(w);
    const friend = profile.options.profiles ? profile.friends.find(x => x.owner === tile.ownerId) : undefined;
    if (custom || (first && friend)) {
        planned.delete(tile.key);
        putSlot(tile, (custom ?? friend)!, !settings.store.autoTile);
    }
    const remember = settings.store.remember && !settings.store.autoTile && !friend;
    let alive = true, historyReady = false;
    let last = bounds(w);
    type Layout = Record<string, Area>;
    const save = (force = false) => {
        if (displaced.has(w) || delayedWindows.has(w) || focusView?.originals.has(w) || !remember || !historyReady || w.closed || doc.fullscreenElement || doc.hidden || settings.store.autoTile) return;
        const area = bounds(w);
        if (!valid(area) || area.left <= -30000 || area.top <= -30000) return;
        if (!force && area.left === last.left && area.top === last.top && area.width === last.width && area.height === last.height) return;
        last = area;
        DataStore.update<Layout>(db, old => {
            const entries = Object.entries(old ?? {}).filter(([k]) => k !== tile.key).slice(-49);
            return { ...Object.fromEntries(entries), [tile.key]: area };
        }).catch(e => console.error("[StreamWindows] Save failed", e));
    };
    const closing = () => save(true);
    if (remember) {
        const original = last;
        DataStore.get<Layout>(db).then(layout => {
            if (!alive || w.closed || doc.fullscreenElement || settings.store.autoTile) return;
            if (custom || !first || focusView?.originals.has(w)) return;
            const area = layout?.[tile.key];
            if (!valid(area) || JSON.stringify(bounds(w)) !== JSON.stringify(original)) return;
            if (displaced.has(w)) return;
            if (displays && !titleVisible(area, monitors()))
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
    tracked.set(tile.key, {
        tile, w, doc,
        dispose() {
            alive = false;
            historySaves.delete(save);
            if (!w.closed) {
                save(true);
                w.removeEventListener("beforeunload", closing);
            }
            removeBorderless?.();
        }
    });
}

function untrack(key: string) {
    const entry = tracked.get(key);
    pinned.delete(key);
    tracked.delete(key);
    if (entry) {
        placements.delete(entry.w);
        try { entry.dispose(); } catch { trace("Window closed during cleanup"); }
    }
}

function syncWindows(tiles = watched()) {
    if (!enabled || !account) return;
    let changed = false;
    for (const [key, entry] of tracked) {
        if (tiles.some(t => t.key === key && getWindow(t) === entry.w) && entry.doc === liveDocument(entry.w)) continue;
        changed = true;
        untrack(key);
    }
    waitingForMount = false;
    for (const t of tiles) {
        const w = getWindow(t);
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
    publish(tiles, changed);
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
    releaseWindows();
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
function watched(): Tile[] {
    if (health().length) return [];
    try { return readTiles(); }
    catch { fault("stream data"); return []; }
}
function readTiles(): Tile[] {
    const channelId = voiceChannel();
    const self = currentAccount();
    if (!channelId || !self) return [];
    const result: Tile[] = [];
    for (const p of ChannelRTCStore.getStreamParticipants(channelId)) {
        if (p.stream && (typeof p.id !== "string" || typeof p.stream.ownerId !== "string" || typeof p.stream.channelId !== "string"))
            throw Error("Unexpected participant format");
        if (!p.stream || p.stream.channelId !== channelId || p.stream.ownerId === self) continue;
        const active = ApplicationStreamingStore.getActiveStreamForStreamKey(p.id);
        if (!active || !("state" in active) || typeof active.state !== "string"
            || !["ACTIVE", "PAUSED", "RECONNECTING"].includes(active.state)) continue;
        result.push({
            channelId, participantId: p.id, ownerId: p.stream.ownerId,
            key: `DISCORD_CALL_TILE_POPOUT_${channelId}_${p.id}`
        });
    }
    return result;
}

function liveDocument(w: Window) {
    try { return w.closed ? undefined : w.document ?? undefined; }
    catch { return undefined; } // Electron may detach the window before its store updates.
}

function getWindow(tile: Tile) {
    try {
        const w = PopoutWindowStore?.getWindow?.(tile.key);
        return w && liveDocument(w) ? w : undefined;
    } catch { fault("getWindow"); return undefined; }
}

function poppedOut(tile: Tile) {
    try { return ChannelRTCStore?.isParticipantPoppedOut?.(tile.channelId, tile.participantId); }
    catch { fault("isParticipantPoppedOut"); return false; }
}

function detached(tile: Tile) {
    return pending.has(tile.key) || !!getWindow(tile)
        || poppedOut(tile);
}

function undoPending(tile: Tile) {
    planned.delete(tile.key);
    if (!pending.delete(tile.key) || getWindow(tile)) return;
    if (poppedOut(tile))
        dispatch("CHANNEL_RTC_RETURN_PARTICIPANT", participant(tile));
}

function open(tile: Tile, pin: boolean) {
    if (detached(tile) || health().length) return;
    pending.set(tile.key, tile);
    const failed = () => {
        if (pending.get(tile.key) !== tile) return;
        undoPending(tile);
        notify("A window did not open. Try the stream's built-in popout.");
    };
    function verify(attempt: number) {
        if (pending.get(tile.key) !== tile) return;
        if (!watched().some(t => t.key === tile.key)) { undoPending(tile); return; }
        if (getWindow(tile)) {
            pending.delete(tile.key);
            scheduleSync();
            if (pin || (profile.options.pinNew && !planned.has(tile.key) && !(profile.options.profiles && profile.friends.some(s => s.owner === tile.ownerId))))
                setPin(tile, true);
            queueTile();
        } else if (attempt < 30) later(() => verify(attempt + 1), 150);
        else failed();
    }
    try {
        dispatch("CHANNEL_RTC_POPOUT_PARTICIPANT", participant(tile));
        dispatch("CALL_TILE_POPOUT_WINDOW_OPEN", participant(tile));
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

function tileWindows(tiles: Tile[], quiet = false) {
    const groups = new Map<string, { area: Area; windows: Window[]; }>();
    for (const tile of tiles) {
        const w = getWindow(tile);
        if (!w || !movable(w)) continue;
        const screen = w.screen as Screen & { availLeft?: number; availTop?: number; };
        const area = {
            left: screen.availLeft ?? 0, top: screen.availTop ?? 0,
            width: screen.availWidth, height: screen.availHeight
        };
        const id = JSON.stringify(area);
        if (!groups.has(id)) groups.set(id, { area, windows: [] });
        groups.get(id)!.windows.push(w);
    }
    let moved = 0;
    for (const { area, windows } of groups.values()) {
        if (windows.length < 2) continue;
        const cells = grid(area, windows.length);
        cells.forEach((cell, i) => {
            if (place(windows[i], cell)) moved++;
        });
        // Check once after Chromium commits the window bounds. Compensate for
        // small frame offsets only, never chase a user drag or an OS minimum.
        later(() => cells.forEach((cell, i) => {
            const w = windows[i];
            if (placements.get(w) !== cell || !movable(w) || !sameArea(area, workArea(w.screen))) return;
            const actual = bounds(w);
            const dx = cell.left - actual.left, dy = cell.top - actual.top;
            const dw = cell.width - actual.width, dh = cell.height - actual.height;
            if (sameArea(cell, actual) || Math.abs(dx) > 24 || Math.abs(dy) > 48 || Math.abs(dw) > 32 || Math.abs(dh) > 64) return;
            const corrected = { left: cell.left + dx, top: cell.top + dy, width: cell.width + dw, height: cell.height + dh };
            if (valid(corrected)) place(w, corrected);
        }), 200);
    }
    if (!moved && !quiet) notify("Open at least two non-fullscreen stream windows on one monitor.");
}

function run(command: Command, selected?: Tile) {
    if (!enabled) return;
    safely(() => {
        if (!IS_DISCORD_DESKTOP) return notify("Use the Electron desktop app with Equicord or Vencord.");
        const tiles = watched().filter(t => !selected || selected.key === t.key);
        if (!tiles.length) return notify("Start watching a stream first.");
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
            // Otherwise one torn-down popout can unmount the server-list button.
            const closing: Tile[] = [];
            for (const t of tiles) {
                recovery.delete(t.ownerId);
                planned.delete(t.key);
                if (getWindow(t)) {
                    pending.delete(t.key);
                    untrack(t.key);
                    closing.push(t);
                } else undoPending(t);
            }
            if (closing.length) {
                if (typeof ReactDOM !== "undefined" && typeof ReactDOM.flushSync === "function")
                    ReactDOM.flushSync(invalidate);
                else invalidate();
                for (const t of closing) safely(() => dispatch("POPOUT_WINDOW_CLOSE", { key: t.key }));
                scheduleSync();
                queueTile();
            }
            return;
        }
        const available = tiles.filter(t => !detached(t));
        if (!available.length) return notify("Those streams are already popped out.");
        for (const tile of available) open(tile, command === "pin");
    });
}

const patch: NavContextMenuPatchCallback = (children, props) => {
    const stream = props?.stream;
    if (!enabled || !IS_DISCORD_DESKTOP || !stream) return;
    const tiles = watched();
    const current = tiles.find(t => t.channelId === stream.channelId && t.ownerId === stream.ownerId);
    if (!current) return;
    const item = (id: string, label: string, command: Command, target?: Tile) =>
        React.createElement(Menu.MenuItem, { id: "vc-stream-windows-" + id, label, action: () => run(command, target) });
    children.push(React.createElement(Menu.MenuSeparator, null));
    children.push(React.createElement(Menu.MenuItem, {
        id: "vc-stream-windows-manager", label: "Stream Manager", action: () => openManager()
    }));
    if (detached(current)) {
        if (getWindow(current)) children.push(item("back", "Return This Stream", "return", current));
    } else {
        if (!findGroupChildrenByChildId("call-tile-popout", children))
            children.push(item("one", "Pop Out This Stream", "open", current));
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

function autoOpen(streamKey: string, tries = 0) {
    if (!settings.store.autoOpen || !IS_DISCORD_DESKTOP) return;
    const tile = watched().find(t => t.participantId === streamKey);
    if (tile) {
        if (profile.options.restore && recovery.get(tile.ownerId)?.interrupted) recover(watched(), Date.now());
        if (!detached(tile)) open(tile, false);
    } else if (tries < 20) later(() => autoOpen(streamKey, tries + 1), 400);
}

// Manager data is local. Keep presets scoped by signed-in account.
export type Preset = { name: string; slots: Slot[]; };
export type Action = Exclude<Command, "pin"> | "manager" | "fullscreen";
const defaults: Record<Action, string> = isMac ? {
    manager: "Ctrl+Meta+M", open: "Ctrl+Meta+P", grid: "Ctrl+Meta+G",
    return: "Ctrl+Meta+R", home: "Ctrl+Meta+H", fullscreen: "Ctrl+Meta+Enter"
} : {
    manager: "Ctrl+Alt+M", open: "Ctrl+Alt+P", grid: "Ctrl+Alt+G",
    return: "Ctrl+Alt+R", home: "Ctrl+Alt+H", fullscreen: "F11"
};
const labels: Record<Action, string> = {
    manager: "Stream Manager", open: "Pop out all", grid: "Tile windows",
    return: "Return all", home: "Bring here", fullscreen: "Fullscreen in popout"
};
const options = {
    button: true, floating: false, snap: false, aspect: false, restore: false,
    profiles: true, audio: false, eco: false, debug: false, pinNew: false
};
function freshProfile() {
    return {
        options: { ...options }, keys: { ...defaults }, presets: [] as Preset[],
        friends: [] as Slot[], volumes: [] as { owner: string; level: number; }[], opacity: 92
    };
}
type Profile = ReturnType<typeof freshProfile>;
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
    const id = account = currentAccount(), version = ++generation;
    ready = readOnly = false;
    profile = freshProfile();
    if (!id) return;
    DataStore.get<Profile>("StreamWindows:manager:" + id).then(data => {
        if (version !== generation || !enabled) return;
        if (data) {
            profile = { ...freshProfile(), ...data, options: { ...options, ...data.options }, keys: { ...defaults, ...data.keys } };
            profile.volumes = Array.isArray(data.volumes) ? data.volumes.filter(v =>
                typeof v?.owner === "string" && Number.isFinite(v.level) && v.level >= 0 && v.level <= 200).slice(0, 50) : [];
            profile.presets = profile.presets.filter(p => Array.isArray(p.slots)).slice(0, 24);
        }
        ready = true;
        if (data) refreshWindows();
        resetPulse();
        invalidate();
    }).catch(() => {
        if (version !== generation || !enabled) return;
        ready = readOnly = true;
        invalidate();
        feedback("Could not load local settings. Manager changes are temporary until restart.");
    });
}
function persist() {
    if (!ready || !account || account !== currentAccount()) return;
    if (readOnly) return feedback("Manager changes are temporary until restart.");
    invalidate();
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
function workArea(s: Screen): Area {
    const display = s as Screen & { availLeft?: number; availTop?: number; };
    return { left: display.availLeft ?? 0, top: display.availTop ?? 0, width: s.availWidth, height: s.availHeight };
}
type ExtendedWindow = Window & { getScreenDetails?(): Promise<{ screens: Screen[]; }>; };
let displays: { screens: Screen[]; } | undefined;
function monitors() {
    const sources = displays?.screens.length ? displays.screens : [window.screen, ...watched().map(t => getWindow(t)?.screen).filter((s): s is Screen => !!s)];
    const areas = sources.map(workArea).filter(valid);
    return [...new Map(areas.map(a => [JSON.stringify(a), a])).values()];
}
async function detectDisplays() {
    try {
        const details = await (window as ExtendedWindow).getScreenDetails?.();
        if (!enabled) return;
        if (details) {
            displays = details;
            updateDisplays();
            resetPulse();
            invalidate();
            return feedback("Detected " + monitors().length + " display(s).");
        }
    } catch { /* A permission denial is normal in some Electron builds. */ }
    feedback("Drag a popout to each screen you want to use. The manager detects screens in use.");
}
function movable(w: Window) {
    const doc = liveDocument(w);
    return !!doc && !doc.fullscreenElement && !doc.hidden && w.screenX > -30000 && w.screenY > -30000;
}
// A resize can be asynchronous. The OS may also add a frame or round the
// request to physical pixels, so the observed bounds need not equal a.
const placements = new WeakMap<Window, Area>();
function place(w: Window, a: Area) {
    if (!movable(w) || !valid(a)) return false;
    displaced.delete(w);
    placements.set(w, a);
    positions.delete(w);
    if (w.outerWidth !== a.width || w.outerHeight !== a.height) w.resizeTo(a.width, a.height);
    w.moveTo(a.left, a.top);
    return true;
}
function titleVisible(area: Area, screens: Area[]) {
    return screens.some(s => area.left < s.left + s.width - 40 && area.left + area.width > s.left + 40
        && area.top >= s.top && area.top < s.top + s.height - 24);
}
function moveToDisplay(w: Window, screen: Area) {
    if (focusView?.originals.has(w)) endFocus();
    const { width, height } = bounds(w);
    place(w, constrain({ width, height, left: screen.left + Math.round((screen.width - width) / 2),
        top: screen.top + Math.round((screen.height - height) / 2) }, screen));
}
function snapshot(t: Tile): Slot | undefined {
    const w = getWindow(t);
    if (!w || !movable(w) || !valid(bounds(w))) return;
    return { owner: t.ownerId, area: bounds(w), pin: isPinned(t), screen: workArea(w.screen) };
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
const recent = new WeakMap<Window, Placement & { topology: string; }>();
let topology = "";

function positionOnDisplay(w: Window, original: Placement, screens: Area[]) {
    const { area, screen } = original;
    const target = displayFor(screen, screens);
    if (target && sameArea(screen, target) && (!displays || titleVisible(area, screens))) place(w, area);
    else if (target) place(w, scaleArea(area, screen, target));
    else if (!displays || !screens.length) place(w, area); // Only screens in use are known without permission.
    else {
        const home = workArea(window.screen);
        const fallback = scaleArea(area, screen, displayFor(home, screens) ?? screens[0]);
        if (place(w, fallback)) displaced.set(w, { original, fallback });
    }
}

// ScreenDetails is live. Sample it with the existing status timer so a Dock,
// scaling or cable change is handled even while the manager is closed.
function updateDisplays() {
    if (!displays?.screens.length) return;
    const screens = monitors();
    if (!screens.length) return;
    const next = JSON.stringify(screens);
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
    if (!matches.size) return feedback("Start watching a stream first.");
    endFocus();
    if (settings.store.autoTile) settings.store.autoTile = false;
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
function adjust(w: Window, others: Area[]) {
    if (focusView?.originals.has(w) || !movable(w) || settings.store.autoTile) { positions.delete(w); return; }
    const a = bounds(w), s = workArea(w.screen), prev = positions.get(w);
    const same = (b?: Area) => b && b.left === a.left && b.top === a.top && b.width === a.width && b.height === a.height;
    // A new or programmatically positioned window must settle before we
    // listen for a manual resize. Absorb OS adjustments as the new baseline.
    const now = Date.now();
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
    if (profile.options.snap) target = snapArea(target, s, others);
    if (!same(target)) place(w, target);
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
        const t = tiles.find(x => x.ownerId === owner);
        if (!t || (ApplicationStreamingStore.getActiveStreamForStreamKey(t.participantId) as {state?: string})?.state === "RECONNECTING") {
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
        if (slot && (ApplicationStreamingStore.getActiveStreamForStreamKey(t.participantId) as {state?: string})?.state !== "RECONNECTING")
            recovery.set(t.ownerId, { slot, channel: t.channelId, last: now, interrupted: false });
    }
}
const listeners = new Set<() => void>();
let revision = 0;
let signature = "";

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

function invalidate() {
    revision++;
    for (const listener of listeners) listener();
}

function publish(tiles: Tile[], force = false) {
    const next = JSON.stringify([health(), voiceChannel(), tiles.map(t => {
        const w = getWindow(t);
        return [t.key, !!w, !!w || detached(t), w && isPinned(t), !!(w && liveDocument(w)?.fullscreenElement),
            w?.outerWidth, w?.outerHeight, w?.screenX, w?.screenY];
    })]);
    if (force || next !== signature) {
        signature = next;
        invalidate();
    }
}

let lastPulse = 0;
function reconcile() {
    if (!enabled) return;
    if (currentAccount() !== account) {
        closeManager();
        recovery.clear();
        planned.clear();
        pinned.clear();
        clearAudio();
        endFocus();
        delayedWindows.clear();
        log.length = 0;
        releaseWindows();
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
    syncWindows(tiles);
    updateDisplays();
    syncAudio(tiles);
    resetPulse();
    if (profile.options.snap || profile.options.aspect) {
        const windows = tiles.map(getWindow).filter((w): w is Window => !!w);
        for (const w of windows) adjust(w, windows.filter(other => w !== other && movable(other)).map(bounds));
    }
}

// Store events drive the UI. Only poll for changes that the stores cannot
// report, such as cross-display dragging and a delayed popout mount.
function resetPulse() {
    const moving = profile.options.snap || profile.options.aspect;
    const audio = temporary || waitingForAudio || deferredLevels.size || (profile.options.audio && profile.options.floating && tracked.size);
    const statusNeeded = waitingForMount || (moving || displays || profile.options.restore) && tracked.size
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
    mediaStore = undefined;
    nextLookup = 0;
    scheduleSync();
}

// Only change the owner on a unique, live stream connection. Never fall back
// to the default voice context, shared output or HTML media elements.
type Connection = {
    context: string; streamUserId?: string; destroyed?: boolean; connectionState?: string;
    getLocalVolume?(user: string): number;
    setLocalVolume?(user: string, value: number): void;
};
type AudioTarget = { connection: Connection; read(): number; set(level: number): boolean; };
// Some desktop stream connections expose a gain (1 = normal, 2 = max).
// Others use percentages. Keep the unit on the connection, not the user:
// dragging a percentage slider through 1 or 2 must not change its scale.
const audioUnits = new WeakMap<Connection, number>();
function scopedAudio(t: Tile, connections: Connection[]): AudioTarget | undefined {
    const matches = connections.filter(c => c?.context === "stream" && c.streamUserId === t.ownerId && !c.destroyed);
    if (matches.length !== 1) return;
    const c = matches[0];
    const live = () => !c.destroyed && c.context === "stream" && c.streamUserId === t.ownerId
        && (c.connectionState == null || c.connectionState === "CONNECTED");
    if (!live() || typeof c.getLocalVolume !== "function" || typeof c.setLocalVolume !== "function") return;
    const read = () => {
        const raw = c.getLocalVolume!(t.ownerId);
        if (!Number.isFinite(raw) || raw < 0 || raw > 200) return NaN;
        if (raw > 2) audioUnits.set(c, 1);
        else if (raw > 0 && !audioUnits.has(c)) audioUnits.set(c, 100);
        return Math.round(raw * (audioUnits.get(c) ?? 100) * 100) / 100;
    };
    return {
        connection: c,
        read,
        set: n => {
            if (!Number.isFinite(n) || !live()) return false;
            try {
                if (!audioUnits.has(c) && !Number.isFinite(read())) return false;
                c.setLocalVolume!(t.ownerId, Math.min(200, Math.max(0, n)) / (audioUnits.get(c) ?? 100));
                return true;
            } catch { return false; }
        }
    };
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
let mediaStore: { getMediaEngine(): any; } | undefined;
let nextLookup = 0;

function readMix(tiles: Tile[]): Mix {
    const result: Mix = new Map();
    if (!tiles.length || !profile.options.audio) return result;
    try {
        if (!mediaStore && Date.now() >= nextLookup) {
            nextLookup = Date.now() + 5000;
            mediaStore = typeof MediaEngineStore !== "undefined" && MediaEngineStore
                || findByProps("getMediaEngine", "getLocalVolume");
        }
        const engine = mediaStore?.getMediaEngine();
        const connections: Connection[] = [];
        if (typeof engine?.eachConnection === "function") engine.eachConnection((c: Connection) => { connections.push(c); }, "stream");
        else if (engine?.connections instanceof Map) connections.push(...engine.connections.values());
        else if (engine?.connections) connections.push(...Object.values(engine.connections) as Connection[]);
        for (const tile of tiles) {
            try {
                const state = ApplicationStreamingStore.getActiveStreamForStreamKey(tile.participantId);
                if (!state || !("state" in state) || state.state === "RECONNECTING") continue;
                const target = scopedAudio(tile, connections);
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

function writeLevel(channel: Channel, value: number) {
    if (!channel.set(value)) return false;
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
        } else if (live?.connection === saved.connection && live.level === 0 && !writeLevel(live, saved.level)) failed++;
    }
    temporary = undefined;
    mixer = current;
    if (failed) feedback("Some levels could not be restored. Check Discord’s stream volume.");
}

function mixMode(solo?: Tile) {
    const tiles = watched(), current = readMix(tiles);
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
        if (!writeLevel(channel, 0)) {
            temporary = { muted };
            restoreMix(current);
            return feedback("Could not change the mix. Check Discord’s stream volume.");
        }
    }
    if (muted.size) temporary = { solo: solo?.key, muted };
    else feedback("The other available streams are already silent.");
    if (current.size < tiles.length) feedback("Only streams with independent audio controls were changed.");
}

function changeLevel(t: Tile, value?: number) {
    const current = readMix(watched());
    restoreMix(current);
    const channel = current.get(t.key);
    if (!channel) return feedback("Use Discord’s stream volume control for this share.");
    const next = value ?? (channel.level > 0 ? 0 : (levels.get(t.key) ?? 100));
    deferredLevels.delete(t.key);
    const before = channel.level;
    if (!writeLevel(channel, next)) return feedback("Could not adjust this stream. Try refreshing audio.");
    // Reflect the write in both controlled sliders before React re-renders.
    mixer = current;
    if (before > 0 && channel.level === 0) levels.set(t.key, before);
    defaultsApplied.add(channel.connection);
    trace("Stream level changed");
}
function mute(t: Tile) { changeLevel(t); }

function saveLevel(t: Tile) {
    const channel = readMix(watched()).get(t.key);
    if (!channel || temporary) return feedback("Restore the mix and choose an available stream first.");
    defaultsApplied.add(channel.connection);
    profile.volumes = [{ owner: t.ownerId, level: channel.level }, ...profile.volumes.filter(v => v.owner !== t.ownerId)].slice(0, 50);
    persist();
}
function syncAudio(tiles: Tile[], force = false) {
    waitingForAudio = false;
    if (!profile.options.audio) return;
    const live = new Set(tiles.map(t => t.key));
    const now = Date.now();
    for (const key of audioWait.keys()) if (!live.has(key)) audioWait.delete(key);
    for (const [key, item] of deferredLevels) {
        if (!live.has(key) || item.saved.connection.destroyed || now >= item.until) deferredLevels.delete(key);
    }
    for (const key of levels.keys()) if (!live.has(key)) levels.delete(key);
    const visible = managerKey || (profile.options.floating && tracked.size);
    if (!visible && !temporary && !deferredLevels.size && !force && !tiles.some(t => profile.volumes.some(v => v.owner === t.ownerId))) {
        mixer.clear();
        return;
    }
    const current = readMix(tiles);
    for (const [key, item] of deferredLevels) {
        const channel = current.get(key);
        if (!channel) continue;
        deferredLevels.delete(key);
        if (channel.connection === item.saved.connection && channel.level === 0) writeLevel(channel, item.saved.level);
    }
    const changed = mixer.size !== current.size || [...current].some(([k, v]) => mixer.get(k)?.level !== v.level);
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
function clearAudio() {
    if (temporary) safely(() => restoreMix());
    deferredLevels.clear();
    audioWait.clear();
    waitingForAudio = false;
    defaultsApplied = new WeakSet();
    levels.clear();
    mixer.clear();
    mediaStore = undefined;
    nextLookup = 0;
}
async function fullscreen(w: Window) {
    try {
        if (w.document.fullscreenElement) await w.document.exitFullscreen();
        else {
            w.focus();
            await w.document.getElementById("app-mount")!.requestFullscreen({ navigationUI: "hide" });
        }
    } catch { feedback("Focus the popout and use its fullscreen button or shortcut."); }
}
type Setting = keyof typeof options | "autoTile" | "autoOpen" | "shortcuts" | "borderless" | "compactBar" | "remember";
let managerKey: string | undefined;
let managerOpened = 0;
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
        if (Date.now() - managerOpened < 1000 || typeof document === "undefined" ||
            document.getElementById("vc-stream-windows-manager")) return;
        try { closeManager(); } catch { trace("Cleared a stale manager"); }
    }
    if (!IS_DISCORD_DESKTOP) return notify("Use StreamWindows in desktop Discord.");
    status = "";
    syncAudio(watched(), true);
    const key: string = openModal(props => React.createElement(Manager, { modalProps: props, model }), {
        onCloseCallback() {
            if (managerKey !== key) return;
            managerKey = undefined;
            resetPulse();
        }
    });
    managerKey = key;
    managerOpened = Date.now();
    resetPulse();
}

function changeSetting(key: Setting, value: boolean) {
    if (key === "audio" && !value) clearAudio();
    if (key === "autoTile") endFocus();
    if (Object.hasOwn(options, key)) {
        profile.options[key as keyof typeof options] = value;
        persist();
    } else {
        settings.store[key as keyof typeof settings.store] = value;
    }
    if (key === "autoTile" || key === "snap" || key === "aspect") {
        for (const { w } of tracked.values()) positions.delete(w);
    }
    if (key === "autoTile") queueTile();
    if (key === "audio" && value) syncAudio(watched(), true);
    if (key === "restore" && !value) recovery.clear();
    if (key === "debug" && !value) log.length = 0;
    if (key === "profiles" || key === "eco") refreshWindows();
    resetPulse();
    scheduleSync();
    invalidate();
}

function saveDefault(t: Tile) {
    const slot = snapshot(t);
    if (!slot) return feedback("Restore this window and leave fullscreen first.");
    profile.friends = [slot, ...profile.friends.filter(s => s.owner !== t.ownerId)].slice(0, 50);
    persist();
    feedback("Saved display, position, size and pin for this streamer.");
}

const version = "1.1.1";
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
        version, platform: isMac ? "macOS" : /^Win/.test(navigator.platform) ? "Windows" : "Other",
        displays: monitors().length, enumerated: !!displays,
        streams: tiles.length, windows: tiles.filter(t => getWindow(t)).length,
        opening: pending.size, layouts: profile.presets.length, streamerDefaults: profile.friends.length,
        focus: !!focusView, audio: profile.options.audio, independentStreams: mixer.size,
        savedLevels: profile.volumes.length, temporaryMix: !!temporary,
        autoTile: settings.store.autoTile, recovery: profile.options.restore,
        storage: readOnly ? "unavailable" : "ready", economy: profile.options.eco,
        events: profile.options.debug ? log.slice(-30) : []
    }, null, 2);
}

const model = {
    releasePage, checkUpdates, diagnosticReport,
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
    get inCall() { return !!voiceChannel(); },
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
    watched, detached, getWindow, liveDocument, titleFor, movable, isPinned, setPin, fullscreen,
    borderlessCSS, grip, monitors, detectDisplays, moveToDisplay, changeLevel, mute, saveLevel, mixMode,
    focusMode, endFocus,
    get focused() { return focusView?.key; },
    get solo() { return temporary?.solo; },
    get mixing() { return !!temporary; },
    get channelCount() { return mixer.size; },
    level(t: Tile) { return mixer.get(t.key)?.level; },
    refreshAudio() { nextLookup = 0; mediaStore = undefined; syncAudio(watched(), true); },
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
    opacity(value: number) {
        profile.opacity = value;
        persist();
    }
};

export type Model = typeof model;

function Surface() {
    return React.createElement(StreamSurface, { model });
}

export default definePlugin({
    name: "StreamWindows",
    description: "Open watched streams in separate windows, pin a stream or arrange windows by monitor.",
    authors: [{ name: "StreamWindows", id: 0n }],
    tags: ["Media", "Utility"],
    dependencies: ["ServerListAPI"],
    settings,
    settingsAboutComponent: () => React.createElement("button", {
        type: "button", onClick: openManager,
        style: { padding: "10px 16px", borderRadius: 8, background: "#a8b2ff", color: "#161932", fontWeight: 600, cursor: "pointer" }
    }, "Open Stream Manager"),
    contextMenus: { "stream-context": patch },
    flux: {
        STREAM_WATCH({ streamKey }: { streamKey: string; }) {
            if (enabled && settings.store.autoOpen && streamKey) later(() => autoOpen(streamKey), 400);
        }
    },
    start() {
        enabled = true;
        failures.clear();
        if (missing().length) notify("Discord functions are unavailable. Stream controls are paused. Open StreamWindows for details.");
        loadProfile();
        addServerListElement(ServerListRenderPosition.Above, Surface);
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
        clearAudio();
        endFocus();
        delayedWindows.clear();
        enabled = false;
        checking?.abort(); checking = undefined; updateStatus = "";
        generation++;
        resetPulse();
        closeManager();
        removeServerListElement(ServerListRenderPosition.Above, Surface);
        UserStore?.removeChangeListener?.(onChange);
        ChannelRTCStore?.removeChangeListener?.(onChange);
        invalidate();
        displays = undefined;
        topology = "";
        ready = false;
        recovery.clear(); planned.clear(); pinned.clear(); levels.clear(); log.length = 0;
        ApplicationStreamingStore?.removeChangeListener?.(onChange);
        SelectedChannelStore?.removeChangeListener?.(onChange);
        PopoutWindowStore?.removeChangeListener?.(scheduleSync);
        refreshTimer = undefined;
        releaseWindows();
        waitingForMount = false;
        signature = "";
        window.removeEventListener("keydown", onKey, true);
        window.removeEventListener("online", resume);
        window.removeEventListener("pageshow", resume);
        lastPulse = 0;
        for (const id of timers) window.clearTimeout(id);
        timers.clear();
        layoutTimer = undefined;
        for (const tile of pending.values()) safely(() => undoPending(tile));
        pending.clear();
    }
});
