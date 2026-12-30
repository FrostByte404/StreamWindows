// Run in a dedicated Node process. Elapsed time includes the simulated host,
// DOM and React profiling. Only deterministic work counts gate a build.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { call } from "./call.mjs";
import { dom } from "./desktop.mjs";

if (!global.gc) throw Error("Run node --expose-gc tests/performance.mjs");
const React = dom("react"), client = dom("react-dom/client");
const rows = [];
let commits = 0;
const createRoot = client.createRoot;
client.createRoot = (...args) => {
    const root = createRoot(...args), render = root.render.bind(root);
    root.render = child => render(child && React.createElement(React.Profiler, {
        id: "root", onRender() { commits++; }
    }, child));
    return root;
};

// Upper bounds observed in three fresh runs at each size, with the clock
// advanced by exactly 10 s. A second sampler per card would scale with N.
function check(row, videos) {
    function limit(bounds) {
        for (const [key, max] of Object.entries(bounds)) assert.ok(row[key] <= max,
            row.label + " trial " + row.trial + " " + key + " " + row[key] + " exceeds " + max);
    }
    if (row.label === "idle" || row.label === "disabled")
        limit({ timers: 0, ipc: 0, scans: 0, commits: 0, mutations: 0 });
    if (row.label === "disabled" || row.label.startsWith("stop"))
        limit({ subscriptions: 0, timers: 0 });
    if (row.label.endsWith(" inline")) {
        assert.ok(row.reads > 0, "Video sampling was not exercised");
        limit({ scans: 10, timers: 2, ipc: 7, commits: 2 * videos });
    }
    if (row.label === "settings" || row.label === "empty")
        limit({ scans: 0, commits: 0, timers: 1, ipc: 7 });
    if (row.label === "open pair" || row.label === "tile")
        assert.ok(row.ipc && row.commits, "Missing IPC or React samples during " + row.label);
    if (row.label === "open pair") limit({ ipc: 3, commits: 10, scans: 3 });
    if (row.label === "tile") limit({ ipc: 6, commits: 5, scans: 1 });
    if (row.label === "mixed popped" || row.label === "layouts")
        limit({ ipc: 6, commits: 0, scans: 0, timers: 3 });
    if (row.label === "return") limit({ ipc: 1, commits: 6, scans: 5 });
    if (row.label === "start") limit({ ipc: 1, timers: 0, subscriptions: 5 });
}

async function run(trial, count, camera = false) {
    const cleanup = [], shares = Array.from({ length: count }, (_, i) => String(i + 11));
    let observer;
    try {
        const c = await call({ after: fn => cleanup.push(fn) }, { shares, cameras: camera ? ["11"] : [] });
        const { clock, desk, doc } = c;
        let ipc = 0, reads = 0, scans = 0, mutations = 0;
        for (const [name, method] of Object.entries(desk.helper)) {
            desk.helper[name] = function (...args) {
                ipc++;
                return method.apply(this, args);
            };
        }
        const query = doc.querySelectorAll;
        doc.querySelectorAll = function (selector) {
            scans++;
            if (selector.startsWith("[data-selenium-video-tile]")) reads++;
            return query.call(this, selector);
        };
        observer = new doc.defaultView.MutationObserver(records => mutations += records.length);
        observer.observe(doc, { childList: true, subtree: true, attributes: true, characterData: true });

        async function sample(label, ms, action) {
            ipc = reads = scans = mutations = commits = 0;
            global.gc();
            const heap = process.memoryUsage().heapUsed, cpu = process.cpuUsage(), start = performance.now();
            action?.();
            await c.advance(ms);
            const elapsed = performance.now() - start, delta = process.cpuUsage(cpu);
            global.gc();
            const row = {
                trial, label, ms, ipc, reads, scans, mutations, commits, timers: clock.pending,
                subscriptions: c.stores.reduce((total, s) => total + s.listeners.size, 0),
                cpuMS: (delta.user + delta.system) / 1000, elapsed, heapKB: (process.memoryUsage().heapUsed - heap) / 1024
            };
            rows.push(row);
            check(row, count + Number(camera));
        }

        await c.advance(1700);
        if (!count) {
            await sample("empty", 10000);
            c.close();
            await c.advance(1200);
            await sample("idle", 120000);
            c.stop();
            await c.advance(0);
            await sample("disabled", 120000);
            for (let i = 0; i < 3; i++) {
                await sample("start", 300, c.restart);
                await sample("stop", 0, c.stop);
            }
        } else if (!camera) {
            await sample(count + " inline", 10000);
            if (count === 8) {
                c.click("Settings");
                await c.advance(500);
                await sample("settings", 10000);
            }
        } else {
            await sample("mixed inline", 10000);
            for (let i = 0; i < 3; i++) {
                await sample("open pair", 1800, () => c.click("Pop out all"));
                assert.equal(c.windows.size, 2);
                await sample("tile", 1800, () => c.click("Tile windows"));
                if (!i) {
                    await sample("mixed popped", 10000);
                    c.click("Layouts");
                    await c.advance(500);
                    await sample("layouts", 10000);
                    c.click("Streams");
                    await c.advance(500);
                }
                await sample("return", 1200, () => c.click("Return all"));
                assert.equal(c.windows.size, 0);
            }
            await sample("stop manager", 0, c.stop);
        }
    } finally {
        observer?.disconnect();
        for (const release of cleanup.reverse()) await release();
    }
}

let status = "failed";
try {
    for (let trial = 1; trial <= 3; trial++) {
        for (const count of [0, 1, 2, 4, 8]) await run(trial, count);
        await run(trial, 1, true);
    }
    status = "passed";
    console.log(rows.length + " simulated workload samples passed. Measurements in dist/performance.json");
} finally {
    client.createRoot = createRoot;
    mkdirSync("dist", { recursive: true });
    writeFileSync("dist/performance.json", JSON.stringify({ status, node: process.version, platform: process.platform, rows }, null, 2));
}
