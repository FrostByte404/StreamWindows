// Node 24. Offline tests load the actual TypeScript entry with fake Discord stores.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import vm from "node:vm";

const read = file => readFileSync(new URL("./streamWindows/" + file, import.meta.url), "utf8");
const code = ["layout.ts", "index.ts"].map(f => stripTypeScriptTypes(read(f))
    .replace(/^import .*;$/gm, "").replace(/^export function /gm, "function ")
    .replace("export default definePlugin", "globalThis.plugin = definePlugin")).join("\n");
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
function fixture(block = false, db = new Map(), platform = "Win32", beforeStart = () => {}) {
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
        IS_DISCORD_DESKTOP: true, HTMLElement, console, AbortController, navigator: { platform },
        window: {
            screen: fakeWindow(0).screen,
            setInterval(fn) { intervals.set(++next, fn); return next; },
            clearInterval(id) { intervals.delete(id); },
            setTimeout(fn) { timers.set(++next, fn); return next; },
            clearTimeout(id) { timers.delete(id); },
            addEventListener(event, fn) { if(event==="keydown") listener=fn; else events.set(event,fn); },
            removeEventListener(event, fn) { if(event!=="keydown") return events.delete(event); assert.equal(listener, fn); listener = null; }
        },
        ServerListRenderPosition: { Above: 0 },
        addServerListElement(position, fn) { assert.equal(position,0);ctx.rail=fn; },
        removeServerListElement(position, fn) { assert.equal(fn,ctx.rail);ctx.rail=null; },
        Manager: "Manager", StreamSurface: "StreamSurface",
        openModal(fn, options) {
            assert.ok(!ctx.modal);
            ctx.modal=fn({onClose:()=>ctx.closeModal("sw")});
            ctx.afterClose=options.onCloseCallback;
            return "sw";
        },
        closeModal(id) { assert.equal(id,"sw");ctx.modal=null;ctx.afterClose(); },
        definePlugin: p => p, OptionType: { BOOLEAN: 1 },
        definePluginSettings: opts => ({ store: Object.fromEntries(Object.entries(opts).map(([k,v]) => [k, v.default])) }),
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
        React: { createElement: (type, props) => ({ type, props }) }, Menu: { MenuItem: 1, MenuSeparator: 2 },
        findGroupChildrenByChildId: (id, list) => list.find(x => x.props?.id === id)
    };
    vm.runInNewContext(code, ctx);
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
    f.press("KeyP"); f.plugin.stop(); f.flush();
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
    assert.equal(f.ctx.rail,null);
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
    f.ctx.c=c;
    assert.equal(inside(f,'scopedAudio(watched()[0],[{...c,context:"default"}])'),undefined);
    assert.equal(inside(f,'scopedAudio(watched()[0],[c,c])'),undefined);
    assert.equal(inside(f,'scopedAudio(watched()[1],[c])'),undefined);
    inside(f,'scopedAudio(watched()[0],[c]).set(240)');
    assert.deepEqual(writes,[["11",200]]);
    f.ctx.findByProps=()=>({getMediaEngine:()=>({eachConnection(fn){fn(c);}})});
    inside(f,'profile.options.audio=true;mute(watched()[0])');
    c.getLocalVolume=()=>0;inside(f,'mute(watched()[0])');
    assert.deepEqual(writes.slice(-2),[["11",0],["11",88]]);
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
test("Mac shortcuts, native title buttons and popout fullscreen", async () => {
    const f = fixture(false, new Map(), "MacIntel");
    const modifiers = { altKey: false, metaKey: true };
    f.plugin.settings.store.borderless = true;
    assert.equal(inside(f, 'keyLabel(profile.keys.manager)'), "Control+Command+M");
    assert.equal(f.press("KeyM", modifiers), true);
    f.ctx.closeModal("sw");
    assert.equal(f.press("KeyM", { ...modifiers, ctrlKey: false }), false);
    assert.equal(f.press("KeyP"), false);
    assert.equal(f.press("KeyP", modifiers), true);
    f.flush();
    const w = f.windows.get(handle("11"));
    assert.equal(w.hooks.has("click"), false);
    assert.equal(trigger(w, "keydown", { code: "KeyF", ctrlKey: true, metaKey: true }), false);
    assert.equal(trigger(w, "keydown", { code: "Enter", ctrlKey: true, metaKey: true }), true);
    await settled();
    assert.ok(w.document.fullscreenElement);
    assert.equal(trigger(w, "keydown", { key: "Escape" }), true);
    await settled();
    assert.equal(w.document.fullscreenElement, null);
    assert.equal(f.press("KeyG", modifiers), true);
    assert.deepEqual(w.xy, [-1920, 0]);
    assert.equal(f.press("KeyH", modifiers), true);
    assert.deepEqual(w.xy, [16, 16]);
    assert.equal(f.press("KeyR", modifiers), true);
    f.flush(); // Clients without flushSync close after the portal commit.
    assert.equal(f.windows.size, 0);
    f.plugin.stop();
});
test("Mac shortcut recording preserves existing custom bindings", async () => {
    const f = fixture(false, new Map(), "MacArm64");
    await settled();
    assert.equal(inside(f, 'binding("manager",{code:"KeyJ",altKey:true,metaKey:true})'), "");
    assert.equal(inside(f, 'keyLabel(profile.keys.manager)'), "Option+Command+J");
    const g = fixture(false, f.db, "MacIntel");
    await settled();
    assert.equal(g.press("KeyJ", { ctrlKey: false, metaKey: true }), true);
    assert.equal(g.press("KeyM", { altKey: false, metaKey: true }), false);
    f.plugin.stop(); g.plugin.stop();
});
test("installer separates macOS data and POSIX commands from Windows commands", async () => {
    const { dataFolder, toolArgs } = await import("./installer.mjs");
    const { join } = await import("node:path");
    assert.equal(dataFolder("darwin", "/Users/Test User", "ignored"), join("/Users/Test User", "Library", "Application Support", "StreamWindows"));
    assert.equal(dataFolder("win32", "user", "local"), join("local", "StreamWindows"));
    for (const task of ["install", "build", "inject"]) {
        assert.deepEqual(toolArgs("pnpm", [task], false), ["pnpm", [task]]);
        assert.deepEqual(toolArgs("pnpm", [task], true)[1], ["/d", "/c", "pnpm", task]);
    }
    assert.deepEqual(toolArgs("npm", ["install"], true)[1], ["/d", "/c", "npm.cmd", "install"]);
    assert.deepEqual(toolArgs("npm", ["install"], false), ["npm", ["install"]]);
});

test("React migration contains no direct element edits, shadow roots or HTML injection", () => {
    for (const file of ["index.ts", "ui.tsx", "layout.ts"]) {
        const text = read(file).replaceAll("React.createElement", "");
        assert.doesNotMatch(text, /\.(?:createElement|appendChild|prepend|replaceChildren|insertBefore|insertAdjacentHTML|attachShadow|removeChild|setAttribute|classList|innerHTML|outerHTML|textContent)\b|dangerouslySetInnerHTML|\.style\s*[.=]/);
    }
});
test("manager is a single Discord modal and disabling releases listeners and timers", async () => {
    const f=fixture(); await settled(); f.flush();
    assert.equal(f.intervals.size,0);
    assert.equal(f.ctx.rail().type,"StreamSurface");
    const model=f.ctx.rail().props.model;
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
    assert.equal(f.ctx.rail,null);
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
    const m=f.ctx.rail().props.model, t=m.watched()[0];
    f.ctx.PopoutWindowStore.getIsAlwaysOnTop=k=>k===t.key;
    assert.equal(m.isPinned(t),true);
    f.plugin.stop();
    const count=f.actions.length;
    m.act(()=>m.setPin(t,false));
    assert.equal(f.actions.length,count);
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
const compiled = compileViews();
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

function renderHarness(f) {
    const state=new Map();
    let path, idx, mounted;
    const jsx=(type,props,key)=>({type,props,key});
    const runtime={jsx,jsxs:jsx,Fragment:"fragment"};
    const hooks={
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
    vm.runInNewContext(compiled,{module:mod,exports:mod.exports,require:id=>{
        assert.ok(id in modules,"Unknown import "+id);return modules[id];
    }});
    Object.assign(f.ctx,mod.exports);
    const model=f.ctx.rail().props.model;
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
    const surface=()=>render(f.ctx.rail());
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
    const button=name=>manager().find(el=>el.type==="button"&&(el.props.children===name ||
        (Array.isArray(el.props.children) && el.props.children.includes(name))));
    const click=name=>{const b=button(name);assert.ok(b,"Missing "+name);b.props.onClick();};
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
    for(const tab of ["General","Appearance","Windows","Automation","Audio","Advanced","Shortcuts"]){
        click(tab);assert.ok(manager().some(e=>e.type==="h2"&&e.props.children===tab));
    }
    click("Ctrl+Alt+M");
    button("Press keys…").props.onKeyDown({key:"L",nativeEvent:{code:"KeyL",ctrlKey:true,shiftKey:true},preventDefault(){},stopPropagation(){}});
    assert.ok(button("Ctrl+Shift+L"));
    click("Streams");click("Return all");f.flush();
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
    nodes.find(n=>n.props.children==="Pin").props.onClick();
    assert.equal(f.actions.at(-1).key,handle("11"));
    nodes.find(n=>n.props.children==="Return").props.onClick();
    f.flush();
    assert.equal(surface().filter(n=>n.type==="portal").length,1);
    assert.equal(f.windows.size,1);
    f.plugin.stop();
});

test("template boundaries cover an odd-sized display above and left of the primary", async () => {
    const f=fixture(); await settled();
    const m=f.ctx.rail().props.model;
    const screen={left:-1921,top:-1081,width:1921,height:1081};
    for (const [name,count] of Object.entries({"Side by side":2,"Vertical stack":2,"Four-grid":4,
        "One large + two small":3,Ultrawide:3,Single:1})) {
        const rectangles=m.template(screen,name);
        assert.equal(rectangles.length,count);
        assert.equal(rectangles.reduce((n,a)=>n+a.width*a.height,0),1921*1081);
        rectangles.forEach((a,i)=>{
            assert.ok(a.left>=screen.left && a.top>=screen.top && a.left+a.width<=0 && a.top+a.height<=0);
            for(const b of rectangles.slice(i+1)) assert.ok(a.left+a.width<=b.left || b.left+b.width<=a.left
                || a.top+a.height<=b.top || b.top+b.height<=a.top);
        });
    }
    f.plugin.stop();
});

test("portable layouts omit identity, remap sizes, and reject invalid inputs",async()=>{
    const f=fixture(); await settled();
    const m=f.ctx.rail().props.model;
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
    const m=f.ctx.rail().props.model,w=f.windows.get(handle("11"));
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
    const m=f.ctx.rail().props.model;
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
    const m=f.ctx.rail().props.model;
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
    const m=f.ctx.rail().props.model,[a,b]=m.watched();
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
    const m=f.ctx.rail().props.model,[a,b]=m.watched();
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
    click("Audio");click("Save level");assert.equal(model.profile.volumes.length,1);
    click("Solo");assert.equal(streams[1].level,0);click("Restore mix");assert.equal(streams[1].level,125);
    click("Mute all streams");assert.equal(streams[0].level,0);click("Restore mix");
    manager().find(e=>e.props["aria-label"]==="Volume for Stream 11").props.onChange({currentTarget:{valueAsNumber:58}});
    assert.equal(streams[0].level,58);click("Reset");assert.equal(streams[0].level,100);
    click("Forget level");assert.equal(model.profile.volumes.length,0);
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
    const m=f.ctx.rail().props.model;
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
    const f=fixture();await settled();const m=f.ctx.rail().props.model;
    let calls=0;
    f.ctx.fetch=async(url,options)=>{
        calls++;
        assert.equal(url,"https://api.github.com/repos/FrostByte404/StreamWindows/releases/latest");
        assert.equal(options.credentials,"omit");
        return {ok:true,json:async()=>({tag_name:"v1.12.0"})};
    };
    f.flush();m.openManager();assert.equal(calls,0);
    await Promise.all([m.checkUpdates(),m.checkUpdates()]);
    assert.equal(calls,1);assert.match(m.updateStatus,/Update available.*1.12.0/);
    assert.match(inside(f,'releaseStatus("v1.1.1")'),/latest stable/);
    assert.match(inside(f,'releaseStatus("v0.99.0")'),/Latest stable release/);
    assert.throws(()=>inside(f,'releaseStatus("v1.0.1-alpha")'));
    f.ctx.fetch=async()=>{throw Error("offline");};
    await m.checkUpdates();assert.match(m.updateStatus,/manually/);
    assert.equal(m.checking,false);assert.equal(f.timers.size,0);f.plugin.stop();
});

test("stopping a plugin during an update check aborts the request",async()=>{
    const f=fixture();await settled();const m=f.ctx.rail().props.model;
    f.ctx.fetch=(_url,{signal})=>new Promise((_,reject)=>signal.addEventListener("abort",()=>reject(Error("cancelled"))));
    const pending=m.checkUpdates();assert.equal(m.checking,true);
    f.plugin.stop();await pending;assert.equal(m.updateStatus,"");assert.equal(f.timers.size,0);
});

componentTest("diagnostic export contains counts without user IDs, names or layout coordinates",async()=>{
    const f=fixture();await settled();const {model,click,manager}=renderHarness(f);
    model.openManager();f.press("KeyP");click("Pop out all");f.flush();
    model.savePreset("Private test name");model.profile.volumes.push({owner:"123456789012345678",level:144});
    click("Advanced");click("Preview report");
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
        const m=f.ctx.rail().props.model;m.openManager();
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
    const m=f.ctx.rail().props.model;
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
    const m=f.ctx.rail().props.model;
    for(const read of [()=>[{} ,{stream:{}}],()=>{throw Error("private account information");}]){
        f.ctx.ChannelRTCStore.getStreamParticipants=read;
        m.recheck();f.flush();
        assert.equal(m.watched().length,0);
        assert.ok(m.health.includes("stream data"));
        assert.doesNotMatch(m.diagnosticReport(),/private account information/);
    }
    f.plugin.stop();
});

test("missing popout store or account store does not crash startup or shutdown",async()=>{
    for(const store of ["PopoutWindowStore","UserStore","SelectedChannelStore","FluxDispatcher"]){
        const f=fixture(false,new Map(),"Win32",ctx=>{ctx[store]=undefined;});
        await settled();f.flush();
        const m=f.ctx.rail().props.model;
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
    const m=f.ctx.rail().props.model;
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

test("Match video shape ignores launch changes and asynchronous resize feedback",async()=>{
    const f=fixture();await settled();
    const m=f.ctx.rail().props.model;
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
    const m=f.ctx.rail().props.model;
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
    const m=f.ctx.rail().props.model;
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
    model.openManager();click("Audio");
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
    const m = f.ctx.rail().props.model, [a] = m.watched();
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
    const m = f.ctx.rail().props.model;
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
    const m = f.ctx.rail().props.model;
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
    manager(); assert.equal(scans, 1);
    model.changeSetting("aspect", true); model.changeSetting("autoTile", true); f.flush();
    inside(f, "globalThis.reads=0; globalThis.oldBounds=bounds; bounds=w=>{reads++;return oldBounds(w)}; reconcile()");
    assert.equal(f.ctx.reads, 0); assert.notEqual(inside(f, "period"), 260);
    f.plugin.stop();
});

test("manager fullscreen is undone on stop, external fullscreen is preserved", async () => {
    const f = fixture(); await settled();
    f.press("KeyP"); f.flush();
    const [w, other] = f.windows.values(), external = other.document.fullscreenElement = {};
    await f.ctx.rail().props.model.fullscreen(w);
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
    assert.ok(manager().some(e => e.props.children === "Fullscreen"));
    click("Fullscreen"); await settled();
    assert.equal(active, true);
    const controls = surface().find(e => e.props.className === "vc-sw-controls");
    controls.props.onPointerEnter();
    assert.equal(surface().find(e => e.props.className === "vc-sw-controls").props["data-visible"], true);
    controls.props.onPointerLeave();
    assert.equal(surface().find(e => e.props.className === "vc-sw-controls").props["data-visible"], false);
    assert.equal(model.expanded(w), false);
    f.plugin.stop(); await settled(); assert.equal(active, false);
});

test("native helper authenticates the opener, rejects ambiguous or replaced children and uses the third display", async () => {
    const session = {}, mainFrame = { origin: "https://discord.com" };
    const sender = { session, mainFrame, isDestroyed: () => false, on() {} };
    const event = { sender, senderFrame: mainFrame };
    let rect = { x: 0, y: 0, width: 800, height: 450 }, active = false;
    const child = {
        webContents: { session, opener: mainFrame, mainFrame: { ...mainFrame, name: handle("11") }, isDestroyed: () => false },
        id: 34, isDestroyed: () => false, isMaximized: () => false, isMinimized: () => false,
        setBounds(a) { rect = a; }, getBounds: () => rect,
        once(name, fn) { this[name] = fn; }, removeListener() {}, focus() {},
        isFullScreen: () => active, setFullScreen(full) { active = full; this[full ? "enter-full-screen" : "leave-full-screen"](); }
    };
    const windows = [child, { ...child, id: 35, webContents: { ...child.webContents, opener: {} } }];
    const displays = [0,1920,-1920].map((x,id) => ({ id, workArea: { x, y: 0, width: 1920, height: 1080 } }));
    const ctx = { BrowserWindow: { getAllWindows: () => windows }, setTimeout, clearTimeout,
        screen: { getAllDisplays: () => displays, getDisplayMatching: () => displays[2], getDisplayNearestPoint: () => displays[2] } };
    vm.runInNewContext(stripTypeScriptTypes(read("native.ts")).replace(/^import .*;$/gm, "").replace(/^export /gm, ""), ctx);
    assert.equal(ctx.snapshot(event, [handle("11")]).windows[0].id, 34);
    assert.throws(() => ctx.snapshot({ ...event, senderFrame: {} }, []));
    assert.equal(await ctx.move(event, handle("11"), 34, 2), true);
    assert.equal(rect.x, -1360);
    await assert.rejects(ctx.fullscreen(event, handle("11"), 35, true));
    assert.equal(await ctx.fullscreen(event, handle("11"), 34, true), true);
    assert.equal(await ctx.fullscreen(event, handle("11"), 34, false), false);
    windows.push({ ...child, id: 36 });
    await assert.rejects(ctx.move(event, handle("11"), 34, 0));
    assert.equal(ctx.snapshot(event, [handle("11")]).windows.length, 0);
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
    const slots = model.currentSlots();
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
    const m = f.ctx.rail().props.model;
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
    click("Audio");
    assert.equal(manager().filter(e => e.props.children === "Save level").length, 2);
    f.plugin.stop();
});

test("camera discovery failures leave watched shares and the stream menu available", async () => {
    const f = fixture(); await settled();
    const m = f.ctx.rail().props.model;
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
    const m = f.ctx.rail().props.model, people = [camera("11")];
    f.ctx.ChannelRTCStore.getVideoParticipants = () => people;
    m.changeSetting("autoOpen", true); f.flush(); assert.equal(f.windows.size, 0);
    m.changeSetting("autoCameras", true); f.flush(); assert.equal(f.windows.size, 0);
    people.push(camera("12")); inside(f,"reconcile()"); f.flush();
    assert.deepEqual([...f.windows.keys()],[cameraHandle("12")]);
    m.run("return"); f.flush(); inside(f,"reconcile()"); f.flush();
    assert.equal(f.windows.size, 0);
    f.plugin.stop();
});


componentTest("v1.1.1 reports the release version in the manager and diagnostics", async () => {
    const f = fixture(); await settled(); f.flush();
    const {model, manager} = renderHarness(f);
    model.openManager();
    const footer = manager().find(el => el.type === "footer").props.children;
    assert.match(footer, /StreamWindows 1\.1\.1/);
    assert.doesNotMatch(footer, /test build/i);
    const data = JSON.parse(model.diagnosticReport());
    assert.equal(data.build, "SW_RENDERER_111_RELEASE");
    assert.ok(!("testBuild" in data));
    f.plugin.stop();
});
