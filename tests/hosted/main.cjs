require("clientIPC");
const { app, BrowserWindow, screen, session } = require("electron");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { checkOrder, checkPlayback, checkSeam, stallLimit, verifyGrid, verifyTile, waitForSample } = require("./contract.mjs");

const visible = process.argv.includes("--visible-fixture");
const result = { desktop: visible ? "unavailable" : "hidden", checks: [], electron: process.versions.electron };
const passed = name => result.checks.push(name);
const profile = process.argv[2];
app.setPath("userData", profile);
app.setPath("sessionData", profile);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("mute-audio");
app.commandLine.appendSwitch("disable-background-networking");
// The installed Discord client passes these to Chromium on Windows.
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-features", ["WinRetrieveSuggestionsOnlyOnDemand", "HardwareMediaKeyHandling",
    "MediaSessionService", "UseEcoQoSForBackgroundProcess", "IntensiveWakeUpThrottling",
    "AllowAggressiveThrottlingWithWebSocket"].join(","));
const read = file => readFileSync(join(__dirname, file), "utf8");
const handle = win => win.getNativeWindowHandle().readBigUInt64LE().toString();
const measure = (...args) => execFileSync(join(__dirname, "FrameBounds.exe"), args.map(String),
    { windowsHide: true, timeout: 5000 }).toString().trim();
const above = (a, b) => checkOrder(measure(handle(a), handle(b)));
function painted(win) {
    const [x, y, width, height] = measure(handle(win)).split(" ").map(Number);
    return screen.screenToDipRect(win, { x, y, width, height });
}
// Sample the changing red patch in each fictional Chromium surface. The
// decoder's frame counter alone can advance while a window stays frozen.
async function motion(wins, layout, patches) {
    await Promise.all(wins.map(async (win, i) => {
        const readPatch = async () => {
            const point = patches?.[i] ?? { x: 56, y: 56 };
            const image = await win.webContents.capturePage({ ...point, width: 4, height: 4 });
            assert.ok(!image.isEmpty(), "Missing video surface");
            return image.toBitmap()[2]; // BGRA on Windows
        };
        // Sample for the full interval. A short burst followed by a stall must fail.
        let previous = await readPatch(), unchanged = 0, longest = 0;
        for (let attempt = 0; attempt < 16; attempt++) {
            await wait(125);
            const red = await readPatch();
            unchanged = Math.abs(red - previous) > 4 ? 0 : unchanged + 1;
            longest = Math.max(longest, unchanged);
            previous = red;
        }
        assert.ok(longest < 6, "Frozen video " + (i + 1) + " in " + layout + " for " + longest + " samples");
    }));
}

async function until(ready, message) {
    for (let i = 0; i < 100; i++) {
        if (ready()) return;
        await wait(40);
    }
    throw Error(message);
}

async function preflight(host, area) {
    const x = area.x + Math.round(area.width / 2), y = area.y + Math.round(area.height / 2);
    const point = screen.dipToScreenPoint({ x, y });
    const pixels = () => result.markerPixels = Number(measure("seam", point.x, point.y));
    const css = await host.webContents.insertCSS("html, body { background: #ff00ff !important; min-height: 100vh; }");
    host.setBackgroundColor("#ff00ff");
    host.show();
    host.focus();
    host.setAlwaysOnTop(true, "pop-up-menu");
    await until(() => host.isFocused(), "Desktop unavailable: foreground activation denied");
    await waitForSample(() => measure(handle(host)).split(" ").map(Number),
        r => r.length === 4 && r[2] > 0 && r[3] > 0, "no DWM frame", wait);
    await waitForSample(() => measure("front", point.x, point.y, handle(host)), s => s === "fixture",
        "test window is obscured", wait);
    await waitForSample(pixels, n => n === 33, "test backdrop not readable", wait);
    // DWM can show the background before Chromium submits its first frame.
    // Require both sources to see the marker before measuring any popout.
    result.markerRendered = await waitForSample(async () => {
        const sample = await host.webContents.capturePage({ x: 1, y: 1, width: 1, height: 1 });
        const [b, g, r] = sample.toBitmap();
        return b > 90 && r > 90 && g < 50;
    }, Boolean, "Chromium did not paint the test backdrop", wait);
    host.setAlwaysOnTop(false);
    await waitForSample(pixels, n => n === 33, "unpinned test backdrop is obscured", wait);
    // Introduce an actual gap and cover the manager. Both detectors must
    // report the fault before trusting a zero-pixel or foreground result.
    const covers = [-1, 1].map(side => {
        const win = new BrowserWindow({ x: side < 0 ? x - 205 : x + 5, y: y - 100, width: 200, height: 200,
            frame: false, thickFrame: false, backgroundColor: "#234059", show: false });
        win.showInactive();
        win.setAlwaysOnTop(true, "pop-up-menu");
        return win;
    });
    const gap = await waitForSample(pixels, n => n > 0 && n < 33, "could not measure known gap", wait);
    assert.throws(() => checkSeam(gap), /seam/);
    assert.throws(() => above(host, covers[0]), /covered/);
    above(covers[0], host);
    for (const win of covers) win.destroy();
    await host.webContents.removeInsertedCSS(css);
    host.setBackgroundColor("#ffffff");
    result.desktop = "failed";
    passed("preflight");
}

async function exercise() {
    const url = "https://discord.com/__streamwindows_test";
    const local = session.fromPartition("fixture");
    local.setPermissionRequestHandler((_wc, _permission, done) => done(false));
    local.setPermissionCheckHandler(() => false);
    local.webRequest.onBeforeRequest((r, done) => done({ cancel: r.url !== url && r.url !== "about:blank" }));
    // Discord overlays the call. A modal in normal flow pushes the lower
    // camera preview offscreen in the small window used for priority checks.
    local.protocol.handle("https", () => new Response(`<!doctype html>
        <style>#modal { position: fixed; inset: 0; display: flex; pointer-events: none; }</style>
        <main></main><div id="modal"></div>`, {
        headers: { "Content-Type": "text/html", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; media-src blob:" }
    }));
    // Discord leaves background throttling on for the call and its popouts, so
    // Chromium can pause a fully covered window. Only hidden runs turn it off.
    const prefs = { session: local, sandbox: true, contextIsolation: true, nodeIntegration: false,
        ...(!visible && { backgroundThrottling: false }) };
    const home = screen.getPrimaryDisplay(), area = home.workArea;
    result.display = { width: area.width, height: area.height, scale: home.scaleFactor };
    const errors = [];
    if (!visible) app.on("browser-window-created", (_event, win) => {
        // moveTop can make a hidden window visible without a normal show event.
        // Also check visibility at every gesture and before disposing a window.
        win.once("show", () => errors.push("Unexpected window in hidden simulator"));
        win.once("close", () => { if (win.isVisible()) errors.push("Closing a visible window in hidden simulator"); });
    });
    const host = new BrowserWindow({ show: false, width: 840, height: 620, webPreferences: {
        ...prefs, preload: join(__dirname, "preload.cjs"), additionalArguments: visible ? ["--visible-fixture"] : []
    } });
    host.center();
    const wc = host.webContents, children = new Map();
    function checkVisibility() {
        if (!visible) assert.ok(!host.isVisible(), "Hidden manager became visible");
        for (const win of children.values()) assert.equal(win.isVisible(), visible, "Unexpected popout visibility");
    }
    wc.on("console-message", info => {
        if (info.level === "error") errors.push(info.message);
    });
    wc.on("preload-error", (_event, _path, error) => errors.push(error.message));
    const origins = new Map();
    wc.setWindowOpenHandler(({ url, frameName }) => {
        if (url !== "about:blank" || !/^DISCORD_CALL_TILE_POPOUT_7_(guild:1:7:11|11|12|13)$/.test(frameName))
            return { action: "deny" };
        return { action: "allow", overrideBrowserWindowOptions: {
            // Keep the native resize frame. Without it Electron on Windows
            // emulates fullscreen by resizing, so the widget never enters it.
            show: false, frame: false, thickFrame: true, ...origins.get(frameName), webPreferences: prefs
        } };
    });
    let testingHover = visible;
    wc.on("did-create-window", (win, details) => {
        children.set(details.frameName, win);
        win.once("closed", () => {
            if (children.get(details.frameName) === win) children.delete(details.frameName);
        });
        win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        // A stationary desktop pointer can enter when the opening grid moves
        // beneath it. Keep it separate from the two scripted pointer paths.
        if (testingHover) win.setIgnoreMouseEvents(true);
        if (visible) win.showInactive();
    });
    await host.loadURL(url);
    if (visible) await preflight(host, area);
    const listeners = wc.listenerCount("did-create-window");
    const run = script => wc.executeJavaScript("fixture." + script);
    const call = (name, ...args) => run(name + "(" + args.map(arg => JSON.stringify(arg)).join() + ")");
    // Hidden windows have no compositor output to time.
    const stalls = result.stalls = {};
    async function plays(stage, action, ms = 1500, watch = [...children.keys()]) {
        if (!visible) return action?.();
        const [samples] = await Promise.all([call("playback", ms, watch, !!action), action?.()]);
        stalls[stage] = Math.max(stalls[stage] ?? 0, ...samples.map(s => s.stall));
        checkPlayback(samples, stage);
    }
    // Chromium ignores a change of window order until a window moves or gains
    // focus. Nudge the manager so it notices whether its page is covered.
    function nudge() {
        const bounds = host.getBounds();
        host.setBounds({ ...bounds, x: bounds.x + 1 });
        host.setBounds(bounds);
    }
    async function manager() {
        if (!visible) return;
        for (let i = 0; i < 100; i++) {
            if (i % 10 === 0) {
                host.moveTop();
                nudge();
            }
            await wait(40);
            if (await wc.executeJavaScript("!document.hidden")) return;
        }
        throw Error("The manager stayed hidden after coming forward");
    }
    const applyPair = async overlay => { await manager(); await call("applyPair", overlay); };
    try {
        await wc.insertCSS(read("renderer.css"));
        await wc.executeJavaScript(read("renderer.js"));
        const patches = await run("joinCall()");
        if (visible) await motion([host, host], "main call", patches);
        const keys = await run("start(" + visible + ")");
        const [stream, camera] = keys.map(key => children.get(key));
        testingHover = false;
        if (visible) for (const win of [stream, camera]) win.setIgnoreMouseEvents(false);
        assert.equal(children.size, 2);
        checkVisibility();
        passed("video");
        if (visible) passed("controls");
        await until(() => camera.listenerCount("will-move") > 0, "Missing client helper snap listeners");
        stream.setBounds({ x: area.x + 48, y: area.y + 40, width: 760, height: 500 });
        await wait(400);
        const drag = b => {
            camera.emit("will-move", {}, b);
            camera.setBounds(b);
            camera.emit("moved");
        };
        for (const bottom of [false, true]) for (const right of [false, true]) {
            const corner = () => {
                const { x, y, width, height } = stream.getBounds();
                return { x: x + (right ? width - 240 : 0), y: y + (bottom ? height - 150 : 0), width: 240, height: 150 };
            };
            const aligned = () => {
                const bounds = camera.getBounds();
                return Object.entries(corner()).every(([k, n]) => Math.abs(bounds[k] - n) <= 1);
            };
            drag({ ...corner(), x: corner().x + (right ? -26 : 26) });
            await until(aligned, "Camera did not snap");
            checkVisibility();
            if (!right && !bottom) await run("loseRow()");
            const b = stream.getBounds();
            stream.setBounds({ ...b, x: b.x + 12, y: b.y + 8, width: b.width - 8, height: b.height - 8 });
            await until(aligned, "Camera lost its corner after move and resize");
            drag({ ...corner(), x: b.x + 220, y: b.y + 140 });
            await wait(240);
            assert.ok(!aligned(), "Camera did not detach");
        }
        passed("snapping");
        // Exercise hidden windows even on the interactive runner.
        if (visible) {
            camera.hide();
            stream.hide();
        }
        const rect = stream.getBounds();
        drag({ x: rect.x + 20, y: rect.y, width: 240, height: 150 });
        await until(() => camera.getBounds().x === rect.x, "Hidden camera did not snap");
        assert.ok(!camera.isVisible(), "Snapping showed the hidden camera");
        await run("click('Pin', true)");
        await until(() => stream.isAlwaysOnTop() && camera.isAlwaysOnTop(), "Pin did not reach Electron");
        assert.ok(!stream.isVisible() && !camera.isVisible(), "Pin showed a hidden popout");
        if (visible) {
            stream.showInactive();
            camera.showInactive();
            await run("dismiss()");
            // Only an overlapping pinned window should raise the manager.
            host.setBounds(stream.getBounds());
            stream.focus();
            await wait(400);
            const a = host.getBounds(), b = stream.getBounds();
            assert.ok(a.x < b.x + b.width && b.x < a.x + a.width &&
                a.y < b.y + b.height && b.y < a.y + a.height, "Manager fixture does not overlap share");
            above(stream, host);
            // Only inject the gesture events. Check the real Windows z-order
            // before the drag, while crossing the share, and after release.
            const left = { x: b.x, y: b.y, width: 240, height: 150 };
            drag(left);
            await until(() => camera.isAlwaysOnTop(), "Camera did not borrow the share pin");
            above(camera, stream);
            camera.emit("will-move", {}, left);
            camera.setBounds({ ...left, x: b.x + 200, y: b.y + 120 });
            await wait(240);
            above(camera, stream);
            assert.ok(camera.isAlwaysOnTop(), "Camera lost priority mid-drag");
            camera.setBounds({ ...left, x: b.x + b.width - left.width });
            camera.emit("moved");
            above(camera, stream);
            await run("reopen()");
            await until(() => host.isFocused() && host.isAlwaysOnTop(), "Manager did not regain priority");
            await wait(350);
            above(host, stream);
            above(host, camera);
            for (const event of ["restore", "leave-full-screen"]) {
                camera.emit(event);
                await wait(150);
                assert.ok(host.isFocused(), "Camera activation stole manager focus");
                above(host, camera);
                above(camera, stream);
            }
            passed("priority");
        }
        await run("click('Unpin', true)");
        await until(() => !stream.isAlwaysOnTop() && !camera.isAlwaysOnTop() && !host.isAlwaysOnTop(), "Priority leaked after Unpin");
        await plays("Tile", () => run("click('Tile windows')"), 2500);
        await wait(2700);
        result.tile = verifyTile(area, [stream, camera].map(painted));
        checkVisibility();
        if (visible) {
            await plays("tiled pair");
            await motion([stream, camera], "Tile windows");
            await applyPair(true);
            assert.ok(camera.isAlwaysOnTop(), "Camera overlay lost its pin");
            const checkCorner = () => {
                const a = stream.getBounds(), b = camera.getBounds();
                return b.width < a.width / 2 && b.height < a.height / 2 &&
                    Math.abs(a.x + a.width - b.x - b.width) <= 2 && Math.abs(a.y + a.height - b.y - b.height) <= 2;
            };
            await until(checkCorner, "Camera not in the bottom right corner");
            const a = stream.getBounds();
            stream.setBounds({ ...a, width: a.width - 64, height: a.height - 48 });
            await until(checkCorner, "Camera did not follow the resized share");
            above(camera, stream);
            const resized = [stream, camera].map(win => win.getBounds());
            await applyPair(false);
            await until(() => !camera.isAlwaysOnTop(), "Side by side kept the automatic camera pin");
            verifyTile(area, [stream, camera].map(painted), "side by side");
            await plays("Side by side");
            await motion([stream, camera], "Side by side");
            await run("click('Undo placement')");
            await until(() => checkCorner() && camera.isAlwaysOnTop(), "Undo did not restore the camera and share");
            assert.deepEqual([stream, camera].map(win => win.getBounds()), resized, "Undo changed the resized overlay");
            above(camera, stream);
            await applyPair(false);
            await until(() => !camera.isAlwaysOnTop(), "Undo changed an automatic pin into a manual pin");
        }
        passed("tile");
        if (visible) {
            const fullListeners = stream.listenerCount("enter-full-screen");
            const exitListeners = stream.listenerCount("leave-full-screen");
            await run("click('Fullscreen', true)");
            await until(() => stream.isFullScreen(), "Fullscreen entry failed");
            await run("click('Exit fullscreen', true)");
            await until(() => !stream.isFullScreen(), "Fullscreen exit failed");
            await until(() => stream.listenerCount("enter-full-screen") === fullListeners &&
                stream.listenerCount("leave-full-screen") === exitListeners, "Fullscreen listeners leaked");
            passed("fullscreen");
        }
        await run("finish()");
        await until(() => stream.isDestroyed() && camera.isDestroyed(), "Windows survived Return all");

        if (visible) {
            const pair = () => keys.map(key => children.get(key));
            for (const remember of [false, true]) {
                await manager();
                await run("prepareReopen(" + remember + ")");
                const old = pair();
                verifyTile(area, old.map(painted), "side by side");
                await run("reopenPair()");
                assert.ok(old.every(w => w.isDestroyed()), "Previous split survived Return all");
                // Do not use Tile to repair the very result being measured.
                await wait(6000);
                checkVisibility();
                verifyTile(area, pair().map(painted), remember ? "side by side" : "auto");
                passed(remember ? "restore-split" : "fresh-split");
            }
            await motion(pair(), "reopened split");
            // Discord can reuse the previous Chromium x with the native size.
            // Reopen by card so the automatic group grid cannot repair the drift.
            const before = host.getBounds();
            const left = screen.getAllDisplays().find(d => d.workArea.x < area.x);
            if (left) host.setBounds(left.workArea);
            for (let cycle = 0; cycle < 2; cycle++) {
                for (const key of keys) {
                    const win = children.get(key);
                    const x = await win.webContents.executeJavaScript("window.screenX");
                    origins.set(key, { ...win.getBounds(), x });
                }
                await run("reopenPair(true)");
                await wait(5000);
                verifyTile(area, pair().map(painted), "side by side");
            }
            origins.clear();
            if (left) host.setBounds(before);
            passed("card-reopen");
            await manager();
            const third = await run("tileThree()");
            await wait(2200);
            const all = [...keys, third], grid = () => all.map(key => children.get(key));
            checkVisibility();
            verifyGrid(area, grid().map(painted));
            // Stop one feed briefly. Trust a clean result only if the monitor
            // reports that window and no other.
            const [control] = await Promise.all([call("playback", 1800), call("freeze", third, 600)]);
            assert.deepEqual(control.filter(s => s.stall > stallLimit).map(s => s.name), ["Camera 12"],
                "Freeze control: " + JSON.stringify(control));
            assert.throws(() => checkPlayback(control, "control"), /Camera 12 froze/);
            passed("freeze-control");
            // Cover the call completely. Discord keeps sending video while any
            // popout is visible, whatever Chromium reports for the main window.
            if (visible) {
                for (const win of grid()) win.moveTop();
                nudge();
            }
            await wait(1500);
            result.coveredCall = await wc.executeJavaScript("document.visibilityState");
            await plays("three-window grid", undefined, 3000);
            await motion(grid(), "three-window grid");
            passed("layout-playback");

            // Return and reopen one window at a time without another Tile.
            // Every other window must keep its painted edges and keep playing.
            const frames = names => names.map(key => [key, painted(children.get(key))]);
            async function unmoved(expected, label) {
                const names = expected.map(([key]) => key);
                try { await until(() => JSON.stringify(frames(names)) === JSON.stringify(expected), label); }
                catch (error) { throw Error(error.message + ": " + JSON.stringify({ expected, actual: frames(names) })); }
            }
            async function reopenOne(key, names) {
                const before = frames(names), others = before.filter(([name]) => name !== key), win = children.get(key);
                origins.set(key, { ...win.getBounds(), x: await win.webContents.executeJavaScript("window.screenX") });
                await plays("single return", () => call("returnCard", key), 700, others.map(([name]) => name));
                assert.ok(win.isDestroyed(), "Returned window survived");
                assert.deepEqual(frames(others.map(([name]) => name)), others, "A return moved another window");
                await call("openCard", key);
                await unmoved(before, "A single reopen moved a window");
                checkVisibility();
                await plays("single reopen", undefined, 700);
            }
            for (const [remember, order] of [[false, all], [true, [...all].reverse()]]) {
                await call("remember", remember);
                const before = frames(all);
                for (const key of order) await reopenOne(key, all);
                // A late correction can arrive after the window looks settled.
                await wait(5000);
                assert.deepEqual(frames(all), before, "Windows drifted after single reopens, Remember=" + remember);
            }
            await call("remember", false);
            origins.clear();
            passed("reopen-each");

            await manager();
            const cameras = await run("cameraCall()"), pairOfCameras = cameras.slice(0, 2);
            assert.equal(children.size, 0, "A window survived the switch to cameras");
            for (const key of pairOfCameras) await call("openCard", key);
            await call("pinCard", cameras[0]);
            await until(() => children.get(cameras[0]).isAlwaysOnTop(), "Camera pin did not reach Electron");
            assert.ok(!children.get(cameras[1]).isAlwaysOnTop(), "Pinning one camera pinned the other");
            await plays("camera Tile", () => run("click('Tile windows')"), 2500);
            await wait(1500);
            verifyTile(area, pairOfCameras.map(key => painted(children.get(key))));
            const halves = frames(pairOfCameras);
            await call("openCard", cameras[2]);
            await wait(1500);
            assert.deepEqual(frames(pairOfCameras), halves, "A third camera moved the tiled pair");
            await run("click('Tile windows')");
            await wait(2200);
            verifyGrid(area, cameras.map(key => painted(children.get(key))));
            await plays("camera grid");
            await motion(cameras.map(key => children.get(key)), "camera grid");
            await reopenOne(cameras[1], cameras);
            origins.clear();
            // The owner can switch a camera off while its popout is open.
            const rest = [cameras[0], cameras[2]], kept = frames(rest);
            await plays("camera off", () => call("cameraOff", cameras[1]), 700, rest);
            await wait(800);
            assert.deepEqual(frames(rest), kept, "A camera switching off moved another window");
            await call("cameraOn", cameras[1]);
            await call("openCard", cameras[1]);
            assert.equal(children.size, 3);
            checkVisibility();
            if (visible) {
                // Pin a fully covered camera. It comes forward without focus, and
                // Chromium can leave its video paused on screen. Record the known
                // problem until the plugin handles it, then make this a failure.
                const [, under, over] = cameras, rect = { x: area.x + 40, y: area.y + 40, width: 360, height: 240 };
                children.get(under).setBounds(rect);
                children.get(over).setBounds({ x: area.x, y: area.y, width: 460, height: 340 });
                children.get(over).moveTop();
                await wait(1500);
                const hidden = () => children.get(under).webContents.executeJavaScript("document.hidden");
                const covered = await hidden();
                await call("pinCard", under);
                await until(() => children.get(under).isAlwaysOnTop(), "Covered camera did not pin");
                await wait(1500);
                above(children.get(under), children.get(over));
                const [sample] = await call("playback", 1000, [under]);
                result.pinCovered = { covered, hidden: await hidden(), frames: sample.frames, stall: sample.stall };
                await call("unpinCard", under);
            }
            await manager();
            await call("restorePair");
            passed("camera-call");
        }

        // Stop is different from Return all. Discord owns the new pair.
        const [nextStream, nextCamera] = keys.map(key => children.get(key));
        await until(() => !nextCamera.isDestroyed() && nextCamera.listenerCount("will-move") > 0,
            "Missing snap observer before shutdown");
        assert.ok(!nextStream.isDestroyed());
        assert.equal(children.size, 2);
        checkVisibility();
        await run("stop()");
        await until(() => wc.listenerCount("did-create-window") === listeners &&
            nextCamera.listenerCount("will-move") === 0, "Native listeners survived stop");
        assert.ok(children.size === 2 && !nextStream.isDestroyed() && !nextCamera.isDestroyed(), "Stop closed Discord windows");
        checkVisibility();
        passed("cleanup");
        assert.deepEqual(errors, []);
        if (visible) result.desktop = "passed";
    } catch (error) {
        for (const message of errors) console.error(message);
        throw error;
    }
}
app.whenReady().then(exercise).catch(error => {
    console.error(error);
    result.error = error.message;
}).finally(() => {
    writeFileSync(join(profile, "result.json"), JSON.stringify(result));
    app.exit(result.error ? 1 : 0);
});
