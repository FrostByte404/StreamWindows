// Node 24. Offline tests load the actual TypeScript entry with fake Discord stores.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import vm from "node:vm";

const code = stripTypeScriptTypes(readFileSync(new URL("./streamWindows/index.ts", import.meta.url), "utf8"))
    .replace(/^import .*;$/gm, "").replace("export default definePlugin", "globalThis.plugin = definePlugin");
const key = id => "guild:1:7:" + id;
const handle = id => "DISCORD_CALL_TILE_POPOUT_7_" + key(id);
function fakeWindow(left = -1920) {
    const hooks = new Map(), handles = new Set(), styles = new Set();
    const mount = {
        async requestFullscreen(options) {
            w.fullscreenOptions = options;
            w.document.fullscreenElement = mount;
            hooks.get("fullscreenchange")?.();
        }
    };
    const w = {
        hooks, handles, styles, innerWidth: 854, outerWidth: 854, outerHeight: 480, screenX: left, screenY: 0,
        addEventListener(k, f) { hooks.set(k, f); },
        removeEventListener(k) { hooks.delete(k); },
        screen: { availLeft: left, availTop: 0, availWidth: 1920, availHeight: 1080 },
        document: {
            head: { appendChild(s) { styles.add(s); } },
            body: { appendChild(s) { handles.add(s); } },
            getElementById(id) { return id === "app-mount" ? mount : null; },
            async exitFullscreen() { this.fullscreenElement = null; hooks.get("fullscreenchange")?.(); },
            createElement() { return { remove() { styles.delete(this); handles.delete(this); } }; },
            addEventListener(k, f) { hooks.set(k, f); },
            removeEventListener(k) { hooks.delete(k); }
        },
        resizeTo(w, h) { this.outerWidth = w; this.outerHeight = h; this.size = [w, h]; },
        moveTo(x, y) { this.screenX = x; this.screenY = y; this.xy = [x, y]; }
    };
    return w;
}
function fixture(block = false, db = new Map(), platform = "Win32") {
    const intervals = new Map();
    const actions = [], messages = [], timers = new Map(), windows = new Map(), popped = new Set();
    const states = new Map([["11", "ACTIVE"], ["12", "PAUSED"], ["13", "ENDED"], ["14", "FAILED"],
        ["15", "CONNECTING"], ["self", "ACTIVE"], ["other", "ACTIVE"], ["16", null]]);
    const participants = [...states.keys()].map(ownerId => ({
        id: key(ownerId), stream: { ownerId, channelId: ownerId === "other" ? "99" : "7" }
    }));
    let listener, next = 0;
    class HTMLElement { closest() { return false; } }
    const ctx = {
        IS_DISCORD_DESKTOP: true, HTMLElement, console, navigator: { platform },
        window: {
            screen: fakeWindow(0).screen,
            setInterval(fn) { intervals.set(++next, fn); return next; },
            clearInterval(id) { intervals.delete(id); },
            setTimeout(fn) { timers.set(++next, fn); return next; },
            clearTimeout(id) { timers.delete(id); },
            addEventListener(event, fn) { assert.equal(event, "keydown"); listener = fn; },
            removeEventListener(event, fn) { assert.equal(listener, fn); listener = null; }
        },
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
    return { plugin, ctx, windows, press, menu, actions, messages, timers, states, popped, flush, db, intervals };
}

test("single popout targets only the chosen watched tile and avoids duplicating the native item", () => {
    const f = fixture();
    assert.equal(f.menu("11", true)["Pop Out This Stream"], undefined);
    assert.deepEqual(f.menu("self"), {});
    assert.deepEqual(f.menu("16"), {});
    f.menu("12")["Pop Out This Stream"](); f.flush();
    assert.deepEqual([...f.windows.keys()], [handle("12")]);
    f.menu("12")["Return This Stream"]();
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
    f.press("KeyR");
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
    assert.equal(w.styles.size, 1);
    const css = [...w.styles][0].textContent;
    assert.match(css, /titleBar_.*\{\s*display: flex !important/);
    assert.match(css, /margin: 8px 8px 0/);
    assert.match(css, /-webkit-app-region: drag/);
    assert.match(css, /winButton.*\{\s*-webkit-app-region: no-drag/);
    assert.match(css, /html:has\(\[data-popout-root\].*titleBar_.*\) #vc-stream-windows-grip \{ display: none/);
    assert.doesNotMatch(css, /data-sw-reveal|:hover/);
    assert.equal(chat.styles.size, 0);
    assert.equal(chat.handles.size, 0);
    assert.equal(w.hooks.has("mousemove"), false);
    assert.equal(w.hooks.has("mouseleave"), false);
    assert.equal(w.hooks.has("resize"), false);
    f.plugin.stop();
    f.flush();
    assert.equal(w.handles.size, 0);
    assert.equal(w.styles.size, 0);
    assert.equal(w.hooks.size, 0);
    assert.equal(f.db.size, 0);
});
test("compact mode supplies an independent, inset drag handle", () => {
    const f = fixture();
    f.plugin.settings.store.borderless = true;
    f.plugin.settings.store.compactBar = true;
    f.press("KeyP"); f.flush();
    const w = f.windows.get(handle("11"));
    const css = [...w.styles][0].textContent;
    assert.match(css, /titleBar_.*\{\s*display: none !important/);
    assert.equal([...w.handles][0].id, "vc-stream-windows-grip");
    assert.match(css, /#vc-stream-windows-grip \{\s*position: fixed; top: 12px;[^}]+app-region: drag/);
    assert.doesNotMatch(css, /html:has\(\[data-popout-root\].*titleBar_.*\) #vc-stream-windows-grip/);
    f.plugin.stop();
    assert.equal(w.handles.size, 0);
});
test("borderless off leaves Discord's own bar and behavior untouched", () => {
    const f = fixture();
    f.plugin.settings.store.compactBar = true;
    f.press("KeyP"); f.flush();
    const w = f.windows.get(handle("11"));
    assert.equal(w.handles.size + w.styles.size + w.hooks.size, 0);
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
    assert.match([...w.styles][0].textContent, /html:has\(:fullscreen\).*titleBar_.*html:has\(:fullscreen\) #vc-stream-windows-grip \{ display: none/);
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

// A small DOM substitute exercises the manager callbacks without requiring Discord.
class ElementStub {
    constructor(tag) {
        this.tagName = tag.toUpperCase();
        this.children = [];
        this.style = {};
        this.scrollTop = 0;
        this.attrs = {};
    }
    setAttribute(name, v) { this.attrs[name] = v; }
    appendChild(child) { child.remove(); child.parentElement = this; this.children.push(child); return child; }
    append(...nodes) { for (const node of nodes) this.appendChild(node); }
    attachShadow() { return this.shadow = this.appendChild(new ElementStub("root")); }
    replaceChildren() { this.children = []; }
    remove() {
        if (!this.parentElement) return;
        this.parentElement.children = this.parentElement.children.filter(x => x !== this);
        this.parentElement = null;
    }
    all() { return [this, ...this.children.flatMap(c => c.all())]; }
    querySelector(selector) {
        return selector === "button.active" ? this.all().find(e => e.tagName === "BUTTON" && e.className === "active") : null;
    }
    focus() { this.focused = true; }
    showModal() { this.open = true; }
    close() { this.open = false; this.onclose(); }
}
test("manager tabs, preset editor, button, shortcut recording and cleanup",async()=>{
    const f=fixture();
    const body=new ElementStub("body");
    f.ctx.document={createElement:name=>new ElementStub(name),body,querySelector:()=>null};
    await settled();
    const find=(selector)=>body.all().find(selector);
    const button=name=>find(e=>e.tagName==="BUTTON" && e.textContent===name);
    const click=name=>{const b=button(name); assert.ok(b,"missing "+name); b.onclick({stopPropagation(){}});};
    click("Streams");
    assert.ok(find(e=>e.open));
    click("Pop out all"); f.flush();
    click("Pin");click("Set default");
    click("Layouts");
    const name=find(e=>e.type==="text");name.value="<b>Game</b>";
    click("Save current");
    assert.ok(find(e=>e.textContent==="<b>Game</b>"));
    click("Apply");
    for(const tab of ["General","Appearance","Windows","Automation","Audio","Advanced","Shortcuts"]) {
        click(tab);assert.ok(find(e=>e.tagName==="H2"));
    }
    click("Ctrl+Alt+M");
    assert.ok(button("Press keys…").focused);
    const dialog=find(e=>e.tagName==="DIALOG");
    dialog.onkeydown({key:"L",code:"KeyL",ctrlKey:true,shiftKey:true,preventDefault(){},stopPropagation(){}});
    assert.ok(button("Ctrl+Shift+L"));
    click("Close");
    assert.equal(f.press("KeyM"),false);
    assert.equal(f.press("KeyL",{shiftKey:true,altKey:false}),true);
    click("Return all");
    assert.equal(f.windows.size,0);
    f.plugin.stop();
    assert.equal(body.children.length,0);
    assert.equal(f.intervals.size,0);
    assert.deepEqual(f.messages,[]);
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
test("floating controls attach to the fullscreen mount and are removed when stopped",async()=>{
    const f=fixture();await settled();f.press("KeyP");
    const mount=new ElementStub("div");
    for(const w of f.windows.values()){
        w.document.getElementById=()=>mount;
        w.document.createElement=name=>new ElementStub(name);
    }
    inside(f,"profile.options.floating=true");f.flush();
    assert.equal(mount.children.length,2);
    assert.ok(mount.all().some(e=>e.textContent==="Fullscreen"));
    f.plugin.stop();assert.equal(mount.children.length,0);
});

test("Mac shortcuts, native title buttons and popout fullscreen", async () => {
    const f = fixture(false, new Map(), "MacIntel");
    const modifiers = { altKey: false, metaKey: true };
    f.plugin.settings.store.borderless = true;
    assert.equal(inside(f, 'keyLabel(profile.keys.manager)'), "Control+Command+M");
    assert.equal(f.press("KeyM", modifiers), true);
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
