import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dispatcher, fictionalCall } from "../fictional.mjs";
import { verifyInputs, verifyRuns, checkSeam, checkOrder, checkShare, suiteCount, checkPlayback, longestStall, stallLimit } from "./contract.mjs";

test("hosted · both Electron entry points parse before launching the simulator", () => {
    for (const file of ["tests/hosted/main.cjs", "tests/electron/main.cjs"]) {
        const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8", windowsHide: true });
        assert.equal(result.status, 0, result.stderr);
    }
});

for (const status of ["passed", "failed"]) test("hosted · locked scratch files preserve " + status + " results", async () => {
    const { finishReport } = await import("./contract.mjs");
    const report = { client: "Vencord", status, integration: "Test", runs: [] };
    const summary = finishReport(report, () => { throw Object.assign(Error("private path"), { code: "EBUSY" }); });
    assert.equal(report.status, status);
    assert.equal(report.scratchCleanup, "warning");
    assert.ok(summary.includes("Vencord · " + status));
    assert.match(summary, /scratch cleanup failed/i);
    assert.doesNotMatch(summary + JSON.stringify(report), /private path/);
    const clean = { ...report };
    const normal = finishReport(clean, () => {});
    assert.equal(clean.scratchCleanup, "passed");
    assert.doesNotMatch(normal, /cleanup failed/i);
});

test("hosted · require the selected client's source, entry and IPC inputs", () => {
    const paths = ["src/userplugins/streamWindows/index.ts", "src/VencordNative.ts", "src/main/ipcPlugins.ts"];
    const inputs = paths.map(f => "Vencord/" + f);
    verifyInputs(inputs, paths.map(f => "Vencord/" + f));
    for (const path of paths)
        assert.throws(() => verifyInputs(inputs, ["Equicord/" + path]), /Missing client input/);
});

test("hosted · a visible strip, covered manager and lost watched share fail independently", () => {
    checkSeam(0);
    checkOrder("above");
    checkShare(true, true);
    for (const n of [1, 33, NaN]) assert.throws(() => checkSeam(n), /seam/);
    assert.throws(() => checkOrder("below"), /covered/);
    assert.throws(() => checkShare(false, true), /share/);
    assert.throws(() => checkShare(true, false), /share/);
});

test("hosted · a short freeze fails at any point in the sample", () => {
    const feed = Array.from({ length: 50 }, (_, i) => 1000 + i * 60);
    const measure = (presented, produced = feed) => [{ name: "Camera 12", hidden: false, ...longestStall(990, 4000, presented, produced) }];
    checkPlayback(measure(feed), "steady playback");
    // The start, middle and end must all count, including a video that never recovers.
    for (const [from, to] of [[990, 1400], [2200, 2600], [3550, 4000]]) {
        const samples = measure(feed.filter(t => t < from || t > to));
        assert.ok(samples[0].stall > stallLimit && samples[0].stall < 560 && samples[0].missed >= 5, JSON.stringify(samples));
        assert.throws(() => checkPlayback(samples, "Tile"), /Camera 12 froze for \d+ ms during Tile/);
    }
    // The average still looks healthy when a pause is followed by a burst.
    const burst = feed.map(t => t > 2200 && t < 2700 ? 2700 : t);
    assert.equal(measure(burst)[0].frames, feed.length);
    assert.throws(() => checkPlayback(measure(burst), "Tile"), /froze/);
    assert.throws(() => checkPlayback(measure([]), "Tile"), /froze/);
});

test("hosted · a blocked call page is not blamed on one window, and missing samples fail", () => {
    const feed = Array.from({ length: 50 }, (_, i) => 1000 + i * 60).filter(t => t < 2000 || t > 2500);
    const sample = { name: "Stream 11", hidden: false, ...longestStall(990, 4000, feed, feed) };
    assert.throws(() => checkPlayback([sample], "Tile"), /Call page stalled/);
    assert.throws(() => checkPlayback([], "Tile"), /No videos/);
    const healthy = { ...sample, stall: 60, feedStall: 60 };
    checkPlayback([healthy], "Tile");
    for (const change of [{ stall: NaN }, { missed: undefined }, { hidden: undefined }])
        assert.throws(() => checkPlayback([{ ...healthy, ...change }], "Tile"), /Invalid/);
    assert.throws(() => checkPlayback([{ ...healthy, hidden: true }], "Tile"), /Stream 11 was reported hidden/);
});

test("hosted · the summary names the known covered-pin freeze only when it was measured", async () => {
    const { finishReport } = await import("./contract.mjs");
    const summary = pinCovered => finishReport({ client: "Vencord", status: "passed", integration: "Test",
        runs: [{ attempt: 1, desktop: "passed", pinCovered }] }, () => {});
    assert.match(summary({ covered: true, frames: 0 }), /Known issue: a covered popout stays frozen/);
    for (const clear of [undefined, { covered: true, frames: 17 }, { covered: false, frames: 0 }])
        assert.doesNotMatch(summary(clear), /Known issue/);
});

test("hosted · incomplete, divergent and unavailable desktop runs cannot pass", () => {
    const run = { checks: ["preflight", "video", "controls", "snapping", "priority", "tile", "fullscreen", "fresh-split", "restore-split", "card-reopen", "freeze-control", "layout-playback", "reopen-each", "camera-call", "cleanup"],
        calls: 763, windows: 4, desktop: "passed", attempt: 1 };
    const pair = [run, { ...run, attempt: 2 }];
    verifyRuns(pair);
    assert.throws(() => verifyRuns([run]), /Two fresh runs/);
    assert.throws(() => verifyRuns([run, structuredClone(run)]), /Missing desktop/);
    assert.throws(() => verifyRuns([run, { ...pair[1], calls: 764 }]), /disagree/);
    for (const name of ["controls", "fresh-split", "restore-split", "card-reopen", "freeze-control", "layout-playback", "reopen-each", "camera-call"])
        assert.throws(() => verifyRuns(pair.map(r => ({ ...r, checks: r.checks.filter(x => x !== name) }))), /Missing desktop/);
    for (const missing of [{ calls: 762 }, { checks: [] }, { checks: ["video"] }, { desktop: "unavailable" }, { windows: 3 }])
        assert.throws(() => verifyRuns(pair.map(r => ({ ...r, ...missing }))), /Missing desktop/);
});

test("hosted · swallowed Flux violations remain observable to both harnesses", () => {
    const errors = [];
    const windows = new Map([["active", { doc: { querySelector: () => ({}) } }]]);
    const dispatch = dispatcher({ errors, windows });
    for (const action of [{ type: "BAD" }, { type: "POPOUT_WINDOW_CLOSE", key: "active" }]) {
        try { dispatch(action); } catch { /* A caller can catch an error. */ }
    }
    assert.deepEqual(errors, ["Unexpected Discord action BAD", "Portal still mounted on close"]);
});

test("hosted · preflight tolerates a transient DWM error and fails closed on repeated errors", async () => {
    const { waitForSample } = await import("./contract.mjs");
    let n = 0;
    const sample = () => {
        if (++n < 3) throw Error("not painted");
        return 33;
    };
    assert.equal(await waitForSample(sample, x => x === 33, "test", async () => {}), 33);
    await assert.rejects(waitForSample(() => { throw Error("no DC"); }, Boolean, "probe", async () => {}), /probe.*no DC/);
});

test("hosted · calibration waits for the first composited frame and rejects persistently blank captures", async () => {
    const { waitForSample } = await import("./contract.mjs");
    let frames = 0;
    const sample = async () => {
        if (++frames === 1) throw Error("UnknownVizError");
        return frames === 3;
    };
    assert.equal(await waitForSample(sample, value => value === true, "capture", async () => {}), true);
    await assert.rejects(waitForSample(async () => false, Boolean, "capture", async () => {}), /capture/);
});

test("hosted · reject missing results, skips and failed suites", () => {
    const output = "# tests 11\n# pass 11\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n";
    assert.equal(suiteCount(output), 11);
    for (const key of ["fail", "cancelled", "skipped", "todo"])
        assert.throws(() => suiteCount(output.replace(key + " 0", key + " 1")));
    for (const text of ["", output.replace("pass 11", "pass 10")]) assert.throws(() => suiteCount(text));
});

test("hosted · manual Windows matrix runs the desktop checks without write permissions", () => {
    const workflow = readFileSync(new URL("../../.github/workflows/simulator.yml", import.meta.url), "utf8");
    for (const text of ["workflow_dispatch:", "contents: read", "persist-credentials: false", "runs-on: windows-latest",
        "client: [Vencord, Equicord]", "node tests/hosted/run.mjs", "--desktop", "if: always()", "actions/upload-artifact@"])
        assert.ok(workflow.includes(text), text);
    assert.doesNotMatch(workflow, /write|secrets\.|continue-on-error|pull_request_target/);
});

test("hosted · resetting every stream to unity or swapping gains fails the restore check", async () => {
    const { checkMix } = await import("./contract.mjs");
    const { engine } = fictionalCall({ shares: ["11", "12", "13"], cameras: [], audio: "gain", windows: new Map() });
    await assert.rejects(checkMix(engine, async () => 1, false), /gain/);
    await assert.rejects(checkMix(engine, async id => ({ 11: 1.37, 12: 1, 13: 0.44 })[id], false), /gain/);
    await assert.rejects(checkMix(engine, async () => NaN, false), /gain/);
});

test("hosted · a bad restore on any stream or a change outside the mix fails", async () => {
    const { checkMix } = await import("./contract.mjs");
    const { engine } = fictionalCall({ shares: ["11", "12", "13"], cameras: [], audio: "gain", windows: new Map() });
    const meter = async id => engine.live.get(id).raw;
    engine.live.get("11").raw = Math.fround(0.44);
    engine.live.get("13").raw = Math.fround(1.37);
    await checkMix(engine, meter, false);
    for (const c of [engine.voice, ...engine.live.values()]) {
        const before = c.raw;
        c.raw = 0;
        await assert.rejects(checkMix(engine, meter, false), /gain|outside/);
        c.raw = before;
    }
    engine.live.get("12").raw = 0;
    await assert.rejects(checkMix(engine, meter, true), /gain/);
    engine.live.get("13").raw = 0;
    await checkMix(engine, meter, true);
});

if (process.platform === "win32") test("hosted · compile the compositor probe from outside its source folder", async t => {
    const { compileProbe } = await import("../electron/probe.mjs");
    const dir = mkdtempSync(join(tmpdir(), "StreamWindows probe "));
    t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
    compileProbe(dir);
    assert.ok(statSync(join(dir, "FrameBounds.exe")).size > 0);
});

test("hosted · Tile fills the 1024 × 720 runner in rows and wide displays in columns", async () => {
    const { verifyTile } = await import("./contract.mjs");
    const area = { x: 0, y: 0, width: 1024, height: 720 };
    const rows = [{ ...area, height: 360 }, { ...area, height: 360, y: 360 }];
    assert.equal(verifyTile(area, rows), "rows");
    const pair = [{ ...area, width: 512 }, { ...area, x: 512, width: 512 }];
    assert.equal(verifyTile(area, pair, "side by side"), "columns");
    assert.throws(() => verifyTile(area, rows, "side by side"), /Tile/);
    const wide = { x: -2561, y: 80, width: 2561, height: 1392 };
    const columns = [{ ...wide, width: 1281 }, { ...wide, width: 1280, x: -1280 }];
    assert.equal(verifyTile(wide, [...columns].reverse()), "columns");
    for (const delta of [1, -1]) {
        assert.throws(() => verifyTile(area, [rows[0], { ...rows[1], y: 360 + delta }]), /Tile/);
        assert.throws(() => verifyTile(wide, [columns[0], { ...columns[1], width: 1280 + delta }]), /Tile/);
    }
    assert.throws(() => verifyTile(area, [rows[0], rows[0]]), /Tile/);
});

test("hosted · a grid with a gap, an overlap or a window off screen fails", async () => {
    const { verifyGrid } = await import("./contract.mjs");
    const area = { x: -1024, y: 0, width: 1024, height: 720 };
    const cells = [{ x: -1024, y: 0, width: 512, height: 360 }, { x: -512, y: 0, width: 512, height: 360 },
        { x: -1024, y: 360, width: 1024, height: 360 }];
    verifyGrid(area, cells);
    for (const change of [{ x: -1032 }, { x: -1016 }, { width: 511 }, { width: 513 }, { y: 1 }])
        assert.throws(() => verifyGrid(area, [{ ...cells[0], ...change }, ...cells.slice(1)]), /grid/i, JSON.stringify(change));
    assert.throws(() => verifyGrid(area, []), /Incomplete/);
});

if (process.platform === "win32") test("hosted · missing local checkout reports the setting before starting Electron", () => {
    const env = { ...process.env };
    delete env.STREAMWINDOWS_TEST_ROOT;
    for (const extra of [[], ["--desktop"]]) {
        const result = spawnSync(process.execPath, ["tests/hosted/run.mjs", "Vencord", "--existing", ...extra], { env, encoding: "utf8" });
        assert.equal(result.status, 1);
        assert.match(result.stderr, /Set STREAMWINDOWS_TEST_ROOT/);
    }
});
