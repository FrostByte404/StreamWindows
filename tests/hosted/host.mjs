import * as React from "react";
import * as ReactDOM from "react-dom";
import { createRoot } from "react-dom/client";
import { dispatcher, fictionalCall, share } from "../fictional.mjs";

export { React, ReactDOM, createRoot };
export const { useState } = React;
export const Button = "button";
export const Modal = ({ children }) => children;
export default Modal;
export const Menu = { MenuItem: "div", MenuSeparator: "hr" };
export const findGroupChildrenByChildId = (id, list) => list.find(x => x.props.id === id);
export const Settings = { plugins: {} };
export const definePluginSettings = opts => ({
    store: Object.fromEntries(Object.entries(opts).map(([k, v]) => [k, v.default]))
});

export const windows = new Map(), errors = [];
export const call = fictionalCall({ shares: ["11"], cameras: ["11"], audio: "gain", windows });
const { db, state, popped, engine, states } = call;
states.set("99", "UNWATCHED");
export const { user: UserStore, channel: SelectedChannelStore, rtc: ChannelRTCStore,
    streaming: ApplicationStreamingStore, popouts: PopoutWindowStore } = call;
export const { MediaEngineStore, findByProps } = engine;
export const PopoutActions = undefined;
export const showNotification = async ({ body }) => { state.notifications.push(body); };
export const createStore = () => db;
export const get = async key => db.get(key);
export const update = async (key, fn) => db.set(key, structuredClone(fn(db.get(key))));

let dialog;
export let model;
const modal = createRoot(document.getElementById("modal"));
export function openModal(render, options) {
    if (dialog) throw Error("Duplicate manager");
    dialog = options;
    const element = render({ onClose: options.onCloseRequest });
    model = element.props.model;
    modal.render(element);
    return "sw";
}
export function closeModal() {
    modal.render(null);
    dialog.onCloseCallback();
    dialog = undefined;
}
export function dismiss() { dialog.onCloseRequest(); }

// Render locally generated frames. No microphone, screen or camera capture.
const sources = new Map();
function source(id) {
    if (sources.has(id)) return sources.get(id);
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext("2d");
    let n = 0;
    const ticks = [];
    const timer = setInterval(() => {
        ticks.push(performance.now());
        if (ticks.length > 1200) ticks.shift();
        ctx.fillStyle = id.startsWith("guild:") ? "#22885a" : "#2266bb";
        ctx.fillRect(0, 0, 320, 180);
        ctx.fillStyle = "rgb(" + (n++ * 11 % 240) + ",160,130)";
        ctx.fillRect(0, 0, 64, 64);
        ctx.fillStyle = "white";
        ctx.font = "24px monospace";
        ctx.fillText(id + "  " + n, 72, 100);
    }, 60);
    const item = { timer, ticks, stream: canvas.captureStream(20) };
    sources.set(id, item);
    return item;
}
export const feedTicks = id => source(id).ticks;
export function stopVideo() {
    for (const { stream, timer } of sources.values()) {
        clearInterval(timer);
        for (const track of stream.getTracks()) track.stop();
    }
    sources.clear();
}
function play(video, id) {
    video.muted = true;
    video.srcObject = source(id).stream;
    void video.play().catch(error => { if (video.isConnected) throw error; });
}
export function view() {
    const grid = document.createElement("div");
    grid.className = "callContainer_fixture";
    for (const id of [...states.keys()].map(share).concat(state.cameras)) {
        if (popped.has(id)) continue;
        const tile = document.createElement("div");
        tile.dataset.seleniumVideoTile = id;
        tile.innerHTML = "<div><video></video></div>";
        grid.append(tile);
        if (id !== share("99")) play(tile.querySelector("video"), id);
    }
    document.querySelector("main").replaceChildren(grid);
}
export const FluxDispatcher = {};
export function connect(plugin) {
    FluxDispatcher.dispatch = dispatcher({
        ...call, errors, windows, timers: window, view,
        requested: action => plugin.flux[action.type](action),
        open(key, id) {
            const w = window.open("about:blank", key, "popup=yes,width=520,height=340");
            if (!w) throw Error("Blocked fixture popout");
            const doc = w.document;
            doc.body.innerHTML = '<div id="app-mount"><div data-popout-root><video></video></div></div>';
            play(doc.querySelector("video"), id);
            windows.set(key, { w, doc, pinned: false });
        },
        close: win => win.w.close()
    });
    view();
    plugin.start();
}
