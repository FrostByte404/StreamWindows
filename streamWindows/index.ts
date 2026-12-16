// SPDX-License-Identifier: GPL-3.0-or-later
// StreamWindows 0.8.0 for Vencord and Equicord. Userplugin for the Electron Discord desktop client.

import { addServerListElement, removeServerListElement, ServerListRenderPosition } from "@api/ServerList";
import { findGroupChildrenByChildId, type NavContextMenuPatchCallback } from "@api/ContextMenu";
import * as DataStore from "@api/DataStore";
import { showNotification } from "@api/Notifications";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { findByProps } from "@webpack";
import { ApplicationStreamingStore, ChannelRTCStore, closeModal, FluxDispatcher, Menu, openModal, PopoutWindowStore, React, SelectedChannelStore, UserStore } from "@webpack/common";

import { type Area, constrain, correctedSize, displayFor, exportLayout, grid, importLayout, matchSlots, sameArea, scaleArea, type Slot, snapArea, template, type Tile, valid } from "./layout";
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

function watchWindow(tile: Tile, w: Window) {
    const doc = w.document;
    const removeBorderless = settings.store.borderless ? attachBorderless(w) : undefined;
    const db = "StreamWindows:v1:" + UserStore.getCurrentUser().id;
    const custom = planned.get(tile.key);
    const first = !initialized.has(w);
    if (ready) initialized.add(w);
    const friend = profile.options.profiles ? profile.friends.find(x => x.owner === tile.ownerId) : undefined;
    if (custom || (first && friend)) {
        planned.delete(tile.key);
        putSlot(tile, (custom ?? friend)!, !settings.store.autoTile);
    }
    const remember = settings.store.remember && !settings.store.autoTile && !friend;
    let alive = true, historyReady = false, interval: number | undefined;
    let last = bounds(w);
    type Layout = Record<string, Area>;
    const save = (force = false) => {
        if (displaced.has(w) || !remember || !historyReady || w.closed || doc.fullscreenElement || doc.hidden || settings.store.autoTile) return;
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
            if (custom || !first) return;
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
            interval = window.setInterval(() => save(), profile.options.eco ? 2400 : 900);
            w.addEventListener("beforeunload", closing);
        });
    }
    tracked.set(tile.key, {
        tile, w, doc,
        dispose() {
            alive = false;
            if (interval != null) window.clearInterval(interval);
            if (!w.closed) {
                save(true);
                w.removeEventListener("beforeunload", closing);
            }
            removeBorderless?.();
        }
    });
}

function syncWindows(tiles = watched()) {
    if (!enabled || !account) return;
    let changed = false;
    for (const [key, entry] of tracked) {
        if (!entry.w.closed && entry.doc === entry.w.document && tiles.some(t => t.key === key && getWindow(t) === entry.w)) continue;
        changed = true;
        pinned.delete(key);
        levels.delete(key);
        tracked.delete(key);
        entry.dispose();
    }
    waitingForMount = false;
    for (const t of tiles) {
        const w = getWindow(t);
        if (!w || tracked.has(t.key)) continue;
        if (!w.document?.getElementById("app-mount")) {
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
    resetPulse();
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
    return FluxDispatcher.dispatch({ type, ...data } as Parameters<typeof FluxDispatcher.dispatch>[0]);
}

function participant(tile: Tile) {
    return { channelId: tile.channelId, participantId: tile.participantId };
}

function watched(): Tile[] {
    const channelId = SelectedChannelStore.getVoiceChannelId();
    const self = UserStore.getCurrentUser()?.id;
    if (!channelId || !self) return [];
    const result: Tile[] = [];
    for (const p of ChannelRTCStore.getStreamParticipants(channelId)) {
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

function getWindow(tile: Tile) {
    const w = PopoutWindowStore.getWindow(tile.key);
    return w && !w.closed ? w : undefined;
}

function detached(tile: Tile) {
    return pending.has(tile.key) || !!getWindow(tile)
        || ChannelRTCStore.isParticipantPoppedOut(tile.channelId, tile.participantId);
}

function undoPending(tile: Tile) {
    planned.delete(tile.key);
    if (!pending.delete(tile.key) || getWindow(tile)) return;
    if (ChannelRTCStore.isParticipantPoppedOut(tile.channelId, tile.participantId))
        dispatch("CHANNEL_RTC_RETURN_PARTICIPANT", participant(tile));
}

function open(tile: Tile, pin: boolean) {
    if (detached(tile)) return;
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
        grid(area, windows.length).forEach(({ width, height, left, top }, i) => {
            if (place(windows[i], { width, height, left, top })) moved++;
        });
    }
    if (!moved && !quiet) notify("Open at least two non-fullscreen stream windows on one monitor.");
}

function run(command: Command, selected?: Tile) {
    if (!enabled) return;
    safely(() => {
        if (!IS_DISCORD_DESKTOP) return notify("Use the Electron desktop app with Equicord or Vencord.");
        const tiles = watched().filter(t => !selected || selected.key === t.key);
        if (!tiles.length) return notify("Start watching a stream first.");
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
            for (const t of tiles) {
                recovery.delete(t.ownerId);
                planned.delete(t.key);
                if (getWindow(t)) dispatch("POPOUT_WINDOW_CLOSE", { key: t.key });
                else undoPending(t);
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
    if (managerKey || !settings.store.shortcuts || e.defaultPrevented || e.repeat || e.isComposing || e.getModifierState?.("AltGraph")) return;
    if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest("input,textarea,select,[role=textbox]"))) return;
    const keys = chord(e);
    const command = (Object.keys(defaults) as Action[]).find(k => profile.keys[k] === keys);
    if (!keys || !command || command === "fullscreen" || (command !== "manager" && !SelectedChannelStore.getVoiceChannelId())) return;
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
        friends: [] as Slot[], opacity: 92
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
function currentAccount() { return UserStore.getCurrentUser()?.id ?? ""; }
function loadProfile() {
    const id = account = currentAccount(), version = ++generation;
    ready = readOnly = false;
    profile = freshProfile();
    if (!id) return;
    DataStore.get<Profile>("StreamWindows:manager:" + id).then(data => {
        if (version !== generation || !enabled) return;
        if (data) {
            profile = { ...freshProfile(), ...data, options: { ...options, ...data.options }, keys: { ...defaults, ...data.keys } };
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
    const u = UserStore.getUser?.(id);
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
    return !w.closed && !w.document.fullscreenElement && !w.document.hidden && w.screenX > -30000 && w.screenY > -30000;
}
const applied = new WeakMap<Window, Area>();
function place(w: Window, a: Area) {
    if (!movable(w) || !valid(a)) return false;
    displaced.delete(w);
    w.resizeTo(a.width, a.height);
    w.moveTo(a.left, a.top);
    applied.set(w, a);
    return true;
}
function titleVisible(area: Area, screens: Area[]) {
    return screens.some(s => area.left < s.left + s.width - 40 && area.left + area.width > s.left + 40
        && area.top >= s.top && area.top < s.top + s.height - 24);
}
function moveToDisplay(w: Window, screen: Area) {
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
const positions = new WeakMap<Window, { last: Area; before?: Area; }>();
function adjust(w: Window, others: Area[]) {
    if (!movable(w) || settings.store.autoTile) { positions.delete(w); return; }
    const a = bounds(w), s = workArea(w.screen), prev = positions.get(w);
    const same = (b?: Area) => b && b.left === a.left && b.top === a.top && b.width === a.width && b.height === a.height;
    if (!prev || same(applied.get(w)) || (a.width >= s.width && a.height >= s.height)) {
        positions.set(w, { last: a });
        applied.delete(w);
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
        target = constrain(correctedSize(a, old, ratio, chrome), s);
    }
    if (profile.options.snap) target = snapArea(target, s, others);
    if (!same(target)) place(w, target);
}
function queueTile() {
    if (!settings.store.autoTile) return;
    if (layoutTimer != null) { window.clearTimeout(layoutTimer); timers.delete(layoutTimer); }
    layoutTimer = later(() => {
        layoutTimer = undefined;
        if (settings.store.autoTile) tileWindows(watched(), true);
    }, 500);
}

// Recovery only reopens a popout after Discord resumes the watched share.
// Never initiate a stream subscription or follow someone to another call.
const recovery = new Map<string, { slot: Slot; channel: string; last: number; interrupted: boolean; }>();
function recover(tiles: Tile[], now: number) {
    if (!profile.options.restore) return recovery.clear();
    const channel = SelectedChannelStore.getVoiceChannelId();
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
    const next = JSON.stringify([SelectedChannelStore.getVoiceChannelId(), tiles.map(t => {
        const w = getWindow(t);
        return [t.key, !!w, detached(t), w && isPinned(t), !!w?.document.fullscreenElement,
            w?.outerWidth, w?.outerHeight, w?.screenX, w?.screenY];
    })]);
    if (force || next !== signature) {
        signature = next;
        invalidate();
    }
}

function reconcile() {
    if (!enabled) return;
    if (currentAccount() !== account) {
        closeManager();
        recovery.clear();
        planned.clear();
        pinned.clear();
        levels.clear();
        log.length = 0;
        releaseWindows();
        for (const t of pending.values()) safely(() => undoPending(t));
        loadProfile();
        invalidate();
    }
    if (!account) return resetPulse();
    const tiles = watched();
    recover(tiles, Date.now());
    syncWindows(tiles);
    updateDisplays();
    if (profile.options.snap || profile.options.aspect) {
        const windows = tiles.map(getWindow).filter((w): w is Window => !!w);
        for (const w of windows) adjust(w, windows.filter(other => w !== other && movable(other)).map(bounds));
    }
}

// Store events drive the UI. Only poll for changes that the stores cannot
// report, such as cross-display dragging and a delayed popout mount.
function resetPulse() {
    const moving = profile.options.snap || profile.options.aspect;
    const needed = enabled && account && IS_DISCORD_DESKTOP
        && (waitingForMount || (moving || displays) && tracked.size || recovery.size || pending.size || managerKey || profile.options.restore && tracked.size);
    const ms = needed ? profile.options.eco ? 1500 : moving && tracked.size ? 260 : 750 : 0;
    if (ms === period) return;
    if (tickId != null) window.clearInterval(tickId);
    period = ms;
    tickId = ms ? window.setInterval(() => {
        try { reconcile(); } catch { trace("Window status unavailable"); }
    }, ms) : undefined;
}
function onChange() { scheduleSync(); }

// Prefer an isolated stream connection. Never apply a volume change to a
// default voice connection, mixed call audio or an arbitrary audio element.
type Connection = {
    context: string; streamUserId?: string;
    getLocalVolume?(user: string): number;
    setLocalVolume?(user: string, value: number): void;
};
type AudioTarget = { read(): number; set(level: number): void; };
function scopedAudio(t: Tile, connections: Connection[]): AudioTarget | undefined {
    const matches = connections.filter(c => c?.context === "stream" && c.streamUserId === t.ownerId);
    if (matches.length !== 1) return;
    const c = matches[0];
    if (!c.getLocalVolume || !c.setLocalVolume || !Number.isFinite(c.getLocalVolume(t.ownerId))) return;
    return {
        read: () => c.getLocalVolume!(t.ownerId),
        set: n => {
            if (Number.isFinite(n) && c.context === "stream" && c.streamUserId === t.ownerId)
                c.setLocalVolume!(t.ownerId, Math.min(200, Math.max(0, n)));
        }
    };
}
function audioFor(t: Tile) {
    if (!profile.options.audio || !watched().some(x => x.key === t.key)) return;
    try {
        const store = findByProps("getMediaEngine", "getLocalVolume");
        const engine = store?.getMediaEngine?.();
        const connections: Connection[] = [];
        if (typeof engine?.eachConnection === "function") engine.eachConnection((c: Connection) => { connections.push(c); });
        else if (engine?.connections instanceof Map) connections.push(...engine.connections.values());
        else if (engine?.connections) connections.push(...Object.values(engine.connections) as Connection[]);
        return scopedAudio(t, connections);
    } catch { trace("Stream-only audio unavailable"); }
}
const levels = new Map<string, number>();
function changeLevel(t: Tile, level: number) {
    const target = audioFor(t);
    if (!target) return feedback("Use Discord's stream volume control for this share.");
    target.set(level);
    trace("Stream level changed");
}
function mute(t: Tile) {
    const target = audioFor(t);
    if (!target) return feedback("Use Discord's stream volume control for this share.");
    const level = target.read();
    if (level > 0) levels.set(t.key, level);
    target.set(level > 0 ? 0 : (levels.get(t.key) ?? 100));
    invalidate();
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
    if (!enabled || managerKey) return;
    if (!IS_DISCORD_DESKTOP) return notify("Use StreamWindows in desktop Discord.");
    status = "";
    const key: string = openModal(props => React.createElement(Manager, { modalProps: props, model }), {
        onCloseCallback() {
            if (managerKey !== key) return;
            managerKey = undefined;
            resetPulse();
        }
    });
    managerKey = key;
    resetPulse();
}

function changeSetting(key: Setting, value: boolean) {
    if (Object.hasOwn(options, key)) {
        profile.options[key as keyof typeof options] = value;
        persist();
    } else {
        settings.store[key as keyof typeof settings.store] = value;
    }
    if (key === "autoTile") queueTile();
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

const model = {
    subscribe, revision: () => revision,
    get active() { return enabled && IS_DISCORD_DESKTOP; },
    get ready() { return ready; },
    get inCall() { return !!SelectedChannelStore.getVoiceChannelId(); },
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
    watched, detached, getWindow, titleFor, movable, isPinned, setPin, fullscreen,
    borderlessCSS, grip, monitors, detectDisplays, moveToDisplay, changeLevel, mute, audioFor,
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
        loadProfile();
        addServerListElement(ServerListRenderPosition.Above, Surface);
        UserStore.addChangeListener?.(onChange);
        ChannelRTCStore.addChangeListener?.(onChange);
        ApplicationStreamingStore.addChangeListener?.(onChange);
        SelectedChannelStore.addChangeListener?.(onChange);
        PopoutWindowStore.addChangeListener(scheduleSync);
        scheduleSync();
        window.addEventListener("keydown", onKey, true);
    },
    stop() {
        enabled = false;
        generation++;
        resetPulse();
        closeManager();
        removeServerListElement(ServerListRenderPosition.Above, Surface);
        UserStore.removeChangeListener?.(onChange);
        ChannelRTCStore.removeChangeListener?.(onChange);
        invalidate();
        displays = undefined;
        topology = "";
        ready = false;
        recovery.clear(); planned.clear(); pinned.clear(); levels.clear(); log.length = 0;
        ApplicationStreamingStore.removeChangeListener?.(onChange);
        SelectedChannelStore.removeChangeListener?.(onChange);
        PopoutWindowStore.removeChangeListener(scheduleSync);
        refreshTimer = undefined;
        releaseWindows();
        waitingForMount = false;
        signature = "";
        window.removeEventListener("keydown", onKey, true);
        for (const id of timers) window.clearTimeout(id);
        timers.clear();
        layoutTimer = undefined;
        for (const tile of pending.values()) safely(() => undoPending(tile));
        pending.clear();
    }
});
