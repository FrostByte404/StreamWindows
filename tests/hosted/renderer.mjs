import plugin from "clientPlugin";
import { share, windowKey } from "../fictional.mjs";
import { call, connect, dismiss, errors, feedTicks, model, stopVideo, view, windows } from "./host.mjs";
import { checkMix, checkShare, longestStall, originalGains } from "./contract.mjs";

const { state, states, rtc, engine } = call;
const stream = windowKey(share("11")), camera = windowKey("11");
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, message) {
    for (let i = 0; i < 100; i++) {
        if (check()) return;
        await wait(50);
    }
    throw Error(message);
}
const card = (label = "Stream 11") => [...document.querySelectorAll(".vc-sw-row strong")]
    .find(n => n.textContent === label)?.closest(".vc-sw-card");
const button = (label, root) => [...root.querySelectorAll("button")].find(b =>
    !b.disabled && !b.closest("[inert]") && (b.textContent === label || b.getAttribute("aria-label") === label));
export async function click(label, inShare = false) {
    const control = () => button(label, inShare ? card() : document);
    await until(control, "Missing enabled control " + label);
    control().click();
}
async function advancing(video, blue) {
    await until(() => video.readyState >= 2, "No synthetic video");
    const ctx = document.createElement("canvas").getContext("2d");
    const sample = x => {
        ctx.drawImage(video, 0, 0);
        return ctx.getImageData(x, 10, 1, 1).data;
    };
    const initial = sample(10)[0], time = video.currentTime;
    await until(() => sample(10)[0] !== initial && video.currentTime > time, "Frozen frame counter");
    const [, g, b] = sample(120);
    if (blue ? b < g + 25 : g < b + 25) throw Error("Synthetic video source mismatch");
}

// Drive the real portals in the synthetic popouts. The events are simulated,
// but Chromium must paint the bar and hit the slider or button at the end.
async function crossBar({ doc, w }) {
    const bar = doc.querySelector(".vc-sw-controls");
    const target = bar.querySelector("input") ?? bar.querySelector("button");
    const send = (type, clientX, clientY) => doc.body.dispatchEvent(new w.PointerEvent(type, { bubbles: true, clientX, clientY }));
    const reachable = () => {
        const r = target.getBoundingClientRect();
        return w.getComputedStyle(bar.firstElementChild).opacity === "1"
            && target.contains(doc.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    };
    for (const side of [0, 1]) {
        const bottom = w.innerHeight - 30;
        send("pointermove", side ? w.innerWidth - 4 : 4, bottom);
        await until(reachable, "Bottom corner did not reveal a reachable control");
        send("pointerleave", w.innerWidth / 2, bottom);
        await wait(60);
        if (!reachable()) throw Error("Control lost during an interior pointer handoff");
        send("pointermove", w.innerWidth / 2, bottom);
        await wait(400);
        if (!reachable()) throw Error(`Center control disappeared (mounted=${bar.isConnected}, visible=${bar.dataset.visible})`);
        send("pointerleave", -1, bottom);
        await until(() => bar.dataset.visible === "false" && w.getComputedStyle(target).pointerEvents === "none",
            "Hidden bar intercepted a click");
    }
}

export async function joinCall() {
    connect(plugin);
    await until(() => document.querySelectorAll(".vc-sw-launch").length === 2, "Expected two launchers");
    const videos = [...document.querySelectorAll("main video")].filter(video => video.srcObject);
    if (videos.length !== 2) throw Error("Missing inline video");
    await Promise.all(videos.map(video => until(() => video.readyState >= 2, "No inline frames")));
    return videos.map(video => {
        const { x, y } = video.getBoundingClientRect();
        return { x: Math.round(x) + 48, y: Math.round(y) + 48 };
    });
}

export async function start(visible) {
    document.querySelector(".vc-sw-launch").click();
    await until(() => model?.ready && card() && card("Camera 11"), "Missing pair in manager");
    if (card("Stream 99")) throw Error("Unwatched share in manager");
    for (const key of ["snap", "audio", "borderless", "floating"]) model.changeSetting(key, true);
    await click("Pop out all");
    await until(() => windows.size === 2 && [...windows.values()].every(w =>
        w.doc.querySelector(".vc-sw-launch") && w.doc.querySelector(".vc-sw-controls")), "Popout controls missing");
    await Promise.all([stream, camera].map(k => advancing(windows.get(k).doc.querySelector("video"), k === camera)));
    if (visible) {
        await until(() => [...document.querySelectorAll(".vc-sw-stats")].filter(line =>
            /320 × 180 · [1-9]\d* FPS/.test(line.textContent)).length === 2, "Missing playback measurements");
        await until(() => {
            const previews = [...document.querySelectorAll(".vc-sw-feed canvas:not([hidden])")];
            return previews.length === 2 && previews.every(canvas => {
                const [, g, b] = canvas.getContext("2d").getImageData(120, 10, 1, 1).data;
                return canvas.parentElement.textContent.includes("Camera") ? b > g + 25 : g > b + 25;
            });
        }, "Monitor map did not show both synthetic video feeds");
        await Promise.all([...windows.values()].map(crossBar));
    }
    model.changeSetting("floating", false);
    await until(() => [...windows.values()].every(w => w.doc.querySelector(".vc-sw-launch") &&
        !w.doc.querySelector(".vc-sw-controls")), "Launcher lost without floating bar");
    return [stream, camera];
}
export async function applyPair(overlay) {
    await click("Layouts");
    await until(() => {
        const previews = document.querySelectorAll(".vc-sw-pair-art[data-corner] canvas:not([hidden])");
        return previews.length === 2 && [...previews].every((canvas, i) => {
            const [, g, b] = canvas.getContext("2d").getImageData(120, 10, 1, 1).data;
            return i ? b > g + 25 : g > b + 25;
        });
    }, "Layout preview lost the share or camera");
    const name = overlay ? "Camera over stream" : "Side by side";
    await click(overlay ? "Apply camera overlay" : "Apply side by side");
    await until(() => model.status.startsWith("Applied " + name) || model.status.startsWith("Could not"),
        "Built-in layout did not finish");
    if (!model.status.startsWith("Applied " + name)) throw Error("Built-in layout failed: " + name);
    await click("Streams");
    await until(() => document.querySelector('section[aria-label="Streams"]') && card("Camera 11"), "Camera card missing after layout");
    await until(() => !!document.querySelector('.vc-sw-feed[data-overlay="Bottom right"]') === overlay,
        "The monitor map did not reflect the camera layout");
}

export async function tileThree() {
    state.cameras = ["11", "12"];
    view();
    rtc.emit();
    await until(() => card("Camera 12"), "Second camera missing");
    model.changeSetting("floating", true);
    await click("Pop out all");
    await until(() => windows.size === 3 && [...windows.values()].every(w =>
        w.doc.querySelector(".vc-sw-controls")), "Third popout or floating controls missing");
    await click("Tile windows");
    return windowKey("12");
}

export async function prepareReopen(remember) {
    model.changeSetting("remember", remember);
    await applyPair(false);
    await wait(1500);
}

export async function reopenPair(individual = false) {
    if (individual) model.changeSetting("remember", false);
    await click("Return all");
    await until(() => windows.size === 0 && !call.popped.size, "Return all did not release the split");
    await wait(800);
    if (individual) {
        await click("Pop out", true);
        await until(() => windows.has(stream) && button("Return", card()), "Share did not reopen");
        await click("Pop out");
    } else await click("Pop out all");
    await until(() => windows.size === 2 && [...windows.values()].every(w => w.doc.querySelector(".vc-sw-launch")),
        "The pair did not reopen");
}

export async function loseRow() {
    state.missingParticipant = share("11");
    rtc.emit();
    await wait(1600);
    checkShare(!!card(), windows.has(stream) && !windows.get(stream).w.closed);
}
export { dismiss };
export async function reopen() {
    windows.get(camera).doc.querySelector(".vc-sw-launch").click();
    await until(() => document.querySelector("#vc-stream-windows-manager"), "Manager did not reopen");
}

const participant = key => key.slice(windowKey("").length);
const title = key => {
    const id = participant(key);
    return id.startsWith("guild:") ? "Stream " + id.split(":").at(-1) : "Camera " + id;
};
// Time the frames each popout presents against the frames its feed drew.
// Capturing a page would keep a covered window painting and hide a freeze.
// Held measurements continue until a slow action finishes.
let held = false;
export const hold = value => { held = value; };
export async function playback(ms, keys = [...windows.keys()]) {
    let active = true;
    const videos = keys.map(key => {
        const { doc } = windows.get(key), video = doc.querySelector("video"), presented = [];
        const seen = { key, presented, doc, hidden: doc.hidden };
        seen.check = () => { seen.hidden ||= doc.hidden; };
        doc.addEventListener("visibilitychange", seen.check);
        const next = () => video.requestVideoFrameCallback(() => {
            if (!active) return;
            presented.push(performance.now());
            next();
        });
        next();
        return seen;
    });
    const start = performance.now();
    await wait(ms);
    while (held) await wait(20);
    active = false;
    const end = performance.now();
    return videos.map(seen => {
        const { key, presented, doc, check, hidden } = seen;
        doc.removeEventListener("visibilitychange", check);
        return { name: title(key), hidden, ...longestStall(start, end, presented, feedTicks(participant(key))) };
    });
}
// Hold one picture while its feed continues. The monitor must report it.
export async function freeze(key, ms) {
    const video = windows.get(key).doc.querySelector("video");
    await wait(400);
    video.pause();
    await wait(ms);
    await video.play();
}

const cardButton = (label, key) => {
    const root = card(title(key));
    return root && button(label, root);
};
// Use one card at a time so a group action cannot repair a neighbour.
export async function returnCard(key) {
    await until(() => cardButton("Return", key), "No Return for " + title(key));
    cardButton("Return", key).click();
    await until(() => !windows.has(key) && !call.popped.has(participant(key)), title(key) + " did not return");
    await until(() => cardButton("Pop out", key), title(key) + " left the call after Return");
}
export async function openCard(key) {
    await until(() => cardButton("Pop out", key), "No Pop out for " + title(key));
    cardButton("Pop out", key).click();
    await until(() => windows.get(key)?.doc.querySelector(".vc-sw-launch") && cardButton("Return", key),
        title(key) + " did not reopen");
    await until(() => windows.get(key).doc.querySelector("video").readyState >= 2, title(key) + " showed no video");
}
export const remember = value => model.changeSetting("remember", value);
export async function unpinCard(key) {
    cardButton("Unpin", key).click();
    await until(() => cardButton("Pin", key), title(key) + " did not unpin");
}
export async function pinCard(key) {
    cardButton("Pin", key).click();
    await until(() => cardButton("Unpin", key), title(key) + " did not pin");
}

// Leave only cameras in the call. Nothing here may start watching a share.
export async function cameraCall() {
    await click("Return all");
    await until(() => windows.size === 0 && !call.popped.size, "Return all left a popout");
    states.delete("11");
    state.cameras = ["11", "12", "13"];
    view();
    rtc.emit();
    await until(() => !card() && ["11", "12", "13"].every(id => card("Camera " + id)), "Camera-only call missing");
    if (document.querySelectorAll("main .vc-sw-launch").length !== 3) throw Error("Missing a camera launcher in the call");
    if (["11", "12", "13"].some(id => card("Camera " + id).querySelector('input[type="range"]')))
        throw Error("A camera offered stream volume");
    return ["11", "12", "13"].map(windowKey);
}
// The owner switches the camera off. Discord closes that popout itself.
export async function cameraOff(key) {
    const id = participant(key);
    state.cameras = state.cameras.filter(x => x !== id);
    windows.get(key).w.close();
    windows.delete(key);
    call.popped.delete(id);
    view();
    call.popouts.emit();
    rtc.emit();
    await until(() => !card(title(key)), title(key) + " kept its card after switching off");
}
export async function cameraOn(key) {
    state.cameras = [...state.cameras, participant(key)].sort();
    view();
    rtc.emit();
    await until(() => cardButton("Pop out", key), title(key) + " did not come back");
}
export async function restorePair() {
    await click("Return all");
    await until(() => windows.size === 0 && !call.popped.size, "Return all left a camera");
    if (!["11", "12", "13"].every(id => card("Camera " + id))) throw Error("Return all ended a camera");
    states.set("11", "ACTIVE");
    state.cameras = ["11"];
    view();
    rtc.emit();
    await until(() => card() && card("Camera 11") && !card("Camera 12"), "Share and camera did not come back");
    await click("Pop out all");
    await until(() => windows.size === 2 && [...windows.values()].every(w =>
        w.doc.querySelector(".vc-sw-launch")), "Missing launchers before shutdown");
}

// An offline signal path exercises connection gain without audio output.
async function meter(owner) {
    const ctx = new OfflineAudioContext(1, 256, 48000);
    const input = ctx.createConstantSource(), gain = ctx.createGain();
    gain.gain.value = engine.live.get(owner).raw;
    input.connect(gain).connect(ctx.destination);
    input.start();
    const output = await ctx.startRendering();
    return output.getChannelData(0)[128];
}
export async function finish() {
    await click("Return all");
    await until(() => windows.size === 0 && !call.popped.size, "Return all left a popout");
    states.delete("11");
    rtc.emit();
    await until(() => !card() && card("Camera 11"), "Camera-only call missing");
    // The discovery assertion used above must catch an actually lost share.
    let detected = false;
    try { checkShare(!!card(), true); } catch { detected = true; }
    if (!detected) throw Error("Missing share negative control passed");
    state.missingParticipant = undefined;
    state.cameras = [];
    for (const [owner, gain] of Object.entries(originalGains)) {
        states.set(owner, "ACTIVE");
        engine.connect(owner, gain);
    }
    view();
    rtc.emit();
    await until(() => ["11", "12", "13"].every(id => card("Stream " + id)), "Three shares missing");
    await checkMix(engine, meter, false);
    await click("Solo", true);
    await checkMix(engine, meter, true);
    await click("Restore mix");
    await checkMix(engine, meter, false);

    states.delete("12");
    states.delete("13");
    state.cameras = ["11"];
    view();
    rtc.emit();
    await until(() => card("Camera 11") && !card("Stream 12") && !card("Stream 13"), "Pair did not return");
    await click("Pop out all");
    await until(() => windows.size === 2 && [...windows.values()].every(w =>
        w.doc.querySelector(".vc-sw-launch")), "Missing launchers before shutdown");
}

export function stop() {
    plugin.stop();
    if ([...windows.values()].some(w => w.w.closed || w.doc.querySelector(".vc-sw-layer")))
        throw Error("Stop did not release the live popout layers");
    stopVideo();
    if (errors.length) throw Error(errors.join(", "));
    if (call.stores.some(store => store.listeners.size)) throw Error("Discord listener leak");
}
