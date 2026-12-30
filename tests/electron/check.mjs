// Optional hardware regression. No Discord installation or profile is used.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import test from "node:test";
import { compileProbe } from "./probe.mjs";
import { frameStyles } from "../hosted/contract.mjs";

const electron = process.env.STREAMWINDOWS_ELECTRON;
if (!electron || !isAbsolute(electron)) throw Error("Set STREAMWINDOWS_ELECTRON to the full path of the Electron executable.");
const { build } = createRequire(resolve(process.env.STREAMWINDOWS_TEST_ROOT, "package.json"))("esbuild");

// Build once per process, then give every style its own files and result path.
const bundle = mkdtempSync(join(tmpdir(), "StreamWindows probe "));
test.after(() => rmSync(bundle, { recursive: true, force: true, maxRetries: 5 }));
test.before(async () => {
    const dir = bundle;
    copyFileSync(join(import.meta.dirname, "preload.cjs"), join(dir, "preload.cjs"));
    if (process.platform === "win32") compileProbe(dir);
    await build({
        entryPoints: ["tests/electron/main.cjs"], bundle: true, platform: "node",
        external: ["electron"], outfile: join(dir, "main.cjs")
    });
    await build({
        entryPoints: ["tests/electron/renderer.mjs"], bundle: true, globalName: "probe",
        outfile: join(dir, "renderer.js"),
        plugins: [{
            name: "synthetic-call",
            setup(builder) {
                builder.onResolve({ filter: /^(?:@webpack\/common|@api\/Notifications|\.\/(profiles|video|diagnostics)|\.\.\/\.\.\/streamWindows\/profiles)$/ },
                    () => ({ path: "stores", namespace: "fixture" }));
                builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: `
                    export const generation = 1, profile = { options: {} }, settings = { store: {} }, trace = () => {}, watched = () => [];
                    export const showNotification = async () => {}, ChannelRTCStore = {}, FluxDispatcher = {};
                    export const PopoutActions = { setAlwaysOnTop() {} };
                    export const PopoutWindowStore = { getWindow: key => window.popouts.get(key) };
                ` }));
            }
        }]
    });
});

for (const style of frameStyles) test("Electron · " + style + " splits from every display", t => {
    const dir = mkdtempSync(join(tmpdir(), "StreamWindows Electron "));
    t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
    cpSync(bundle, dir, { recursive: true });
    const main = join(dir, "main.cjs");
    if (style === "framed" || style === "frameless") {
        for (const scale of [1, 1.25, 1.5, 1.75, 2]) {
            execFileSync(electron, [main, style, "edges", String(scale), "--force-device-scale-factor=" + scale], {
                cwd: dir, timeout: 30000, windowsHide: true,
                env: { ...process.env, STREAMWINDOWS_ELECTRON_VISIBLE: "0" }
            });
        }
        t.diagnostic("Inherited and custom accents after split, resize and unpin at 100–200%");
    }
    execFileSync(electron, [main, style], { cwd: dir, timeout: 120000, windowsHide: process.env.STREAMWINDOWS_ELECTRON_VISIBLE !== "1" });
    const { primary, cases, shrink } = JSON.parse(readFileSync(join(dir, "results.json"), "utf8"));
    const half = Math.round(primary.width / 2);
    const cells = [{ ...primary, width: half }, { ...primary, left: primary.left + half, width: primary.width - half }];
    assert.ok(cases.length >= 2);
    for (const { source, native, painted, measured, complete } of cases) {
        if (painted) assert.deepEqual(painted, cells, source + " Windows frame edges");
        assert.deepEqual(native, cells.map(client), source + " native bounds");
        assert.deepEqual(measured, cells, source + " measured bounds");
        assert.deepEqual(complete, [true, true], source + " placement callbacks");
    }
    const smaller = { ...cells[1], width: cells[1].width - 96, height: cells[1].height - 96 };
    assert.deepEqual(shrink.initial, [true], "Apply must settle before the forced resize");
    assert.deepEqual(shrink.native, client(smaller), "A late shrink must not be undone");
    assert.deepEqual(shrink.measured, smaller, "Read native bounds after the shrink");
    assert.deepEqual(shrink.changes, [true, "recheck", false], "Withdraw success exactly once");
    t.diagnostic(cases.map(c => c.source).join(", ") + " · late shrink, camera follow and release verified");

    function client(cell) {
        if (process.platform !== "win32") return cell;
        if (style === "framed") return { ...cell, left: cell.left - 7, width: cell.width + 14, height: cell.height + 7 };
        if (style !== "frameless") return cell;
        return { ...cell, left: cell.left + 1, width: cell.width - 2, height: cell.height - 1 };
    }
});
