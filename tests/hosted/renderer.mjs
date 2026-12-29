import plugin from "clientPlugin";
import { share, windowKey } from "../fictional.mjs";
import { call, connect, dismiss, errors, model, stopVideo, view, windows } from "./host.mjs";
import { checkShare } from "./contract.mjs";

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
    !b.disabled && (b.textContent === label || b.getAttribute("aria-label") === label));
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
export async function start() {
    connect(plugin);
    await until(() => document.querySelectorAll(".vc-sw-launch").length === 2, "Expected two launchers");
    document.querySelector(".vc-sw-launch").click();
    await until(() => model?.ready && card() && card("Camera 11"), "Missing pair in manager");
    if (card("Stream 99")) throw Error("Unwatched share in manager");
    for (const key of ["snap", "audio", "borderless", "floating"]) model.changeSetting(key, true);
    await click("Pop out all");
    await until(() => windows.size === 2 && [...windows.values()].every(w =>
        w.doc.querySelector(".vc-sw-launch") && w.doc.querySelector(".vc-sw-controls")), "Popout controls missing");
    await Promise.all([stream, camera].map(k => advancing(windows.get(k).doc.querySelector("video"), k === camera)));
    model.changeSetting("floating", false);
    await until(() => [...windows.values()].every(w => w.doc.querySelector(".vc-sw-launch") &&
        !w.doc.querySelector(".vc-sw-controls")), "Launcher lost without floating bar");
    return [stream, camera];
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

// An offline signal path exercises connection gain without audio output.
async function meter(owner, expected) {
    const ctx = new OfflineAudioContext(1, 256, 48000);
    const input = ctx.createConstantSource(), gain = ctx.createGain();
    gain.gain.value = engine.live.get(owner).raw;
    input.connect(gain).connect(ctx.destination);
    input.start();
    const output = await ctx.startRendering();
    if (output.getChannelData(0)[128] !== expected) throw Error("Unexpected stream gain");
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
    for (const owner of ["11", "12", "13"]) {
        states.set(owner, "ACTIVE");
        engine.connect(owner);
    }
    view();
    rtc.emit();
    await until(() => ["11", "12", "13"].every(id => card("Stream " + id)), "Three shares missing");
    await click("Solo", true);
    await meter("11", 1);
    await meter("12", 0);
    await click("Restore mix");
    await meter("12", 1);
    if (engine.voice.raw !== 73 || engine.writes.some(e => e.context !== "stream" || e.connection === engine.unrelated))
        throw Error("Unexpected write outside watched streams");
    plugin.stop();
    stopVideo();
    if (errors.length) throw Error(errors.join(", "));
    if (call.stores.some(store => store.listeners.size)) throw Error("Discord listener leak");
}
