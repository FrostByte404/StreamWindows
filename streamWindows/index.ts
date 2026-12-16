// SPDX-License-Identifier: GPL-3.0-or-later
// StreamWindows 0.4.1 for Vencord and Equicord. Userplugin for the Electron Discord desktop client.

import { findGroupChildrenByChildId, type NavContextMenuPatchCallback } from "@api/ContextMenu";
import * as DataStore from "@api/DataStore";
import { showNotification } from "@api/Notifications";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { findByProps } from "@webpack";
import { ApplicationStreamingStore, ChannelRTCStore, FluxDispatcher, Menu, PopoutWindowStore, React, SelectedChannelStore, UserStore } from "@webpack/common";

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

type Tile = { channelId: string; participantId: string; ownerId: string; key: string; };
type Command = "open" | "pin" | "grid" | "return" | "home";
type Area = { left: number; top: number; width: number; height: number; };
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
const tracked = new Map<string, { w: Window; doc: Document; dispose: () => void; }>();
let refreshTimer: number | undefined;

function bounds(w: Window): Area {
    return { left: w.screenX, top: w.screenY, width: w.outerWidth, height: w.outerHeight };
}

function valid(a?: Area): a is Area {
    return !!a && [a.left, a.top, a.width, a.height].every(Number.isFinite)
        && a.width >= 180 && a.height >= 100 && a.width <= 32768 && a.height <= 32768
        && Math.abs(a.left) <= 65536 && Math.abs(a.top) <= 65536;
}

function attachBorderless(w: Window) {
    const doc = w.document;
    const mount = doc.getElementById("app-mount")!;
    const style = doc.createElement("style");
    style.textContent = borderlessCSS(settings.store.compactBar);
    const handle = doc.createElement("div");
    handle.id = grip;
    handle.title = "Drag to move this stream";
    let changing = false, active = true, ownsFullscreen = false;
    function fullscreenChanged() {
        if (doc.fullscreenElement !== mount) ownsFullscreen = false;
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
    doc.head.appendChild(style);
    doc.body.appendChild(handle);
    doc.addEventListener("fullscreenchange", fullscreenChanged);
    w.addEventListener("keydown", keys, true);
    w.addEventListener("dblclick", doubleClick, true);
    if (!isMac) w.addEventListener("click", maximize, true);
    return () => {
        active = false;
        handle.remove();
        style.remove();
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
    const removeControls = profile.options.floating ? floating(tile, w) : undefined;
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
        if (!remember || !historyReady || w.closed || doc.fullscreenElement || doc.hidden || settings.store.autoTile) return;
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
            place(w, area);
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
        w, doc,
        dispose() {
            alive = false;
            if (interval != null) window.clearInterval(interval);
            if (!w.closed) {
                save(true);
                w.removeEventListener("beforeunload", closing);
            }
            removeControls?.();
            removeBorderless?.();
        }
    });
}

function syncWindows() {
    if (!enabled || !account) return;
    const tiles = watched();
    let changed = false;
    for (const [key, entry] of tracked) {
        if (!entry.w.closed && entry.doc === entry.w.document && tiles.some(t => t.key === key && getWindow(t) === entry.w)) continue;
        changed = true;
        pinned.delete(key);
        levels.delete(key);
        tracked.delete(key);
        entry.dispose();
    }
    for (const t of tiles) {
        const w = getWindow(t);
        if (!w || tracked.has(t.key) || !w.document?.head || !w.document.getElementById("app-mount")) continue;
        watchWindow(t, w);
        changed = true;
    }
    if (changed) {
        trace("Open windows: " + tracked.size);
        queueTile();
    }
}

function scheduleSync() {
    if (!enabled || refreshTimer != null) return;
    refreshTimer = later(() => {
        refreshTimer = undefined;
        if (currentAccount() !== account) return;
        if (profile.options.restore) recover(watched(), Date.now());
        syncWindows();
    }, 200);
}

function releaseWindows() {
    for (const item of tracked.values()) safely(item.dispose);
    tracked.clear();
}

function refreshWindows() {
    if (!enabled) return;
    releaseWindows();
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

// Pick the grid with the largest 16:9 picture per cell. Keep negative
// screen coordinates for monitors above or to the left of the primary.
function grid(area: Area, count: number): Area[] {
    let columns = 1, best = -1;
    for (let c = 1; c <= count; c++) {
        const rows = Math.ceil(count / c);
        const score = Math.min(area.width / c, area.height / rows * 16 / 9);
        if (score >= best) { best = score; columns = c; }
    }
    const rows = Math.ceil(count / columns);
    const width = Math.floor(area.width / columns);
    const height = Math.floor(area.height / rows);
    return Array.from({ length: count }, (_, i) => {
        const row = Math.floor(i / columns);
        const inRow = Math.min(columns, count - row * columns);
        return {
            left: area.left + Math.floor((area.width - width * inRow) / 2) + i % columns * width,
            top: area.top + row * height, width, height
        };
    });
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
    if (managerHost || !settings.store.shortcuts || e.defaultPrevented || e.repeat || e.isComposing || e.getModifierState?.("AltGraph")) return;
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
type Slot = { owner: string; area: Area; pin: boolean; screen: Area; };
type Preset = { name: string; slots: Slot[]; };
type Action = Exclude<Command, "pin"> | "manager" | "fullscreen";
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
let tickId: number | undefined, nextTick = 0;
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
        updateLauncher();
        repaint?.();
    }).catch(() => {
        if (version !== generation || !enabled) return;
        ready = readOnly = true;
        repaint?.();
        feedback("Could not load local settings. Manager changes are temporary until restart.");
    });
}
function persist() {
    if (!ready || !account || account !== currentAccount()) return;
    if (readOnly) return feedback("Manager changes are temporary until restart.");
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
    return store.isAlwaysOnTop?.(t.key) ?? pinned.get(t.key) ?? false;
}
function setPin(t: Tile, value: boolean) {
    if (!getWindow(t)) return;
    dispatch("POPOUT_WINDOW_SET_ALWAYS_ON_TOP", { key: t.key, alwaysOnTop: value });
    pinned.set(t.key, value);
}
function workArea(s: Screen): Area {
    const display = s as Screen & { availLeft?: number; availTop?: number; };
    return { left: display.availLeft ?? 0, top: display.availTop ?? 0, width: s.availWidth, height: s.availHeight };
}
type ExtendedWindow = Window & { getScreenDetails?(): Promise<{ screens: Screen[]; }>; };
let displays: { screens: Screen[]; } | undefined;
function monitors() {
    const sources = displays?.screens ?? [window.screen, ...watched().map(t => getWindow(t)?.screen).filter((s): s is Screen => !!s)];
    const areas = sources.map(workArea).filter(valid);
    return [...new Map(areas.map(a => [JSON.stringify(a), a])).values()];
}
async function detectDisplays() {
    try {
        const details = await (window as ExtendedWindow).getScreenDetails?.();
        if (!enabled) return;
        if (details) {
            displays = details;
            repaint?.();
            return feedback("Detected " + monitors().length + " display(s).");
        }
    } catch { /* A permission denial is normal in some Electron builds. */ }
    feedback("Drag a popout to each screen you want to use. The manager detects screens in use.");
}
function constrain(a: Area, s: Area): Area {
    const width = Math.min(a.width, s.width), height = Math.min(a.height, s.height);
    return { width, height, left: Math.max(s.left, Math.min(a.left, s.left + s.width - width)),
        top: Math.max(s.top, Math.min(a.top, s.top + s.height - height)) };
}
function movable(w: Window) {
    return !w.closed && !w.document.fullscreenElement && !w.document.hidden && w.screenX > -30000 && w.screenY > -30000;
}
const applied = new WeakMap<Window, Area>();
function place(w: Window, a: Area) {
    if (!movable(w) || !valid(a)) return false;
    w.resizeTo(a.width, a.height);
    w.moveTo(a.left, a.top);
    applied.set(w, a);
    return true;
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
        const a = slot.area;
        if (displays && !monitors().some(s => a.left < s.left + s.width - 40 && a.left + a.width > s.left + 40
            && a.top >= s.top && a.top < s.top + s.height - 24)) moveToDisplay(w, workArea(window.screen));
        else place(w, a);
    }
    setPin(t, slot.pin);
}
function savePreset(name: string, overwrite = false) {
    name = name.trim().slice(0, 36);
    const slots = watched().map(snapshot).filter((x): x is Slot => !!x);
    if (!name) return "Enter a layout name.";
    if (!slots.length) return "Open a window and leave fullscreen first.";
    const existing = profile.presets.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (existing && !overwrite) return "That layout exists. Choose Update to replace it.";
    if (existing) existing.slots = slots;
    else if (profile.presets.length >= 24) return "Remove a layout before adding another.";
    else profile.presets.push({ name, slots });
    persist();
    return "";
}
function matchSlots(tiles: Tile[], slots: Slot[]) {
    const free = [...slots], pairs = new Map<Tile, Slot>();
    for (const t of tiles) {
        const i = free.findIndex(s => s.owner === t.ownerId);
        if (i >= 0) pairs.set(t, free.splice(i, 1)[0]);
    }
    for (const t of tiles) if (!pairs.has(t) && free.length) pairs.set(t, free.shift()!);
    return pairs;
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
function snapArea(a: Area, s: Area, others: Area[]) {
    const dx = [s.left - a.left, s.left + s.width - a.left - a.width];
    const dy = [s.top - a.top, s.top + s.height - a.top - a.height];
    for (const b of others) {
        if (a.top < b.top + b.height && b.top < a.top + a.height) dx.push(b.left - a.left - a.width, b.left + b.width - a.left);
        if (a.left < b.left + b.width && b.left < a.left + a.width) dy.push(b.top - a.top - a.height, b.top + b.height - a.top);
    }
    const nearest = (offsets: number[]) => offsets.filter(d => Math.abs(d) <= 12).sort((x, y) => Math.abs(x) - Math.abs(y))[0] ?? 0;
    return { ...a, left: a.left + nearest(dx), top: a.top + nearest(dy) };
}
function correctedSize(a: Area, old: Area, ratio: number, chrome: number) {
    if (Math.abs(a.width - old.width) >= Math.abs(a.height - old.height))
        return { ...a, height: Math.round(a.width / ratio) + chrome };
    return { ...a, width: Math.round((a.height - chrome) * ratio) };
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
function heartbeat() {
    if (!enabled) return;
    if (currentAccount() !== account) {
        closeManager();
        recovery.clear(); planned.clear(); pinned.clear(); releaseWindows();
        loadProfile();
    }
    if (!account) { launcher?.remove(); return; }
    const tiles = watched();
    recover(tiles, Date.now());
    syncWindows();
    if (profile.options.snap || profile.options.aspect) {
        const windows = tiles.map(getWindow).filter((w): w is NonNullable<typeof w> => !!w);
        for (const w of windows) adjust(w, windows.filter(other => w !== other && movable(other)).map(bounds));
    }
    if (Date.now() >= nextTick) {
        nextTick = Date.now() + (profile.options.eco ? 3000 : 1400);
        updateLauncher();
    }
    managerTick?.();
}
function resetPulse() {
    if (tickId != null) window.clearInterval(tickId);
    tickId = undefined;
    if (enabled && typeof document !== "undefined" && IS_DISCORD_DESKTOP) {
        const fast = profile.options.snap || profile.options.aspect;
        tickId = window.setInterval(() => {
            try { heartbeat(); } catch { trace("Window status unavailable"); }
        }, profile.options.eco ? 1500 : fast ? 260 : 700);
    }
}
function onChange() {
    if (enabled) scheduleSync();
}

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
    repaint?.();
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
function floating(t: Tile, w: Window) {
    const doc = w.document, mount = doc.getElementById("app-mount")!;
    const host = doc.createElement("div");
    host.style.cssText = "position:absolute;bottom:0;left:50%;transform:translateX(-50%);z-index:2147483645;max-width:97%;-webkit-app-region:no-drag";
    const root = host.attachShadow({ mode: "open" });
    const style = doc.createElement("style");
    style.textContent = `
        div{padding:28px 4px 14px;display:flex;gap:4px;opacity:0;transition:opacity .15s}
        div:hover,div:focus-within{opacity:1}
        button{border:1px solid #515765;color:white;font:600 12px system-ui;border-radius:8px;cursor:pointer;
          padding:8px 12px;white-space:nowrap;background:rgba(29,32,43,${profile.opacity / 100})}
        button:hover{background:#4853b8}`;
    const row = doc.createElement("div");
    const add = (label: string, action: () => void) => {
        const b = doc.createElement("button");
        b.textContent = label;
        b.onclick = e => { e.stopPropagation(); safely(action); };
        row.append(b);
        return b;
    };
    add("Fullscreen", () => void fullscreen(w));
    const pin = add(isPinned(t) ? "Unpin" : "Pin", () => {
        setPin(t, !isPinned(t));
        pin.textContent = isPinned(t) ? "Unpin" : "Pin";
    });
    row.onmouseenter = () => { pin.textContent = isPinned(t) ? "Unpin" : "Pin"; };
    if (audioFor(t)) add("Mute / restore", () => mute(t));
    add("Return", () => run("return", t));
    root.append(style, row);
    mount.append(host);
    return () => host.remove();
}

let launcher: HTMLButtonElement | undefined;
function updateLauncher() {
    if (typeof document === "undefined" || !enabled || !IS_DISCORD_DESKTOP) return;
    if (!profile.options.button || !SelectedChannelStore.getVoiceChannelId()) {
        launcher?.remove();
        return;
    }
    const group = document.querySelector<HTMLElement>(
        '[class*="panels_"] [class*="actionButtons_"],[class*="callContainer_"] [class*="centerButton_"]:not(button):not([role=button])'
    );
    const parent = group ?? (watched().length ? document.body : null);
    if (!parent) { launcher?.remove(); return; }
    if (!launcher) {
        launcher = document.createElement("button");
        launcher.type = "button";
        launcher.id = "vc-stream-windows-manager";
        launcher.textContent = "Streams";
        launcher.setAttribute("aria-label", "Stream Manager");
        launcher.onclick = e => { e.stopPropagation(); openManager(); };
    }
    launcher.title = "Stream Manager" + (settings.store.shortcuts ? "  " + keyLabel(profile.keys.manager) : "");
    if (launcher.parentElement === parent) return;
    launcher.style.cssText = "font:600 12px system-ui;padding:6px 10px;min-height:30px;border:1px solid #525971;background:#292f45;color:#eff1ff;border-radius:8px;cursor:pointer;-webkit-app-region:no-drag;" +
        (group ? "align-self:center;" : "position:fixed;left:14px;bottom:108px;z-index:100;box-shadow:0 3px 15px #0005;");
    parent.append(launcher);
}
const managerCSS = `
:host{color-scheme:dark;font:14px/1.45 "gg sans","Segoe UI",system-ui,sans-serif;color:#f2f4fc}
*{box-sizing:border-box}
dialog{font:inherit;color:inherit;width:min(830px,95vw);height:min(564px,90vh);background:#181a21;padding:0;
 border-radius:18px;border:1px solid #393d4a;box-shadow:0 24px 95px #0008;overflow:hidden;margin:auto}
dialog[open]{display:grid;grid-template-rows:auto 1fr auto}
dialog::backdrop{background:#070914ab}
header,footer,.line,.actions,.tools,.brand{display:flex;align-items:center;gap:9px}
header{padding:19px 22px;justify-content:space-between;border-bottom:1px solid #313440}
.brand{gap:12px;font-size:18px;font-weight:700;letter-spacing:-.35px}
.mark{display:grid;grid-template-columns:1fr 1fr;gap:3px;padding:7px;background:#8796ff;width:32px;height:32px;border-radius:9px}
.mark i{background:#151830;border-radius:2px}.mark i:first-child{grid-row:span 2}
main{display:grid;grid-template-columns:166px 1fr;min-height:0}
nav{background:#15171d;padding:17px 11px;overflow:auto}
section{padding:21px 23px;min-width:0;overflow:auto}
h2,h3,p{margin:0}h2{font-size:20px;letter-spacing:-.35px}h3{font-size:15px}
p,small,footer{color:#b1b7c9;font-size:13px}p{margin:4px 0 17px}small{display:block;overflow-wrap:anywhere}
button,input,select{font-size:13px;line-height:1.3;font-family:inherit;font-weight:600;color:inherit;
 background:#323643;border:1px solid #454a5c;border-radius:8px;padding:8px 11px;cursor:pointer}
button:hover,select:hover{background:#43495c}button:disabled{opacity:.5;cursor:default}
button.primary{background:#a8b2ff;color:#161932;border-color:#a8b2ff}button.primary:hover{background:#c2caff}
button.active{color:#bfc7ff;background:#303652;border-color:#555d8c}
button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #aab4ff;outline-offset:2px}
nav button{display:block;width:100%;padding:10px 12px;text-align:left;background:transparent;border-color:transparent;margin-bottom:4px;color:#b9bed0}
.line{justify-content:space-between;padding:14px 0;border-bottom:1px solid #303441}
.line>div:first-child{flex:1;min-width:0;overflow-wrap:anywhere}.line small{margin-top:3px}
.card{background:#21242e;border:1px solid #363a48;border-radius:12px;margin-top:12px;padding:13px 15px}
.card .line{border:none;padding:0}.card .actions{margin-top:12px}
.tools,.actions{flex-wrap:wrap;gap:6px}
.dot{display:inline-block;width:8px;height:8px;background:#5ed7aa;border-radius:50%;margin-right:7px}
input[type=text]{min-width:100px;flex:1;cursor:text;background:#12151b}
input[type=checkbox]{appearance:none;width:35px;height:20px;border-radius:12px;position:relative;flex-shrink:0;padding:0;background:#424859}
input[type=checkbox]:checked{background:#8999ff}input[type=checkbox]:before{content:"";position:absolute;width:14px;height:14px;background:white;top:2px;left:3px;border-radius:50%}
input[type=checkbox]:checked:before{left:16px;background:#111733}
input[type=range]{accent-color:#a8b2ff;width:130px;padding:0}
footer{border-top:1px solid #313440;padding:11px 22px;min-height:43px;font-size:12px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;color:#b8c0ea;font-size:12px}
@media(max-width:650px){main{display:flex;flex-direction:column}nav{display:flex;flex:none;padding:6px;overflow-x:auto}nav button{white-space:nowrap;margin:0}section{padding:15px}header{padding:12px}.line{flex-wrap:wrap}}
`;
let managerHost: HTMLElement | undefined;
let managerTick: (() => void) | undefined;
let repaint: (() => void) | undefined;
let statusText: HTMLElement | undefined;
function feedback(text: string) {
    if (statusText) statusText.textContent = text;
    else notify(text);
}
function closeManager() {
    managerHost?.remove();
    managerHost = statusText = repaint = managerTick = undefined;
}
function openManager() {
    if (!enabled || managerHost || typeof document === "undefined") return;
    if (!IS_DISCORD_DESKTOP) return notify("Use StreamWindows in desktop Discord.");
    const host = document.createElement("div");
    host.style.cssText = "pointer-events:auto";
    const root = host.attachShadow({ mode: "open" });
    function el<K extends keyof HTMLElementTagNameMap>(parent: Node, tag: K, text = "", cls = "") {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text) n.textContent = text;
        parent.appendChild(n);
        return n;
    }
    function btn(parent: Node, name: string, fn: () => void, cls = "") {
        const b = el(parent, "button", name, cls);
        b.type = "button";
        b.onclick = () => safely(fn);
        return b;
    }
    el(root, "style", managerCSS);
    const dialog = el(root, "dialog");
    dialog.setAttribute("aria-label", "Stream Manager");
    const header = el(dialog, "header");
    const brand = el(header, "div", "", "brand");
    const mark = el(brand, "span", "", "mark");
    for (let i = 0; i < 3; i++) el(mark, "i");
    el(brand, "span", "Stream Manager");
    btn(header, "Close", () => dialog.close());
    const main = el(dialog, "main"), nav = el(main, "nav"), page = el(main, "section");
    statusText = el(dialog, "footer", "StreamWindows 0.4.1   /   Settings are saved locally");
    statusText.setAttribute("role", "status");
    const tabs = ["Streams", "Layouts", "General", "Appearance", "Windows", "Automation", "Audio", "Shortcuts", "Advanced"];
    let tab = tabs[0], signature = "", capturing: Action | undefined;
    function row(title: string, hint: string, parent: Node = page) {
        const line = el(parent, "div", "", "line"), text = el(line, "div");
        el(text, "strong", title);
        if (hint) el(text, "small", hint);
        return line;
    }
    function heading(h: string, p: string) { el(page, "h2", h); el(page, "p", p); }
    function toggle(key: keyof typeof options | "autoTile" | "autoOpen" | "shortcuts" | "borderless" | "compactBar" | "remember", title: string, hint: string) {
        const check = el(row(title, hint), "input");
        check.type = "checkbox";
        check.setAttribute("aria-label", title);
        const local = Object.hasOwn(options, key);
        check.checked = local ? profile.options[key as keyof typeof options] : Boolean(settings.store[key as keyof typeof settings.store]);
        check.onchange = () => {
            if (local) {
                profile.options[key as keyof typeof options] = check.checked;
                persist();
            } else {
                const store = settings.store as unknown as Record<string, boolean>;
                store[key] = check.checked;
            }
            if (["audio", "profiles", "floating", "eco"].includes(key)) refreshWindows();
            if (key === "autoTile") queueTile();
            if (key === "audio" || key === "debug") draw();
            if (key === "debug" && !check.checked) log.length = 0;
            if (key === "restore" && !check.checked) recovery.clear();
            resetPulse();
            updateLauncher();
            feedback(title + (check.checked ? " enabled." : " disabled."));
        };
    }
    function audioControls(parent: HTMLElement, t: Tile) {
        if (!profile.options.audio) return;
        const audio = audioFor(t);
        if (!audio) { el(parent, "small", "Use Discord's stream volume for this share."); return; }
        const line = el(parent, "div", "", "actions");
        const level = el(line, "input");
        level.type = "range"; level.min = "0"; level.max = "200"; level.value = String(audio.read());
        level.setAttribute("aria-label", "Volume for " + titleFor(t.ownerId));
        const percent = el(line, "span", level.value + "%");
        level.oninput = () => { percent.textContent = level.value + "%"; };
        level.onchange = () => { safely(() => changeLevel(t, Number(level.value))); draw(); };
        btn(line, audio.read() ? "Mute" : "Restore", () => mute(t));
    }
    function streams() {
        const tiles = watched();
        const count = tiles.filter(t => getWindow(t)).length;
        heading("Watched streams", tiles.length ? count + " popped out  /  " + tiles.length + " watching" : "Start watching a screen share in your call to see it here.");
        const tools = el(page, "div", "", "tools");
        if (tiles.length) {
            for (const command of ["open", "grid", "home", "return"] as const) {
                const b = btn(tools, labels[command], () => { run(command); draw(); }, command === "open" ? "primary" : "");
                b.disabled = command === "open" ? count === tiles.length : count < (command === "grid" ? 2 : 1);
            }
            btn(tools, "Find displays", () => void detectDisplays());
        }
        for (const t of tiles) {
            const w = getWindow(t), card = el(page, "div", "", "card");
            const line = row(titleFor(t.ownerId), w ? (w.document.fullscreenElement ? "Fullscreen" : w.outerWidth + " × " + w.outerHeight) :
                detached(t) ? "Opening…" : "In call", card);
            if (!w) {
                btn(line, "Pop out", () => { run("open", t); draw(); }, "primary").disabled = detached(t);
                continue;
            }
            btn(line, "Focus", () => w.focus());
            const actions = el(card, "div", "", "actions");
            btn(actions, isPinned(t) ? "Unpin" : "Pin", () => { setPin(t, !isPinned(t)); draw(); }, isPinned(t) ? "active" : "");
            btn(actions, w.document.fullscreenElement ? "Exit fullscreen" : "Fullscreen", () => void fullscreen(w));
            const select = el(actions, "select");
            select.setAttribute("aria-label", "Move " + titleFor(t.ownerId) + " to display");
            el(select, "option", "Move to…").value = "";
            const screens = monitors();
            screens.forEach((s, i) => {
                const main = JSON.stringify(s) === JSON.stringify(workArea(window.screen));
                el(select, "option", (main ? "Discord" : "Screen " + (i + 1)) + " · " + s.left + ", " + s.top).value = String(i);
            });
            select.onchange = () => {
                if (select.value !== "") moveToDisplay(w, screens[Number(select.value)]);
                select.value = "";
            };
            select.disabled = !movable(w);
            const saved = profile.friends.some(s => s.owner === t.ownerId);
            btn(actions, saved ? "Update default" : "Set default", () => {
                const slot = snapshot(t);
                if (!slot) return feedback("Leave fullscreen or restore the window first.");
                profile.friends = [slot, ...profile.friends.filter(s => s.owner !== t.ownerId)].slice(0, 50);
                persist(); draw(); feedback("Saved size, position and pin for this streamer.");
            });
            btn(actions, "Return", () => { run("return", t); draw(); });
            audioControls(card, t);
        }
        if (!tiles.length) btn(tools, "View layout presets", () => show("Layouts"), "primary");
    }
    function layouts() {
        heading("Layout presets", "Save windowed streams and pins. Applying a preset turns off auto-tile and matches streamers first, then fills spare slots.");
        const form = el(page, "div", "", "tools"), input = el(form, "input");
        input.type = "text"; input.placeholder = "Layout name"; input.maxLength = 36;
        input.setAttribute("aria-label", "Layout name");
        const save = () => {
            const error = savePreset(input.value);
            if (!error) draw();
            feedback(error || "Layout saved.");
        };
        input.onkeydown = e => { if (e.key === "Enter") save(); };
        btn(form, "Save current", save, "primary");
        for (const p of profile.presets) {
            const line = row(p.name, p.slots.length + " window(s)");
            btn(line, "Apply", () => applyPreset(p));
            const update = btn(line, "Update", () => {
                if (update.textContent === "Update") { update.textContent = "Replace?"; return; }
                feedback(savePreset(p.name, true) || "Layout updated."); draw();
            });
            const remove = btn(line, "Delete", () => {
                if (remove.textContent === "Delete") { remove.textContent = "Confirm?"; return; }
                profile.presets = profile.presets.filter(x => x !== p);
                persist(); draw();
            });
        }
        el(page, "h3", "Streamer defaults", "card");
        if (!profile.friends.length) el(page, "p", "Use Set default on an open stream to remember its position and pin across calls.");
        for (const s of profile.friends) {
            const line = row(titleFor(s.owner), s.area.width + " × " + s.area.height + (s.pin ? " · Pinned" : ""));
            btn(line, "Forget", () => { profile.friends = profile.friends.filter(x => x !== s); persist(); draw(); });
        }
    }
    function show(name: string) {
        tab = name; capturing = undefined;
        page.scrollTop = 0;
        for (const b of Array.from(nav.children)) b.className = b.textContent === tab ? "active" : "";
        draw();
    }
    function state() {
        return JSON.stringify(watched().map(t => {
            const w = getWindow(t);
            return [t.key, !!w, detached(t), !!w?.document.fullscreenElement, w && isPinned(t), w?.outerWidth, w?.outerHeight];
        }));
    }
    function draw() {
        const y = page.scrollTop;
        page.replaceChildren();
        if (!ready) { heading("Stream Manager", "Waiting for your local settings…"); return; }
        signature = state();
        switch (tab) {
            case "Streams": streams(); break;
            case "Layouts": layouts(); break;
            case "General":
                heading(tab, "Set how StreamWindows opens and where to find it.");
                toggle("button", "Show Streams button", "In call controls where available, otherwise above the voice panel while watching.");
                toggle("pinNew", "Pin new popouts", "Keep streams opened by StreamWindows above other windows.");
                toggle("profiles", "Use streamer defaults", "Saved sizes, positions and pins take priority over call history.");
                break;
            case "Appearance": {
                heading(tab, "Customize each popout without changing Discord's main window.");
                toggle("borderless", "Borderless fullscreen", "Keep a draggable title bar until fullscreen. Double-click the picture or use the fullscreen shortcut.");
                toggle("compactBar", "Compact bar", "Replace the title bar with a smaller drag handle when Borderless is on.");
                toggle("floating", "Floating controls", "Move your pointer to the bottom center of a popout to show controls.");
                const slider = el(row("Control opacity", "Affects the floating buttons only."), "input");
                slider.type = "range"; slider.min = "40"; slider.max = "100"; slider.value = String(profile.opacity);
                slider.setAttribute("aria-label", "Control opacity");
                slider.onchange = () => { profile.opacity = Number(slider.value); persist(); refreshWindows(); };
                break;
            }
            case "Windows":
                heading("Window management", "Exit fullscreen before moving windows. Auto-tile takes priority over manual sizing.");
                toggle("snap", "Snap to edges", "Align edges within 12 pixels of a display or another stream after dragging.");
                toggle("aspect", "Match video shape", "After resizing, fit the video ratio. Uses 16:9 until video dimensions are available.");
                toggle("remember", "Remember each call", "Restore the last window position and size for each stream in a call.");
                btn(el(page, "div", "", "card"), "Find displays", () => void detectDisplays());
                el(page, "p", "If the client denies display access, drag a window to another monitor to add that screen.");
                break;
            case "Automation":
                heading(tab, "These actions only affect screen shares you choose to watch.");
                toggle("autoOpen", "Auto-open", "Pop out each share when you start watching.");
                toggle("autoTile", "Auto-tile", "Rearrange windows on each display as popouts open or close.");
                toggle("restore", "Restore after interruption", "Reopen a popout if viewing resumes in this call within two minutes. You may need to click Watch again.");
                break;
            case "Audio":
                heading("Stream audio", "Experimental. Available only when Discord exposes an isolated stream connection. Voice volume is left alone.");
                toggle("audio", "Enable stream volume", "Use the slider or mute button for each supported stream.");
                if (profile.options.audio) {
                    for (const t of watched()) {
                        const card = el(page, "div", "", "card");
                        el(card, "strong", titleFor(t.ownerId));
                        audioControls(card, t);
                    }
                    btn(page, "Refresh audio", draw);
                }
                break;
            case "Shortcuts":
                heading(tab, "Click a shortcut and press the new keys. Escape cancels. The fullscreen binding requires Borderless.");
                toggle("shortcuts", "Main window shortcuts", "Only while Discord has focus, outside text fields.");
                for (const action of Object.keys(defaults) as Action[]) {
                    btn(row(labels[action], ""), capturing === action ? "Press keys…" : keyLabel(profile.keys[action]), () => {
                        capturing = action; draw(); page.querySelector<HTMLButtonElement>("button.active")?.focus();
                    }, capturing === action ? "active" : "");
                }
                btn(el(page, "div", "", "actions"), "Reset shortcuts", () => {
                    capturing = undefined; profile.keys = { ...defaults }; persist(); draw(); updateLauncher();
                });
                break;
            case "Advanced":
                heading(tab, "StreamWindows 0.4.1  /  " + monitors().length + " known display(s)");
                toggle("eco", "Reduce background checks", "Check positions and stream state less often. Snap and reconnect take longer.");
                toggle("debug", "Local diagnostics", "Keep up to 30 recent events in memory. Turning this off clears them.");
                btn(page, "Refresh status", draw);
                if (profile.options.debug) el(page, "pre", log.join("\n") || "No recent events.");
                break;
        }
        page.scrollTop = y;
    }
    for (const name of tabs) btn(nav, name, () => show(name));
    dialog.onkeydown = e => {
        e.stopPropagation();
        if (!capturing) return;
        e.preventDefault();
        if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
        if (e.key !== "Escape") {
            const error = binding(capturing, e);
            if (error) return feedback(error);
            feedback("Shortcut saved.");
        }
        capturing = undefined; draw(); updateLauncher();
    };
    dialog.onclose = () => { if (managerHost === host) closeManager(); };
    managerTick = () => {
        if (tab === "Streams" && state() !== signature && !["SELECT", "INPUT"].includes(root.activeElement?.tagName ?? "")) draw();
    };
    repaint = draw;
    show("Streams");
    document.body.append(host);
    try { dialog.showModal(); managerHost = host; }
    catch { host.remove(); closeManager(); notify("Could not open the manager. Close other dialogs and try again."); }
}

export default definePlugin({
    name: "StreamWindows",
    description: "Open watched streams in separate windows, pin a stream or arrange windows by monitor.",
    authors: [{ name: "StreamWindows", id: 0n }],
    tags: ["Media", "Utility"],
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
        resetPulse();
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
        launcher?.remove();
        launcher = undefined;
        displays = undefined;
        ready = false;
        recovery.clear(); planned.clear(); pinned.clear(); levels.clear(); log.length = 0;
        ApplicationStreamingStore.removeChangeListener?.(onChange);
        SelectedChannelStore.removeChangeListener?.(onChange);
        PopoutWindowStore.removeChangeListener(scheduleSync);
        refreshTimer = undefined;
        releaseWindows();
        window.removeEventListener("keydown", onKey, true);
        for (const id of timers) window.clearTimeout(id);
        timers.clear();
        layoutTimer = undefined;
        for (const tile of pending.values()) safely(() => undoPending(tile));
        pending.clear();
    }
});
