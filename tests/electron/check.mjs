// Optional hardware regression. No Discord installation or profile is used.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import test from "node:test";

const electron = process.env.STREAMWINDOWS_ELECTRON;
if (!electron || !isAbsolute(electron)) throw Error("Set STREAMWINDOWS_ELECTRON to the full path of the Electron executable.");
const { build } = createRequire(resolve(process.env.STREAMWINDOWS_TEST_ROOT, "package.json"))("esbuild");

for (const style of ["framed", "frameless"]) test("Electron · " + style + " splits from every display", async t => {
    const dir = mkdtempSync(join(tmpdir(), "StreamWindows Electron "));
    t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
    const main = join(dir, "main.cjs");
    copyFileSync(join(import.meta.dirname, "preload.cjs"), join(dir, "preload.cjs"));
    await build({
        entryPoints: ["tests/electron/main.cjs"], bundle: true, platform: "node",
        external: ["electron"], outfile: main
    });
    await build({
        entryPoints: ["tests/electron/renderer.mjs"], bundle: true, globalName: "probe",
        outfile: join(dir, "renderer.js"),
        plugins: [{
            name: "synthetic-call",
            setup(builder) {
                builder.onResolve({ filter: /^(?:@webpack\/common|@api\/Notifications|\.\/(profiles|video|diagnostics))$/ },
                    ({ path }) => ({ path, namespace: "fixture" }));
                builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: `
                    export const generation = 1, profile = { options: {} }, trace = () => {}, watched = () => [];
                    export const showNotification = async () => {}, ChannelRTCStore = {}, FluxDispatcher = {};
                    export const PopoutActions = { setAlwaysOnTop() {} };
                    export const PopoutWindowStore = { getWindow: key => window.popouts.get(key) };
                ` }));
            }
        }]
    });
    execFileSync(electron, [main, style], { cwd: dir, timeout: 120000, windowsHide: true });
    const { primary, cases } = JSON.parse(readFileSync(join(dir, "results.json"), "utf8"));
    const half = Math.round(primary.width / 2);
    const cells = [{ ...primary, width: half }, { ...primary, left: primary.left + half, width: primary.width - half }];
    assert.ok(cases.length >= 2);
    for (const { source, native, measured, complete } of cases) {
        assert.deepEqual(native, cells, source + " native bounds");
        assert.deepEqual(measured, cells, source + " measured bounds");
        assert.deepEqual(complete, [true, true], source + " placement callbacks");
    }
    t.diagnostic(cases.map(c => c.source).join(", "));
});
