// A fictional call. Only the client stores, host APIs and window system are
// simulated. All decisions, scheduling, portals and controls belong to the plugin.
import assert from "node:assert/strict";
import vm from "node:vm";
import { desktop, dom, renderer, timeline } from "./desktop.mjs";

export const share = owner => "guild:1:7:" + owner;
export const windowKey = id => "DISCORD_CALL_TILE_POPOUT_7_" + id;
const camera = id => ({ id, user: { id }, voiceState: { channelId: "7", selfVideo: true } });

function store(api) {
    const listeners = new Set();
    return Object.assign(api, {
        listeners,
        addChangeListener: fn => listeners.add(fn),
        removeChangeListener: fn => listeners.delete(fn),
        emit() { for (const fn of listeners) fn(); }
    });
}

function audioEngine(mode) {
    const live = new Map(), writes = [];
    function connect(id, value = mode === "percent" ? 100 : 1, context = "stream") {
        const c = {
            context, streamUserId: id, raw: value, amplitude: 100, connectionState: "CONNECTED",
            getLocalVolume: () => c.raw,
            setLocalVolume(owner, volume) {
                writes.push({ connection: c, owner, volume, context });
                if (!c.stale) c.raw = volume;
            }
        };
        if (context === "stream") live.set(id, c);
        return c;
    }
    const voice = connect("11", 73, "default");
    const unrelated = connect("99", 0.6);
    const MediaEngineStore = {
        getMediaEngine: () => ({ connections: [voice, ...live.values()] })
    };
    if (mode === "discord") MediaEngineStore.getLocalVolume = (id, context) =>
        context === "stream" ? live.get(id)?.amplitude : voice.raw;
    const actions = {
        setLocalVolume(owner, volume, context) {
            const c = live.get(owner);
            writes.push({ connection: c, owner, volume, context });
            if (!c.stale) c.amplitude = volume;
        }
    };
    return {
        MediaEngineStore, connect, live, writes, voice, unrelated,
        findByProps: name => name === "setLocalVolume" && mode === "discord" ? actions : undefined
    };
}

export async function call(t, { shares = ["11"], cameras = [], audio = "gain", helper = true } = {}) {
    const clock = timeline(), errors = [];
    const desk = desktop(clock, errors);
    const { main, windows, displays } = desk, doc = main.document;
    const previous = { window: globalThis.window, document: globalThis.document };
    globalThis.window = main;
    globalThis.document = doc;
    let stopped = false, plugin;
    function stop() {
        if (!stopped && plugin) {
            stopped = true;
            sync(() => plugin.stop());
        }
    }
    t.after(async () => {
        try {
            stop();
            modal.unmount();
            await advance(0);
            assert.equal(clock.pending, 0, "Timers survived plugin shutdown");
            assert.equal(desk.parent.listenerCount("did-create-window"), 0, "Native observer still attached");
            for (const win of windows.values()) assert.deepEqual(win.eventNames(), [], "Native window listeners survived shutdown");
            for (const s of stores) assert.equal(s.listeners.size, 0);
            for (const w of desk.documents) assert.equal(w.document.querySelector(".vc-sw-layer"), null);
            assert.deepEqual(errors, []);
            for (const { connection, owner, context } of engine.writes) {
                assert.equal(context, "stream", "Voice write");
                assert.equal(connection.streamUserId, owner, "Wrong audio owner");
                assert.notEqual(connection, engine.unrelated, "Unwatched stream write");
            }
            assert.equal(engine.voice.raw, 73);
        } finally {
            for (const w of desk.documents) w.close();
            for (const [key, value] of Object.entries(previous)) {
                if (value === undefined) delete globalThis[key];
                else globalThis[key] = value;
            }
        }
    });

    const React = dom("react"), ReactDOM = dom("react-dom"), { createRoot } = dom("react-dom/client");
    const sync = ReactDOM.flushSync, modal = createRoot(doc.getElementById("modal"));
    const engine = audioEngine(audio);
    const states = new Map(shares.map(owner => [owner, "ACTIVE"]));
    for (const id of shares) engine.connect(id);
    const popped = new Set(), db = new Map();
    const state = { channel: "7", cameras, openDelay: 0, closeDelay: 0, destination: displays[0], notifications: [] };
    const streams = () => [...states.keys()].map(ownerId => ({ id: share(ownerId), stream: { ownerId, channelId: "7" } }));
    const rtc = store({
        getStreamParticipants: () => streams().filter(p => p.id !== state.missingParticipant),
        isParticipantPoppedOut: (_, id) => popped.has(id),
        getVideoParticipants: () => state.cameras && [
            ...state.cameras.map(camera), camera("self"), { ...camera("55"), localVideoDisabled: true },
            { ...camera("66"), voiceState: { selfVideo: false } }
        ]
    });
    const streaming = store({
        getActiveStreamForStreamKey: key => ({ state: states.get(key.split(":").at(-1)) })
    });
    const popouts = store({
        getWindow: key => windows.get(key)?.w,
        getIsAlwaysOnTop: key => state.pinReadback ?? windows.get(key)?.pinned
    });
    const channel = store({ getVoiceChannelId: () => state.channel });
    const user = store({ getCurrentUser: () => ({ id: "self" }) });
    const stores = [rtc, streaming, popouts, channel, user];

    // Rebuild only the client's media hosts. No Flux notification for a view change.
    function view(mode = "grid") {
        const grid = doc.createElement("div");
        grid.className = "callContainer_mock";
        const ids = state.channel === "7" ? [...streams().map(s => s.id), ...(state.cameras ?? [])] : [];
        for (const id of new Set([...ids, "self", "55", "66"])) {
            if (popped.has(id)) continue;
            const tile = doc.createElement("div");
            tile.dataset.video = id;
            if (mode === "focus" && ids.includes(id)) tile.className = "videoWrapper_mock";
            else tile.dataset.seleniumVideoTile = id;
            tile.innerHTML = "<div><video></video></div>";
            grid.append(tile);
        }
        doc.querySelector("main").replaceChildren(grid);
        const full = mode === "fullscreen" ? grid.firstElementChild.firstElementChild : null;
        if (doc.fullscreenElement !== full) {
            doc.fullscreenElement = full;
            doc.dispatchEvent(new main.Event("fullscreenchange"));
        }
    }

    function dispatch(action) {
        const { type, key, participantId: id } = action;
        switch (type) {
            case "CHANNEL_RTC_POPOUT_PARTICIPANT": popped.add(id); break;
            case "CHANNEL_RTC_RETURN_PARTICIPANT": popped.delete(id); break;
            case "CALL_TILE_POPOUT_WINDOW_OPEN":
                assert.ok(popped.has(id));
                plugin.flux[type](action);
                clock.timers.setTimeout(() => {
                    const key = windowKey(id);
                    if (!windows.has(key)) desk.open(key, state.destination);
                    popouts.emit();
                }, state.openDelay);
                break;
            case "POPOUT_WINDOW_CLOSE": {
                const win = windows.get(key);
                assert.ok(win);
                assert.equal(win.doc.querySelector(".vc-sw-layer"), null, "Portal still mounted on close");
                clock.timers.setTimeout(() => {
                    win.w.closed = true;
                    win.emit("closed");
                    windows.delete(key);
                    popped.delete(key.slice(windowKey("").length));
                    view();
                    popouts.emit();
                }, state.closeDelay);
                break;
            }
            case "POPOUT_WINDOW_SET_ALWAYS_ON_TOP":
                if (!state.ignorePin) windows.get(key).pinned = action.alwaysOnTop;
                return;
            default: errors.push("Unexpected Discord action " + type); return;
        }
        view();
        rtc.emit();
    }

    let model, dialog;
    const api = {
        React, ReactDOM, createRoot, useState: React.useState, Modal: ({ children }) => children,
        Menu: { MenuItem: "div", MenuSeparator: "hr" },
        openModal(render, options) {
            assert.equal(dialog, undefined);
            dialog = options;
            const element = render({ onClose: options.onCloseRequest });
            model = element.props.model;
            modal.render(element);
            return "sw";
        },
        closeModal() { modal.render(null); dialog.onCloseCallback(); dialog = undefined; },
        definePluginSettings: opts => ({ store: Object.fromEntries(Object.entries(opts).map(([k, v]) => [k, v.default])) }),
        findGroupChildrenByChildId: (id, list) => list.find(x => x.props.id === id),
        showNotification: async ({ body }) => { state.notifications.push(body); },
        get: async key => db.get(key),
        update: async (key, fn) => db.set(key, structuredClone(fn(db.get(key)))),
        UserStore: user, SelectedChannelStore: channel, ChannelRTCStore: rtc, ApplicationStreamingStore: streaming,
        PopoutWindowStore: popouts, FluxDispatcher: { dispatch },
        MediaEngineStore: engine.MediaEngineStore, findByProps: engine.findByProps
    };
    const module = { exports: {} };
    renderer.runInNewContext({
        module, window: main, document: doc, navigator: { platform: "Win32" }, IS_DISCORD_DESKTOP: true,
        VencordNative: { pluginHelpers: { StreamWindows: helper ? desk.helper : undefined } },
        ...Object.fromEntries(["Element", "HTMLElement", "DocumentFragment", "MutationObserver"].map(k => [k, main[k]])),
        Date: class extends Date { static now() { return 1_800_000_000_000 + clock.now(); } },
        console: { ...console, error: (...args) => errors.push(args) },
        require(name) {
            if (name === "react/jsx-runtime") return dom(name);
            if (name === "@utils/types") return { __esModule: true, default: p => p, OptionType: { BOOLEAN: 1 } };
            if (name === "@components/ErrorBoundary") return ({ children }) => children;
            if (["@webpack/common", "@webpack", "@api/Settings", "@api/ContextMenu", "@api/Notifications", "@api/DataStore"].includes(name)) return api;
            throw Error("Unexpected renderer import " + name);
        }
    });
    plugin = module.exports.default;

    async function advance(ms = 300) {
        await clock.advance(ms, sync);
        assert.deepEqual(errors, []);
    }
    function change() { view(); rtc.emit(); }
    function watch(owner) {
        states.set(owner, "ACTIVE");
        engine.connect(owner);
        plugin.flux.STREAM_WATCH({ streamKey: share(owner) });
        change();
    }
    function key(code, target = doc.body) {
        const w = target.ownerDocument.defaultView;
        const shortcut = code.startsWith("Key");
        const e = new w.KeyboardEvent("keydown", { code, key: code, ctrlKey: shortcut, altKey: shortcut, bubbles: true, cancelable: true });
        sync(() => target.dispatchEvent(e));
        return e.defaultPrevented;
    }
    function click(label, root = doc) {
        const button = typeof label === "string" ? [...root.querySelectorAll("button")].find(b => b.textContent === label || b.getAttribute("aria-label") === label) : label;
        assert.ok(button?.isConnected && !button.disabled, "Expected enabled control " + label);
        sync(() => button.click());
    }
    function input(node, value) {
        const w = node.ownerDocument.defaultView;
        const select = node.tagName === "SELECT";
        // Go through the native setter so React sees an external input event.
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), "value").set.call(node, value);
        sync(() => node.dispatchEvent(new w.Event(select ? "change" : "input", { bubbles: true })));
    }
    function pointer(node, type, init = {}) {
        const w = node.ownerDocument.defaultView;
        // A pointer move uses React's continuous-event priority. flushSync alone
        // can return before the hover state has committed.
        const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
        globalThis.IS_REACT_ACT_ENVIRONMENT = true;
        try { React.act(() => { node.dispatchEvent(new w.MouseEvent(type, { bubbles: true, ...init })); }); }
        finally {
            if (previous === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
            else globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
        }
    }
    function card(id) {
        const title = id.startsWith("guild:") ? "Stream " + id.split(":").at(-1) : "Camera " + id;
        const heading = [...doc.querySelectorAll(".vc-sw-row strong")].find(n => n.textContent === title);
        assert.ok(heading, "Missing card for " + title);
        return heading.closest(".vc-sw-card");
    }
    view();
    plugin.start();
    await advance();
    assert.ok(key("KeyM"), "Open manager with Ctrl+Alt+M");
    assert.ok(model.ready);
    return {
        desk, doc, state, states, popped, engine, streaming, channel, watch, view, change, stop,
        advance, click, input, pointer, card, key, windows, displays,
        pop: id => windows.get(windowKey(id)),
        inline: id => doc.querySelector('[data-video="' + id + '"]'),
        report: () => JSON.parse(model.diagnosticReport()),
        close: () => sync(() => dialog.onCloseRequest()),
        settings(values) { sync(() => { for (const [k, v] of Object.entries(values)) model.changeSetting(k, v); }); },
        contextMenu(owner) {
            const items = [];
            plugin.contextMenus["stream-context"](items, streams().find(p => p.id === share(owner)));
            sync(() => items.find(item => item.props.label === "Stream Manager").props.action());
        }
    };
}
