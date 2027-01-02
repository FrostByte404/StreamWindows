// A fictional call. Only the client stores, host APIs and window system are
// simulated. All decisions, scheduling, portals and controls belong to the plugin.
import assert from "node:assert/strict";
import vm from "node:vm";
import { desktop, dom, renderer, timeline } from "./desktop.mjs";

import { dispatcher, fictionalCall, share, windowKey } from "./fictional.mjs";
export { share, windowKey };

// Node keeps after hooks for the life of the suite. Detach each closed
// desktop from its hook so the two VM contexts and documents can be collected.
function afterCall(t, dispose) {
    t.after(() => {
        const clean = dispose;
        dispose = undefined;
        return clean();
    });
}

export async function call(t, { shares = ["11"], cameras = [], audio = "gain", helper = true, plugins, storage = true } = {}) {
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
    afterCall(t, async () => {
        try {
            stop();
            modal.unmount();
            await advance(0);
            assert.equal(clock.pending, 0, "Timers survived plugin shutdown");
            assert.equal(desk.parent.listenerCount("did-create-window"), 0, "Native observer still attached");
            for (const win of desk.opened) assert.deepEqual(win.eventNames(), [], "Native window listeners survived shutdown on window " + win.id);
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
    const { engine, states, popped, db, state, streams, rtc, streaming, popouts, channel, user, stores } =
        fictionalCall({ shares, cameras, audio, windows, destination: displays[0] });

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

    const dispatch = dispatcher({
        errors, windows, state, popped, rtc, popouts, timers: clock.timers, view,
        requested: action => plugin.flux[action.type](action),
        open: key => desk.open(key, state.destination),
        close(win) { win.w.closed = true; win.emit("closed"); }
    });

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
        closeModal() {
            const closing = dialog;
            dialog = undefined;
            function finish() {
                if (!dialog) modal.render(null);
                closing.onCloseCallback();
            }
            if (state.modalExitDelay) main.setTimeout(finish, state.modalExitDelay);
            else finish();
        },
        Settings: plugins && { plugins },
        definePluginSettings: opts => ({ store: Object.fromEntries(Object.entries(opts).map(([k, v]) => [k, v.default])) }),
        findGroupChildrenByChildId: (id, list) => list.find(x => x.props.id === id),
        showNotification: async ({ body }) => { state.notifications.push(body); },
        createStore: () => db,
        get: async key => { if (!storage) throw Error("blocked"); return db.get(key); },
        update: async (key, fn) => db.set(key, structuredClone(fn(db.get(key)))),
        UserStore: user, SelectedChannelStore: channel, ChannelRTCStore: rtc, ApplicationStreamingStore: streaming,
        PopoutWindowStore: popouts, FluxDispatcher: { dispatch },
        MediaEngineStore: engine.MediaEngineStore, findByProps: engine.findByProps
    };
    const module = { exports: {} };
    renderer.runInNewContext({
        module, structuredClone, window: main, document: doc, navigator: { platform: "Win32" }, IS_DISCORD_DESKTOP: true,
        VencordNative: { pluginHelpers: { StreamWindows: helper ? desk.helper : undefined } },
        ...Object.fromEntries(["Element", "HTMLElement", "DocumentFragment", "MutationObserver"].map(k => [k, main[k]])),
        Date: class extends Date { static now() { return 1_800_000_000_000 + clock.now(); } },
        console: { ...console, error: (...args) => errors.push(args) },
        require(name) {
            if (name === "react/jsx-runtime") return dom(name);
            if (name === "@utils/types") return { __esModule: true, default: p => p, OptionType: { BOOLEAN: 1 } };
            if (name === "@components/Button") return { Button: "button" };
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
        const button = typeof label === "string" ? [...root.querySelectorAll("button")].find(b =>
            (b.textContent === label || b.getAttribute("aria-label") === label) && !b.closest('[aria-hidden="true"], [inert]')) : label;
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
        desk, doc, state, states, popped, engine, rtc, streaming, popouts, channel, user, watch, view, change, stop,
        clock, stores,
        restart() {
            assert.ok(stopped);
            stopped = false;
            sync(() => plugin.start());
        },
        advance, click, input, pointer, card, key, windows, displays,
        settingsPage(name) {
            const manager = doc.querySelector("#vc-stream-windows-manager");
            if (!manager.querySelector('[role="tablist"]')) click("Settings", manager);
            click(name, manager.querySelector('[role="tablist"]'));
        },
        pop: id => windows.get(windowKey(id)),
        discordPin(id, alwaysOnTop) {
            const key = windowKey(id), win = windows.get(key);
            sync(() => {
                plugin.flux.POPOUT_WINDOW_SET_ALWAYS_ON_TOP?.({ key, alwaysOnTop });
                if (win.pinned !== alwaysOnTop) win.setAlwaysOnTop(alwaysOnTop);
            });
        },
        inline: id => doc.querySelector('[data-video="' + id + '"]'),
        report: () => JSON.parse(model.diagnosticReport()),
        close: () => sync(() => dialog.onCloseRequest()),
        settings(values) { sync(() => { for (const [k, v] of Object.entries(values)) model.changeSetting(k, v); }); },
        contextMenu(owner, label = "Stream Manager") {
            const items = [];
            plugin.contextMenus["stream-context"](items, streams().find(p => p.id === share(owner)));
            sync(() => items.find(item => item.props.label === label).props.action());
        }
    };
}
