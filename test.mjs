// Node 24. Offline tests load the actual TypeScript entry with fake Discord stores.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { readFileSync, readdirSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import vm from "node:vm";
import "./tests/hosted/contract.test.mjs";

const read = file => readFileSync(new URL("./streamWindows/" + file, import.meta.url), "utf8");
const code = ["layout.ts", "runtime.ts", "profiles.ts", "windowState.ts", "overlays.ts", "diagnostics.ts", "video.ts", "shortcuts.ts", "audio.ts", "displays.ts", "fullscreen.ts", "windows.ts", "controller.ts", "index.ts"].map(f => stripTypeScriptTypes(read(f))
    .replace(/^import .*;$/gm, "").replace(/^export (?!default )/gm, "")
    .replace("export default definePlugin", "globalThis.plugin = definePlugin")).join("\n");
const rendererScript = new vm.Script(code, { filename: "streamWindows-renderer.js" });
const key = id => "guild:1:7:" + id;
const handle = id => "DISCORD_CALL_TILE_POPOUT_7_" + key(id);
const cameraHandle = id => "DISCORD_CALL_TILE_POPOUT_7_" + id;
const camera = id => ({ id, user: { id }, voiceState: { selfVideo: true, channelId: "7" } });
function fakeWindow(left = -1920) {
    const hooks = new Map();
    const mount = {
        async requestFullscreen(options) {
            w.fullscreenOptions = options;
            w.document.fullscreenElement = mount;
            hooks.get("fullscreenchange")?.();
        }
    };
    const w = {
        hooks, innerWidth: 854, outerWidth: 854, outerHeight: 480, screenX: left, screenY: 0,
        addEventListener(k, f) { hooks.set(k, f); },
        removeEventListener(k) { hooks.delete(k); },
        screen: { availLeft: left, availTop: 0, availWidth: 1920, availHeight: 1080 },
        document: {
            getElementById(id) { return id === "app-mount" ? mount : null; },
            async exitFullscreen() { this.fullscreenElement = null; hooks.get("fullscreenchange")?.(); },
            addEventListener(k, f) { hooks.set(k, f); },
            removeEventListener(k) { hooks.delete(k); }
        },
        resizeTo(w, h) { this.outerWidth = w; this.outerHeight = h; this.size = [w, h]; },
        moveTo(x, y) { this.screenX = x; this.screenY = y; this.xy = [x, y]; }
    };
    return w;
}
function fixture(block = false, db = new Map(), platform = "Win32", beforeStart = () => {}, bundle) {
    const intervals = new Map();
    const actions = [], messages = [], timers = new Map(), windows = new Map(), popped = new Set();
    const states = new Map([["11", "ACTIVE"], ["12", "PAUSED"], ["13", "ENDED"], ["14", "FAILED"],
        ["15", "CONNECTING"], ["self", "ACTIVE"], ["other", "ACTIVE"], ["16", null]]);
    const participants = [...states.keys()].map(ownerId => ({
        id: key(ownerId), stream: { ownerId, channelId: ownerId === "other" ? "99" : "7" }
    }));
    const events=new Map();
    let listener, next = 0;
    class HTMLElement { closest() { return false; } }
    const ctx = {
        IS_DISCORD_DESKTOP: true, HTMLElement, console, AbortController, structuredClone, navigator: { platform },
        window: {
            screen: fakeWindow(0).screen,
            setInterval(fn) { intervals.set(++next, fn); return next; },
            clearInterval(id) { intervals.delete(id); },
            setTimeout(fn) { timers.set(++next, fn); return next; },
            clearTimeout(id) { timers.delete(id); },
            addEventListener(event, fn) { if(event==="keydown") listener=fn; else events.set(event,fn); },
            removeEventListener(event, fn) { if(event!=="keydown") return events.delete(event); assert.equal(listener, fn); listener = null; }
        },
        roots: new Map(), DocumentFragment: class {},
        createRoot() {
            const root = {
                render(element) { root.node = element.props.host; ctx.roots.set(root, element); },
                unmount() { ctx.roots.delete(root); }
            };
            return root;
        },
        Manager: "Manager", StreamSurface: "StreamSurface",
        openModal(fn, options) {
            assert.ok(!ctx.modal);
            ctx.modal=fn({onClose:()=>ctx.closeModal("sw")});
            ctx.afterClose=options.onCloseCallback;
            return "sw";
        },
        closeModal(id) { assert.equal(id,"sw");ctx.modal=null;ctx.afterClose(); },
        definePlugin: p => p, OptionType: { BOOLEAN: 1 },
        definePluginSettings: def => ({ def, store: Object.fromEntries(Object.entries(def).map(([k,v]) => [k, v.default])) }),
        showNotification: async ({ body }) => messages.push(body),
        UserStore: { getCurrentUser: () => ({ id: "self" }) },
        SelectedChannelStore: { getVoiceChannelId: () => "7" },
        ChannelRTCStore: {
            getStreamParticipants: () => participants,
            isParticipantPoppedOut: (channel, id) => popped.has(id)
        },
        ApplicationStreamingStore: {
            getActiveStreamForStreamKey(id) {
                const state = states.get(id.split(":").at(-1));
                return state && { state };
            }
        },
        DataStore: {
            createStore: () => db,
            async get(k) { return db.get(k); },
            async update(k, fn) { db.set(k, fn(db.get(k))); }
        },
        PopoutWindowStore: {
            getWindow: id => windows.get(id),
            addChangeListener(f) { this.listener = f; },
            removeChangeListener(f) { assert.equal(this.listener, f); this.listener = null; }
        },
        FluxDispatcher: { dispatch(a) {
            actions.push(a);
            switch (a.type) {
                case "CHANNEL_RTC_POPOUT_PARTICIPANT": popped.add(a.participantId); break;
                case "CHANNEL_RTC_RETURN_PARTICIPANT": popped.delete(a.participantId); break;
                case "CALL_TILE_POPOUT_WINDOW_OPEN":
                    assert.equal(a.channelId, "7");
                    assert.ok(popped.has(a.participantId));
                    if (!block) windows.set("DISCORD_CALL_TILE_POPOUT_7_" + a.participantId, fakeWindow());
                    break;
                case "POPOUT_WINDOW_CLOSE": windows.delete(a.key); popped.delete(a.key.slice(27)); break;
                case "POPOUT_WINDOW_SET_ALWAYS_ON_TOP": assert.ok(windows.has(a.key)); break;
                default: assert.fail("Unexpected action " + a.type);
            }
        } },
        Button: Symbol("Button"), React: { createElement: (type, props) => ({ type, props }) }, Menu: { MenuItem: 1, MenuSeparator: 2 },
        findGroupChildrenByChildId: (id, list) => list.find(x => x.props?.id === id)
    };
    if (bundle) {
        ctx.module = { exports: {} };
        ctx.require = id => {
            if (id === "@api/DataStore") return ctx.DataStore;
            if (id === "@utils/types") return { __esModule:true, default:ctx.definePlugin, OptionType:ctx.OptionType };
            return ctx;
        };
        vm.runInNewContext(bundle,ctx);
        ctx.plugin = ctx.module.exports.default;
    } else rendererScript.runInNewContext(ctx);
    const { plugin } = ctx;
    beforeStart(ctx);
    plugin.start();
    function menu(id, native = false) {
        const list = native ? [{ props: { id: "call-tile-popout" } }] : [];
        plugin.contextMenus["stream-context"](list, participants.find(p => p.id === key(id)));
        return Object.fromEntries(list.filter(x => x.props?.label).map(x => [x.props.label, x.props.action]));
    }
    function press(code, options = {}) {
        let prevented = false;
        listener?.({ code, ctrlKey: true, altKey: true, getModifierState: () => false,
            preventDefault() { prevented = true; }, stopPropagation() {}, ...options });
        return prevented;
    }
    function flush() {
        let budget = 200;
        while (timers.size && budget-- > 0) {
            const [id, fn] = timers.entries().next().value;
            timers.delete(id); fn();
        }
        assert.equal(timers.size, 0);
    }
    return { plugin, ctx, windows, press, menu, actions, messages, timers, states, popped, flush, db, intervals, events };
}

test("single popout targets only the chosen watched tile and avoids duplicating the native item", () => {
    const f = fixture();
    assert.equal(f.menu("11", true)["Pop Out This Stream"], undefined);
    assert.deepEqual(f.menu("self"), {});
    assert.deepEqual(f.menu("16"), {});
    f.menu("12")["Pop Out This Stream"](); f.flush();
    assert.deepEqual([...f.windows.keys()], [handle("12")]);
    f.menu("12")["Return This Stream"](); f.flush();
    assert.equal(f.windows.size, 0);
});
test("pin targets exactly one window after creation", () => {
    const f = fixture();
    f.menu("11")["Pop Out and Pin"](); f.flush();
    assert.equal(f.actions.at(-1).type, "POPOUT_WINDOW_SET_ALWAYS_ON_TOP");
    assert.equal(f.actions.at(-1).key, handle("11"));
    assert.equal(f.actions.at(-1).alwaysOnTop, true);
});
test("all skips self, inactive and other calls, ignores repeats and leaves unrelated windows alone", () => {
    const f = fixture();
    f.windows.set("DISCORD_CHANNEL_CALL_POPOUT", fakeWindow());
    f.menu("12")["Pop Out All Watched"](); f.press("KeyP"); f.flush(); f.press("KeyP");
    assert.equal(f.actions.length, 4);
    assert.deepEqual([...f.popped], [key("11"), key("12")]);
    f.press("KeyR"); f.flush();
    assert.deepEqual([...f.windows.keys()], ["DISCORD_CHANNEL_CALL_POPOUT"]);
});
test("the Tile shortcut stays quiet while the first two popouts are opening", () => {
    const f = fixture(true);
    f.press("KeyP");
    f.press("KeyG");
    f.press("KeyR"); f.flush();
    assert.deepEqual(f.messages, []);
    f.press("KeyP");
    f.windows.set(handle("11"), fakeWindow());
    f.press("KeyG");
    assert.deepEqual(f.messages, []);
    f.press("KeyR"); f.flush();
    assert.deepEqual(f.messages, []);
    f.press("KeyG");
    assert.ok(f.messages.some(text => text.includes("Open at least two")));
    f.plugin.stop();
});
test("a missing snapshot disables the desktop helper while snapshot-only builds remain usable", () => {
    const f = fixture();
    const helper = {};
    f.ctx.VencordNative = { pluginHelpers: { StreamWindows: helper } };
    assert.equal(inside(f, "desktop()"), undefined);
    helper.snapshot = async () => ({ displays: [], windows: [] });
    assert.equal(inside(f, "desktop()"), helper);
    f.plugin.stop();
});

test("the legacy pin getter covers missing values and respects an explicit false", () => {
    const f = fixture();
    const store = f.ctx.PopoutWindowStore;
    const pinned = () => inside(f, "model.isPinned(model.watched()[0])");
    store.isAlwaysOnTop = key => key === handle("11");
    assert.equal(pinned(), true);
    store.getIsAlwaysOnTop = () => undefined;
    assert.equal(pinned(), true);
    store.getIsAlwaysOnTop = () => false;
    assert.equal(pinned(), false);
    f.plugin.stop();
});

test("Tile explains a loading timeout when neither popout has mounted", async () => {
    const f = fixture();
    await settled();
    f.ctx.VencordNative = { pluginHelpers: { StreamWindows: {
        snapshot: async () => ({ displays: [], windows: [] }),
        split: () => assert.fail("Untracked popouts must not move")
    } } };
    for (const id of ["11", "12"]) {
        const w = fakeWindow();
        w.document.getElementById = () => null;
        f.windows.set(handle(id), w);
    }
    assert.ok(f.press("KeyG"));
    f.flush();
    assert.ok([...f.windows.values()].every(w => !w.xy && !w.size));
    assert.equal(f.messages.length, 1);
    assert.match(f.messages[0], /loading/i);
    f.plugin.stop();
});
test("the stream menu only offers tiling for movable windows sharing a display", () => {
    const f = fixture();
    f.press("KeyP"); f.flush();
    const tile = () => f.menu("11")["Tile Stream Windows"];
    const peer = f.windows.get(handle("12"));
    assert.equal(typeof tile(), "function");
    peer.document.hidden = true;
    assert.equal(tile(), undefined);
    peer.document.hidden = false;
    peer.screen.availLeft = 0;
    assert.equal(tile(), undefined);
    peer.screen.availLeft = -1920;
    assert.equal(typeof tile(), "function");
});
test("tiling supports negative coordinates and leaves a lone window on another monitor untouched", () => {
    const f = fixture();
    f.states.set("13", "ACTIVE"); f.press("KeyP"); f.flush();
    f.windows.set(handle("13"), fakeWindow(0)); f.press("KeyG");
    assert.deepEqual(f.windows.get(handle("11")).xy, [-1920, 0]);
    assert.deepEqual(f.windows.get(handle("12")).xy, [-960, 0]);
    assert.deepEqual(f.windows.get(handle("11")).size, [960, 1080]);
    assert.equal(f.windows.get(handle("13")).xy, undefined);
});
test("failed popouts restore participant state", () => {
    const f = fixture(true);
    f.press("KeyP"); f.flush();
    assert.equal(f.popped.size, 0);
    assert.match(f.messages[0], /did not open/);
});
test("auto-open is opt-in and waits until the selected stream is active", () => {
    const f = fixture();
    f.plugin.flux.STREAM_WATCH({ streamKey: key("12") }); f.flush();
    assert.equal(f.windows.size, 0);
    f.plugin.settings.store.autoOpen = true;
    f.plugin.flux.STREAM_WATCH({ streamKey: key("15") });
    f.states.set("15", "ACTIVE"); f.flush();
    assert.deepEqual([...f.windows.keys()], [handle("15")]);
});
test("stopping cancels timers, restores blocked tiles and removes shortcuts", () => {
    const f = fixture(true);
    f.press("KeyP");
    assert.ok(f.timers.size > 0, "Opening must still be pending");
    f.plugin.stop();
    assert.equal(f.timers.size, 0, "Shutdown must cancel pending callbacks before they can run");
    f.flush();
    assert.equal(f.popped.size, 0); assert.equal(f.press("KeyP"), false);
});
test("an ended stream cannot be opened from a stale menu", () => {
    const f = fixture();
    const action = f.menu("11")["Pop Out This Stream"];
    f.states.set("11", "ENDED"); action(); f.flush();
    assert.equal(f.actions.length, 0);
});
test("shortcuts respect chat input and user settings", () => {
    const f = fixture();
    const target = new f.ctx.HTMLElement(); target.isContentEditable = true;
    assert.equal(f.press("KeyP", { target }), false);
    assert.equal(f.press("KeyP", { repeat: true }), false);
    f.plugin.settings.store.shortcuts = false;
    assert.equal(f.press("KeyG"), false);
    assert.equal(f.actions.length, 0);
});
test("windowed streams keep their draggable bar without hover and reserve space for resizing", () => {
    const f = fixture();
    f.plugin.settings.store.borderless = true;
    const chat = fakeWindow();
    f.windows.set("chat", chat);
    f.press("KeyP"); f.flush();
    const w = f.windows.get(handle("11"));
    assert.equal(inside(f,"model.overlays.length"),2);
    const css = inside(f,"model.borderlessCSS(model.config.compactBar)");
    assert.match(css, /titleBar_.*\{\s*display: flex !important/);
    assert.match(css, /margin: 8px 8px 0/);
    assert.match(css, /-webkit-app-region: drag/);
    assert.match(css, /winButton.*\{\s*-webkit-app-region: no-drag/);
    assert.match(css, /html:has\(\[data-popout-root\].*titleBar_.*\) #vc-stream-windows-grip \{ display: none/);
    assert.doesNotMatch(css, /data-sw-reveal|:hover/);
    assert.ok(!inside(f,"model.overlays").some(o=>o.w===chat));
    assert.equal(w.hooks.has("mousemove"), false);
    assert.equal(w.hooks.has("mouseleave"), false);
    assert.equal(w.hooks.has("resize"), false);
    f.plugin.stop();
    f.flush();
    assert.equal(inside(f,"model.overlays.length"),0);
    assert.equal(f.ctx.roots.size,0);
    assert.equal(w.hooks.size, 0);
    assert.equal(f.db.size, 0);
});
test("compact mode supplies an independent, inset drag handle", () => {
    const f = fixture();
    f.plugin.settings.store.borderless = true;
    f.plugin.settings.store.compactBar = true;
    f.press("KeyP"); f.flush();
    const w = f.windows.get(handle("11"));
    const css = inside(f,"model.borderlessCSS(model.config.compactBar)");
    assert.match(css, /titleBar_.*\{\s*display: none !important/);
    assert.equal(inside(f,"model.grip"), "vc-stream-windows-grip");
    assert.match(css, /#vc-stream-windows-grip \{\s*position: fixed; top: 12px;[^}]+app-region: drag/);
    assert.doesNotMatch(css, /html:has\(\[data-popout-root\].*titleBar_.*\) #vc-stream-windows-grip/);
    f.plugin.stop();
    assert.equal(inside(f,"model.overlays.length"),0);
});
test("borderless off leaves Discord's own bar and behavior untouched", () => {
    const f = fixture();
    f.plugin.settings.store.compactBar = true;
    f.press("KeyP"); f.flush();
    const w = f.windows.get(handle("11"));
    assert.equal(w.hooks.size, 0);
    f.plugin.stop();
});
const settled = () => new Promise(resolve => setImmediate(resolve));
function trigger(w, type, fields = {}) {
    const e = { button: 0, preventDefault() { this.prevented = true; },
        stopImmediatePropagation() { this.stopped = true; }, ...fields };
    w.hooks.get(type)?.(e);
    return !!(e.prevented && e.stopped);
}
function popouts() {
    const f = fixture();
    f.plugin.settings.store.borderless = true;
    f.press("KeyP"); f.flush();
    return { f, w: f.windows.get(handle("11")), second: f.windows.get(handle("12")) };
}
test("F11 uses app-mount fullscreen per window, hides both drag surfaces and Escape exits", async () => {
    const { f, w, second } = popouts();
    assert.ok(trigger(w, "keydown", { key: "F11" }));
    await settled();
    assert.equal(w.fullscreenOptions.navigationUI, "hide");
    assert.equal(w.document.fullscreenElement, w.document.getElementById("app-mount"));
    assert.ok(!second.document.fullscreenElement);
    assert.match(inside(f,"model.borderlessCSS(model.config.compactBar)"), /html:has\(:fullscreen\).*titleBar_.*html:has\(:fullscreen\) #vc-stream-windows-grip \{ display: none/);
    assert.ok(trigger(w, "keydown", { key: "Escape" })); await settled();
    assert.equal(w.document.fullscreenElement, null);
    assert.equal(trigger(w, "keydown", { key: "Escape" }), false);
    f.plugin.stop();
});
test("double-click controls are ignored and video double-click toggles fullscreen", async () => {
    const { f, w } = popouts();
    const video = { closest: s => s === "[data-popout-root]" || s === "video,canvas" };
    const control = { closest: s => s === "[data-popout-root]" || s.includes("input") };
    assert.equal(trigger(w, "dblclick", { target: control }), false);
    assert.ok(trigger(w, "dblclick", { target: video })); await settled();
    assert.ok(w.document.fullscreenElement);
    assert.ok(trigger(w, "dblclick", { target: video })); await settled();
    assert.equal(w.document.fullscreenElement, null);
    f.plugin.stop();
});
test("only Maximize beside Close toggles fullscreen, Alt preserves windowed maximize", async () => {
    const { f, w } = popouts();
    const button = { closest: () => true };
    const target = { closest: s => s.includes("MinMax") ? button : null };
    assert.equal(trigger(w, "click", { target }), false);
    assert.equal(trigger(w, "click", { target: { closest: () => null } }), false);
    button.nextElementSibling = { matches: s => s.includes("winButtonClose_") };
    assert.equal(trigger(w, "click", { target, altKey: true }), false);
    assert.ok(trigger(w, "click", { target })); await settled();
    assert.ok(w.document.fullscreenElement);
    f.plugin.stop();
    assert.equal(w.document.fullscreenElement, null);
});
test("disabling the plugin leaves externally started fullscreen alone", () => {
    const { f, w } = popouts();
    const external = w.document.fullscreenElement = {};
    f.plugin.stop();
    assert.equal(w.document.fullscreenElement, external);
});
test("save and restore across sessions per stream, with a monitor left of primary", async () => {
    const f = fixture();
    f.plugin.settings.store.remember = true;
    f.press("KeyP"); f.flush(); await settled();
    const w = f.windows.get(handle("11"));
    w.moveTo(-1620, 75); w.resizeTo(1200, 700);
    for (const tick of f.intervals.values()) tick();
    assert.equal(f.db.get("StreamWindows:v1:self")[handle("11")].left, -1620);
    f.plugin.stop();
    assert.equal(f.intervals.size, 0);
    const g = fixture(false, f.db);
    g.plugin.settings.store.remember = true;
    g.press("KeyP"); g.flush(); await settled();
    assert.deepEqual(g.windows.get(handle("11")).xy, [-1620, 75]);
    assert.deepEqual(g.windows.get(handle("11")).size, [1200, 700]);
    assert.deepEqual(g.windows.get(handle("12")).xy, [-1920, 0]);
    g.press("KeyH");
    assert.deepEqual(g.windows.get(handle("11")).xy, [16, 16]);
    g.plugin.stop();
});
test("fullscreen and minimized windows do not replace a saved rectangle", async () => {
    const f = fixture();
    f.plugin.settings.store.remember = true;
    f.press("KeyP"); f.flush(); await settled();
    const w = f.windows.get(handle("11"));
    w.moveTo(-32000, -32000);
    for (const tick of f.intervals.values()) tick();
    assert.equal(f.db.size, 0);
    w.document.fullscreenElement = {};
    w.moveTo(0, 0); w.resizeTo(1920, 1080);
    for (const tick of f.intervals.values()) tick();
    assert.equal(f.db.size, 0);
    f.plugin.stop();
});
test("auto-tiling takes priority over restoration without overwriting saved positions", async () => {
    const f = fixture();
    f.plugin.settings.store.remember = true;
    f.plugin.settings.store.autoTile = true;
    f.press("KeyP"); f.flush(); await settled();
    assert.deepEqual(f.windows.get(handle("11")).size, [960, 1080]);
    f.plugin.stop(); assert.equal(f.db.size, 0);
});

function inside(f, text) {
    return vm.runInNewContext(text, f.ctx);
}
test("manager routes and shortcut reassignment preserve input and reject conflicts", async () => {
    const f = fixture(); await settled();
    assert.ok(f.menu("11")["Stream Manager"]);
    assert.equal(f.press("KeyM"), true);
    assert.equal(f.ctx.modal.type,"Manager"); f.ctx.closeModal("sw");
    assert.ok(inside(f, 'binding("open",{code:"KeyM",ctrlKey:true,altKey:true})'));
    assert.ok(inside(f, 'binding("open",{code:"KeyA"})'));
    assert.equal(inside(f, 'binding("open",{code:"KeyJ",ctrlKey:true,shiftKey:true})'), "");
    assert.equal(f.press("KeyP"), false);
    assert.equal(f.press("KeyJ",{altKey:false,shiftKey:true}), true);
    f.flush();
    assert.equal(f.windows.size,2);
    const g = fixture(false, f.db); await settled();
    assert.equal(g.press("KeyJ",{altKey:false,shiftKey:true}),true);
    g.plugin.stop();f.plugin.stop();
});
test("preset restores named positions and pins after closing all windows and reopening",async()=>{
    const f=fixture();await settled();
    f.press("KeyP");f.flush();
    f.windows.get(handle("11")).moveTo(-1200,133);
    f.windows.get(handle("12")).moveTo(121,177);
    inside(f,"setPin(watched()[1],true)");
    assert.equal(inside(f,'savePreset("Gaming")'),"");
    assert.ok(inside(f,'savePreset("gaming")'));
    f.press("KeyR");f.flush();
    f.plugin.settings.store.autoTile=true;
    inside(f,'applyPreset(profile.presets[0])');f.flush();
    assert.deepEqual(f.windows.get(handle("11")).xy,[-1200,133]);
    assert.deepEqual(f.windows.get(handle("12")).xy,[121,177]);
    assert.equal(inside(f,'isPinned(watched()[1])'),true);
    assert.equal(f.plugin.settings.store.autoTile,false);
    assert.equal(f.db.get("StreamWindows:manager:self").presets[0].name,"Gaming");
});
for (const mode of ["Apply", "recovery", "lookup"]) {
    test("interrupted batch leaves the next manual popout independent after " + mode, async t => {
        const f = fixture();
        t.after(() => f.plugin.stop());
        await settled();
        const m = inside(f, "model");
        m.run("open");
        f.flush();
        assert.equal(m.savePreset("Pair"), "");
        assert.ok(m.profile.presets[0].slots.every(slot => !slot.pin));
        if (mode === "recovery") {
            m.changeSetting("restore", true);
            inside(f, "recover(watched(), 1000)");
            f.windows.clear();
            f.popped.clear();
            inside(f, "recover([], 2000)");
        } else {
            m.run("return");
            f.flush();
        }
        m.changeSetting("pinNew", true);
        if (mode === "lookup") {
            const store = f.ctx.PopoutWindowStore;
            const lookup = t.mock.method(store, "getWindow", id => {
                if (id === handle("12")) throw Error("Window store unavailable");
                return f.windows.get(id);
            });
            m.applyPreset(m.profile.presets[0]);
            lookup.mock.restore();
            assert.ok(m.health.includes("getWindow"));
        } else {
            const { dispatch } = f.ctx.FluxDispatcher;
            const reject = t.mock.method(f.ctx.FluxDispatcher, "dispatch", action => {
                if (action.type === "CALL_TILE_POPOUT_WINDOW_OPEN" || action.type === "CHANNEL_RTC_RETURN_PARTICIPANT")
                    throw Error("Discord rejected " + action.type);
                return dispatch(action);
            });
            assert.throws(() => mode === "recovery" ? inside(f, "recover(watched(), 3000)") : m.applyPreset(m.profile.presets[0]), /Discord rejected/);
            reject.mock.restore();
            assert.ok(m.health.includes("dispatch"));
        }
        f.flush();
        m.recheck();
        f.flush();
        const second = m.watched().find(tile => tile.ownerId === "12");
        assert.ok(!m.opening(second) && !m.getWindow(second));
        m.run("open", second);
        f.flush();
        assert.ok(m.getWindow(second));
        assert.equal(m.isPinned(second), true, "A failed batch must not override Pin new popouts");
    });
}
test("matching saves the correct slots for familiar streamers first",()=>{
    const f=fixture();
    assert.equal(inside(f,'[...matchSlots(watched(),[{owner:"12"},{owner:"17"}])].map(([t,s])=>t.ownerId+"="+s.owner).join(",")'),"12=12,11=17");
});
test("personal default wins over last call and stays put after changing appearance",async()=>{
    const f=fixture();await settled();
    f.plugin.settings.store.remember=true;
    inside(f,'profile.friends.push({owner:"11",area:{left:-1650,top:70,width:912,height:513},pin:true})');
    f.press("KeyP");f.flush();await settled();
    const w=f.windows.get(handle("11"));
    assert.deepEqual(w.xy,[-1650,70]);assert.equal(inside(f,'isPinned(watched()[0])'),true);
    w.moveTo(18,18);inside(f,"refreshWindows()");f.flush();await settled();
    assert.deepEqual(w.xy,[18,18]);
});
test("auto-tile redistributes three shares when one window closes",()=>{
    const f=fixture();f.states.set("13","ACTIVE");f.plugin.settings.store.autoTile=true;
    f.press("KeyP");f.flush();
    const w=f.windows.get(handle("11"));
    assert.deepEqual(w.size,[960,540]);
    f.menu("13")["Return This Stream"]();f.ctx.PopoutWindowStore.listener();f.flush();
    assert.deepEqual(w.size,[960,1080]);
});
test("snap supports negative screen coordinates and adjacent windows",()=>{
    const f=fixture();
    assert.equal(inside(f,`snapArea({left:-1913,top:14,width:550,height:300},workArea(getTestScreen()),[]).left`.replace("getTestScreen()","({availLeft:-1920,availWidth:1920,availHeight:1080})")),-1920);
    assert.equal(inside(f,'snapArea({left:591,top:80,width:220,height:180},workArea(window.screen),[{left:100,top:50,width:500,height:250}]).left'),600);
    assert.equal(inside(f,'correctedSize({width:960,height:505},{width:800,height:505},16/9,30).height'),570);
});
test("interrupted stream reopens only when watched again, once, in the same call",async()=>{
    const f=fixture(); await settled();
    f.menu("11")["Pop Out and Pin"]();f.flush();
    const w=f.windows.get(handle("11")); w.moveTo(-1777,50);
    inside(f,"profile.options.restore=true;recover(watched(),1000)");
    f.windows.delete(handle("11"));f.popped.clear();f.states.set("11","ENDED");
    inside(f,"recover(watched(),2000)");assert.equal(f.windows.size,0);
    f.states.set("11","ACTIVE");inside(f,"recover(watched(),9000);recover(watched(),9200)");f.flush();
    assert.deepEqual(f.windows.get(handle("11")).xy,[-1777,50]);
    assert.equal(f.actions.filter(a=>a.type==="CALL_TILE_POPOUT_WINDOW_OPEN").length,2);
    assert.equal(f.actions.some(a=>a.type==="STREAM_WATCH"),false);
    assert.equal(inside(f,'isPinned(watched()[0])'),true);
});
for (const state of ["fullscreen", "minimized"]) test("restore after interruption follows a " + state + " popout", async () => {
    const open = async () => {
        const f = fixture(); await settled();
        f.menu("11")["Pop Out This Stream"](); f.flush();
        const w = f.windows.get(handle("11")); w.moveTo(-1777, 50);
        inside(f, "profile.options.restore=true;recover(watched(),1000)");
        if (state === "minimized") w.document.hidden = true;
        else w.document.fullscreenElement = w.document.getElementById("app-mount");
        return f;
    };
    const close = f => { f.windows.delete(handle("11")); f.popped.clear(); };
    // Watching for longer than the recovery window must not forget the popout.
    let f = await open();
    for (let now = 2000; now <= 302000; now += 60000) inside(f, "recover(watched()," + now + ")");
    close(f); f.states.set("11", "ENDED"); inside(f, "recover(watched(),303000)");
    f.states.set("11", "ACTIVE"); inside(f, "recover(watched(),310000)"); f.flush();
    assert.deepEqual(f.windows.get(handle("11"))?.xy, [-1777, 50]);
    f.plugin.stop();
    // A reconnect that the window survived is over. Closing it later is the user's choice.
    f = await open();
    f.states.set("11", "RECONNECTING"); inside(f, "recover(watched(),2000)");
    f.states.set("11", "ACTIVE"); inside(f, "recover(watched(),3000)");
    close(f); inside(f, "recover(watched(),4000);recover(watched(),6000)"); f.flush();
    assert.equal(f.windows.size, 0);
    f.plugin.stop();
});
test("return, call changes and recovery timeout cancel restoration",()=>{
    for (const mode of ["return","leave","timeout"]) {
        const f=fixture();f.menu("11")["Pop Out This Stream"]();f.flush();
        inside(f,"profile.options.restore=true;recover(watched(),1000)");
        if(mode==="return")f.press("KeyR");
        f.windows.clear();f.popped.clear();
        if(mode==="leave") f.ctx.SelectedChannelStore.getVoiceChannelId=()=>"9";
        inside(f,"recover([],2000)");
        f.ctx.SelectedChannelStore.getVoiceChannelId=()=>"7";
        inside(f,mode==="timeout"?"recover(watched(),121001)":"recover(watched(),3000)");
        f.flush();assert.equal(f.windows.size,0);
    }
});
test("audio rejects other users, voice and ambiguous streams, clamps isolated stream volume",()=>{
    const f=fixture(),writes=[];
    const c={context:"stream",streamUserId:"11",getLocalVolume:()=>88,setLocalVolume:(id,n)=>writes.push([id,n])};
    let streams = [{ ...c, context: "default" }];
    f.ctx.MediaEngineStore = { getMediaEngine: () => ({ eachConnection(fn) { streams.forEach(fn); } }) };
    const m = inside(f, "model"), [a,b] = m.watched();
    m.changeSetting("audio", true);
    m.changeLevel(a, 45);
    streams = [c,c];
    m.changeLevel(a, 45);
    streams = [c];
    m.changeLevel(b, 45);
    assert.deepEqual(writes, []);
    m.mute(a);
    c.getLocalVolume=()=>0; m.mute(a);
    m.changeLevel(a, 240);
    assert.deepEqual(writes,[["11",0],["11",88],["11",200]]);
});
test("moving to another screen constrains oversize windows and respects fullscreen",()=>{
    const f=fixture();f.press("KeyP");f.flush();
    const w=f.windows.get(handle("11"));w.resizeTo(2560,1440);
    inside(f,'moveToDisplay(getWindow(watched()[0]),workArea(window.screen))');
    assert.deepEqual(w.size,[1920,1080]);assert.deepEqual(w.xy,[0,0]);
    w.document.fullscreenElement={};
    inside(f,'moveToDisplay(getWindow(watched()[0]),{left:-1920,top:0,width:1080,height:720})');
    assert.deepEqual(w.size,[1920,1080]);assert.deepEqual(w.xy,[0,0]);
});

test("manager handles unavailable screen enumeration and permissions",async()=>{
    const f=fixture();await settled();
    f.ctx.window.getScreenDetails=async()=>{throw Error("denied");};
    await inside(f,"detectDisplays()");
    assert.match(f.messages[0],/drag/i);
    f.ctx.window.getScreenDetails=async()=>({screens:[fakeWindow(0).screen,fakeWindow(-1920).screen]});
    await inside(f,"detectDisplays()");
    assert.equal(inside(f,"monitors().length"),2);
});
for (const [platform, desktop] of [["Win32", false], ["MacIntel", true], ["Win32", true]]) {
    const supported = desktop && platform === "Win32";
    test(`Windows desktop gate for ${platform} with IS_DISCORD_DESKTOP=${desktop}`, async () => {
        const db = new Map([["StreamWindows:manager:self", {
            behavior: { autoOpen: true }, options: { audio: true }, volumes: [{ owner: "11", level: 42 }]
        }]]);
        const writes = [];
        let reads = 0;
        const f = fixture(false, db, platform, ctx => {
            ctx.IS_DISCORD_DESKTOP = desktop;
            const stream = {
                context: "stream", streamUserId: "11", connectionState: "CONNECTED", level: 70,
                getLocalVolume() { return this.level; },
                setLocalVolume(owner, level) { writes.push([owner, level]); this.level = level; }
            };
            ctx.MediaEngineStore = { getMediaEngine() {
                reads++;
                return { connections: [stream] };
            } };
        });
        await settled();
        f.flush();
        f.plugin.flux.STREAM_WATCH({ streamKey: key("11") });
        f.flush();
        const effects = {
            subscribed: !!f.ctx.PopoutWindowStore.listener,
            events: [...f.events.keys()].sort(),
            opened: [...f.windows.keys()],
            shortcut: f.press("KeyM"),
            reads: reads > 0,
            writes
        };
        f.plugin.stop();
        assert.deepEqual(effects, supported
            ? { subscribed: true, events: ["online", "pageshow"], opened: [handle("11")], shortcut: true, reads: true, writes: [["11", 42]] }
            : { subscribed: false, events: [], opened: [], shortcut: false, reads: false, writes: [] });
        assert.equal(f.events.size + f.intervals.size + f.timers.size, 0);
        assert.ok(!f.ctx.PopoutWindowStore.listener);
        assert.equal(f.press("KeyM"), false);
    });
}

test("Windows-only shortcuts and title buttons work when the platform is unavailable", async () => {
    const f = fixture(false, new Map(), "");
    f.plugin.settings.store.borderless = true;
    assert.equal(inside(f, 'keyLabel(profile.keys.manager)'), "Ctrl+Alt+M");
    assert.equal(f.press("KeyM"), true);
    f.ctx.closeModal("sw");
    assert.equal(f.press("KeyM", { ctrlKey: false }), false);
    assert.equal(f.press("KeyP"), true);
    f.flush();
    const w = f.windows.get(handle("11"));
    assert.equal(w.hooks.has("click"), true);
    assert.equal(trigger(w, "keydown", { code: "Enter", ctrlKey: true, metaKey: true }), false);
    assert.equal(trigger(w, "keydown", { code: "F11" }), true);
    await settled();
    assert.ok(w.document.fullscreenElement);
    assert.equal(trigger(w, "keydown", { key: "Escape" }), true);
    await settled();
    assert.equal(w.document.fullscreenElement, null);
    assert.equal(f.press("KeyG"), true);
    assert.deepEqual(w.xy, [-1920, 0]);
    assert.equal(f.press("KeyH"), true);
    assert.deepEqual(w.xy, [16, 16]);
    assert.equal(f.press("KeyR"), true);
    f.flush(); // Clients without flushSync close after the portal commit.
    assert.equal(f.windows.size, 0);
    f.plugin.stop();
});
test("Windows-only shortcut labels show Win without changing stored Meta bindings", async () => {
    const f = fixture();
    await settled();
    assert.equal(inside(f, 'binding("manager",{code:"KeyJ",altKey:true,metaKey:true})'), "");
    assert.equal(inside(f, 'profile.keys.manager'), "Alt+Meta+J");
    assert.equal(inside(f, 'keyLabel(profile.keys.manager)'), "Alt+Win+J");
    const g = fixture(false, f.db);
    await settled();
    assert.equal(g.press("KeyJ", { ctrlKey: false, metaKey: true }), true);
    assert.equal(g.press("KeyM"), false);
    f.plugin.stop(); g.plugin.stop();
});
test("Windows-only installation uses local data and keeps POSIX commands for compatibility builds", async () => {
    const { dataFolder, toolArgs } = await import("./installer.mjs");
    const { join } = await import("node:path");
    assert.equal(dataFolder("user"), join("user", "StreamWindows"));
    assert.equal(dataFolder("user", "local"), join("local", "StreamWindows"));
    for (const task of ["install", "build", "inject"]) {
        assert.deepEqual(toolArgs("pnpm", [task], false), ["pnpm", [task]]);
        assert.deepEqual(toolArgs("pnpm", [task], true)[1], ["/d", "/c", "pnpm", task]);
    }
    assert.deepEqual(toolArgs("npm", ["install"], true)[1], ["/d", "/c", "npm.cmd", "install"]);
    assert.deepEqual(toolArgs("npm", ["install"], false), ["npm", ["install"]]);
});

test("React migration contains no direct element edits, shadow roots or HTML injection", () => {
    const modules = readdirSync(new URL("./streamWindows/", import.meta.url), { recursive: true });
    for (const file of modules.filter(name => /\.[cm]?[jt]sx?$/.test(name))) {
        const text = read(file).replace(/\bReact\.createElement\b/g, "");
        // The manager deletes a saved layout through its model.
        const source = file === "ui.tsx" ? text.replace("m.remove(preset)", "") : text;
        const mutation = source.match(/\.\s*(?:createElement(?:NS)?|append(?:Child)?|prepend|replaceChildren|replaceWith|insertBefore|insertAdjacent(?:HTML|Text|Element)|attachShadow|remove(?:Child|Attribute)?|setAttribute|toggleAttribute|classList|innerHTML|outerHTML|innerText|textContent)\b|dangerouslySetInnerHTML|\.style\s*[.=]/);
        assert.ok(!mutation, file + " contains " + mutation?.[0]);
    }
});
test("manager is a single Discord modal and disabling releases listeners and timers", async () => {
    const f=fixture(); await settled(); f.flush();
    assert.equal(f.intervals.size,0);
    assert.equal(f.ctx.roots.size,0);
    const model=inside(f,"model");
    let updates=0;
    const unsubscribe=model.subscribe(()=>updates++);
    model.openManager();
    model.openManager();
    assert.equal(f.ctx.modal.props.model,model);
    assert.equal(f.intervals.size,1);
    model.changeSetting("button",false);
    assert.ok(updates>0);
    unsubscribe();
    const last=updates;
    f.plugin.stop();
    assert.equal(f.ctx.modal,null);
    assert.equal(f.ctx.roots.size,0);
    assert.equal(f.intervals.size,0);
    assert.equal(f.timers.size,0);
    assert.equal(updates,last);
});
test("late popout mounts are retried and idle polling ends when the target exists", async () => {
    const f=fixture(); await settled();
    const w=fakeWindow(), lookup=w.document.getElementById;
    w.document.getElementById=()=>null;
    f.windows.set(handle("11"),w);f.flush();
    assert.equal(f.intervals.size,1);
    w.document.getElementById=lookup;
    for(const tick of f.intervals.values())tick();
    assert.equal(f.intervals.size,0);
    assert.equal(inside(f,"model.overlays.length"),1);
    f.plugin.stop();
});
test("store pin state wins over a local fallback and model updates stop after disable", async () => {
    const f=fixture();await settled();f.press("KeyP");f.flush();
    const m=inside(f,"model"), t=m.watched()[0];
    f.ctx.PopoutWindowStore.getIsAlwaysOnTop=k=>k===t.key;
    assert.equal(m.isPinned(t),true);
    f.plugin.stop();
    const count=f.actions.length;
    m.act(()=>m.setPin(t,false));
    assert.equal(f.actions.length,count);
});

test("the client's pin action receives the exact popout key and the requested state", async () => {
    const f = fixture();
    await settled();
    const m = inside(f, "model"), tile = m.watched()[0];
    f.menu("11")["Pop Out This Stream"]();
    f.flush();
    const changes = [];
    f.ctx.PopoutActions = { setAlwaysOnTop: (...args) => changes.push(args) };
    m.setPin(tile, true);
    m.setPin(tile, false);
    f.flush();
    assert.deepEqual(changes, [[handle("11"), true], [handle("11"), false]]);
    assert.equal(m.isPinned(tile), false);
    f.plugin.stop();
});

// The compatibility job stages the plugin in a clean client. esbuild strips
// types, so also run that client's compiler with its own ambient declarations.
if (process.env.STREAMWINDOWS_CHECK_TYPES === "1") test("the client type-checks every staged StreamWindows module", () => {
    const root = resolve(process.env.STREAMWINDOWS_TEST_ROOT);
    const result = spawnSync(process.execPath, ["node_modules/typescript/bin/tsc", "--noEmit", "--pretty", "false", "--listFiles"], {
        cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024
    });
    if (result.error) throw result.error;
    const lines = result.stdout.split(/\r?\n/);
    assert.equal(result.status, 0, result.stderr || lines.filter(line => line.includes("error TS")).join("\n"));
    const included = new Set(lines.map(file => resolve(root, file)));
    const files = readFileSync(new URL("plugin-files.txt", import.meta.url), "utf8").trim().split(/\r?\n/);
    for (const file of files.filter(f => /\.tsx?$/.test(f))) {
        const path = resolve(root, "src/userplugins/streamWindows", file);
        assert.ok(included.has(path), "TypeScript skipped " + file);
        assert.equal(readFileSync(path, "utf8"), read(file), "Stale plugin copy of " + file);
    }
});

// Use the checkout's esbuild for component tests. A precompiled CommonJS
// module can also be supplied by a developer with a different TSX compiler.
import { createRequire } from "node:module";
import { resolve } from "node:path";
function compileViews() {
    if (process.env.STREAMWINDOWS_TEST_UI) return readFileSync(process.env.STREAMWINDOWS_TEST_UI, "utf8");
    const require = createRequire(resolve(process.env.STREAMWINDOWS_TEST_ROOT || ".", "package.json"));
    let path;
    try { path=require.resolve("esbuild"); } catch { return null; }
    return require(path).transformSync(read("ui.tsx"), {
        loader: "tsx", format: "cjs", target: "es2022", jsx: "automatic"
    }).code;
}
const views = compileViews();
const compiled = views && new vm.Script(views, { filename: "streamWindows-components.js" });
const componentTest = compiled ? test : (name, fn) => test(name, {skip:"Set STREAMWINDOWS_TEST_ROOT to the client source folder with esbuild."}, fn);

// Simulate JSX and hooks so controls exercise the controller without editing Discord.
function callView(ctx) {
    let feeds = [], observe, fullscreen;
    ctx.Element = ctx.HTMLElement;
    const doc = ctx.document = {
        documentElement: {}, getElementById: () => ctx.modal,
        querySelectorAll: selector => feeds.filter(feed => feed.matches(selector)),
        addEventListener(name, fn) { assert.equal(name, "fullscreenchange"); fullscreen = fn; },
        removeEventListener(name, fn) { assert.equal(name, "fullscreenchange"); if (fn === fullscreen) fullscreen = null; }
    };
    ctx.MutationObserver = class {
        constructor(callback) { this.callback = callback; }
        observe(root) { assert.equal(root, doc.documentElement); observe = this.callback; }
        disconnect() { observe = null; }
    };
    return {
        media(id, tagName = "VIDEO", kind = "tile", host = { isConnected: true, getAttribute: attr => attr === "data-selenium-video-tile" ? id : null }) {
            host.contains = node => node === host;
            return Object.assign(new ctx.Element(), {
                nodeType: 1, tagName, parentElement: host,
                matches: selector => selector.includes(tagName.toLowerCase()),
                closest(selector) {
                    if (kind === "tile" && selector.includes("[data-call-tile]")) return host;
                    if (kind === "focus" && /callContainer_|videoWrapper_/.test(selector)) return host;
                    return null;
                }
            });
        },
        mount(...next) {
            const old = feeds;
            feeds = next;
            observe?.([{type:"childList", addedNodes: next, removedNodes: old}]);
        },
        fullscreen(element) { doc.fullscreenElement = element; fullscreen?.(); },
        get observing() { return !!observe || !!fullscreen; }
    };
}

function selectSetting(manager, name) {
    if (!manager().some(el => el.props.role === "tablist"))
        manager().find(el => el.type === "button" && el.props["aria-label"] === "Settings").props.onClick();
    const item = manager().find(el => el.props.role === "tab" && el.props.children.includes(name));
    assert.ok(item, "Missing Settings page " + name);
    item.props.onClick();
}

function renderHarness(f) {
    const state=new Map();
    let path, idx, mounted;
    const jsx=(type,props,key)=>({type,props,key});
    const runtime={jsx,jsxs:jsx,Fragment:"fragment"};
    const hooks={
        useEffect(){}, // The two-document React test runs effects and verifies cleanup.
        useLayoutEffect(){},
        useRef(current){return {current};},
        useMemo(fn){return fn();},
        useSyncExternalStore(_subscribe,read){return read();},
        useState(initial) {
            const id=path+"/"+idx++;
            mounted.add(id);
            if(!state.has(id))state.set(id,initial);
            return [state.get(id),value=>state.set(id,value)];
        }
    };
    const shared={React:hooks,useState:hooks.useState,Modal:"modal",ReactDOM:{
        createPortal:(child,node,key)=>jsx("portal",{children:child,node},key)
    }};
    const modules={"react/jsx-runtime":runtime,"@webpack/common":shared,"@components/ErrorBoundary":"guard","./style.css":{}};
    const mod={exports:{}};
    compiled.runInNewContext({module:mod,exports:mod.exports,require:id=>{
        assert.ok(id in modules,"Unknown import "+id);return modules[id];
    }});
    Object.assign(f.ctx,mod.exports);
    const model=inside(f,"model");
    function render(root) {
        const all=[];
        function visit(el,location) {
            if(Array.isArray(el))return el.forEach((child,i)=>visit(child,location+"/"+(child?.key??i)));
            if(el==null || typeof el!=="object")return;
            const {type,props}=el;
            if(typeof type==="function") {
                path=location+":"+type.name;idx=0;
                return visit(type(props),location+"/"+type.name);
            }
            all.push(el);
            visit(props.children,location+"/"+type);
        }
        mounted=new Set();
        visit(root,"root");
        for(const id of state.keys()) if(!mounted.has(id)) state.delete(id);
        return all;
    }
    const manager=()=>render(f.ctx.modal);
    const surface=()=>render([...f.ctx.roots.values()].map(el => ({ ...el, type: mod.exports.StreamSurface })));
    let view;
    function tile(id = "11", stream = true) {
        view ??= callView(f.ctx);
        const feed = view.media(stream ? key(id) : id);
        const video = stream || f.ctx.ChannelRTCStore.getVideoParticipants?.().some(p => p.id === id);
        view.mount(...video ? [feed] : []);
        inside(f, "reconcile()"); f.flush();
        const portal = surface().find(e => e.type === "portal" && e.props.node === feed.parentElement);
        view.mount(); f.flush();
        return portal ? render(portal.props.children) : [];
    }
    const button=name=>manager().find(el=>el.type==="button"&&(el.props["aria-label"]===name || el.props.children===name ||
        (Array.isArray(el.props.children) && el.props.children.includes(name))));
    const click = name => {
        const b = button(name);
        assert.ok(b, "Missing " + name);
        b.props.onClick({ currentTarget: { closest: () => null } });
    };
    return {model,manager,surface,tile,click,button};
}
componentTest("manager navigates all nine pages, saves layouts, edits keys and returns windows",async()=>{
    const f=fixture();await settled();
    const {manager,tile,click,button}=renderHarness(f);
    f.flush();tile().find(el=>el.type==="button").props.onClick();
    click("Pop out all");f.flush();click("Pin");click("Set default");click("Layouts");
    const input=manager().find(el=>el.props["aria-label"]==="Layout name");
    input.props.onChange({currentTarget:{value:"Gaming"}});
    click("Save current");click("Apply");
    assert.equal(f.db.get("StreamWindows:manager:self").presets[0].name,"Gaming");
    click("Streams");
    for(const tab of ["General","Appearance","Windows","Automation","Audio","Advanced","Shortcuts"]){
        selectSetting(manager,tab);assert.ok(manager().some(e=>e.type==="h3"&&e.props.children===tab));
    }
    click("Ctrl+Alt+M");
    button("Press keys…").props.onKeyDown({key:"L",nativeEvent:{code:"KeyL",ctrlKey:true,shiftKey:true},preventDefault(){},stopPropagation(){}});
    assert.ok(button("Ctrl+Shift+L"));
    click("Close Settings");click("Return all");f.flush();
    assert.equal(f.windows.size,0);
    f.plugin.stop();
});
componentTest("React portals isolate each popout and preserve drag, pin and return controls",async()=>{
    const f=fixture();await settled();
    const {model,surface}=renderHarness(f);
    f.plugin.settings.store.borderless=true;
    model.changeSetting("floating",true);
    model.changeSetting("button",false);
    f.press("KeyP");f.flush();
    const nodes=surface();
    assert.equal(nodes.filter(n=>n.type==="portal").length,2);
    const first=nodes.find(n=>n.type==="portal");
    assert.equal(first.props.node,f.windows.get(handle("11")).document.getElementById("app-mount"));
    assert.equal(nodes.filter(n=>n.props.id==="vc-stream-windows-grip").length,2);
    nodes.find(n=>n.props["aria-label"]==="Pin").props.onClick();
    assert.equal(f.actions.at(-1).key,handle("11"));
    nodes.find(n=>n.props.children==="Return").props.onClick();
    f.flush();
    assert.equal(surface().filter(n=>n.type==="portal").length,1);
    assert.equal(f.windows.size,1);
    f.plugin.stop();
});

test("custom slots use a smaller free space when all four quarters intersect existing slots", async () => {
    const f = fixture();
    await settled();
    const m = inside(f, "model");
    const screen = { left: -1463, top: -100, width: 1463, height: 775 };
    const left = { ...screen, width: 700 };
    const right = { ...screen, left: -583, width: 583 };
    assert.deepEqual({ ...m.customSlot(screen, [left, right]) }, { left: -763, top: -100, width: 180, height: 100 });
    assert.equal(m.customSlot(screen, [{ ...left, width: 701 }, right]), undefined);
    f.plugin.stop();
});

test("template boundaries cover an odd-sized display above and left of the primary", async () => {
    const f=fixture(); await settled();
    const m=inside(f,"model");
    const screen={left:-1921,top:-1081,width:1921,height:1081};
    const target = { left: -2560, top: -1392, width: 2560, height: 1392 };
    const odd = { left: -2559, top: -1391, width: 2559, height: 1391 };
    for (const [name,count] of Object.entries({"Side by side":2,"Vertical stack":2,"Four-grid":4,
        "One large + two small":3,Ultrawide:3,Single:1})) {
        const rectangles=m.template(screen,name);
        assert.equal(rectangles.length,count);
        for (const dest of [target, odd])
            assert.deepEqual(rectangles.map(cell => m.scaleArea(cell, screen, dest)), m.template(dest, name));
        assert.equal(rectangles.reduce((n,a)=>n+a.width*a.height,0),1921*1081);
        rectangles.forEach((a,i)=>{
            assert.ok(a.left>=screen.left && a.top>=screen.top && a.left+a.width<=0 && a.top+a.height<=0);
            for(const b of rectangles.slice(i+1)) assert.ok(a.left+a.width<=b.left || b.left+b.width<=a.left
                || a.top+a.height<=b.top || b.top+b.height<=a.top);
        });
    }
    const [left, right] = m.template(screen, "Side by side");
    const edited = m.scaleArea({ ...right, height: 745 }, screen, target);
    assert.equal(edited.left, target.left + 1280);
    assert.equal(edited.left, target.left + m.scaleArea(left, screen, target).width);
    assert.equal(edited.height, Math.round(745 * target.height / screen.height));
    const narrow = { ...target, width: 716 };
    assert.equal(m.scaleArea(m.template(screen, "Ultrawide")[1], screen, narrow).width, 180);
    f.plugin.stop();
});

test("Tear · a single display stays together after resizing and editing one slot", async () => {
    const f = fixture();
    await settled();
    const m = inside(f, "model"), encode = inside(f, "exportLayout");
    const screen = { left: 0, top: 0, width: 2560, height: 1440 };
    const other = { ...screen, left: 2560 };
    const saved = { ...screen, width: 1463, height: 823 };
    const slots = m.template(saved, "Side by side").map((area, i) => ({
        area, screen: saved, pin: i === 1, owner: "camera:11"
    }));
    slots[0] = { ...slots[0], screen, area: { ...m.scaleArea(slots[0].area, saved, screen), width: 1260 } };
    const before = JSON.stringify(slots);
    for (const screens of [[screen], [screen, other]]) {
        const code = encode(slots, screens);
        const restored = m.importLayout(code, screens);
        assert.deepEqual(Array.from(restored, s => s.screen.left), [0, 0]);
        assert.deepEqual(Array.from(restored, s => [s.area.left, s.area.width]), [[0, 1260], [1280, 1280]]);
        assert.deepEqual(Array.from(restored, s => s.pin), [false, true]);
        assert.doesNotMatch(code, /owner|camera/);
    }
    assert.equal(JSON.stringify(slots), before);
    f.plugin.stop();
});

test("portable layouts omit identity, remap sizes, and reject invalid inputs",async()=>{
    const f=fixture(); await settled();
    const m=inside(f,"model");
    const screen={left:-1920,top:0,width:1920,height:1080};
    const text=m.exportLayout(m.template(screen,"Side by side").map(area=>({screen,area,pin:true,owner:"private-id"})));
    assert.doesNotMatch(text,/private-id|owner|-1920/);
    const target={left:0,top:50,width:1280,height:720};
    const slots=m.importLayout(text,[target]);
    assert.deepEqual({...slots[1].area},{left:640,top:50,width:640,height:720});
    assert.equal(slots[0].owner,"");assert.equal(slots[1].pin,true);
    const data=JSON.parse(text);
    for (const bad of [{display:2},{display:-1},{width:0},{x:1},{pin:1},{height:"1"},{y:-1}]) {
        const windows=[{...data.windows[0],...bad}];
        assert.throws(()=>m.importLayout(JSON.stringify({...data,windows}),[target]));
    }
    for(const bad of ["{}", "null", "x".repeat(32769),JSON.stringify({...data,windows:Array(51).fill(data.windows[0])})])
        assert.throws(()=>m.importLayout(bad,[target]));
    assert.equal(f.windows.size,0); assert.equal(m.profile.presets.length,0);
    f.plugin.stop();
});

test("moving to the remaining display preserves the original slot through reconnect and scale changes",async()=>{
    const f=fixture();await settled();f.press("KeyP");f.flush();
    const m=inside(f,"model"),w=f.windows.get(handle("11"));
    const home=f.ctx.window.screen,left=w.screen;
    const details={screens:[home,left]};
    f.ctx.window.getScreenDetails=async()=>details;
    w.moveTo(-1440,270);w.resizeTo(960,540);
    await m.detectDisplays();
    assert.equal(m.savePreset("Desk"),"");
    const before=JSON.stringify(m.profile.presets);
    const tick=()=>inside(f,"reconcile()");
    details.screens=[home];w.screen=home;w.moveTo(20,20);tick();
    assert.deepEqual(w.xy,[480,270]);
    const scaled={...left,availLeft:-1280,availWidth:1280,availHeight:720};
    details.screens=[home,scaled];w.screen=scaled;tick();
    assert.deepEqual(w.xy,[-960,180]);assert.deepEqual(w.size,[640,360]);
    details.screens=[home,left];w.screen=left;tick();
    assert.deepEqual(w.xy,[-1440,270]);assert.deepEqual(w.size,[960,540]);
    details.screens=[home];w.screen=home;tick();w.moveTo(85,125);tick();
    details.screens=[home,left];tick();
    assert.deepEqual(w.xy,[85,125]);
    assert.equal(JSON.stringify(m.profile.presets),before);
    f.plugin.stop();assert.equal(f.intervals.size,0);
});

test("layouts and streamer defaults use the resized preferred screen and skip fullscreen",async()=>{
    const f=fixture();await settled();
    const m=inside(f,"model");
    const screen={left:-1920,top:0,width:1920,height:1080};
    const slots=m.template(screen,"Side by side").map((area,i)=>({screen,area,pin:false,owner:String(11+i)}));
    f.ctx.window.getScreenDetails=async()=>({screens:[f.ctx.window.screen,
        {availLeft:-1280,availTop:0,availWidth:1280,availHeight:720}]});
    await m.detectDisplays();
    m.profile.friends.push(slots[1]);
    f.press("KeyP");f.flush();
    const w=f.windows.get(handle("12"));
    assert.deepEqual(w.xy,[-640,0]);assert.deepEqual(w.size,[640,720]);
    w.document.fullscreenElement={};w.moveTo(-500,15);
    m.applyPreset({name:"desk",slots});
    assert.deepEqual(w.xy,[-500,15]);
    assert.deepEqual(f.windows.get(handle("11")).xy,[-1280,0]);
    f.plugin.stop();
});

componentTest("editor swaps streams, saves a draft, applies it, duplicates, renames and imports without moving live windows",async()=>{
    const f=fixture();await settled();
    const {model,manager,click}=renderHarness(f);
    model.openManager();click("Layouts");click("Design layout");
    const find=label=>manager().find(e=>e.props["aria-label"]===label).props;
    const change=(label,value)=>find(label).onChange({currentTarget:{value}});
    change("Template for display 1","Side by side");
    const drag=new Map(), event={preventDefault(){},dataTransfer:{setData:(k,v)=>drag.set(k,v),getData:k=>drag.get(k)}};
    find("Slot 1 · Stream 11").onDragStart(event);
    find("Slot 2 · Stream 12").onDrop(event);
    change("Design name","Desk");click("Save layout");
    assert.equal(f.windows.size,0);
    assert.equal(model.profile.presets[0].slots[0].owner,"12");
    click("Apply");f.flush();
    assert.deepEqual(f.windows.get(handle("12")).xy,[0,0]);
    assert.deepEqual(f.windows.get(handle("11")).xy,[960,0]);
    click("Duplicate");click("Pin");click("Save layout");
    assert.equal(model.profile.presets.length,2);
    assert.equal(model.profile.presets[0].slots[0].pin,false);
    click("Edit / rename");change("Design name","Games");click("Save changes");
    assert.equal(model.profile.presets[0].name,"Games");
    click("Export");const code=find("Layout JSON").value;click("Back");
    click("Import");change("Layout JSON",code);click("Preview import");
    change("Design name","Shared");click("Save layout");
    assert.equal(model.profile.presets[2].slots[0].owner,"");
    f.plugin.stop();
});

function audioFixture(f, initial=[70,125]) {
    const writes=[];
    const connect=(owner,level,context="stream")=>({
        streamUserId:owner,context,level,connectionState:"CONNECTED",
        getLocalVolume(id){assert.equal(id,this.streamUserId);return this.level;},
        setLocalVolume(id,n){assert.equal(id,this.streamUserId);writes.push([id,n]);this.level=n;}
    });
    const streams=initial.map((level,i)=>connect(String(i+11),level));
    const voice=connect("11",85,"default");
    const counts={reads:0};
    const engine={eachConnection(fn,scope){
        assert.equal(scope,"stream");counts.reads++;
        [voice,...streams].forEach(fn);
    }};
    f.ctx.MediaEngineStore={getMediaEngine:()=>engine};
    const m=inside(f,"model");
    m.changeSetting("audio",true);
    return {writes,streams,voice,counts,m,connect,engine};
}

test("solo, switch, mute all and restore keep independent levels and leave voice alone",async()=>{
    const f=fixture();await settled();
    const {streams,m,voice}=audioFixture(f);
    const [a,b]=m.watched();
    const check=(x,y)=>assert.deepEqual([streams[0].level,streams[1].level,voice.level],[x,y,85]);
    m.mixMode(a);check(70,0);
    m.mixMode(b);check(0,125);
    m.mixMode(b);check(70,125);
    m.mixMode();check(0,0);
    m.restoreMix();check(70,125);
    m.mixMode(a);m.changeLevel(b,36);check(70,36);
    m.mute(b);check(70,0);m.mute(b);check(70,36);
    m.mixMode(b);m.changeSetting("audio",false);check(70,36);
    m.changeSetting("audio",true);m.mixMode(a);f.plugin.stop();check(70,36);
    assert.equal(f.intervals.size,0);assert.equal(f.events.size,0);
});

test("mix restoration respects external changes, replacement connections and a departing soloist",async()=>{
    const f=fixture();await settled();
    const {streams,m,connect}=audioFixture(f);
    const a=m.watched()[0];
    m.mixMode(a);streams[1].level=22;m.restoreMix();
    assert.equal(streams[1].level,22);
    m.mixMode(a);streams[1]=connect("12",0);m.restoreMix();
    assert.equal(streams[1].level,0);
    streams[1].level=88;m.mixMode(a);f.states.delete("11");f.flush();
    assert.equal(streams[1].level,88);assert.equal(m.mixing,false);
    f.plugin.stop();
});

test("mixer rejects ambiguous, closed and reconnecting connections and rolls back partial mute",async()=>{
    const f=fixture();await settled();
    const {streams,m,connect,writes}=audioFixture(f);
    const [a,b]=m.watched();
    streams.push(connect("11",31));m.changeLevel(a,3);streams.pop();
    streams[0].destroyed=true;m.changeLevel(a,10);streams[0].destroyed=false;
    f.states.set("11","RECONNECTING");m.changeLevel(a,10);f.states.set("11","ACTIVE");
    streams[0].getLocalVolume=()=>NaN;m.changeLevel(a,1);
    assert.deepEqual(writes,[]);
    streams[0]=connect("11",44);
    streams[1].setLocalVolume=()=>{throw Error("closed");};
    m.mixMode();assert.equal(m.mixing,false);
    assert.deepEqual(writes,[["11",0],["11",44]]);
    streams[1]=connect("12",99);m.changeLevel(b,-12);assert.equal(streams[1].level,0);
    f.plugin.stop();
});

// Drive the shared poll and the plugin's clock together.
function audioClock(f) {
    inside(f, "globalThis.testNow = Date.now(); Date.now = () => testNow");
    return ms => {
        for (let n = 0; n < ms; n += 750) {
            inside(f, "testNow += 750");
            for (const tick of f.intervals.values()) tick();
        }
    };
}
for (const mode of ["solo", "mute all"]) test("a muted share keeps its level through a long reconnect · " + mode, async () => {
    const f = fixture(); await settled(); f.flush();
    const { streams, m, voice } = audioFixture(f), advance = audioClock(f);
    m.mixMode(mode === "solo" ? m.watched()[0] : undefined);
    f.states.set("12", "RECONNECTING"); streams[1].connectionState = "DISCONNECTED"; f.flush();
    advance(30000);
    assert.equal(streams[1].level, 0, "Wait for the connection before restoring");
    f.states.set("12", "ACTIVE"); streams[1].connectionState = "CONNECTED";
    advance(1500);
    assert.deepEqual(streams.map(s => s.level), [70, 125]);
    assert.equal(voice.level, 85);
    assert.ok(!f.messages.some(text => /silent/.test(text)));
    assert.equal(f.intervals.size, 0);
    f.plugin.stop();
});
test("waiting for a muted share ends when its connection never returns, closes or leaves the engine", async () => {
    for (const end of ["never", "destroyed", "missing", "duplicate"]) {
        const f = fixture(); await settled(); f.flush();
        const { streams, m, connect, writes } = audioFixture(f), advance = audioClock(f);
        m.mixMode(m.watched()[0]);
        const peer = streams[1];
        f.states.set("12", "RECONNECTING"); peer.connectionState = "DISCONNECTED"; f.flush();
        advance(20000);
        assert.equal(f.intervals.size, 1, end);
        const before = writes.length;
        if (end === "destroyed") peer.destroyed = true;
        if (end === "missing") streams.pop();
        if (end === "duplicate") streams.push(connect("12", 90));
        advance(end === "never" ? 120000 : 1500);
        assert.equal(inside(f, "deferredLevels.size"), 0, end);
        assert.equal(f.intervals.size, 0, end);
        assert.deepEqual(writes.slice(before), end === "never" ? [["12", 125]] : [], end);
        const notice = f.messages.filter(text => /silent/.test(text));
        assert.equal(notice.length, ["missing", "duplicate"].includes(end) ? 1 : 0, end);
        f.plugin.stop();
    }
});
for (const action of ["stop", "audio off"]) test("a disconnected share gets its level back immediately on " + action, async () => {
    for (const change of ["none", "after refresh", "destroyed", "replaced", "manual", "unreadable"]) {
        const f = fixture(); await settled(); f.flush();
        const { streams, m, connect, voice } = audioFixture(f);
        m.mixMode(m.watched()[0]);
        const peer = streams[1];
        f.states.set("12", "RECONNECTING"); peer.connectionState = "DISCONNECTED";
        if (change === "after refresh") inside(f, "reconcile()");
        if (change === "destroyed") peer.destroyed = true;
        if (change === "replaced") streams[1] = connect("12", 0);
        if (change === "manual") peer.level = 33;
        if (change === "unreadable") peer.getLocalVolume = () => NaN;
        if (action === "stop") f.plugin.stop(); else m.changeSetting("audio", false);
        const restored = change === "none" || change === "after refresh";
        assert.equal(peer.level, restored ? 125 : change === "manual" ? 33 : 0, change);
        if (change === "replaced") assert.equal(streams[1].level, 0);
        assert.equal(streams[0].level, 70);
        assert.equal(voice.level, 85);
        const notice = f.messages.filter(text => /silent/.test(text));
        assert.equal(notice.length, ["replaced", "unreadable"].includes(change) ? 1 : 0, change);
        assert.ok(notice.every(text => /watch it again/.test(text)));
        if (action !== "stop") f.plugin.stop();
    }
});
test("ending a temporary mix explains a changed share but stays quiet for the user's own changes", async () => {
    const quiet = {
        restore: ({ m }) => m.restoreMix(), toggle: ({ m }) => m.mixMode(m.watched()[0]),
        slider: ({ m }) => m.changeLevel(m.watched()[1], 40), discord: ({ streams }) => { streams[1].level = 40; },
        stop: ({ f }) => f.plugin.stop(), off: ({ m }) => m.changeSetting("audio", false),
        leave: ({ f }) => { f.ctx.SelectedChannelStore.getVoiceChannelId = () => undefined; }
    };
    const changed = {
        added: ({ f, streams, connect }) => { f.states.set("13", "ACTIVE"); streams.push(connect("13", 90)); },
        left: ({ f, streams }) => { f.states.delete("12"); streams.pop().destroyed = true; },
        soloist: ({ f, streams }) => { f.states.delete("11"); streams.shift().destroyed = true; },
        replaced: ({ streams, connect }) => { streams[1].destroyed = true; streams[1] = connect("12", 90); }
    };
    for (const solo of [true, false]) for (const [name, act] of Object.entries({ ...quiet, ...changed })) {
        if (!solo && name === "toggle") continue;
        const f = fixture(); await settled(); f.flush();
        const a = audioFixture(f);
        a.m.mixMode(solo ? a.m.watched()[0] : undefined);
        f.messages.length = 0;
        act({ f, ...a });
        for (let i = 0; i < 3; i++) { if (inside(f, "enabled")) inside(f, "reconcile()"); f.flush(); }
        assert.equal(a.m.mixing, false, name);
        const expected = name in changed ? [(solo ? "Solo" : "Mute all") + " ended because a share was added, left or reconnected."] : [];
        assert.deepEqual(f.messages, expected, name);
        f.plugin.stop();
    }
});

test("saved levels follow a streamer once on reconnect, never override a mute and can be forgotten",async()=>{
    const f=fixture();await settled();
    const {streams,m,connect}=audioFixture(f);
    const a=m.watched()[0];
    m.saveLevel(a);
    assert.equal(f.db.get("StreamWindows:manager:self").volumes[0].level,70);
    streams[0].level=99;m.refreshAudio();assert.equal(streams[0].level,99);
    streams[0]=connect("11",111);m.refreshAudio();assert.equal(streams[0].level,70);
    streams[0]=connect("11",0);m.refreshAudio();assert.equal(streams[0].level,0);
    m.forgetLevel("11");streams[0]=connect("11",42);m.refreshAudio();assert.equal(streams[0].level,42);
    f.plugin.stop();
});

test("one shared history timer, one audio enumeration per refresh, no rerender on unchanged state",async()=>{
    const f=fixture();await settled();
    f.plugin.settings.store.remember=true;
    f.press("KeyP");f.flush();await settled();
    assert.equal(f.intervals.size,1);
    const {m,counts,streams}=audioFixture(f);
    m.openManager();f.flush();
    const revision=m.revision(),before=counts.reads;
    for(const tick of f.intervals.values())tick();
    assert.equal(counts.reads,before+1);assert.equal(m.revision(),revision);
    streams[1].level=47;
    for(const tick of f.intervals.values())tick();
    assert.equal(m.level(m.watched()[1]),47);assert.ok(m.revision()>revision);
    f.plugin.stop();assert.equal(f.intervals.size,0);assert.equal(f.timers.size,0);
});

test("focus respects monitor boundaries, switches targets and restores positions and pins", async()=>{
    const f=fixture();await settled();
    f.states.set("15","ACTIVE");f.press("KeyP");f.flush();
    const m=inside(f,"model"),[a,b]=m.watched();
    const first=m.getWindow(a),second=m.getWindow(b);
    const other=fakeWindow(0);f.windows.set(handle("15"),other);
    first.resizeTo(854,480);first.moveTo(-1600,34);second.moveTo(-904,400);
    m.setPin(b,true);m.focusMode(a);
    assert.equal(first.outerWidth,1382);assert.equal(second.outerWidth,538);
    assert.deepEqual(first.xy,[-1920,0]);assert.equal(other.xy,undefined);
    m.focusMode(b);assert.equal(second.outerWidth,1382);
    m.endFocus();
    assert.deepEqual(first.xy,[-1600,34]);assert.deepEqual(second.xy,[-904,400]);
    assert.equal(m.isPinned(b),true);assert.equal(first.outerWidth,854);
    m.focusMode(a);f.windows.delete(b.key);inside(f,"reconcile()");
    assert.equal(m.focused,undefined);assert.deepEqual(first.xy,[-1600,34]);
    f.plugin.stop();
});

test("portrait focus does not overwrite remembered window positions",async()=>{
    const f=fixture();await settled();
    f.plugin.settings.store.remember=true;
    f.press("KeyP");f.flush();await settled();
    const m=inside(f,"model"),[a,b]=m.watched();
    for (const w of f.windows.values()) {
        w.screen={availTop:-1920,availLeft:0,availWidth:1080,availHeight:1920};
        w.moveTo(80,-1600);
    }
    m.focusMode(a);
    assert.equal(m.getWindow(a).outerHeight,1382);assert.equal(m.getWindow(b).outerHeight,538);
    for(const tick of f.intervals.values())tick();
    assert.equal(f.db.has("StreamWindows:v1:self"),false);
    f.plugin.stop();assert.deepEqual(f.windows.get(a.key).xy,[80,-1600]);
    assert.equal(f.intervals.size,0);
});

test("wake and network events coalesce, then recover previously live shares in this call",async()=>{
    const f=fixture();await settled();
    f.menu("11")["Pop Out This Stream"]();f.flush();
    inside(f,"profile.options.restore=true;reconcile();lastPulse-=600000;recovery.get('11').last-=600000");
    f.windows.delete(handle("11"));f.popped.clear();f.states.set("11","RECONNECTING");
    f.events.get("pageshow")();f.events.get("online")();assert.equal(f.timers.size,1);f.flush();
    assert.equal(f.windows.size,0);
    f.states.set("11","ACTIVE");f.events.get("online")();f.flush();
    assert.ok(f.windows.get(handle("11")));
    f.plugin.stop();assert.equal(f.events.size,0);
});

componentTest("audio page and stream cards control the same mixer and focus session",async()=>{
    const f=fixture();await settled();
    const {model,manager,click}=renderHarness(f);
    const {streams}=audioFixture(f);
    model.openManager();click("Pop out all");f.flush();
    click("Focus mode");assert.ok(model.focused);click("Restore windows");assert.equal(model.focused,undefined);
    click("Save level");assert.equal(model.profile.volumes.length,1);
    click("Solo");assert.equal(streams[1].level,0);click("Restore mix");assert.equal(streams[1].level,125);
    click("Mute all streams");assert.equal(streams[0].level,0);click("Restore mix");
    manager().find(e=>e.props["aria-label"]==="Volume for Stream 11").props.onChange({currentTarget:{valueAsNumber:58}});
    assert.equal(streams[0].level,58);click("58% · Reset volume to 100%");assert.equal(streams[0].level,100);
    assert.equal(streams[1].level,125);
    selectSetting(manager,"Audio");click("Forget level");assert.equal(model.profile.volumes.length,1);
    click("Remove level");assert.equal(model.profile.volumes.length,0);
    f.plugin.stop();
});

test("saved level waits for a late connection without leaving an idle timer",async()=>{
    const f=fixture();await settled();
    const {streams,m,connect}=audioFixture(f);
    m.saveLevel(m.watched()[0]);streams.shift();f.flush();
    assert.equal(f.intervals.size,1);
    streams.unshift(connect("11",112));
    for (const tick of f.intervals.values()) tick();
    assert.equal(streams[0].level,70);assert.equal(f.intervals.size,0);
    f.plugin.stop();
});

test("a short reconnect restores only the same temporarily muted connection",async()=>{
    for(const replace of [true,false]) {
        const f=fixture();await settled();
        const {streams,m,connect}=audioFixture(f);
        m.mixMode(m.watched()[0]);
        f.states.set("12","RECONNECTING");f.flush();
        assert.equal(streams[1].level,0);
        if (replace) streams[1]=connect("12",0);
        f.states.set("12","ACTIVE");
        for (const tick of f.intervals.values()) tick();
        assert.equal(streams[1].level,replace?0:125);
        assert.equal(f.intervals.size,0);
        f.plugin.stop();
    }
});

test("leaving focus waits for a fullscreen window before restoring its bounds",async()=>{
    const f=fixture();await settled();f.press("KeyP");f.flush();
    const m=inside(f,"model");
    const [a,b]=m.watched(),w=m.getWindow(b);
    w.resizeTo(854,480);w.moveTo(-1530,160);
    m.focusMode(a);w.document.fullscreenElement={};m.endFocus();
    inside(f,"reconcile()");assert.equal(w.outerWidth,538);
    w.document.fullscreenElement=null;
    for(const tick of f.intervals.values())tick();
    assert.equal(w.outerWidth,854);assert.deepEqual(w.xy,[-1530,160]);
    assert.equal(f.intervals.size,0);f.plugin.stop();
});

test("update checks are opt-in, use numeric versions and safely handle offline GitHub",async()=>{
    const f=fixture();await settled();const m=inside(f,"model");
    const [major, minor, patch] = "1.3.3".split(".").map(Number);
    const future = "v" + major + "." + (minor + 10) + ".0";
    let calls=0;
    f.ctx.fetch=async(url,options)=>{
        calls++;
        assert.equal(url,"https://api.github.com/repos/FrostByte404/StreamWindows/releases/latest");
        assert.equal(options.credentials,"omit");
        return {ok:true,json:async()=>({tag_name:future})};
    };
    f.flush();m.openManager();assert.equal(calls,0);
    await Promise.all([m.checkUpdates(),m.checkUpdates()]);
    assert.equal(calls,1);assert.match(m.updateStatus,/Update available/);
    assert.ok(m.updateStatus.includes(future.slice(1)));
    assert.match(inside(f,'releaseStatus("v1.3.3")'),/latest stable/);
    assert.match(inside(f,'releaseStatus("v1.2.7")'),/Latest stable release/);
    assert.match(inside(f,`releaseStatus("v${major}.${minor}.${patch + 1}")`),/Update available/);
    assert.match(inside(f,'releaseStatus("v0.99.0")'),/Latest stable release/);
    assert.throws(()=>inside(f,'releaseStatus("v1.0.1-alpha")'));
    f.ctx.fetch=async()=>{throw Error("offline");};
    await m.checkUpdates();assert.match(m.updateStatus,/manually/);
    assert.equal(m.checking,false);assert.equal(f.timers.size,0);f.plugin.stop();
});

test("a timed-out update check allows a retry and ignores a late response", async () => {
    const f = fixture();
    await settled();
    f.flush();
    const m = inside(f, "model");
    let finish, signal;
    f.ctx.fetch = (_, options) => new Promise(resolve => { finish = resolve; signal = options.signal; });
    const pending = m.checkUpdates();
    f.flush();
    assert.ok(signal.aborted);
    assert.equal(m.checking, false);
    assert.match(m.updateStatus, /manually/);
    const release = tag_name => ({ ok: true, json: async () => ({ tag_name }) });
    f.ctx.fetch = async () => release("v99.0.0");
    await m.checkUpdates();
    finish(release("v0.1.0"));
    await pending;
    assert.match(m.updateStatus, /Update available · v99\.0\.0/);
    f.plugin.stop();
    assert.equal(f.timers.size, 0);
});

test("stopping a plugin during an update check aborts the request",async()=>{
    const f=fixture();await settled();const m=inside(f,"model");
    f.ctx.fetch=(_url,{signal})=>new Promise((_,reject)=>signal.addEventListener("abort",()=>reject(Error("cancelled"))));
    const pending=m.checkUpdates();assert.equal(m.checking,true);
    f.plugin.stop();await pending;assert.equal(m.updateStatus,"");assert.equal(f.timers.size,0);
});

componentTest("diagnostic export contains counts without user IDs, names or layout coordinates",async()=>{
    const f=fixture();await settled();const {model,click,manager}=renderHarness(f);
    model.openManager();f.press("KeyP");click("Pop out all");f.flush();
    model.savePreset("Private test name");model.profile.volumes.push({owner:"123456789012345678",level:144});
    selectSetting(manager,"Advanced");click("Preview report");
    const json=manager().find(e=>e.props.download==="StreamWindows-diagnostics.json").props.href;
    const body=decodeURIComponent(json.split(",")[1]);
    const report=JSON.parse(body);
    assert.equal(report.windows,2);assert.equal(report.layouts,1);assert.equal(report.savedLevels,1);
    assert.doesNotMatch(body,/Private test name|123456789012345678|guild:|screenX|1920|ownerId|self/);
    f.plugin.stop();
});

test("rapid window events coalesce and shutdown clears listeners and timers across 25 sessions",async()=>{
    for(let i=0;i<25;i++){
        const f=fixture();await settled();f.flush();
        const m=inside(f,"model");m.openManager();
        f.plugin.settings.store.remember=true;
        m.run("open");f.flush();await settled();
        for(let j=0;j<200;j++)f.ctx.PopoutWindowStore.listener();
        assert.equal(f.timers.size,1);f.flush();
        assert.equal(f.intervals.size,1);
        f.plugin.stop();assert.equal(f.timers.size,0);assert.equal(f.intervals.size,0);
        assert.equal(f.events.size,0);assert.equal(f.ctx.PopoutWindowStore.listener,null);
    }
});

test("missing Discord functions pause stream actions and recover on a local recheck",async()=>{
    let original;
    const f=fixture(false,new Map(),"Win32",ctx=>{
        original=ctx.ChannelRTCStore.getStreamParticipants;
        delete ctx.ChannelRTCStore.getStreamParticipants;
    });
    await settled();
    const m=inside(f,"model");
    assert.ok(m.health.includes("getStreamParticipants"));
    assert.equal(m.watched().length,0);
    f.flush();
    assert.equal(f.actions.length,0);
    m.openManager();
    assert.ok(f.ctx.modal);
    assert.equal(JSON.parse(m.diagnosticReport()).compatibility.unavailable[0],"getStreamParticipants");
    f.ctx.ChannelRTCStore.getStreamParticipants=original;
    m.recheck();f.flush();
    assert.equal(m.health.length,0);
    assert.ok(m.watched().length);
    f.plugin.stop();
});

test("changed stream formats and throwing Discord functions fail closed without leaking errors",async()=>{
    const f=fixture();await settled();
    const m=inside(f,"model");
    for(const read of [()=>[{} ,{stream:{}}],()=>{throw Error("private account information");}]){
        f.ctx.ChannelRTCStore.getStreamParticipants=read;
        m.recheck();f.flush();
        assert.equal(m.watched().length,0);
        assert.ok(m.health.includes("stream data"));
        assert.doesNotMatch(m.diagnosticReport(),/private account information/);
    }
    f.plugin.stop();
});

test("a runtime store error announces the pause once per episode and leaves retrying to the user", async () => {
    const pause = /Stream controls are paused.*Check again/;
    for (const [store, method] of [["ApplicationStreamingStore", "getActiveStreamForStreamKey"], ["UserStore", "getCurrentUser"],
        ["SelectedChannelStore", "getVoiceChannelId"], ["PopoutWindowStore", "getWindow"], ["ChannelRTCStore", "isParticipantPoppedOut"],
        ["FluxDispatcher", "dispatch"]]) {
        const f = fixture(); await settled(); f.flush();
        const m = inside(f, "model"), original = f.ctx[store][method];
        const fail = () => {
            f.ctx[store][method] = () => { throw Error("private account information"); };
            if (method === "dispatch") m.run("open");
            for (let i = 0; i < 3; i++) { inside(f, "reconcile()"); f.flush(); }
            f.ctx[store][method] = original;
            for (let i = 0; i < 3; i++) { inside(f, "reconcile()"); f.flush(); }
        };
        fail();
        assert.equal(f.messages.length, 1, method + " " + f.messages);
        assert.match(f.messages[0], pause);
        assert.ok(m.health.length, "No automatic retry");
        m.recheck(); f.flush(); await settled(); f.flush();
        assert.equal(m.health.length, 0);
        assert.equal(f.messages.length, 1);
        fail();
        assert.equal(f.messages.length, 2, method);
        f.plugin.stop();
    }
});

test("missing popout store or account store does not crash startup or shutdown",async()=>{
    for(const store of ["PopoutWindowStore","UserStore","SelectedChannelStore","FluxDispatcher"]){
        const f=fixture(false,new Map(),"Win32",ctx=>{ctx[store]=undefined;});
        await settled();f.flush();
        const m=inside(f,"model");
        assert.ok(m.health.length);
        assert.equal(m.watched().length,0);
        assert.equal(f.actions.length,0);
        f.plugin.stop();
    }
});

test("tiles cover odd, scaled work areas exactly with no gaps or overlap",()=>{
    const f=fixture();
    for (const [width,height] of [[1537,823],[1919,1031],[1177,1767]]) {
        for (let count=2;count<=8;count++) {
            const cells=inside(f,"grid({left:-"+width+",top:-81,width:"+width+",height:"+height+"},"+count+")");
            assert.equal(cells.length,count);
            assert.equal(cells.reduce((n,c)=>n+c.width*c.height,0),width*height);
            for (const [i,c] of cells.entries()) {
                assert.ok(c.left>=-width && c.top>=-81 && c.left+c.width<=0 && c.top+c.height<=height-81);
                for(const d of cells.slice(0,i)) assert.ok(c.left+c.width<=d.left || d.left+d.width<=c.left ||
                    c.top+c.height<=d.top || d.top+d.height<=c.top);
            }
        }
    }
    f.plugin.stop();
});

test("Windows tile sizing compensates once for frame offsets and stays put with aspect on",async()=>{
    const f=fixture();await settled();
    const m=inside(f,"model");
    m.changeSetting("aspect",true);
    f.press("KeyP");f.flush();
    for(const w of f.windows.values()) {
        w.screen.availWidth=1537;w.screen.availHeight=823;
        w.document.querySelector=()=>null;
        w.resizes=0;
        w.resizeTo=function(width,height){
            this.resizes++; this.innerWidth=width;this.innerHeight=height;
            this.outerWidth=width+8;this.outerHeight=height+16;
        };
    }
    f.press("KeyG");f.flush();
    for(let i=0;i<20;i++)inside(f,"reconcile()");
    const [a,b]=[...f.windows.values()];
    assert.equal(a.screenX+a.outerWidth,b.screenX);
    assert.equal(b.screenX+b.outerWidth,-1920+1537);
    assert.equal(a.outerHeight,823);
    for(const w of [a,b])assert.equal(w.resizes,2);
    f.plugin.stop();
});

test("Apply corrects a saved slot on a negative-origin display and reports excessive frame offsets", async () => {
    const f = fixture();
    await settled();
    const m = inside(f, "model"), tile = m.watched()[0];
    m.run("open", tile);
    f.flush();
    const w = m.getWindow(tile);
    const screen = { left: -1920, top: 0, width: 1920, height: 1080 };
    const area = { ...screen, width: 960 };
    const preset = { name: "Left", slots: [{ owner: "11", screen, area, pin: false }] };
    const requests = [];
    let frame = 32;
    w.resizeTo = (width, height) => {
        requests.push([width, height]);
        w.outerWidth = width + frame;
        w.outerHeight = height + 8;
    };
    m.applyPreset(preset);
    f.flush();
    assert.deepEqual([w.screenX, w.outerWidth, w.outerHeight], [-1920, 960, 1080]);
    assert.match(f.messages.at(-1), /Applied Left/);
    frame = 80;
    w.outerWidth = 850;
    m.applyPreset(preset);
    f.flush();
    assert.match(f.messages.at(-1), /Could not place/);
    assert.deepEqual(requests, [[960, 1080], [928, 1072], [960, 1080]]);
    f.plugin.stop();
});

test("Match video shape ignores launch changes and asynchronous resize feedback",async()=>{
    const f=fixture();await settled();
    const m=inside(f,"model");
    m.changeSetting("aspect",true);f.press("KeyP");f.flush();
    const w=f.windows.get(handle("11"));
    let requested;
    w.document.querySelector=k=>k==="video"?{videoWidth:1920,videoHeight:1080}:{offsetHeight:28};
    w.resizeTo=(width,height)=>{assert.equal(requested,undefined,"resize feedback loop");requested=[width,height];};
    inside(f,"globalThis.clock=Date.now(); Date.now=()=>clock");
    const tick=(ms=260)=>inside(f,"clock+="+ms+";reconcile()");
    w.outerWidth=900;w.innerWidth=884;w.outerHeight=550;w.innerHeight=518;
    tick();tick();tick();
    assert.equal(requested,undefined);
    w.outerWidth=976;w.innerWidth=960;
    tick();tick();tick();
    assert.deepEqual(requested,[976,600]);
    w.outerWidth=992;w.innerWidth=976;w.outerHeight=632;w.innerHeight=600;
    for(let i=0;i<40;i++) tick();
    assert.equal(w.outerWidth,992);
    requested=undefined;w.outerHeight=510;w.innerHeight=478;
    tick();tick();
    assert.deepEqual(requested,[816,510]);
    f.plugin.stop();
});

componentTest("Return all detaches the overlays before Discord destroys either document and the manager reopens",async()=>{
    const f=fixture();await settled();
    const {model,click,surface,tile}=renderHarness(f);
    model.changeSetting("floating",true);
    model.openManager();click("Pop out all");f.flush();click("Tile windows");
    assert.equal(surface().filter(e=>e.type==="portal").length,2);
    const dispatch=f.ctx.FluxDispatcher.dispatch;
    let closed=0;
    f.ctx.FluxDispatcher.dispatch=a=>{
        if(a.type==="POPOUT_WINDOW_CLOSE"){
            assert.equal(model.overlays.length,0);
            const w=f.windows.get(a.key);
            Object.defineProperty(w,"document",{get(){throw Error("detached");}});
            closed++;
        }
        dispatch(a);
    };
    click("Return all"); f.flush();
    assert.equal(closed,2);
    assert.ok(tile().some(e=>e.props["aria-label"]==="Stream Manager"));
    assert.ok(!surface().some(e=>e.props["aria-label"]==="Stream Manager"));
    f.ctx.modal=null; // Discord remounted without invoking onCloseCallback
    f.ctx.document.getElementById=()=>null;
    inside(f,"managerOpened=0");
    assert.equal(f.press("KeyM"),true);
    assert.ok(f.ctx.modal);
    f.ctx.closeModal("sw");
    assert.ok(f.press("KeyM"));assert.ok(f.ctx.modal);
    f.plugin.stop();
});

componentTest("stale Equicord popout document cannot take down the other stream button",async()=>{
    const f=fixture();await settled();
    const {model,surface}=renderHarness(f);
    model.changeSetting("floating",true);
    f.press("KeyP");f.flush();
    const w=f.windows.get(handle("11"));
    Object.defineProperty(w,"document",{get(){throw Error("detached");}});
    assert.equal(surface().filter(e=>e.type==="portal").length,1);
    f.ctx.PopoutWindowStore.listener();f.flush();
    assert.equal(model.health.length,0);
    assert.ok(surface().some(e=>e.props["aria-label"]==="Stream Manager"));
    f.plugin.stop();
});

componentTest("gain-based stream sliders use 0–2 and immediately mirror each other through refresh and mute",async()=>{
    const f=fixture();await settled();
    const {model,manager,surface,click}=renderHarness(f);
    const {streams,voice}=audioFixture(f,[1,0.75]);
    for(const c of streams)c.setLocalVolume=function(id,n){this.level=Math.min(2,n);};
    model.changeSetting("floating",true);
    model.openManager();click("Pop out all");f.flush();
    const card=()=>manager().find(e=>e.props["aria-label"]==="Volume for Stream 11").props;
    const overlay=()=>surface().find(e=>e.props["aria-label"]==="Stream volume").props;
    assert.equal(card().value,100);
    for(const n of [145,2,84,200,44]){
        card().onChange({currentTarget:{valueAsNumber:n}});
        assert.equal(overlay().value,n);
        assert.equal(streams[0].level,n/100);
        model.refreshAudio();assert.equal(card().value,n);
    }
    overlay().onChange({currentTarget:{valueAsNumber:137}});
    assert.equal(card().value,137);
    const tile=model.watched()[0];
    model.saveLevel(tile);assert.equal(model.profile.volumes[0].level,137);
    model.mute(tile);model.mute(tile);assert.equal(streams[0].level,1.37);
    assert.equal(voice.level,85);
    f.plugin.stop();
});

test("a percent-based stream stays percent-based at 2 and 1 and reconnects with its own units",async()=>{
    const f=fixture();await settled();
    const {m,streams,connect}=audioFixture(f,[92,70]);
    const t=m.watched()[0];
    for(const v of [2,1,0,93]){
        m.changeLevel(t,v);m.refreshAudio();
        assert.equal(m.level(t),v);assert.equal(streams[0].level,v);
    }
    streams[0]=connect("11",1.25);
    m.refreshAudio();assert.equal(m.level(t),125);
    f.plugin.stop();
});

test("Pop out all tiles a fresh batch once without enabling persistent auto-tile",async()=>{
    const f=fixture();await settled();
    f.states.set("13","ACTIVE");
    f.press("KeyP");f.flush();
    const [a,b,c]=[...f.windows.values()];
    assert.equal(a.screenX+a.outerWidth,b.screenX);
    assert.equal(b.screenX+b.outerWidth,0);
    assert.equal(c.screenY,a.screenY+a.outerHeight);
    assert.equal(c.outerWidth,1920);
    assert.equal(f.plugin.settings.store.autoTile,false);
    a.moveTo(-1500,100);f.ctx.PopoutWindowStore.listener();f.flush();
    assert.deepEqual(a.xy,[-1500,100]);
    f.plugin.stop();
});

test("tiling waits for slow frame measurements, corrects once and leaves a dragged neighbor alone",async()=>{
    const f=fixture();await settled();
    const a=fakeWindow(),b=fakeWindow();
    f.windows.set(handle("11"),a);f.windows.set(handle("12"),b);f.flush();
    let requests=0;
    a.resizeTo=(width,height)=>{
        requests++;
        const commit=()=>{a.outerWidth=width+8;a.outerHeight=height+16;};
        if(requests===1) f.ctx.window.setTimeout(()=>f.ctx.window.setTimeout(commit,150),150);
        else commit();
    };
    f.press("KeyG");b.moveTo(-945,8);f.flush();
    assert.equal(requests,2);
    assert.equal(a.outerWidth,960);assert.equal(a.outerHeight,1080);
    assert.deepEqual(b.xy,[-945,8]);
    f.plugin.stop();
});

test("late resize acknowledgments never trigger another aspect correction",async()=>{
    const f=fixture();await settled();
    const m=inside(f,"model");
    m.changeSetting("aspect",true);
    f.menu("11")["Pop Out This Stream"]();f.flush();
    const w=f.windows.get(handle("11"));
    w.document.querySelector=()=>null;
    let requests=[];
    w.resizeTo=(width,height)=>requests.push([width,height]);
    inside(f,"globalThis.clock=Date.now(); Date.now=()=>clock");
    const ticks=n=>{for(let i=0;i<n;i++)inside(f,"clock+=260;reconcile()");};
    w.innerWidth=838;w.innerHeight=448;ticks(6);
    w.outerWidth=976;w.innerWidth=960;ticks(9);
    assert.deepEqual(requests,[[976,572]]);
    w.outerWidth=992;w.innerWidth=976;w.outerHeight=604;w.innerHeight=572;ticks(60);
    assert.equal(requests.length,1);
    w.outerHeight=510;w.innerHeight=478;ticks(3);
    assert.deepEqual(requests[1],[866,510]);
    f.plugin.stop();
});

test("a delayed second frame adjustment after synchronous resize cannot grow the popout",async()=>{
    const f=fixture();await settled();
    const m=inside(f,"model");
    m.changeSetting("aspect",true);
    f.menu("11")["Pop Out This Stream"]();f.flush();
    const w=f.windows.get(handle("11"));
    w.document.querySelector=()=>null;
    let requests=0;
    w.resizeTo=(width,height)=>{
        requests++;
        w.outerWidth=width;w.outerHeight=height;w.innerWidth=width-16;w.innerHeight=height-32;
    };
    inside(f,"globalThis.clock=Date.now(); Date.now=()=>clock");
    const ticks=n=>{for(let i=0;i<n;i++)inside(f,"clock+=260;reconcile()");};
    w.innerWidth=838;w.innerHeight=448;ticks(5);
    w.outerWidth=976;w.innerWidth=960;ticks(9);
    assert.equal(requests,1);
    w.innerWidth=w.outerWidth;w.innerHeight=w.outerHeight;
    w.outerWidth+=16;w.outerHeight+=32;ticks(60);
    assert.equal(requests,1);
    f.plugin.stop();
});

test("a cancelled opening batch cannot tile replacement windows for the same streams",async()=>{
    const f=fixture();await settled();
    f.press("KeyP");f.press("KeyR");
    const a=fakeWindow(),b=fakeWindow();
    f.windows.set(handle("11"),a);f.windows.set(handle("12"),b);
    f.flush();
    assert.equal(a.size,undefined);assert.equal(b.size,undefined);
    f.plugin.stop();
});

componentTest("Return all tolerates delayed store removal, an unavailable flushSync and a fast modal remount",async()=>{
    const f=fixture();await settled();
    const {model,click,surface}=renderHarness(f);
    model.changeSetting("floating",true);
    model.openManager();click("Pop out all");f.flush();click("Tile windows");
    const closes=[];
    f.ctx.FluxDispatcher.dispatch=a=>{
        if(a.type==="POPOUT_WINDOW_CLOSE") {
            closes.push(a.key);
            f.ctx.window.setTimeout(() => f.windows.delete(a.key), 400);
        }
    };
    click("Return all");
    assert.equal(closes.length,0,"allow React to commit before closing");
    f.flush();inside(f,"reconcile()");
    assert.equal(closes.length,2);
    assert.equal(surface().filter(e=>e.type==="portal").length,0);
    assert.equal(model.overlays.length,0);
    f.ctx.modal=null;
    f.ctx.document={getElementById:()=>null};
    assert.ok(f.press("KeyM"));f.flush();assert.ok(f.ctx.modal);
    const replacement=fakeWindow();
    f.windows.set(handle("11"),replacement);f.ctx.PopoutWindowStore.listener();f.flush();
    assert.equal(model.overlays.length,1);assert.equal(model.overlays[0].w,replacement);
    f.plugin.stop();
});

test("a low initial stream percentage is confirmed by the stream store without touching voice",async()=>{
    const f=fixture();await settled();
    const {m,streams,voice}=audioFixture(f,[2,1]);
    const [a,b]=m.watched();
    f.ctx.MediaEngineStore.getLocalVolume=(id,context)=>{
        assert.equal(context,"stream");
        return id==="11"?2:100;
    };
    m.refreshAudio();
    assert.equal(m.level(a),2);assert.equal(m.level(b),100);
    m.changeLevel(a,137);m.changeLevel(b,44);m.refreshAudio();
    assert.equal(streams[0].level,137);assert.equal(streams[1].level,.44);
    assert.equal(voice.level,85);
    f.plugin.stop();
});

test("a stale slider read expires and never masks a new connection or a different manual level",async()=>{
    const f=fixture();await settled();
    const {m,streams,connect}=audioFixture(f);
    const t=m.watched()[0];
    inside(f,"globalThis.clock=Date.now(); Date.now=()=>clock");
    streams[0].setLocalVolume=()=>{};
    m.changeLevel(t,137);m.refreshAudio();assert.equal(m.level(t),137);
    inside(f,"clock+=1500");m.refreshAudio();assert.equal(m.level(t),70);
    m.changeLevel(t,44);streams[0].level=88;m.refreshAudio();assert.equal(m.level(t),88);
    m.changeLevel(t,137);streams[0]=connect("11",88);m.refreshAudio();assert.equal(m.level(t),88);
    f.plugin.stop();
});

componentTest("ambiguous volume units can be corrected for just that connection without a test write",async()=>{
    const f=fixture();await settled();
    const {model,manager,click}=renderHarness(f);
    const {streams,writes,voice,connect}=audioFixture(f,[2,1]);
    model.openManager();selectSetting(manager,"Audio");
    const [a,b]=model.watched();
    const select=()=>manager().find(e=>e.props["aria-label"]==="Volume units for Stream 11").props;
    select().onChange({currentTarget:{value:"percent"}});
    assert.equal(writes.length,0);
    assert.equal(model.level(a),2);assert.equal(model.level(b),100);
    model.changeLevel(a,44);assert.equal(streams[0].level,44);
    streams[0]=connect("11",1.37);model.refreshAudio();
    assert.equal(select().value,"auto");assert.equal(model.level(a),137);
    assert.equal(voice.level,85);
    f.plugin.stop();
});

componentTest("a stale 2 percent read during a drag cannot rewind either slider or hide a subsequent Discord edit",async()=>{
    const f=fixture();await settled();
    const {model,manager,surface,click}=renderHarness(f);
    const {streams,voice}=audioFixture(f);
    model.changeSetting("floating",true);model.openManager();click("Pop out all");f.flush();
    const card=()=>manager().find(e=>e.props["aria-label"]==="Volume for Stream 11").props;
    const overlay=()=>surface().find(e=>e.props["aria-label"]==="Stream volume").props;
    streams[0].level=2;model.refreshAudio();
    const writes=[];
    streams[0].setLocalVolume=(_,v)=>writes.push(v);
    for(const n of [44,100,137]){
        card().onChange({currentTarget:{valueAsNumber:n}});f.flush();
        assert.equal(card().value,n);assert.equal(overlay().value,n);
    }
    assert.deepEqual(writes,[44,100,137]);
    streams[0].level=137;model.refreshAudio();
    streams[0].level=2;model.refreshAudio();
    assert.equal(card().value,2);assert.equal(voice.level,85);
    f.plugin.stop();
});

componentTest("Discord stream action and store keep both sliders accurate even when the connection always reports 2",async()=>{
    const f=fixture();await settled();
    const {model,manager,surface,click}=renderHarness(f);
    const {streams,voice,writes}=audioFixture(f,[2,75]);
    const store=new Map([["11",100],["12",75]]);
    const calls=[];
    f.ctx.MediaEngineStore.getLocalVolume=(id,context)=>{
        assert.equal(context,"stream");return store.get(id);
    };
    f.ctx.findByProps=(...names)=>names.includes("toggleLocalMute")?{
        setLocalVolume(id,amp,context){calls.push([id,amp,context]);store.set(id,amp);}
    }:undefined;
    model.changeSetting("floating",true);model.openManager();click("Pop out all");f.flush();
    const card=()=>manager().find(e=>e.props["aria-label"]==="Volume for Stream 11").props;
    const overlay=()=>surface().find(e=>e.props["aria-label"]==="Stream volume").props;
    inside(f,"globalThis.clock=Date.now(); Date.now=()=>clock");
    for(const n of [44,1,2,100,137,200]){
        (n===137?overlay():card()).onChange({currentTarget:{valueAsNumber:n}});
        inside(f,"clock+=5000");model.refreshAudio();f.flush();
        assert.equal(card().value,n);assert.equal(overlay().value,n);
        assert.equal(calls.at(-1)?.[2],"stream");assert.equal(calls.at(-1)[0],"11");
    }
    assert.equal(calls.length,6);
    assert.equal(JSON.parse(model.diagnosticReport()).discordVolumeStreams,2);
    assert.ok(Math.abs(calls[0][1]-100*.44**2.8)<.001);
    assert.ok(Math.abs(calls.at(-1)[1]-199.526)<.01);
    assert.equal(writes.length,0);
    store.set("11",100);model.refreshAudio();assert.equal(card().value,100);
    const [a,b]=model.watched();
    model.mixMode(a);model.refreshAudio();assert.equal(model.level(b),0);
    assert.equal(store.get("12"),75);assert.equal(streams[1].level,0);
    model.restoreMix();assert.equal(streams[1].level,75);assert.equal(calls.length,6);
    model.mute(a);assert.equal(store.get("11"),0);model.mute(a);assert.equal(store.get("11"),100);
    assert.equal(voice.level,85);
    f.plugin.stop();
});

test("boosted Discord levels remain available without optional settings and never widen a replacement connection", async t => {
    const f = fixture(); await settled();
    t.after(() => f.plugin.stop());
    const { m, streams, connect, voice, writes } = audioFixture(f, [2, 2]);
    const [a, b] = m.watched();
    const volumes = { "11": 794.3282347242815, "12": 100 };
    const actions = [];
    f.ctx.MediaEngineStore.getLocalVolume = (id, scope) => scope === "stream" ? volumes[id] : NaN;
    f.ctx.findByProps = (...names) => names.includes("toggleLocalMute") ? {
        setLocalVolume(id, value, scope) { actions.push([id, scope]); volumes[id] = value; }
    } : undefined;
    m.refreshAudio();
    assert.equal(m.level(a), 400);
    assert.equal(m.volumeMax(a), 400);
    assert.equal(m.volumeMax(b), 200);
    assert.deepEqual(actions, []);
    m.mute(a); m.refreshAudio();
    assert.equal(volumes["11"], 0);
    m.mute(a); m.refreshAudio();
    assert.ok(Math.abs(volumes["11"] - 794.3282347242815) < 1e-8);
    assert.deepEqual(actions, [["11", "stream"], ["11", "stream"]]);
    streams[0] = connect("11", 1);
    volumes["11"] = 100;
    m.refreshAudio();
    assert.equal(m.volumeMax(a), 200);
    assert.equal(m.level(a), 100);
    assert.equal(voice.level, 85);
    assert.deepEqual(writes, []);
    volumes["11"] = 794;
    m.refreshAudio();
    assert.equal(m.volumeMax(a), 400, "whole-step slider can reach the displayed 400%");
    for (const invalid of [-1, NaN, Infinity, 50120]) {
        volumes["11"] = invalid;
        m.refreshAudio();
        assert.equal(m.level(a), undefined);
        assert.equal(m.level(b), 100);
    }
});

test("boosted saved levels survive reload but require a capable Discord stream", async t => {
    const db = new Map([["StreamWindows:manager:self", {
        volumes: [{ owner: "11", level: 400 }, { owner: "12", level: 1001 }]
    }]]);
    const f = fixture(false, db); await settled();
    t.after(() => f.plugin.stop());
    const { m, streams, connect, writes, voice } = audioFixture(f, [2, 1]);
    const [a] = m.watched();
    assert.deepEqual(Array.from(m.profile.volumes, v => v.level), [400]);
    const booster = { enabled: true, multiplier: 2 };
    f.ctx.Settings = { plugins: { VolumeBooster: booster } };
    m.refreshAudio();
    assert.equal(m.volumeMax(a), 200);
    assert.deepEqual(writes, [], "a saved boost must never be sent to a raw connection");
    const levels = { "11": 100, "12": 100 };
    const actions = [];
    f.ctx.MediaEngineStore.getLocalVolume = (id, scope) => scope === "stream" ? levels[id] : NaN;
    f.ctx.findByProps = () => ({
        setLocalVolume(id, value, scope) { actions.push([id, scope]); levels[id] = value; }
    });
    const reconnect = value => {
        levels["11"] = value;
        streams[0] = connect("11", 2);
        m.refreshAudio();
    };
    booster.enabled = false;
    reconnect(100);
    assert.equal(m.volumeMax(a), 200);
    assert.equal(levels["11"], 100);
    booster.enabled = true;
    for (const invalid of [0, 1.25, 6, "2", NaN, Infinity]) {
        booster.multiplier = invalid;
        reconnect(100);
        assert.equal(m.volumeMax(a), 200);
        assert.equal(levels["11"], 100);
    }
    booster.multiplier = 1.5;
    reconnect(100);
    assert.equal(m.volumeMax(a), 300);
    assert.equal(levels["11"], 100, "skip unsupported preferences instead of turning up the share");
    booster.multiplier = 2;
    reconnect(0);
    assert.equal(levels["11"], 0);
    reconnect(100);
    assert.ok(Math.abs(levels["11"] - 794.3282347242815) < 1e-8);
    levels["11"] = 100;
    m.refreshAudio();
    assert.equal(m.level(a), 100, "a later manual edit takes precedence");
    assert.deepEqual(actions, [["11", "stream"]]);
    assert.deepEqual(writes, []);
    assert.equal(voice.level, 85);
    f.ctx.UserStore.getCurrentUser = () => ({ id: "new" });
    streams[0] = connect("11", 2);
    m.openManager();
    assert.equal(levels["11"], 100, "opening before reconciliation must not apply another account’s saved boost");
});

test("stream settings support the scoped volume action when the action module is unavailable",async()=>{
    const f=fixture();await settled();
    const {m,voice,writes}=audioFixture(f,[2,2]);
    const [a]=m.watched(),localVolumes={"11":100,"12":100};
    f.ctx.MediaEngineStore.getSettings=context=>context==="stream"?{localVolumes}:undefined;
    f.ctx.MediaEngineStore.getLocalVolume=(id,context)=>context==="stream"?localVolumes[id]:NaN;
    const actions=[];
    f.ctx.FluxDispatcher.dispatch=action=>{
        actions.push(action);
        localVolumes[action.userId]=action.volume;
    };
    m.refreshAudio();m.changeLevel(a,137);m.refreshAudio();
    assert.equal(actions.length,1);
    assert.equal(actions[0].type,"AUDIO_SET_LOCAL_VOLUME");assert.equal(actions[0].context,"stream");
    assert.equal(actions[0].userId,"11");assert.equal(m.level(a),137);
    assert.equal(writes.length,0);assert.equal(voice.level,85);
    f.plugin.stop();
});

componentTest("blocked manager fullscreen expands only that popout and offers a real in-window fullscreen click",async()=>{
    const f=fixture();await settled();
    const {model,surface,click}=renderHarness(f);
    f.menu("11")["Pop Out This Stream"]();f.flush();model.openManager();
    const w=f.windows.get(handle("11")),mount=w.document.getElementById("app-mount");
    const request=mount.requestFullscreen;
    const element=w.document.getElementById;
    w.document.getElementById=id=>id==="vc-sw-enter-fullscreen" && surface().some(e=>e.props.id===id)
        ? {getClientRects:()=>[{}]} : element(id);
    w.focus=()=>{};
    mount.requestFullscreen=async()=>{throw Error("activation required");};
    click("Fullscreen");await settled();f.flush();
    assert.deepEqual(w.size,[1920,1080]);assert.equal(model.movable(w),false);
    assert.match(model.status,/popout/i);
    click("Restore window");assert.deepEqual(w.size,[854,480]);
    mount.requestFullscreen=async()=>{}; // ignored by the client
    click("Fullscreen");await settled();f.flush();
    mount.requestFullscreen=request;
    surface().find(e=>e.props.children==="Enter fullscreen").props.onClick({stopPropagation(){}});
    await settled();f.flush();assert.equal(w.document.fullscreenElement,mount);
    click("Exit fullscreen");await settled();f.flush();
    assert.equal(w.document.fullscreenElement,null);assert.deepEqual(w.size,[854,480]);
    mount.requestFullscreen=async()=>{};
    click("Fullscreen");await settled();f.flush();
    w.hooks.get("keydown")({key:"Escape"});assert.deepEqual(w.size,[854,480]);
    assert.equal(w.hooks.has("keydown"),false);
    click("Fullscreen");await settled();f.flush();
    click("Return all");f.flush();assert.equal(f.windows.size,0);
    assert.equal(w.hooks.size,0);
    f.plugin.stop();
});

componentTest("Move to retries an ignored absolute move once, confirms the destination and reports a blocked move",async()=>{
    const f=fixture();await settled();
    const {model,manager}=renderHarness(f);
    f.menu("11")["Pop Out This Stream"]();f.flush();model.openManager();
    const w=f.windows.get(handle("11"));
    const move=()=>manager().find(e=>e.props["aria-label"]==="Move Stream 11 to display").props;
    w.moveTo=()=>{};
    let relative=0;
    w.moveBy=(dx,dy)=>{relative++;w.screenX+=dx;w.screenY+=dy;};
    move().onChange({currentTarget:{value:"0"}});f.flush();
    assert.equal(relative,1);assert.equal(w.screenX,533);assert.equal(w.screenY,300);
    assert.match(model.status,/moved/i);
    w.moveBy=()=>{relative++;};
    move().onChange({currentTarget:{value:"1"}});f.flush();
    assert.equal(relative,2);assert.match(model.status,/drag/i);
    f.plugin.stop();
});

componentTest("a single-display Move to menu can discover a new display and use it from the stream card",async()=>{
    const f=fixture();await settled();
    const {model,manager}=renderHarness(f);
    const w=fakeWindow(0);f.windows.set(handle("11"),w);f.flush();model.openManager();
    f.ctx.window.getScreenDetails=async()=>({screens:[w.screen,fakeWindow(-1920).screen]});
    const choose=value=>manager().find(e=>e.props["aria-label"]==="Move Stream 11 to display").props.onChange({currentTarget:{value}});
    choose("detect");await settled();assert.equal(model.monitors().length,2);
    choose("1");f.flush();assert.deepEqual(w.xy,[-1387,300]);
    f.plugin.stop();
});

test("deferred solo recovery runs before stop or disabling audio", async () => {
    for (const stop of [true, false]) {
        const f = fixture(); await settled();
        const { streams, voice, m } = audioFixture(f);
        m.mixMode(m.watched()[0]);
        f.states.set("12", "RECONNECTING"); inside(f, "reconcile()");
        f.states.set("12", "ACTIVE");
        if (stop) f.plugin.stop(); else m.changeSetting("audio", false);
        assert.equal(streams[1].level, 125);
        assert.equal(voice.level, 85);
    }
});

test("ignored Return reattaches the same window and suppresses queued auto-open", async () => {
    const f = fixture(); await settled();
    const m = inside(f,"model"), [a] = m.watched();
    m.changeSetting("autoOpen", true);
    f.plugin.flux.STREAM_WATCH({ streamKey: key("11") });
    m.run("open", a); m.run("return", a); f.flush();
    assert.equal(f.windows.size, 0);
    m.run("open", a); f.flush();
    const w = m.getWindow(a), original = f.ctx.FluxDispatcher.dispatch;
    f.ctx.FluxDispatcher.dispatch = action => { if (action.type !== "POPOUT_WINDOW_CLOSE") original(action); };
    m.run("return", a); f.flush();
    assert.equal(m.getWindow(a), w);
    assert.equal(m.overlays.length, 1);
    f.plugin.stop();
});

test("account changes cancel auto-open and keep separate options, coalescing opacity writes", async () => {
    const f = fixture(); await settled();
    const m = inside(f,"model");
    m.changeSetting("autoOpen", true);
    const save = f.ctx.DataStore.update; let writes = 0;
    f.ctx.DataStore.update = (...args) => { writes++; return save(...args); };
    for (let n = 50; n <= 90; n++) m.opacity(n);
    f.flush(); assert.equal(writes, 1);
    f.plugin.flux.STREAM_WATCH({ streamKey: key("11") });
    f.ctx.UserStore.getCurrentUser = () => ({ id: "new" });
    inside(f, "reconcile()"); await settled(); f.flush();
    assert.equal(f.windows.size, 0); assert.equal(m.config.autoOpen, false);
    f.ctx.UserStore.getCurrentUser = () => ({ id: "self" });
    inside(f, "reconcile()"); await settled();
    assert.equal(m.config.autoOpen, true); assert.equal(m.profile.opacity, 90);
    f.plugin.stop();
});

test("a preset's unpinned slot wins over pin-new even after mount", async () => {
    const f = fixture(); await settled();
    const m = inside(f,"model");
    m.changeSetting("pinNew", true);
    const screen = m.monitors()[0];
    m.applyPreset({ name: "Free", slots: [{ owner: "11", screen, area: screen, pin: false }] });
    f.flush();
    assert.equal(m.isPinned(m.watched()[0]), false);
    f.plugin.stop();
});

componentTest("Streams shares one snapshot and auto-tile skips manual peer geometry", async () => {
    const f = fixture(); await settled();
    const { model, manager } = renderHarness(f);
    f.press("KeyP"); f.flush(); model.openManager();
    const st = f.ctx.ChannelRTCStore, list = st.getStreamParticipants();
    let scans = 0;
    st.getStreamParticipants = () => { scans++; return list; };
    manager(); assert.equal(scans, 0, "the open manager already has this snapshot");
    model.changeSetting("aspect", true); model.changeSetting("autoTile", true); f.flush();
    inside(f, "globalThis.reads=0; globalThis.oldBounds=bounds; bounds=w=>{reads++;return oldBounds(w)}; reconcile()");
    assert.equal(f.ctx.reads, 0); assert.notEqual(inside(f, "period"), 260);
    f.plugin.stop();
});

test("manager fullscreen is undone on stop, external fullscreen is preserved", async () => {
    const f = fixture(); await settled();
    f.press("KeyP"); f.flush();
    const [w, other] = f.windows.values(), external = other.document.fullscreenElement = {};
    await inside(f,"model").fullscreen(w);
    assert.ok(w.document.fullscreenElement);
    f.plugin.stop();
    assert.equal(w.document.fullscreenElement, null);
    assert.equal(other.document.fullscreenElement, external);
});

componentTest("desktop helper discovers empty displays, moves by ID and re-enters fullscreen", async () => {
    const calls = [];
    let active = false;
    const bridge = {
        snapshot: async keys => ({
            displays: [-1920, 0, 1920].map((left, id) => ({ id, left, top: 0, width: 1920, height: 1080 })),
            windows: keys.map(key => Object.freeze({ key, id: 5, full: active }))
        }),
        move: async (key, id, display) => { calls.push([key, id, display]); return true; },
        fullscreen: async (key, id, full) => { active = full; return active; }
    };
    const f = fixture(false, new Map(), "Win32", ctx => { ctx.VencordNative = { pluginHelpers: { StreamWindows: bridge } }; });
    await settled();
    const { model, surface, manager, click } = renderHarness(f);
    model.changeSetting("floating", true);
    f.menu("11")["Pop Out This Stream"](); f.flush(); model.openManager(); await model.detectDisplays();
    assert.equal(model.monitors().length, 3);
    const w = f.windows.get(handle("11"));
    w.document.getElementById("app-mount").requestFullscreen = async () => { throw Error("blocked"); };
    manager().find(e => e.props["aria-label"] === "Move Stream 11 to display").props.onChange({ currentTarget: { value: "2" } });
    await settled(); assert.deepEqual(calls, [[handle("11"), 5, 2]]);
    for (const label of ["Fullscreen", "Exit fullscreen", "Fullscreen"]) {
        click(label); await settled();
        assert.equal(active, label === "Fullscreen");
        assert.equal(model.movable(w), !active);
    }
    // Discord's own fullscreen can also appear as native fullscreen.
    w.document.fullscreenElement = w.document.getElementById("app-mount");
    active = false;
    click("Exit fullscreen"); await settled();
    assert.ok(manager().some(e => e.props["aria-label"] === "Fullscreen"));
    click("Fullscreen"); await settled();
    assert.equal(active, true);
    const controls = surface().find(e => e.props.className === "vc-sw-controls");
    assert.equal(controls.props["data-visible"], false);
    // Proximity, pass-through and capture run against the real portal in call.test.mjs.
    assert.equal(controls.props.onPointerEnter, undefined);
    assert.equal(model.expanded(w), false);
    f.plugin.stop(); await settled(); assert.equal(active, false);
});

test("native helper authenticates the opener, rejects ambiguous or replaced children and uses the third display", async () => {
    const session = {}, mainFrame = { origin: "https://discord.com" };
    const sender = Object.assign(new EventEmitter(), { session, mainFrame, isDestroyed: () => false });
    const event = { sender, senderFrame: mainFrame };
    const listeners = new Map();
    let rect = { x: 0, y: 0, width: 800, height: 450 }, active = false, pinned = false;
    const child = {
        webContents: { session, opener: mainFrame, mainFrame: { ...mainFrame, name: handle("11") }, isDestroyed: () => false },
        id: 34, isDestroyed: () => false, isMaximized: () => false, isMinimized: () => false,
        setBounds(a) { rect = a; }, getBounds: () => rect,
        isAlwaysOnTop: () => pinned, setAlwaysOnTop(value) { pinned = value; },
        isVisible: () => true, moveTop() {},
        once(name, fn) { listeners.set(name, fn); },
        removeListener(name, fn) { assert.equal(listeners.get(name), fn); listeners.delete(name); },
        focus() {}, isFullScreen: () => active,
        setFullScreen(full) { active = full; listeners.get(full ? "enter-full-screen" : "leave-full-screen")(); }
    };
    const windows = [child, { ...child, id: 35, webContents: { ...child.webContents, opener: {} } }];
    const displays = [0,1920,-1920].map((x,id) => ({ id, workArea: { x, y: 0, width: 1920, height: 1080 } }));
    const ctx = { BrowserWindow: { getAllWindows: () => windows }, setTimeout, clearTimeout,
        screen: { getAllDisplays: () => displays, getDisplayMatching: () => displays[2], getDisplayNearestPoint: () => displays[2] } };
    for (const file of ["layout.ts", "native.ts"])
        vm.runInNewContext(stripTypeScriptTypes(read(file)).replace(/^import .*;$/gm, "").replace(/^export /gm, ""), ctx);
    assert.deepEqual(structuredClone(ctx.snapshot(event, [handle("11")]).windows[0]), {
        key: handle("11"), id: 34, full: false, pinned: false, minimized: false, display: 2,
        area: { left: 0, top: 0, width: 800, height: 450 }
    });
    assert.throws(() => ctx.pin({ ...event, senderFrame: {} }, handle("11"), 34, true));
    assert.throws(() => ctx.pin(event, handle("11"), 35, true));
    assert.throws(() => ctx.pin(event, handle("11"), 34, "true"));
    assert.equal(pinned, false);
    assert.equal(ctx.pin(event, handle("11"), 34, true), true);
    assert.equal(ctx.snapshot(event, [handle("11")]).windows[0].pinned, true);
    assert.equal(ctx.pin(event, handle("11"), 34, false), false);
    assert.throws(() => ctx.snapshot({ ...event, senderFrame: {} }, []));
    assert.equal(await ctx.move(event, handle("11"), 34, 2), true);
    assert.equal(rect.x, -1360);
    assert.throws(() => ctx.split({ ...event, senderFrame: {} }, handle("11"), 34, 2, "left"));
    assert.throws(() => ctx.split(event, handle("11"), 35, 2, "right"));
    assert.equal(ctx.split(event, handle("11"), 34, 2, { x: 100 }), false);
    assert.equal(ctx.split(event, handle("11"), 34, 88, "left"), false);
    assert.equal(rect.x, -1360);
    child.getContentBounds = child.getBounds;
    assert.throws(() => ctx.rememberBounds({ ...event, senderFrame: {} }, handle("11"), 34));
    const stale = ctx.rememberBounds(event, handle("11"), 34);
    const saved = ctx.rememberBounds(event, handle("11"), 34);
    const original = { ...rect };
    assert.equal(ctx.split(event, handle("11"), 34, 2, "left"), true);
    const split = { ...rect };
    const restore = (token, display = 2) => ctx.restoreBounds(event, handle("11"), 34, display, token);
    await assert.rejects(ctx.restoreBounds(event, handle("11"), 35, 2, saved.token));
    assert.equal(await restore(stale.token), false);
    assert.equal(await restore(saved.token, 0), false);
    assert.equal(await restore({ ...original, x: 100 }), false);
    displays[2].scaleFactor = 2;
    assert.equal(await restore(saved.token), false);
    delete displays[2].scaleFactor;
    assert.deepEqual({ ...rect }, split);
    assert.equal(await restore(saved.token), true);
    assert.deepEqual({ ...rect }, original);
    assert.equal(await restore(saved.token), false, "Undo is single-use");
    displays[2].workArea = { x: -1463, y: -13, width: 1463, height: 775 };
    for (const [side, left, width] of [["left", -1463, 732], ["right", -731, 731]]) {
        assert.equal(ctx.split(event, handle("11"), 34, 2, side), true);
        assert.deepEqual({ ...rect }, { x: left + 1, y: -13, width: width - 2, height: 774 });
        assert.deepEqual({ ...ctx.snapshot(event, [handle("11")]).windows[0].area }, { left, top: -13, width, height: 775 });
    }
    const unchanged = rect;
    for (const cell of [
        null, { count: 1, index: 0 }, { count: 51, index: 0 }, { count: 3.5, index: 0 },
        { count: 3, index: 3 }, { count: 3, index: -1 }, { count: 3, index: 0.5 },
        { template: "__proto__", index: 0 }, { template: ["Four-grid"], index: 0 },
        { template: "Four-grid", index: 4 }, { template: "Ultrawide", index: "1" },
        { focus: 1, index: 0 }, { focus: 51, index: 0 }, { focus: 2.5, index: 0 }, { focus: "3", index: 0 },
        { focus: 3, index: 3 }, { focus: 3, index: -1 }, { focus: 3, index: 0.5 }, { focus: 50, index: 0 }
    ]) assert.equal(ctx.split(event, handle("11"), 34, 2, cell), false);
    assert.equal(rect, unchanged);
    // Adjacent cells share the rounded boundary even at negative origins.
    for (const [cell, left, top, width, height] of [
        [{ count: 3, index: 0 }, -1463, -13, 732, 388],
        [{ count: 3, index: 1 }, -731, -13, 731, 388],
        [{ count: 3, index: 2 }, -1463, 375, 1463, 387],
        [{ template: "One large + two small", index: 2 }, -488, 375, 488, 387]
    ]) {
        assert.equal(ctx.split(event, handle("11"), 34, 2, cell), true);
        assert.deepEqual({ ...rect }, { x: left + 1, y: top, width: width - 2, height: height - 1 });
        assert.deepEqual({ ...ctx.snapshot(event, [handle("11")]).windows[0].area }, { left, top, width, height });
    }
    // The size limit applies to the painted cell, including the outside border.
    const originalWorkArea = displays[2].workArea;
    displays[2].workArea = { x: -720, y: -13, width: 720, height: 400 };
    const corner = { count: 16, index: 15 };
    assert.equal(ctx.split(event, handle("11"), 34, 2, corner), true);
    assert.deepEqual({ ...rect }, { x: -179, y: 287, width: 178, height: 99 });
    assert.deepEqual({ ...ctx.snapshot(event, [handle("11")]).windows[0].area }, { left: -180, top: 287, width: 180, height: 100 });
    const minimum = { ...rect };
    for (const [width, height] of [[719, 400], [720, 399]]) {
        displays[2].workArea = { x: -720, y: -13, width, height };
        const cell = ctx.grid({ left: -720, top: -13, width, height }, 16)[10];
        assert.ok(cell.width < 180 || cell.height < 100);
        assert.equal(ctx.split(event, handle("11"), 34, 2, { count: 16, index: 10 }), false);
        assert.deepEqual({ ...rect }, minimum);
    }
    displays[2].workArea = { x: -720, y: -13, width: 720, height: 400 };
    child.getMinimumSize = () => [180, 100];
    assert.equal(ctx.split(event, handle("11"), 34, 2, corner), false, "Respect a larger host minimum");
    assert.deepEqual({ ...rect }, minimum);
    child.getMinimumSize = () => [0, 0];
    displays[2].workArea = originalWorkArea;
    rect.x += 40;
    assert.equal(ctx.snapshot(event, [handle("11")]).windows[0].area.left, rect.x, "Manual moves release the split origin");
    child.isMinimized = () => true;
    assert.equal(ctx.split(event, handle("11"), 34, 2, "left"), false);
    child.isMinimized = () => false;
    // Windows can rescale the first setBounds synchronously on arrival.
    // At 175% the content and frameless DIP widths differed by two.
    displays[2].scaleFactor = 1.75;
    displays[0].scaleFactor = 1;
    ctx.screen.getDisplayMatching = r => displays[r.x < 0 ? 2 : 0];
    child.getContentBounds = () => ({ ...rect, width: rect.width - 2, height: rect.height - 2 });
    let calls = 0;
    child.setBounds = area => { rect = ++calls === 1 ? { x: 963, y: 0, width: 538, height: 613 } : area; };
    assert.equal(ctx.split(event, handle("11"), 34, 0, "right"), true);
    assert.equal(calls, 2);
    assert.deepEqual({ ...rect }, { x: 961, y: 0, width: 958, height: 1079 });
    await assert.rejects(ctx.fullscreen(event, handle("11"), 35, true));
    assert.deepEqual({...await ctx.fullscreen(event, handle("11"), 34, true)}, {full:true,changed:true});
    assert.equal(ctx.split(event, handle("11"), 34, 2, "right"), false);
    assert.equal(listeners.size,0);
    assert.deepEqual({...await ctx.fullscreen(event, handle("11"), 34, true)}, {full:true,changed:false});
    assert.equal(sender.listenerCount("did-create-window"), 1);
    ctx.detach({ ...event, senderFrame: {} });
    assert.equal(sender.listenerCount("did-create-window"), 1);
    ctx.detach(event);
    assert.equal(sender.listenerCount("did-create-window"), 0);
    assert.deepEqual({...await ctx.fullscreen(event, handle("11"), 34, false)}, {full:false,changed:true});
    assert.equal(listeners.size,0);
    assert.equal(sender.listenerCount("did-create-window"), 0, "A shutdown command must not start observing again");
    ctx.snapshot(event, []);
    ctx.snapshot(event, []);
    assert.equal(sender.listenerCount("did-create-window"), 1, "Re-enabling should attach exactly once");
    child.setFullScreen = () => listeners.get("closed")();
    assert.deepEqual({...await ctx.fullscreen(event, handle("11"), 34, true)}, {full:false,changed:false});
    assert.equal(listeners.size,0);
    child.setFullScreen = () => { throw Error("refused transition"); };
    await assert.rejects(ctx.fullscreen(event, handle("11"), 34, true), /refused transition/);
    assert.equal(listeners.size,0);
    windows.push({ ...child, id: 36 });
    assert.throws(() => ctx.pin(event, handle("11"), 34, true));
    assert.equal(pinned, false);
    await assert.rejects(ctx.move(event, handle("11"), 34, 0));
    assert.equal(ctx.snapshot(event, [handle("11")]).windows.length, 0);
    ctx.detach(event);
    assert.equal(sender.listenerCount("did-create-window"), 0);
});

test("a mixed-DPI split corrects an inflated frame and keeps its accent until a real resize", () => {
    const session = {}, mainFrame = { origin: "https://discord.com" }, key = handle("11");
    const sender = Object.assign(new EventEmitter(), { session, mainFrame, isDestroyed: () => false });
    const event = { sender, senderFrame: mainFrame };
    // With a forced device scale, Electron reports the same scale on both
    // displays and matches the right cell to the neighbor even after settling.
    const home = { id: 1, scaleFactor: 1.5, workArea: { x: 0, y: 0, width: 1707, height: 928 } };
    const right = { id: 2, scaleFactor: 1.5, workArea: { x: 1706, y: 0, width: 1708, height: 912 } };
    let rect, side, accent;
    const child = {
        webContents: { session, opener: mainFrame, mainFrame: { ...mainFrame, name: key }, isDestroyed: () => false },
        id: 34, isDestroyed: () => false, isMaximized: () => false, isMinimized: () => false,
        isFullScreen: () => false, isAlwaysOnTop: () => false,
        getBounds: () => rect,
        getContentBounds: () => ({
            x: rect.x + side, y: rect.y + 4 * side + 1, width: rect.width - 2 * side, height: rect.height - 5 * side - 1
        }),
        getAccentColor: () => accent, setAccentColor(value) { accent = value; }
    };
    const ctx = {
        BrowserWindow: { getAllWindows: () => [child] },
        systemPreferences: { getAccentColor: () => "0078d4ff" },
        screen: {
            getAllDisplays: () => [home, right],
            getDisplayMatching: area => area.x + area.width / 2 < 1138 ? home : right
        }
    };
    for (const file of ["layout.ts", "native.ts"])
        vm.runInNewContext(stripTypeScriptTypes(read(file)).replace(/^import .*;$/gm, "").replace(/^export /gm, ""), ctx);
    const poll = () => ctx.snapshot(event, [key]).windows[0];
    for (const [scale, color, restored] of [[1.5, "#0078D4", null], [2, "#1c80ab", "#1c80ab"]]) {
        rect = { x: 80, y: 80, width: 682, height: 400 };
        side = 5;
        accent = color;
        child.setBounds = bounds => {
            // Windows scales the first size at the requested origin. Subsequent
            // writes use the new DPI, with an odd width rounded up by one DIP.
            const factor = side === 5 ? scale : 1;
            side = scale === 2 ? 9 : 7;
            rect = { ...bounds, width: (bounds.width + bounds.width % 2) * factor, height: bounds.height * factor };
        };
        assert.equal(ctx.split(event, key, child.id, home.id, "right"), true);
        for (let i = 0; i < 2; i++) {
            const { area } = poll();
            assert.equal(accent, "#000000", "Polling must keep the tiled accent at " + scale);
            assert.ok(Math.abs(area.left - 854) <= 1 && Math.abs(area.left + area.width - 1707) <= 2);
            assert.equal(area.top, 0);
            assert.ok(Math.abs(area.height - 928) <= 2);
        }
        rect = { ...rect, width: rect.width - 120 };
        poll();
        assert.equal(accent, restored);
    }
    // A frameless first write at 200% includes scaled resize margins.
    // The transient content width can be three DIP smaller than the frame.
    rect = { x: 80, y: 80, width: 682, height: 400 };
    let writes = 0;
    child.getContentBounds = () => ({ ...rect, width: rect.width - (writes === 1 ? 3 : 0) });
    child.setBounds = bounds => {
        rect = ++writes === 1 ? { ...bounds, width: 1718, height: 1861 } : bounds;
    };
    assert.ok(ctx.split(event, key, child.id, home.id, "right"));
    assert.equal(poll().splitBorder, 1);
    assert.equal(accent, "#000000");
    assert.equal(writes, 2);
    child.getContentBounds = child.getBounds;
    for (const [reason, change] of [
        ["width-only resize", { width: 731 }],
        ["small resize", { width: 868, height: 946 }],
        ["uneven growth", { width: 1280, height: 1200 }],
        ["different origin", { x: 880, width: 1702, height: 1854 }]
    ]) {
        writes = 0;
        child.setBounds = bounds => { writes++; rect = { ...bounds, ...change }; };
        ctx.split(event, key, child.id, home.id, "right");
        poll();
        assert.equal(writes, 1, "Do not retry on " + reason);
        assert.equal(accent, "#1c80ab");
    }
    // A delayed placement may still report the old frame, even when it
    // coincidentally has the same proportions as an inflated arrival.
    rect = { x: 855, y: 0, width: 1702, height: 1854 };
    writes = 0;
    child.setBounds = () => { writes++; };
    ctx.split(event, key, child.id, home.id, "right");
    poll();
    assert.equal(writes, 1, "Do not retry on stale bounds");
    ctx.detach(event);
});

componentTest("a missing fullscreen prompt restores movement and avoids promising an invisible button", async () => {
    const f = fixture(); await settled();
    const { model, click } = renderHarness(f);
    f.menu("11")["Pop Out This Stream"](); f.flush(); model.openManager();
    const w = f.windows.get(handle("11"));
    w.document.getElementById("app-mount").requestFullscreen = async () => { throw Error("blocked"); };
    w.moveTo = w.resizeTo = () => {};
    click("Fullscreen"); await settled(); f.flush();
    assert.equal(model.movable(w), true);
    assert.doesNotMatch(model.status, /click enter fullscreen/i);
    f.plugin.stop();
});

componentTest("show the manager on watched video and popouts only, including with floating controls off", async () => {
    const f = fixture(); await settled(); f.flush();
    const { model, surface, tile } = renderHarness(f);
    const buttons = tree => tree.filter(el => el.props["aria-label"] === "Stream Manager");
    assert.equal(buttons(surface()).length, 0, "no visible server-list button");
    assert.equal(buttons(tile("11", false)).length, 0, "camera is off");
    assert.equal(buttons(tile("self")).length, 0);
    assert.equal(buttons(tile("13")).length, 0, "ended share");
    assert.equal(buttons(tile("12")).length, 1, "paused watched stream");
    const [button] = buttons(tile());
    assert.match(button.props.title, /Ctrl\+Alt\+M/);
    button.props.onClick(); assert.ok(f.ctx.modal); f.ctx.closeModal("sw");
    f.menu("11")["Pop Out This Stream"](); f.flush();
    assert.equal(buttons(tile()).length, 0, "no duplicate on popped-out stream");
    assert.equal(buttons(surface()).length, 1);
    let focused = 0;
    f.ctx.window.focus = () => focused++;
    buttons(surface())[0].props.onClick(); assert.equal(focused, 1); assert.ok(f.ctx.modal);
    f.ctx.closeModal("sw");
    model.changeSetting("button", false);
    assert.equal(buttons(surface()).length, 0); assert.equal(buttons(tile("12")).length, 0);
    assert.ok(f.press("KeyM")); assert.ok(f.ctx.modal);
    f.ctx.closeModal("sw");
    model.changeSetting("button", true); model.run("return"); f.flush();
    assert.equal(buttons(surface()).length, 0); assert.equal(buttons(tile()).length, 1);
    f.states.set("11","ENDED"); inside(f, "reconcile()");
    assert.equal(buttons(tile()).length, 0);
    f.plugin.stop();
});

componentTest("in-call buttons follow late grid, focused and fullscreen media without a client code patch", async () => {
    const f = fixture(); await settled();
    const view = callView(f.ctx);
    f.ctx.ChannelRTCStore.getVideoParticipants = () => [camera("11")];
    const {surface, model} = renderHarness(f);
    f.flush();
    const hosts = () => surface().filter(e => e.type === "portal").map(e => e.props.node);
    assert.deepEqual(hosts(), []);
    const share = view.media("11"), cam = view.media("11"), shared = share.parentElement;
    view.mount(share, view.media("11", "CANVAS", "tile", shared), cam, view.media("self"), view.media("13"),
        view.media(null, "VIDEO", "chat"));
    f.flush();
    assert.deepEqual(hosts(), [shared, cam.parentElement]);
    const focus = view.media(null, "VIDEO", "focus");
    view.mount(focus); f.flush();
    assert.deepEqual(hosts(), [focus.parentElement]);
    const full = Object.assign(new f.ctx.HTMLElement(), {isConnected:true, contains:node => node === focus});
    view.fullscreen(full); f.flush();
    assert.deepEqual(hosts(), [full]);
    let stopped = false;
    surface().find(e => e.props["aria-label"] === "Stream Manager").props.onClick({stopPropagation(){ stopped = true; }});
    assert.ok(stopped && f.ctx.modal);
    f.ctx.closeModal("sw");
    view.fullscreen(null); f.flush();
    assert.deepEqual(hosts(), [focus.parentElement]);
    model.changeSetting("button", false); f.flush();
    assert.equal(view.observing, false);
    assert.deepEqual(hosts(), []);
    model.changeSetting("button", true); f.flush();
    assert.deepEqual(hosts(), [focus.parentElement]);
    view.mount(); f.flush();
    assert.deepEqual(hosts(), []);
    f.plugin.stop();
    assert.equal(view.observing, false);
    assert.equal(f.timers.size, 0);
});

componentTest("a camera and screen share from one person have separate controls, popouts, defaults and layouts", async () => {
    const f = fixture(); await settled();
    f.ctx.ChannelRTCStore.getVideoParticipants = () => [camera("11")];
    f.states.set("12","ENDED"); f.flush();
    const { tile, model, surface, manager, click } = renderHarness(f);
    const launch = tree => tree.filter(e => e.props["aria-label"] === "Stream Manager");
    assert.equal(launch(tile("11", false)).length, 1);
    assert.equal(launch(tile()).length, 1);
    launch(tile("11", false))[0].props.onClick();
    const [share, cam] = model.watched();
    assert.equal(cam.key, cameraHandle("11")); assert.equal(cam.ownerId, share.ownerId);
    assert.ok(manager().some(e => e.props.children === "Camera 11"));
    click("Pop out all"); f.flush();
    assert.equal(launch(surface()).length, 2);
    assert.equal(launch(tile("11", false)).length, 0);
    assert.ok(f.windows.has(handle("11"))); assert.ok(f.windows.has(cameraHandle("11")));
    const first = model.getWindow(share), second = model.getWindow(cam);
    assert.notEqual(first.screenX, second.screenX);
    model.setPin(cam, true); assert.equal(model.isPinned(share), false);
    model.saveDefault(share); model.saveDefault(cam); assert.equal(model.profile.friends.length, 2);
    const slots = model.captureLayout().slots;
    assert.notEqual(slots[0].owner, slots[1].owner);
    assert.doesNotMatch(model.exportLayout(slots), /camera|guild|owner/i);
    const old = second.screenX;
    second.moveTo(899, 9); model.applyPreset({name:"Both",slots:[...slots].reverse()}); f.flush();
    assert.equal(second.screenX, old);
    model.run("return", cam); f.flush();
    assert.equal(model.getWindow(share), first);
    assert.equal(launch(tile("11", false)).length, 1);
    click("Return all"); f.flush(); assert.equal(f.windows.size, 0);
    f.plugin.stop();
});

test("camera-only floating controls leave audio polling idle", async () => {
    const f = fixture();
    await settled();
    f.states.clear();
    f.ctx.ChannelRTCStore.getVideoParticipants = () => [camera("11")];
    const m = inside(f, "model");
    m.changeSetting("audio", true);
    m.changeSetting("floating", true);
    m.run("open");
    f.flush();
    assert.ok(f.windows.has(cameraHandle("11")));
    assert.equal(f.intervals.size, 0);
    f.states.set("11", "ACTIVE");
    m.run("open");
    f.flush();
    assert.ok(f.windows.has(handle("11")));
    assert.equal(f.intervals.size, 1);
    f.plugin.stop();
});

test("camera-only calls exclude self, disabled video, wrong channels, duplicate IDs and voice-only people", async () => {
    const f = fixture(); await settled();
    f.states.clear();
    const person = camera("11");
    f.ctx.ChannelRTCStore.getVideoParticipants = () => [person,person,camera("self"),
        { ...camera("12"),localVideoDisabled:true }, { ...camera("13"),voiceState:{selfVideo:false} },
        { ...camera("14"),voiceState:{selfVideo:true,channelId:"99"} }, null];
    f.ctx.ApplicationStreamingStore.getActiveStreamForStreamKey = id => {
        assert.ok(id.startsWith("guild:")); return null;
    };
    const m = inside(f,"model");
    assert.deepEqual(Array.from(m.watched(), t => t.participantId), ["11"]);
    m.changeSetting("restore",true); m.run("open"); f.flush();
    assert.ok(f.windows.has(cameraHandle("11")));
    f.ctx.ChannelRTCStore.getVideoParticipants = () => [];
    f.windows.clear(); f.popped.clear(); inside(f,"reconcile()");
    f.ctx.ChannelRTCStore.getVideoParticipants = () => [person];
    inside(f,"reconcile()"); f.flush();
    assert.ok(f.windows.has(cameraHandle("11")));
    m.run("return"); f.flush(); f.plugin.stop();
});

componentTest("camera tiles never acquire audio controls, including for a simultaneous share", async () => {
    const f = fixture(); await settled();
    f.ctx.ChannelRTCStore.getVideoParticipants = () => [camera("11")];
    const { m, streams, writes, voice } = audioFixture(f);
    const { manager, click, surface } = renderHarness(f);
    m.changeSetting("floating",true);
    m.openManager(); click("Pop out all"); f.flush();
    const cam = m.watched().find(t => t.camera);
    assert.ok(cam); assert.equal(m.level(cam), undefined);
    m.changeLevel(cam, 0); m.mute(cam); m.saveLevel(cam);
    assert.equal(writes.length, 0); assert.equal(voice.level, 85);
    assert.equal(streams[0].level, 70);
    assert.equal(surface().filter(e => e.props["aria-label"] === "Stream volume").length, 2);
    assert.equal(manager().filter(e => e.props.children === "Save level").length, 2);
    selectSetting(manager, "Audio");
    assert.equal(manager().filter(e => e.props["aria-label"]?.startsWith("Volume units for ")).length, 2);
    f.plugin.stop();
});

test("camera discovery failures leave watched shares and the stream menu available", async () => {
    const f = fixture(); await settled();
    const m = inside(f,"model");
    f.ctx.ChannelRTCStore.getVideoParticipants = () => { throw Error("unavailable"); };
    assert.equal(m.watched().length, 2); assert.equal(m.health.length, 0);
    f.ctx.ChannelRTCStore.getVideoParticipants = () => [camera("11")];
    f.menu("11")["Pop Out This Stream"](); f.flush();
    assert.ok(f.windows.has(handle("11"))); assert.equal(f.windows.has(cameraHandle("11")), false);
    f.plugin.stop();
});

test("camera actions appear only in a video tile's user menu and target the camera, not the share", async () => {
    const f = fixture(); await settled();
    f.ctx.ChannelRTCStore.getVideoParticipants = () => [camera("11")];
    const menu = f.plugin.contextMenus["user-context"];
    const props = { user: { id: "11" } };
    const ordinary = [];
    menu(ordinary, props); assert.equal(ordinary.length, 0);
    const items = [{props: { id: "call-tile-popout" }}];
    menu(items, props);
    assert.ok(items.some(i => i.props?.label === "Stream Manager"));
    items.find(i => i.props?.label === "Pop Out and Pin").props.action(); f.flush();
    assert.deepEqual([...f.windows.keys()], [cameraHandle("11")]);
    f.plugin.stop();
});

test("auto-opening cameras is independent, opt-in, and leaves a returned camera in the call", async () => {
    const f = fixture(); await settled(); f.flush();
    const m = inside(f,"model"), people = [camera("11")];
    f.ctx.ChannelRTCStore.getVideoParticipants = () => people;
    m.changeSetting("autoOpen", true); f.flush(); assert.equal(f.windows.size, 0);
    m.changeSetting("autoCameras", true); f.flush(); assert.equal(f.windows.size, 0);
    people.push(camera("12")); inside(f,"reconcile()"); f.flush();
    assert.deepEqual([...f.windows.keys()],[cameraHandle("12")]);
    m.run("return"); f.flush(); inside(f,"reconcile()"); f.flush();
    assert.equal(f.windows.size, 0);
    f.plugin.stop();
});


componentTest("v1.3.3 reports the release version in the manager and diagnostics", async () => {
    const f = fixture(); await settled(); f.flush();
    const {model, manager, click} = renderHarness(f);
    model.openManager();
    assert.ok(!manager().find(el => el.type === "footer").props.children);
    selectSetting(manager,"Advanced");
    assert.ok(manager().some(el => el.props.children === "StreamWindows 1.3.3"));
    click("Preview report");
    const data = JSON.parse(manager().find(el => el.type === "textarea").props.value);
    assert.equal(data.version, "1.3.3");
    assert.equal(data.build, "SW_RENDERER_133_RELEASE_6");
    assert.ok(!("testBuild" in data));
    selectSetting(manager, "Windows"); click("Find displays"); await settled();
    assert.match(manager().find(el => el.type === "footer").props.children, /display|screen/i);
    f.plugin.stop();

    const checklist = readFileSync(new URL("./native/TESTING.md", import.meta.url), "utf8");
    const step = checklist.split("## Windows and Equicord regression checks")[1].split("\n3. ")[1].split("\n4. ")[0];
    assert.match(step, /Advanced.*StreamWindows 1\.3\.3/);
    assert.match(step, /Preview report/);
    assert.ok(step.includes(data.build));
    assert.match(step, /Find displays.*footer/i);
    assert.doesNotMatch(step, /footer shows StreamWindows/i);
});

test("Return all also cancels interrupted shares no longer in the store", async () => {
    const f = fixture(); await settled(); f.flush();
    const m = inside(f,"model");
    m.changeSetting("restore", true); m.run("open"); f.flush();
    inside(f,"reconcile()");
    f.states.set("11","ENDED"); f.windows.delete(handle("11")); f.popped.delete(key("11"));
    inside(f,"reconcile()");
    m.run("return"); f.flush();
    f.states.set("11","ACTIVE"); inside(f,"reconcile()"); f.flush();
    assert.equal(f.windows.size, 0);
    f.plugin.stop();
});

test("a camera lookup failure is not a camera restart after a manual return", async () => {
    const f = fixture(); await settled(); f.flush();
    const m = inside(f,"model"), rtc = f.ctx.ChannelRTCStore;
    m.changeSetting("autoCameras",true);
    const live = () => [camera("11")];
    rtc.getVideoParticipants = live; inside(f,"reconcile()"); f.flush();
    assert.ok(f.windows.has(cameraHandle("11")));
    m.run("return", m.watched().find(t => t.camera)); f.flush();
    rtc.getVideoParticipants = () => { throw Error("temporarily unavailable"); };
    inside(f,"reconcile()");
    rtc.getVideoParticipants = live; inside(f,"reconcile()"); f.flush();
    assert.equal(f.windows.size,0);
    f.plugin.stop();
});

test("Pop Out and Pin beats an unpinned default in either mount order", async () => {
    for (const early of [true,false]) {
        const f = fixture(); await settled(); f.flush();
        const m = inside(f,"model"), tile = m.watched()[0];
        m.run("open",tile); f.flush(); m.saveDefault(tile); m.run("return",tile); f.flush();
        m.run("pin",tile);
        if (early) inside(f,"syncWindows()");
        f.flush();
        assert.equal(m.isPinned(tile),true);
        assert.equal(m.profile.friends[0].pin,false);
        f.plugin.stop();
    }
});

test("manual positioning during Pop out all cancels the delayed arrangement", async () => {
    const f = fixture(); await settled(); f.flush();
    const m = inside(f,"model");
    m.run("open");
    const w = f.windows.get(handle("11"));
    w.moveTo(-1770,135); w.resizeTo(735,420); f.flush();
    assert.deepEqual(w.xy,[-1770,135]);
    assert.deepEqual(w.size,[735,420]);
    f.plugin.stop();
});

test("changing background checks preserves fullscreen, tracking and saved geometry", async () => {
    let active = false;
    const bridge = {
        snapshot:async keys=>({ displays:[{id:1,left:-1920,top:0,width:1920,height:1080}],
            windows:keys.map(key=>({key,id:3,full:active})) }),
        fullscreen:async (key,id,full)=>active=full
    };
    const f=fixture(false,new Map(),"Win32",ctx=>ctx.VencordNative={pluginHelpers:{StreamWindows:bridge}});
    await settled(); f.flush();
    const m=inside(f,"model"); m.run("open",m.watched()[0]); f.flush(); await m.detectDisplays();
    const entry=m.overlays[0]; await m.fullscreen(entry.w);
    for (const name of ["eco","profiles","compactBar","remember","borderless","autoTile"]) {
        m.changeSetting(name,!m.setting(name)); f.flush(); await settled();
        assert.equal(active,true,name);
        assert.equal(m.fullScreen(entry.w),true,name);
    }
    f.plugin.stop(); assert.equal(active,false);
});

test("temporary mutes survive a missing participant only until the same connection returns", async () => {
    for (const useDiscord of [false,true]) {
        const f=fixture(); await settled(); f.flush();
        const {m,streams,voice}=audioFixture(f,[70,75]);
        if (useDiscord) {
            f.ctx.MediaEngineStore.getLocalVolume=id=>id==="11"?70:75;
            f.ctx.findByProps=()=>({setLocalVolume(){assert.fail("persistent write");}});
        }
        m.openManager(); m.mixMode(m.watched()[0]);
        assert.equal(streams[1].level,0);
        f.states.set("12","ENDED"); inside(f,"reconcile();reconcile()");
        f.states.set("12","ACTIVE"); inside(f,"reconcile()");
        assert.equal(streams[1].level,75);
        assert.equal(m.mixing,false); assert.equal(voice.level,85);
        f.plugin.stop();
    }
});

test("older slider acknowledgements cannot replace the newest drag value",async()=>{
    const f=fixture(); await settled(); f.flush();
    const {m,streams}=audioFixture(f); const a=m.watched()[0]; m.openManager();
    streams[0].setLocalVolume=()=>{};
    m.changeLevel(a,44); m.changeLevel(a,137);
    streams[0].level=44; m.refreshAudio(); assert.equal(m.level(a),137);
    streams[0].level=86; m.refreshAudio(); assert.equal(m.level(a),86);
    f.plugin.stop();
});

componentTest("each overlay recovers independently after modal close and popout mount replacement",async()=>{
    const f=fixture(); await settled(); const view=callView(f.ctx);
    const {model:m,surface}=renderHarness(f);
    const feed=view.media("11"); view.mount(feed); f.flush();
    m.changeSetting("floating",true); m.changeSetting("borderless",true); m.changeSetting("compactBar",true);
    m.run("open",m.watched()[1]); f.flush();
    const buttons=()=>surface().filter(e=>e.props["aria-label"]==="Stream Manager");
    assert.equal(buttons().length,2);
    const w=f.windows.get(handle("12"));
    const original=w.document.getElementById("app-mount");
    const originalRoots=[...f.ctx.roots.keys()];
    assert.equal(originalRoots.length,2);
    buttons()[1].props.onClick(); f.ctx.closeModal("sw");
    const replacement={};
    w.document.getElementById=id=>id==="app-mount"?replacement:null;
    f.flush(); inside(f,"reconcile()");
    const old=originalRoots.find(root=>root.node===original);
    assert.ok(old && !f.ctx.roots.has(old));
    assert.equal(f.ctx.roots.size,2);
    assert.equal(buttons().length,2);
    assert.ok(surface().some(e=>e.type==="portal"&&e.props.node===replacement));
    assert.ok(surface().some(e=>e.props.className==="vc-sw-controls"));
    assert.ok(surface().some(e=>e.props.id==="vc-stream-windows-grip"));
    buttons()[0].props.onClick(); f.ctx.closeModal("sw"); f.flush();
    assert.equal(buttons().length,2);
    f.plugin.stop(); assert.equal(f.ctx.roots.size,0);
});

componentTest("each slider combines rapid input into one checked write and flushes on pointer loss", async () => {
    const f=fixture(); await settled(); f.flush();
    const {counts,m,voice,streams}=audioFixture(f);
    const {manager,surface}=renderHarness(f);
    m.changeSetting("floating",true);
    m.run("open",m.watched()[0]); f.flush(); m.openManager();
    inside(f,"globalThis.clock=Date.now(); Date.now=()=>clock");
    for (const range of [manager().find(e=>e.props["aria-label"]==="Volume for Stream 11"),
        surface().find(e=>e.props["aria-label"]==="Stream volume")]) {
        const timers = new Set(f.timers.keys());
        const start=counts.reads;
        const {onPointerDown,onChange,onLostPointerCapture}=range.props;
        onPointerDown({pointerId:1,currentTarget:{setPointerCapture(){}}});
        for(let i=1;i<=100;i++) onChange({currentTarget:{valueAsNumber:i}});
        assert.equal(counts.reads,start);
        assert.equal(m.level(m.watched()[0]),100);
        const [id,flush]=[...f.timers].find(([id])=>!timers.has(id));
        f.timers.delete(id);flush();
        assert.equal(counts.reads-start,1);
        assert.equal(streams[0].level,100);
        inside(f,"clock+=100");
        onChange({currentTarget:{valueAsNumber:123}});
        onLostPointerCapture();
        assert.equal(streams[0].level,123);
        assert.equal(counts.reads-start,2);
        onChange({currentTarget:{valueAsNumber:124}});
        assert.equal(counts.reads-start,3);
        assert.equal(voice.level,85);
    }
    f.plugin.stop();
});

test("concurrent scans share one desktop snapshot until window membership changes", async () => {
    let snapshots=0;
    const bridge={snapshot:async keys=>{
        snapshots++;
        return {displays:[{id:0,left:0,top:0,width:1920,height:1080}],windows:keys.map(key=>({key,id:1,full:false}))};
    }};
    const f=fixture(false,new Map(),"Win32",ctx=>{ctx.VencordNative={pluginHelpers:{StreamWindows:bridge}};});
    await settled(); f.flush(); await settled();
    const m=inside(f,"model"),start=snapshots;
    const requests=[m.detectDisplays(),m.detectDisplays()];
    assert.equal(snapshots-start,1);
    m.run("open",m.watched()[0]); f.flush();
    await Promise.all(requests);
    assert.equal(snapshots-start,2);
    assert.equal(inside(f,"nativeWindows.has([...tracked.values()][0].w)"),true);
    f.plugin.stop();
});

componentTest("recreate a missing toolbar on the same popout mount without touching the other video",async()=>{
    const f=fixture(); await settled(); const {model:m,surface}=renderHarness(f);
    m.changeSetting("floating",true); m.run("open"); f.flush();
    const [one,two]=f.ctx.roots.keys();
    one.node.querySelector=()=>({querySelector:selector=>selector===".vc-sw-launch"?{}:null});
    two.node.querySelector=()=>({querySelector:selector=>[".vc-sw-launch",".vc-sw-controls"].includes(selector)?{}:null});
    surface().find(e=>e.props["aria-label"]==="Stream Manager").props.onClick();
    f.ctx.closeModal("sw"); f.flush();
    assert.ok(!f.ctx.roots.has(one));
    assert.ok(f.ctx.roots.has(two));
    assert.equal(f.ctx.roots.size,2);
    f.plugin.stop();
});

test("the minified plugin has no import cycles and survives repeated open, tile and return", async t => {
    const require=createRequire(resolve(process.env.STREAMWINDOWS_TEST_ROOT || ".", "package.json"));
    try { require.resolve("esbuild"); } catch { return t.skip("Needs esbuild"); }
    const build=entry=>require("esbuild").buildSync({
        entryPoints:[resolve("streamWindows", entry)],bundle:true,format:"cjs",platform:"node",target:"es2022",
        packages:"external",loader:{".css":"empty"},jsx:"automatic",minify:true,write:false,metafile:true
    });
    const {metafile:{inputs},outputFiles}=build("index.ts");
    const active=new Set(),visited=new Set();
    function visit(path) {
        if(visited.has(path)) return;
        assert.ok(!active.has(path), "Import cycle through "+path);
        active.add(path);
        for(const dep of inputs[path].imports) if(!dep.external) visit(dep.path);
        active.delete(path);
        visited.add(path);
    }
    for(const path of Object.keys(inputs)) visit(path);
    const renderer=outputFiles[0].text;
    for(const marker of ["SW_RENDERER_133_RELEASE_6","data-sw-idle","StreamWindows 1.3.3","vc-stream-windows-grip","vc-stream-windows-manager","vc-sw-standby"])
        assert.ok(renderer.includes(marker),marker);
    assert.ok(build("native.ts").outputFiles[0].text.includes("SW_NATIVE_133_RELEASE_6"));
    const f=fixture(false,new Map(),"Win32",undefined,renderer);
    await settled(); f.flush();
    const button = f.plugin.settingsAboutComponent();
    assert.equal(button.type, f.ctx.Button);
    button.props.onClick();
    assert.ok(f.ctx.modal);
    f.ctx.closeModal("sw");
    for(let i=0;i<5;i++){
        f.press("KeyP"); f.flush();
        assert.equal(f.windows.size,2);
        assert.equal(f.ctx.roots.size,2);
        f.press("KeyM"); assert.ok(f.ctx.modal);
        f.ctx.closeModal("sw"); f.flush();
        f.press("KeyG"); f.flush();
        assert.equal(f.ctx.roots.size,2);
        f.press("KeyR"); f.flush(); await settled();
        assert.equal(f.windows.size,0);
        assert.equal(f.ctx.roots.size,0);
    }
    f.plugin.stop();
    assert.equal(f.events.size+f.timers.size+f.intervals.size,0);
});

test("stopping during temporary audio loss never writes to an ambiguous or replaced stream connection",async()=>{
    for (const state of ["unique","duplicate","replacement","manual"]) {
        const f=fixture(); await settled(); f.flush();
        const {streams,m,connect,voice}=audioFixture(f);
        m.mixMode(m.watched()[0]);
        const original=streams[1];
        f.states.set("12","ENDED"); inside(f,"reconcile()");
        if(state==="duplicate") streams.push(connect("12",0));
        if(state==="replacement") streams[1]=connect("12",0);
        if(state==="manual") original.level=105;
        f.plugin.stop();
        assert.equal(original.level,state==="unique"?125:state==="manual"?105:0,state);
        if(state==="replacement" || state==="duplicate") assert.equal(streams.at(-1).level,0);
        assert.equal(voice.level,85);
    }
});

test("a replaced popout app mount recovers from a parent mutation without a timer or store event",async()=>{
    const f=fixture(); await settled(); f.flush();
    const observers=new Map();
    f.ctx.MutationObserver=class {
        constructor(callback){this.callback=callback;}
        observe(node){observers.set(node,this.callback);}
        disconnect(){for(const [node,fn] of observers) if(fn===this.callback) observers.delete(node);}
    };
    const m=inside(f,"model");
    m.run("open");
    for(const w of f.windows.values()){
        const mount=w.document.getElementById("app-mount");
        Object.assign(mount,{parentElement:{},ownerDocument:w.document});
    }
    f.flush();
    const [first,second]=f.ctx.roots.keys(), old=first.node;
    const replacement={ownerDocument:old.ownerDocument,parentElement:old.parentElement};
    old.ownerDocument.getElementById=()=>replacement;
    observers.get(old.parentElement)([{addedNodes:[replacement],removedNodes:[old]}]);
    f.flush();
    assert.ok(f.ctx.roots.has(second));
    assert.ok([...f.ctx.roots.keys()].some(root=>root.node===replacement));
    f.plugin.stop(); assert.equal(observers.size,0);
});

test("camera lookup interruptions preserve controls and fullscreen until confirmed removal or timeout",async()=>{
    for(const timeout of [false,true]) {
        const f=fixture(); await settled(); const m=inside(f,"model"),rtc=f.ctx.ChannelRTCStore;
        inside(f,"globalThis.clock=Date.now(); Date.now=()=>clock");
        rtc.getVideoParticipants=()=>[camera("11")]; f.flush();
        const t=m.watched().find(t=>t.camera);
        m.run("open",t); f.flush();
        const w=m.getWindow(t),root=[...f.ctx.roots.keys()][0];
        await m.fullscreen(w,true);
        rtc.getVideoParticipants=()=>{throw Error("transient")};
        inside(f,"reconcile()");
        assert.ok(m.fullScreen(w)); assert.ok(f.ctx.roots.has(root));
        if(timeout) inside(f,"clock+=15000");
        else {
            rtc.getVideoParticipants=()=>[camera("11")]; inside(f,"reconcile()");
            assert.ok(f.ctx.roots.has(root)); assert.ok(m.fullScreen(w));
            rtc.getVideoParticipants=()=>[];
        }
        inside(f,"reconcile()");
        assert.equal(f.ctx.roots.size,0);assert.equal(m.fullScreen(w),false);
        f.plugin.stop();
    }
});

test("drag cannot transfer writes to a replacement, duplicate or detached connection",async()=>{
    for(const mode of ["replace","duplicate","detach"]) {
        const f=fixture(); await settled(); f.flush();
        const {m,streams,connect,writes}=audioFixture(f);
        const tile=m.watched()[0], old=streams[0];
        m.beginDrag(tile); m.changeLevel(tile,33);
        if(mode==="replace") streams[0]=connect("11",22);
        if(mode==="duplicate") streams.push(connect("11",20));
        if(mode==="detach") streams.shift();
        m.changeLevel(tile,140); m.endDrag();
        assert.equal(old.level,33,mode); assert.equal(writes.length,1,mode);
        f.plugin.stop();
    }
});

test("pending zero volume masks a stale read until acknowledged or expired",async()=>{
    const f=fixture(); await settled(); f.flush();
    const {m,streams}=audioFixture(f); const t=m.watched()[0];
    streams[0].setLocalVolume=()=>{};
    m.changeLevel(t,0); m.refreshAudio(); assert.equal(m.level(t),0);
    streams[0].level=0; m.refreshAudio();
    streams[0].level=70; m.refreshAudio(); assert.equal(m.level(t),70);
    f.plugin.stop();
});

test("a superseded native display move cannot undo a later move or manual layout",async()=>{
    const calls=[];
    const bridge={snapshot:async keys=>({displays:[0,1920,3840].map((left,id)=>({left,id,width:1920,height:1080,top:0})),
        windows:keys.map(key=>({key,id:2,full:false}))}),move:()=>new Promise(resolve=>calls.push(resolve))};
    const f=fixture(false,new Map(),"Win32",ctx=>ctx.VencordNative={pluginHelpers:{StreamWindows:bridge}});
    await settled(); f.flush(); const m=inside(f,"model"), t=m.watched()[0];
    m.run("open",t); f.flush(); await settled();
    const w=m.getWindow(t),screens=m.monitors();
    m.moveToDisplay(w,screens[1],true);m.moveToDisplay(w,screens[2],true);
    w.moveTo(4100,50);calls[1](true);await settled();calls[0](false);await settled();f.flush();
    assert.equal(w.screenX,4100);
    m.moveToDisplay(w,screens[1],true);m.run("home");const target=w.screenX;
    calls[2](false);await settled();f.flush();assert.equal(w.screenX,target);
    f.plugin.stop();
});

test("Return all closes a delayed popout but an explicit reopen supersedes cancellation",async()=>{
    for (const reopen of [false,true]) {
        const f=fixture(true);await settled(); f.flush();
        const m=inside(f,"model"),tile=m.watched()[0];
        m.run("open",tile);m.run("return");
        if(reopen)m.run("open",tile);
        f.windows.set(tile.key,fakeWindow()); f.ctx.PopoutWindowStore.listener(); f.flush();
        assert.equal(f.windows.has(tile.key),reopen);
        f.plugin.stop();
    }
});

test("a rejected fullscreen request cannot claim Discord's own fullscreen",async()=>{
    const f=fixture(); await settled();f.flush();const m=inside(f,"model"),a=m.watched()[0];
    m.run("open",a);f.flush();const w=m.getWindow(a),el=w.document.getElementById("app-mount");
    let reject;el.requestFullscreen=()=>new Promise((_,r)=>reject=r);
    const p=m.fullscreen(w,true);const external={};w.document.fullscreenElement=external;
    reject(Error("another fullscreen"));await p;f.plugin.stop();
    assert.equal(w.document.fullscreenElement,external);
});

test("malformed profile fields recover independently without discarding valid preferences",async()=>{
    const db=new Map([["StreamWindows:manager:self",{friends:null,presets:[null,{name:"x",slots:[null]}],
        keys:{manager:"",home:"Ctrl+Alt+J"},options:{floating:true,audio:"false"},behavior:{autoOpen:"true"},opacity:555}]]);
    const f=fixture(false,db);await settled(); f.flush();const m=inside(f,"model");
    assert.equal(m.profile.keys.manager,"Ctrl+Alt+M");assert.equal(m.profile.keys.home,"Ctrl+Alt+J");
    assert.equal(m.options.audio,false);assert.equal(m.options.floating,true);assert.equal(m.config.autoOpen,false);
    assert.equal(m.profile.presets.length,0);assert.equal(m.profile.friends.length,0);
    assert.ok(m.profile.opacity<=100); m.run("open",m.watched()[0]);f.flush();
    assert.equal(f.ctx.roots.size,1);assert.equal(JSON.parse(m.diagnosticReport()).storage,"ready");f.plugin.stop();
});

if (process.env.STREAMWINDOWS_DOM_ROOT) test("real React roots survive modal cycles, lost controls and replacement hosts in two documents", async t => {
    const require=createRequire(resolve(process.env.STREAMWINDOWS_DOM_ROOT,"package.json"));
    const {JSDOM}=require("jsdom");
    const call=new JSDOM('<div id="modal"></div><div data-selenium-video-tile="11"><video></video></div>',{pretendToBeVisual:true});
    const pop=new JSDOM('<div id="app-mount"></div>',{pretendToBeVisual:true});
    const {window}=call, {document}=window;
    globalThis.window=window; globalThis.document=document;
    t.after(()=>{call.window.close();pop.window.close();delete globalThis.window;delete globalThis.document;});
    const React=require("react"), ReactDOM=require("react-dom"), {createRoot}=require("react-dom/client");
    const modal=createRoot(document.getElementById("modal"));
    const shared={React,ReactDOM,useState:React.useState,Modal:({children})=>children};
    const mod={exports:{}};
    compiled.runInNewContext({module:mod,exports:mod.exports,require:id=>{
        if(id==="@webpack/common")return shared;
        if(id==="@components/ErrorBoundary")return ({children})=>children;
        if(id==="./style.css")return {};
        return require(id);
    }});
    const f=fixture(false,new Map(),"Win32",ctx=>{
        Object.assign(ctx,{document,React,ReactDOM,createRoot,...mod.exports});
        for(const name of ["Element","HTMLElement","DocumentFragment","MutationObserver"]) ctx[name]=window[name];
        ctx.openModal=(render,options)=>{ctx.afterClose=options.onCloseCallback;modal.render(render({}));return "sw";};
        ctx.closeModal=()=>{modal.render(null);ctx.afterClose();};
    });
    await settled();
    const m=inside(f,"model"), doc=pop.window.document;
    // Drive each document's inactivity clock independently of plugin reconciliation.
    function clock(view) {
        let time=0,id=0;
        const timers=new Map();
        view.setTimeout=(fn,delay)=>{
            timers.set(--id,{fn,at:time+delay});
            return id;
        };
        view.clearTimeout=key=>{timers.delete(key);};
        view.performance.now=()=>time;
        return {
            get pending(){return timers.size;},
            advance(ms){
                time+=ms;
                ReactDOM.flushSync(()=>{
                    for(const [key,{fn,at}] of timers)if(at<=time){timers.delete(key);fn();}
                });
            }
        };
    }
    const mainClock=clock(window),popClock=clock(pop.window);
    const w=fakeWindow(); w.document=doc;
    f.windows.set(handle("12"),w);
    const flush=async()=>{await settled();ReactDOM.flushSync(f.flush);await settled();};
    ReactDOM.flushSync(()=>m.changeSetting("floating",true));await flush();
    const verify=()=>{
        assert.equal(document.querySelectorAll(".vc-sw-launch").length,1);
        assert.equal(doc.querySelectorAll(".vc-sw-launch").length,1);
        assert.equal(doc.querySelectorAll(".vc-sw-controls").length,1);
    };
    try {
        verify();
        const launcher=d=>d.querySelector(".vc-sw-launch");
        const send=(d,event)=>ReactDOM.flushSync(()=>{
            const host=launcher(d).closest(".vc-sw-layer").parentElement;
            host.dispatchEvent(new d.defaultView.Event(event,{bubbles:true}));
        });
        const original=launcher(document);
        mainClock.advance(2500);
        assert.equal(original.dataset.swIdle,"true");
        assert.equal(window.getComputedStyle(original).pointerEvents,"none");
        assert.equal(launcher(doc).dataset.swIdle,"false");
        original.focus();
        // jsdom caches computed styles across focus changes until a DOM mutation.
        original.toggleAttribute('data-test-focus');
        assert.equal(window.getComputedStyle(original).pointerEvents,"auto");
        original.blur();
        send(document,"pointermove");
        assert.equal(launcher(document),original);
        assert.equal(original.dataset.swIdle,"false");
        assert.equal(window.getComputedStyle(original).pointerEvents,"auto");
        popClock.advance(2000);
        send(doc,"pointermove");
        popClock.advance(600);
        assert.equal(launcher(doc).dataset.swIdle,"false");
        popClock.advance(1900);
        assert.equal(launcher(doc).dataset.swIdle,"true");
        send(doc,"pointerenter");
        assert.equal(launcher(doc).dataset.swIdle,"false");
        send(doc,"pointerleave");
        assert.equal(launcher(doc).dataset.swIdle,"true");
        ReactDOM.flushSync(()=>m.changeSetting("floating",false));await flush();
        send(doc,"pointermove");
        assert.equal(launcher(doc).dataset.swIdle,"false");
        assert.equal(doc.querySelector(".vc-sw-controls"),null);
        ReactDOM.flushSync(()=>m.changeSetting("floating",true));await flush();
        for(let i=0;i<12;i++) {
            ReactDOM.flushSync(()=>(i%2?doc:document).querySelector(".vc-sw-launch").click());
            assert.ok(document.querySelector("#vc-stream-windows-manager"));
            ReactDOM.flushSync(()=>f.ctx.closeModal("sw")); await flush(); verify();
        }
        doc.querySelector(".vc-sw-controls").remove(); await flush(); verify();
        document.querySelector(".vc-sw-launch").remove(); await flush(); verify();
        doc.getElementById("app-mount").outerHTML='<div id="app-mount"></div>'; await flush(); verify();
        document.querySelector("[data-selenium-video-tile]").outerHTML='<div data-selenium-video-tile="11"><video></video></div>';
        await flush();verify();
        send(document,"pointermove");send(doc,"pointermove");
        assert.equal(mainClock.pending+popClock.pending,2);
        ReactDOM.flushSync(()=>pop.window.dispatchEvent(new pop.window.Event("blur")));
        assert.equal(launcher(doc).dataset.swIdle,"true");
        assert.equal(launcher(document).dataset.swIdle,"false");
        assert.equal(popClock.pending,0);
    } finally {
        f.plugin.stop();modal.unmount();
    }
    assert.equal(mainClock.pending+popClock.pending,0);
    assert.equal(doc.querySelectorAll(".vc-sw-layer").length+document.querySelectorAll(".vc-sw-layer").length,0);
});

componentTest("manager renders reuse participants and display geometry between refreshes",async()=>{
    const f=fixture();await settled();f.flush();
    const {model:m,manager}=renderHarness(f), rtc=f.ctx.ChannelRTCStore;
    let reads=0; const query=rtc.getStreamParticipants;
    rtc.getStreamParticipants=(...args)=>{reads++;return query(...args);};
    m.openManager(); const opened=reads;
    for(let i=0;i<30;i++) manager();
    assert.equal(reads,opened);
    const before=m.monitors([]);
    assert.equal(m.monitors([]),before);
    f.ctx.window.screen.availWidth-=50;
    assert.notEqual(m.monitors([]),before);
    const start=reads;
    inside(f,"reconcile()");manager();
    assert.equal(reads-start,1);
    f.plugin.stop();
});

test("resuming with all shares detached still restores temporary mutes on shutdown", async () => {
    const f = fixture();
    await settled();
    f.flush();
    const { m, counts, streams, voice } = audioFixture(f);
    m.mixMode();
    assert.deepEqual(streams.map(s => s.level), [0, 0]);
    f.states.set("11", "ENDED");
    f.states.set("12", "ENDED");
    f.events.get("online")();
    f.flush();
    const before = counts.reads;
    f.plugin.stop();
    assert.deepEqual(streams.map(s => s.level), [70, 125]);
    assert.equal(counts.reads - before, 1);
    assert.equal(voice.level, 85);
});

test("one audio enumeration restores multiple detached mutes on shutdown",async()=>{
    const f=fixture();await settled();f.flush();
    const {m,counts,streams}=audioFixture(f);
    m.mixMode();
    f.states.set("11","ENDED");f.states.set("12","ENDED");inside(f,"reconcile()");
    const start=counts.reads;f.plugin.stop();
    assert.equal(counts.reads-start,1);
    assert.deepEqual(streams.map(s=>s.level),[70,125]);
});

test("F11 uses the replacement app mount after a popout remount",async()=>{
    const {f,w}=popouts();
    const replacement={async requestFullscreen(){w.document.fullscreenElement=this;}};
    w.document.getElementById=()=>replacement;
    trigger(w,"keydown",{code:"F11"});await settled();
    assert.equal(w.document.fullscreenElement,replacement);
    f.plugin.stop();assert.equal(w.document.fullscreenElement,null);
});

test("a stale native snapshot does not confer ownership of an external fullscreen session",async()=>{
    let active=false;
    const bridge={
        snapshot:async keys=>({displays:[{id:1,left:0,top:0,width:1920,height:1080}],
            windows:keys.map(key=>({key,id:2,full:active}))}),
        fullscreen:async (_key,_id,full)=>{const changed=active!==full;active=full;return {full,changed};}
    };
    const f=fixture(false,new Map(),"Win32",ctx=>ctx.VencordNative={pluginHelpers:{StreamWindows:bridge}});
    await settled();f.flush();const m=inside(f,"model"),tile=m.watched()[0];
    m.run("open",tile);f.flush();await settled();
    active=true;await m.fullscreen(m.getWindow(tile));
    f.plugin.stop();assert.equal(active,true);
});

for (const source of ["manager", "host", "saved profile", "legacy"]) test("Tear · cold login after a missing migration marker · " + source, async () => {
    const db = new Map();
    if (source === "saved profile") db.set("StreamWindows:manager:self", { behavior: { autoOpen: true } });
    const f = fixture(false, db, "Win32", ctx => {
        const update = ctx.DataStore.update;
        ctx.DataStore.update = async (key, fn) => {
            if (key === "StreamWindows:accountOptions") throw Error("Marker unavailable");
            return update(key, fn);
        };
        if (source === "legacy") ctx.plugin.settings.store.autoOpen = true;
    });
    await settled();
    if (source === "manager") inside(f, "model").changeSetting("autoOpen", true);
    if (source === "host") {
        f.plugin.settings.store.autoOpen = true;
        f.plugin.settings.def.autoOpen.onChange(true);
    }
    await settled();
    assert.equal(db.has("StreamWindows:accountOptions"), false);
    assert.equal(db.get("StreamWindows:manager:self").behavior.autoOpen, true);
    const mirror = { ...f.plugin.settings.store };
    f.plugin.stop();

    for (const id of ["second", "self"]) {
        const restart = fixture(false, db, "Win32", ctx => {
            ctx.UserStore.getCurrentUser = () => ({ id });
            Object.assign(ctx.plugin.settings.store, mirror);
        });
        await settled();
        assert.equal(inside(restart, "model").config.autoOpen, id === "self");
        assert.equal(db.has("StreamWindows:manager:second"), false);
        restart.plugin.stop();
    }
});

for (const failure of ["rejected", "pending", "profile read", "marker read"]) test("Tear · legacy retry stays with its original account · " + failure, async () => {
    const db = new Map();
    const f = fixture(false, db, "Win32", ctx => {
        ctx.plugin.settings.store.autoOpen = true;
        ctx.DataStore.get = async key => {
            if (failure === "profile read" && key.includes("manager:")) throw Error("Profile unavailable");
            if (failure === "marker read" && key.endsWith("accountOptions")) throw Error("Marker unavailable");
        };
        ctx.DataStore.update = async () => {
            if (failure === "pending") return new Promise(() => {});
            throw Error("Out of space");
        };
    });
    await settled();
    const model = inside(f, "model");
    assert.equal(model.config.autoOpen, failure !== "marker read");
    if (failure === "profile read") model.changeSetting("compactBar", true);
    if (failure === "marker read") {
        f.plugin.settings.store.borderless = true;
        f.plugin.settings.def.borderless.onChange(true);
    }
    assert.equal(db.size, 0);
    let mirror = { ...f.plugin.settings.store };
    f.plugin.stop();
    for (const id of ["second", "self"]) {
        const restart = fixture(false, db, "Win32", ctx => {
            ctx.UserStore.getCurrentUser = () => ({ id });
            Object.assign(ctx.plugin.settings.store, mirror);
        });
        await settled();
        const m = inside(restart, "model");
        assert.equal(m.config.autoOpen, id === "self");
        if (id === "second") m.changeSetting("remember", true);
        await settled();
        mirror = { ...restart.plugin.settings.store };
        restart.plugin.stop();
    }
    assert.equal(db.get("StreamWindows:manager:self").behavior.autoOpen, true);
    assert.equal(db.get("StreamWindows:manager:self").behavior.remember, false);
    assert.equal(db.get("StreamWindows:manager:self").behavior.compactBar, false);
    assert.equal(db.get("StreamWindows:manager:self").behavior.borderless, failure === "marker read");
    assert.ok(!db.get("StreamWindows:manager:second")?.behavior.autoOpen);
    assert.ok(!db.get("StreamWindows:manager:second")?.behavior.borderless);
    assert.ok(!mirror.legacyRetry);
});

for (const retry of ["same account", "other account", "already migrated"]) test("migration marker unavailable then " + retry, async () => {
    const db = new Map();
    let unavailable = true;
    const f = fixture(false, db, "Win32", ctx => {
        ctx.plugin.settings.store.autoOpen = true;
        ctx.DataStore.get = async key => {
            if (unavailable) throw Error("Local storage unavailable");
            if (key === "StreamWindows:accountOptions") return retry === "already migrated";
        };
    });
    const model = inside(f, "model");
    await settled();
    f.flush();
    assert.equal(model.config.autoOpen, false, "Do not enable an unverified setting");
    assert.equal(f.plugin.settings.store.autoOpen, true, "Keep the original until migration is resolved");
    assert.equal(db.size, 0);
    f.plugin.stop();
    if (retry === "other account") f.ctx.UserStore.getCurrentUser = () => ({ id: "second" });
    unavailable = false;
    f.plugin.start();
    await settled();
    f.flush();
    assert.equal(model.config.autoOpen, retry === "same account");
    assert.equal(db.has("StreamWindows:manager:self"), retry === "same account");
    assert.equal(db.has("StreamWindows:manager:second"), false);
    f.plugin.stop();
});

test("retrying a failed profile read on the original account still imports its legacy settings", async () => {
    const db = new Map();
    const f = fixture(false, db, "Win32", ctx => {
        ctx.plugin.settings.store.remember = true;
        ctx.DataStore.get = async key => {
            if (key === "StreamWindows:accountOptions") return false;
            throw Error("Profile unavailable");
        };
    });
    await settled();
    f.flush();
    f.plugin.stop();
    f.ctx.DataStore.get = async key => db.get(key);
    f.plugin.start();
    await settled();
    f.flush();
    assert.equal(inside(f, "model").config.remember, true);
    assert.equal(db.get("StreamWindows:manager:self")?.behavior.remember, true);
    f.plugin.stop();
});

test("host option edits work while a failed migration marker keeps other legacy settings masked", async () => {
    const db = new Map();
    const f = fixture(false, db, "Win32", ctx => {
        ctx.plugin.settings.store.autoOpen = true;
        ctx.DataStore.get = async () => { throw Error("Storage unavailable"); };
    });
    await settled();
    f.flush();
    const { def, store } = f.plugin.settings;
    const model = inside(f, "model");
    const next = !model.config.compactBar;
    store.compactBar = next;
    def.compactBar.onChange(next);
    f.flush();
    assert.equal(model.config.compactBar, next);
    assert.equal(model.config.autoOpen, false);
    model.changeSetting("remember", true);
    assert.equal(model.config.remember, true);
    assert.equal(store.remember, false, "Temporary manager edits must leave the host's copy intact");
    assert.equal(store.autoOpen, true);
    assert.equal(db.size, 0);
    f.plugin.stop();
    f.ctx.DataStore.get = async key => db.get(key);
    f.plugin.start();
    await settled();
    f.flush();
    const saved = db.get("StreamWindows:manager:self").behavior;
    assert.equal(saved.compactBar, next);
    assert.equal(saved.autoOpen, true);
    assert.equal(saved.remember, false);
    f.plugin.stop();
});

test("a failed first profile read preserves unmigrated settings only for the original account", async () => {
    const db = new Map();
    const f = fixture(false, db, "Win32", ctx => {
        ctx.plugin.settings.store.remember = true;
        ctx.DataStore.get = async key => {
            if (key === "StreamWindows:accountOptions") return false;
            throw Error("Profile unavailable");
        };
    });
    await settled();
    f.flush();
    const model = inside(f, "model");
    assert.equal(model.config.remember, true);
    f.ctx.UserStore.getCurrentUser = () => ({ id: "second" });
    inside(f, "reconcile()");
    await settled();
    f.flush();
    assert.equal(model.config.remember, false);
    assert.equal(db.size, 0);
    f.plugin.stop();
});

test("position history preserves the first move, coalesces a drag and flushes on close", async () => {
    const f = fixture();
    await settled();
    f.plugin.settings.store.remember = true;
    f.press("KeyP");
    f.flush();
    await settled();
    const win = f.windows.get(handle("11"));
    const update = f.ctx.DataStore.update;
    const writes = [];
    f.ctx.DataStore.update = (key, fn) => {
        if (key === "StreamWindows:v1:self") writes.push(key);
        return update(key, fn);
    };
    const tick = () => { for (const poll of f.intervals.values()) poll(); };
    for (let i = 0; i < 8; i++) {
        win.moveTo(100 + i * 20, 120);
        tick();
    }
    const moving = writes.length;
    tick();
    tick();
    assert.equal(moving, 1);
    assert.equal(writes.length, 2);
    assert.equal(f.db.get("StreamWindows:v1:self")[handle("11")].left, 240);
    win.moveTo(320, 120);
    inside(f, "model").run("return", inside(f, "watched()[0]"));
    f.flush();
    await settled();
    assert.equal(f.db.get("StreamWindows:v1:self")[handle("11")].left, 320);
    f.plugin.stop();
});

test("legacy behavior migrates once and stays isolated after switching accounts",async()=>{
    const db=new Map();
    const f=fixture(false,db,"Win32",ctx=>{ctx.plugin.settings.store.autoTile=true;});
    await settled();f.flush();
    assert.equal(db.get("StreamWindows:manager:self").behavior.autoTile,true);
    assert.equal(db.get("StreamWindows:accountOptions"),true);
    f.ctx.UserStore.getCurrentUser=()=>({id:"second"});
    inside(f,"reconcile()"); await settled(); f.flush();
    assert.equal(inside(f,"model").config.autoTile,false);
    assert.equal(db.has("StreamWindows:manager:second"),false);
    f.plugin.stop();
});

test("one long session releases closed windows, roots, hooks and work across 250 rounds",async()=>{
    const f=fixture();await settled();f.flush();
    const m=inside(f,"model"),refs=[];
    for(const key of ["borderless","floating","remember","restore"]) m.changeSetting(key,true);
    f.flush();
    async function round(i) {
        m.run("open");f.flush();await settled();
        assert.equal(f.windows.size,2);
        for(const w of f.windows.values())refs.push(new WeakRef(w));
        if(i%5===0){m.openManager();f.ctx.closeModal("sw");}
        m.run("return"); f.flush(); await settled();
        assert.equal(f.ctx.roots.size,0);
        assert.equal(f.windows.size,0);
        assert.equal(m.overlays.length,0);
        assert.equal(f.timers.size,0);
        assert.equal(f.intervals.size,0);
        for(const ref of refs.slice(-2))assert.equal(ref.deref()?.hooks.size??0,0);
    }
    for(let i=0;i<250;i++) await round(i);
    if(global.gc){
        for(let i=0;i<3;i++){await settled();global.gc();}
        assert.equal(refs.filter(ref=>ref.deref()).length,0);
    }
    f.plugin.stop();assert.equal(f.events.size,0);
});

test("plugin entry delegates to focused modules and reports the current build",()=>{
    const manifest=readFileSync(new URL("plugin-files.txt",import.meta.url),"utf8").trim().split(/\r?\n/);
    for(const name of ["windows","displays","fullscreen","audio","profiles","shortcuts","diagnostics"])
        assert.ok(manifest.includes(name+".ts"),name);
    assert.match(read("diagnostics.ts"),/SW_RENDERER_133_RELEASE_6/);
    assert.match(read("native.ts"),/SW_NATIVE_133_RELEASE_6/);
});

test("Return all covers a missing share before and after refresh, but only its original window",async()=>{
    for (const mode of ["before","after","replacement","document","other call","other account"]) {
        const f=fixture(); await settled(); f.flush();
        const m=inside(f,"model");
        f.states.delete("12");
        f.ctx.ChannelRTCStore.getVideoParticipants=()=>[camera("11")];
        m.run("open"); f.flush();
        f.windows.set("unrelated",fakeWindow());
        const share=handle("11");
        f.states.delete("11");
        if(mode!=="before") inside(f,"reconcile()");
        if(mode==="replacement") f.windows.set(share,fakeWindow());
        if(mode==="document") f.windows.get(share).document=fakeWindow().document;
        if(mode==="other call") f.ctx.SelectedChannelStore.getVoiceChannelId=()=>"8";
        if(mode==="other account") f.ctx.UserStore.getCurrentUser=()=>({id:"new"});
        m.run("return"); f.flush();
        const original=mode==="before" || mode==="after";
        assert.equal(f.windows.has(share),!original,mode);
        assert.ok(f.windows.has("unrelated"));
        if(original) {
            f.states.set("11","ACTIVE"); inside(f,"reconcile()"); f.flush();
            assert.equal(f.windows.size,1);
            assert.equal(m.overlays.length,0);
            assert.equal(f.actions.filter(a=>a.type==="POPOUT_WINDOW_CLOSE").length,2);
        }
        f.plugin.stop();
    }
});

test("Return all still covers a request when the share disappears before verification",async()=>{
    const f=fixture(true); await settled(); f.flush();
    const m=inside(f,"model"), tile=m.watched()[0];
    m.run("open",tile);
    f.states.delete("11"); f.flush();
    m.run("return"); f.flush();
    f.states.set("11","ACTIVE");
    f.windows.set(tile.key,fakeWindow()); f.ctx.PopoutWindowStore.listener(); f.flush();
    assert.equal(f.windows.size,0);
    f.plugin.stop();
});

// Mount the actual dialog so a disabled button cannot pass via a direct handler call.
async function withManager(block, testBody) {
    const require=createRequire(resolve(process.env.STREAMWINDOWS_DOM_ROOT,"package.json"));
    const {JSDOM}=require("jsdom");
    const call=new JSDOM('<div id="modal"></div>',{pretendToBeVisual:true});
    const {window}=call, {document}=window;
    globalThis.window=window; globalThis.document=document;
    const React=require("react"), ReactDOM=require("react-dom"), {createRoot}=require("react-dom/client");
    const modal=createRoot(document.getElementById("modal"));
    const shared={React,ReactDOM,useState:React.useState,Modal:({children})=>children};
    const mod={exports:{}};
    compiled.runInNewContext({module:mod,exports:mod.exports,require:id=>{
        if(id==="@webpack/common")return shared;
        if(id==="@components/ErrorBoundary")return ({children})=>children;
        if(id==="./style.css")return {};
        return require(id);
    }});
    const f=fixture(block,new Map(),"Win32",ctx=>{
        Object.assign(ctx,{document,React,ReactDOM,createRoot,...mod.exports});
        for(const name of ["Element","HTMLElement","DocumentFragment","MutationObserver"]) ctx[name]=window[name];
        ctx.openModal=(render,options)=>{
            ctx.requestClose=options.onCloseRequest;
            ctx.afterClose=options.onCloseCallback;
            modal.render(render({onClose:()=>ctx.closeModal()}));
            return "sw";
        };
        ctx.closeModal=()=>{modal.render(null);ctx.afterClose();};
    });
    const m=inside(f,"model"), sync=ReactDOM.flushSync;
    const button=name=>[...document.querySelectorAll("button")].find(b=>
        !b.closest("[inert]") && (b.textContent===name || b.getAttribute("aria-label")===name));
    const click=name=>sync(()=>button(name).click());
    try {
        await settled(); f.flush(); sync(()=>m.openManager());
        await testBody({f,m,sync,button,click,document,window});
    } finally {
        sync(()=>f.plugin.stop()); modal.unmount(); window.close();
        delete globalThis.window; delete globalThis.document;
    }
}
const managerTest=process.env.STREAMWINDOWS_DOM_ROOT ? test : test.skip;

managerTest("pending opens can be canceled from the real manager and the return shortcut",async()=>{
    await withManager(true,({f,m,button,click,sync,document})=>{
        click("Pop out all");
        assert.equal(button("Return all").disabled,false);
        f.ctx.Menu={MenuItem:"button",MenuSeparator:"hr"};
        assert.ok(f.menu("11")["Return All Watched"]);
        click("Return all");
        assert.equal(JSON.parse(m.diagnosticReport()).opening,0);
        for(const tile of m.watched().reverse()) f.windows.set(tile.key,fakeWindow());
        f.ctx.PopoutWindowStore.listener(); sync(f.flush);
        assert.equal(f.windows.size,0);
        click("Pop out all"); click("Cancel");
        assert.equal(JSON.parse(m.diagnosticReport()).opening,1);
        assert.equal(f.press("KeyR",{target:document.createElement("input")}),false);
        sync(()=>assert.equal(f.press("KeyR"),true));
        assert.equal(JSON.parse(m.diagnosticReport()).opening,0);
    });
});

test("canceled opens use arrival time and preserve native reopens and replacements",async()=>{
    for (const mode of ["late","timeout","expired","native","explicit","replacement","changed call"]) {
        const f=fixture(true); await settled(); f.flush();
        const m=inside(f,"model"), tile=m.watched()[0];
        let now=25000;
        f.ctx.Date={now:()=>now};
        m.run("open",tile);
        if (mode==="timeout") f.flush();
        else m.run("return");
        now+=mode==="expired" ? 5001 : 4900;
        if (mode==="native") f.ctx.FluxDispatcher.dispatch({type:"CHANNEL_RTC_POPOUT_PARTICIPANT",participantId:tile.participantId,channelId:"7"});
        if (mode==="explicit") f.plugin.flux.CALL_TILE_POPOUT_WINDOW_OPEN({channelId:"7",participantId:tile.participantId});
        if (mode==="changed call") f.ctx.SelectedChannelStore.getVoiceChannelId=()=>"8";
        f.windows.set(tile.key,fakeWindow()); f.ctx.PopoutWindowStore.listener();
        if (mode==="replacement") f.windows.set(tile.key,fakeWindow());
        now+=120; f.flush();
        assert.equal(f.windows.size,["late","timeout"].includes(mode)?0:1,mode);
        f.plugin.stop();
    }
});

componentTest("layout replacement requires explicit approval for a partial capture", async()=>{
    for(const hidden of ["fullscreen","minimized","closed"]) {
        const f=fixture(); await settled(); f.flush();
        const {model:m,click,button,manager}=renderHarness(f);
        m.openManager(); click("Pop out all"); f.flush();
        m.savePreset("Pair"); const pair=m.profile.presets[0], original=pair.slots;
        const w=f.windows.get(handle("12"));
        if(hidden==="fullscreen") w.document.fullscreenElement={};
        if(hidden==="minimized") w.document.hidden=true;
        if(hidden==="closed") f.windows.delete(handle("12"));
        click("Layouts"); click("Update"); click("Replace layout");
        assert.equal(pair.slots,original);
        assert.ok(manager().some(e=>e.props.role==="alert" && /2.*1/.test(e.props.children)));
        click("Cancel"); assert.equal(pair.slots,original);
        click("Update"); click("Replace layout");
        assert.ok(button("Save fewer windows"));
        click("Save fewer windows");
        assert.equal(pair.slots.length,1);
        assert.equal(pair.slots[0].owner,"11");
        f.plugin.stop();
    }
});

managerTest("layout pixel edits use the current screen and preserve untouched slots", async()=>{
    await withManager(false, async({f,m,click,sync,document,window})=>{
        sync(()=>m.changeSetting("button",false));
        const screen={left:-2560,top:0,width:2560,height:1440};
        const slots=m.template(screen,"Side by side").map((area,i)=>({screen,area,pin:false,owner:String(11+i)}));
        sync(()=>m.savePreset("Desk",slots));
        f.ctx.window.getScreenDetails=async()=>({screens:[fakeWindow().screen]});
        await m.detectDisplays();
        click("Layouts"); click("Edit / rename");
        const boxes=()=>[...document.querySelectorAll("input[type=number]")];
        assert.deepEqual(boxes().map(e=>e.valueAsNumber),[0,0,960,1080]);
        const width=boxes()[2];
        sync(()=>{width.focus();width.value="800";width.dispatchEvent(new window.KeyboardEvent("keydown",{key:"Enter",bubbles:true}));});
        click("Save changes"); click("Apply"); sync(f.flush);
        assert.equal(f.windows.get(handle("11")).outerWidth,800);
        assert.equal(m.profile.presets[0].slots[0].area.left,-1920);
        assert.deepEqual(m.profile.presets[0].slots[1],slots[1]);
    });
});

managerTest("layout drafts survive switching pages and are discarded by Cancel", async()=>{
    await withManager(false,({click,button,document})=>{
        click("Layouts"); click("Design layout"); click("Add custom slot"); click("Add custom slot"); click("Pin");
        click("Streams"); assert.equal(button("Remove slot"),undefined);
        click("Layouts");
        assert.ok(button("Remove slot"));
        assert.equal(document.querySelector('[aria-label="Selected slot"]').value,"1");
        assert.equal(button("Pin").getAttribute("aria-pressed"),"true");
        click("Cancel"); click("Streams"); click("Layouts");
        assert.ok(button("Design layout"));
    });
});

managerTest("resizing a full layout clears its warning and makes the new gap usable", async()=>{
    await withManager(false,({click,document,sync,window})=>{
        click("Layouts"); click("Design layout");
        for(let i=0;i<5;i++) click("Add custom slot");
        const footer=document.querySelector("#vc-stream-windows-manager footer");
        assert.match(footer.textContent,/No room/);
        const width=document.querySelectorAll(".vc-sw-dimensions input")[2];
        width.value=String(Math.floor(width.valueAsNumber/2));
        sync(()=>width.dispatchEvent(new window.FocusEvent("focusout",{bubbles:true})));
        assert.doesNotMatch(footer.textContent,/No room/);
        click("Add custom slot");
        assert.equal(document.querySelector('[aria-label="Selected slot"]').options.length,5);
        assert.doesNotMatch(footer.textContent,/No room/);
    });
});

test("portable display order follows the editor even when the second display was designed first",async()=>{
    const f=fixture(); await settled(); f.flush();
    const m=inside(f,"model");
    for(const origins of [[0,1920],[0,-1920]]) {
        const screens=origins.map(left=>({left,top:0,width:1920,height:1080}));
        f.ctx.window.getScreenDetails=async()=>({screens:screens.map(s=>fakeWindow(s.left).screen)});
        await m.detectDisplays();
        const slots=[1,0].map(i=>({area:screens[i],screen:screens[i],owner:"camera:11",pin:i===1}));
        const text=m.exportLayout(slots);
        assert.doesNotMatch(text,/owner|camera|1920/);
        const result=m.importLayout(text,screens);
        assert.deepEqual(Array.from(result,s=>s.screen.left),[origins[1],0]);
        assert.deepEqual(Array.from(result,s=>s.pin),[true,false]);
    }
    f.plugin.stop();
});

test("early restore, disable and stop undo pending Solo writes only on the original stream",async()=>{
    for(const native of [false,true]) for(const done of ["restore","disable","stop","manual","replacement","refresh"]) {
        const f=fixture(); await settled(); f.flush();
        const {streams,m,voice,connect}=audioFixture(f);
        const stream=streams[1], queue=[];
        if(native) {
            f.ctx.MediaEngineStore.getLocalVolume=()=>100;
            f.ctx.findByProps=()=>({setLocalVolume(){assert.fail("permanent volume write");}});
        }
        stream.setLocalVolume=(id,n)=>{assert.equal(id,"12");queue.push(n);};
        m.mixMode(m.watched()[0]);
        assert.deepEqual(queue,[0]);
        if(done==="refresh") { m.refreshAudio(); assert.ok(m.mixing); }
        if(done==="manual") stream.level=22;
        if(done==="replacement") streams[1]=connect("12",44);
        if(done==="disable") m.changeSetting("audio",false);
        else if(done==="stop") f.plugin.stop();
        else m.restoreMix();
        if(done==="manual" || done==="replacement") {
            assert.deepEqual(queue,[0]);
            assert.equal(streams[1].level,done==="manual"?22:44);
        } else {
            for(const value of queue) stream.level=value;
            assert.equal(stream.level,125,done);
            assert.deepEqual(queue,[0,125]);
        }
        assert.equal(voice.level,85);
        if(done!=="stop") f.plugin.stop();
    }
});

test("delayed first sign-in migrates legacy behavior once and respects saved profiles",async()=>{
    for(const existing of [false,true]) {
        const db=new Map();
        if(existing) db.set("StreamWindows:manager:self",{behavior:{autoTile:false,remember:true}});
        const f=fixture(false,db,"Win32",ctx=>{
            ctx.UserStore.getCurrentUser=()=>null;
            Object.assign(ctx.plugin.settings.store,{autoTile:true,remember:true});
        });
        await settled(); f.flush();
        const m=inside(f,"model");
        const login=async id=>{
            f.ctx.UserStore.getCurrentUser=()=>id?{id}:null;
            inside(f,"reconcile()"); await settled(); f.flush();
        };
        await login("self");
        assert.equal(m.config.autoTile,!existing); assert.equal(m.config.remember,true);
        assert.equal(db.get("StreamWindows:manager:self").behavior.remember,true);
        await login(null); await login("second");
        assert.equal(m.config.autoTile,false); assert.equal(m.config.remember,false);
        f.plugin.stop();
        const restart=fixture(false,db); await settled(); restart.flush();
        assert.equal(inside(restart,"model").config.remember,true);
        restart.plugin.stop();
    }
});

componentTest("Return all remains available when the only window is still mounting during a participant gap",async()=>{
    const f=fixture(); await settled(); f.flush();
    const {model:m,button,click}=renderHarness(f);
    m.openManager();
    m.run("open",m.watched()[0]);
    f.windows.get(handle("11")).document.getElementById=()=>null;
    f.flush();
    f.states.clear(); inside(f,"reconcile()"); f.flush();
    assert.ok(button("Return all") && !button("Return all").props.disabled);
    click("Return all"); f.flush();
    assert.equal(f.windows.size,0);
    f.plugin.stop();
});

managerTest("closing a changed layout from another page asks before discarding it",async()=>{
    await withManager(false,({f,click,button,sync,document})=>{
        click("Layouts"); click("Design layout"); click("Add custom slot"); click("Streams");
        sync(()=>f.ctx.requestClose());
        click("Keep editing");
        assert.ok(button("Remove slot"));
        sync(()=>f.ctx.requestClose());
        click("Discard and close");
        assert.equal(document.querySelector("#vc-stream-windows-manager"),null);
    });
});

// Also exercised by the client compatibility and native packaging jobs.
if (process.env.STREAMWINDOWS_DOM_ROOT) await import("./tests/call.test.mjs");
else test.skip("simulated calls require the React DOM test dependencies (see docs/development.md)");

test("a specific status replaces the temporary storage warning", async () => {
    const f = fixture(false, new Map(), "Win32", ctx => { ctx.DataStore.get = async () => { throw Error("blocked"); }; });
    await settled(); f.flush();
    const m = inside(f, "model");
    assert.equal(inside(f, "readOnly"), true);
    m.openManager();
    assert.match(m.status, /^Local storage unavailable/);
    m.notify("Choose two available videos and try again.");
    assert.equal(m.status, "Choose two available videos and try again.");
    m.clearStatus();
    assert.match(m.status, /^Local storage unavailable/);
    // Never claim a saved default or deleted layout that a restart will undo.
    m.run("open"); f.flush();
    m.saveDefault(m.watched()[0]);
    assert.match(m.status, /temporary/);
    m.savePreset("Pair"); m.remove(m.profile.presets[0]);
    assert.match(m.status, /temporary/);
    f.plugin.stop();
});
test("device profiles and history keep new identifiers out of the default sync store", async () => {
    const local = new Map();
    const shared = new Map([["StreamWindows:manager:self", { opacity: 62 }]]);
    const configure = ctx => {
        ctx.DataStore.createStore = () => local;
        ctx.DataStore.get = async (key, store = shared) => structuredClone(store.get(key));
        ctx.DataStore.update = async (key, fn, store = shared) => store.set(key, structuredClone(fn(store.get(key))));
    };
    const f = fixture(false, shared, "Win32", configure);
    await settled();
    assert.equal(inside(f, "profile.opacity"), 62);
    inside(f, 'profile.opacity = 76; profile.volumes = [{ owner: "11", level: 137 }]; settings.store.remember = true; persist()');
    await settled();
    assert.deepEqual(shared.get("StreamWindows:manager:self"), { opacity: 62 });
    assert.equal(local.get("StreamWindows:manager:self").volumes[0].level, 137);
    f.press("KeyP"); f.flush();
    await settled();
    f.windows.get(handle("11")).screenX += 50;
    f.windows.get(handle("11")).hooks.get("beforeunload")();
    await settled();
    assert.ok(local.get("StreamWindows:v1:self")[handle("11")]);
    assert.equal(shared.has("StreamWindows:v1:self"), false);
    assert.doesNotMatch(JSON.stringify(f.plugin.settings.store), /self|guild:|137/);
    f.plugin.stop();
    const next = fixture(false, shared, "Win32", configure);
    await settled();
    assert.equal(inside(next, "profile.opacity"), 76);
    next.plugin.stop();
});

test("device store errors never redirect profile saves to cloud-synced storage", async () => {
    const shared = new Map();
    const f = fixture(false, shared, "Win32", ctx => {
        ctx.DataStore.createStore = () => { throw Error("Storage blocked"); };
    });
    await settled();
    assert.equal(inside(f, "readOnly"), true);
    inside(f, "persist()");
    assert.equal(shared.size, 0);
    f.plugin.stop();
});

test("Equicord export is desktop-only, isolated and requires an author key", async t => {
    const { exportEquicord } = await import("./scripts/equicord.mjs");
    const { mkdirSync, mkdtempSync, rmSync, symlinkSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const parent = mkdtempSync(resolve(tmpdir(), "sw-export-"));
    t.after(() => rmSync(parent, { recursive: true, force: true }));
    for (const author of [undefined, "nobody", "Name.Invalid", "A]"])
        assert.throws(() => exportEquicord(parent, author), /EquicordDevs/);
    const target = resolve(parent, "target"), link = resolve(parent, "linked");
    mkdirSync(target);
    symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
    assert.throws(() => exportEquicord(link, "FictionalReviewer"), /regular local directory/);
    assert.deepEqual(readdirSync(target), []);
    const folder = exportEquicord(parent, "FictionalReviewer");
    assert.equal(folder, resolve(parent, "streamWindows.discordDesktop"));
    const manifest = readFileSync(new URL("plugin-files.txt", import.meta.url), "utf8").trim().split(/\r?\n/);
    assert.deepEqual(readdirSync(folder).sort(), manifest.sort());
    const entry = readFileSync(resolve(folder, "index.ts"), "utf8");
    assert.match(entry, /authors: \[EquicordDevs\.FictionalReviewer\]/);
    assert.doesNotMatch(entry, /id: 0n/);
    assert.match(readFileSync(resolve(folder, "diagnostics.ts"), "utf8"), /export const releasePage = "";/);
    assert.doesNotMatch(read("index.ts"), /EquicordDevs/);
    for (const name of manifest) {
        const text = readFileSync(resolve(folder, name), "utf8");
        if (name.endsWith(".css")) assert.equal(text, read(name));
        else {
            assert.match(text, /^\/\*\s+\* Vencord, a Discord client mod/);
            assert.match(text, /GPL-3\.0-or-later\n \*\/\n\n\S/);
            assert.equal(text.split("SPDX-License-Identifier:").length, 2);
        }
    }
    assert.throws(() => exportEquicord(parent, "Other"), { code: "EEXIST" });
    assert.equal(readFileSync(resolve(folder, "index.ts"), "utf8"), entry);
});

for (const cold of [true, false]) test("unresolved legacy login stays with A on " + (cold ? "cold restart" : "account switch"), async () => {
    const db = new Map();
    let resume;
    const firstRead = new Promise(resolve => { resume = resolve; });
    let f = fixture(false, db, "Win32", ctx => {
        ctx.plugin.settings.store.autoOpen = true;
        ctx.DataStore.get = async key => key === "StreamWindows:manager:self" ? firstRead : db.get(key);
    });
    assert.equal(inside(f, "model.config.autoOpen"), false);
    if (cold) {
        f.plugin.stop();
        const mirror = { ...f.plugin.settings.store };
        f = fixture(false, db, "Win32", ctx => {
            ctx.UserStore.getCurrentUser = () => ({ id: "second" });
            Object.assign(ctx.plugin.settings.store, mirror);
        });
    } else {
        f.ctx.UserStore.getCurrentUser = () => ({ id: "second" });
        inside(f, "loadProfile()");
    }
    await settled();
    resume(undefined);
    await settled();
    assert.equal(inside(f, "model.config.autoOpen"), false);
    assert.ok(!db.get("StreamWindows:manager:second")?.behavior.autoOpen);
    f.ctx.DataStore.get = async key => db.get(key);
    f.ctx.UserStore.getCurrentUser = () => ({ id: "self" });
    inside(f, "loadProfile()");
    await settled();
    assert.equal(inside(f, "model.config.autoOpen"), true);
    assert.equal(db.get("StreamWindows:manager:self")?.behavior.autoOpen, true);
    assert.equal(f.plugin.settings.store.legacyRetry, "");
    f.plugin.stop();
});
