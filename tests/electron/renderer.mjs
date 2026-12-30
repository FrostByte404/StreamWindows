import { adjust, monitors, positions, putSlot, scanDesktop } from "../../streamWindows/displays";
import { template } from "../../streamWindows/layout";
import { profile } from "../../streamWindows/profiles";
import { clearTimers, disableRuntime, startRuntime } from "../../streamWindows/runtime";
import { bounds, tracked } from "../../streamWindows/windowState";

const api = VencordNative.pluginHelpers.StreamWindows;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const tiles = ["share", "camera"].map(kind => ({ key: "DISCORD_CALL_TILE_POPOUT_QA_" + kind, camera: kind === "camera" }));
const keys = tiles.map(t => t.key);
const windows = [];
const noop = () => {};
const callbacks = { reconcile: noop, refreshWindows: noop, syncWindows: noop, renderLayers: noop, updatePolling: noop };

export async function open() {
    startRuntime(callbacks);
    await api.snapshot([]);
    window.popouts = new Map();
    for (const tile of tiles) {
        const w = window.open("about:blank", tile.key, "popup=yes,width=680,height=400,left=80,top=80");
        window.popouts.set(tile.key, w);
        tracked.set(tile.key, { tile, w, doc: w.document, syncFullscreen: noop, dispose: noop });
        windows.push(w);
    }
    await wait(450);
    return keys;
}

export async function split(primary, source) {
    const { displays, windows: states } = await api.snapshot(keys);
    const camera = states.find(s => s.key === keys[1]);
    if (states.length !== 2 || !await api.move(camera.key, camera.id, source))
        throw Error("Could not put the test camera on the source display");
    await wait(380);
    if (!await scanDesktop(true)) throw Error("No desktop snapshot");
    const screen = monitors()[displays.findIndex(d => d.id === primary)];
    const slots = template(screen, "Side by side");
    const complete = [];
    tiles.forEach((tile, i) => putSlot(tile, { screen, area: slots[i], pin: false, owner: "" }, true, {
        current: () => true, recheck: () => { complete[i] = null; }, complete: ok => { complete[i] = ok; }
    }));
    const poll = setInterval(() => windows.forEach(w => positions.get(w)?.verify?.()), 100);
    await wait(6200);
    clearInterval(poll);
    if (!await scanDesktop(true)) throw Error("No final desktop snapshot");
    return { complete, measured: windows.map(bounds) };
}

const changes = [];
export async function watchShrink(primary) {
    const { displays } = await api.snapshot(keys);
    const screen = monitors()[displays.findIndex(d => d.id === primary)];
    const area = template(screen, "Side by side")[1];
    putSlot(tiles[1], { screen, area, pin: false, owner: "" }, true, {
        current: () => true, recheck: () => changes.push("recheck"), complete: ok => changes.push(ok)
    });
    await wait(2300);
    return changes;
}

export async function afterShrink() {
    const camera = windows[1];
    const poll = setInterval(() => {
        // The manager publishes before the asynchronous desktop scan returns.
        void scanDesktop();
        positions.get(camera)?.verify?.();
    }, 100);
    await wait(1800);
    clearInterval(poll);
    if (!await scanDesktop(true)) throw Error("No post-resize desktop snapshot");
    return { changes, measured: bounds(camera) };
}

export async function enableSnapping() {
    // This phase also runs after the shutdown and pin restoration checks.
    startRuntime(callbacks);
    await api.snapshot(keys, [keys[1]]);
}

export async function standaloneCamera(before) {
    const camera = windows[1];
    tracked.delete(keys[0]);
    profile.options.snap = true;
    if (!await scanDesktop(true)) throw Error("Missing camera measurement");
    const area = bounds(camera);
    if (before) return void positions.set(camera, { last: area });
    // Two matching polls after release trigger the same adjustment as a drag.
    const areas = new Map([[camera, area]]);
    adjust(camera, areas);
    adjust(camera, areas);
}

export async function stop() {
    await api.detach();
    disableRuntime();
    clearTimers();
}
