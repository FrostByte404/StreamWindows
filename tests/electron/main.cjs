const { app, BrowserWindow, ipcMain, screen, session } = require("electron");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { execFileSync } = require("node:child_process");
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const native = require("../../streamWindows/native.ts");
const { checkSeam, waitForSample } = require("../hosted/contract.mjs");
const visible = process.env.STREAMWINDOWS_ELECTRON_VISIBLE === "1";

app.setPath("userData", __dirname);
app.setPath("sessionData", __dirname);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("mute-audio");
app.commandLine.appendSwitch("disable-background-networking");

app.whenReady().then(async () => {
    // The real helper requires a Discord origin. Serve one empty page in an
    // isolated, in-memory session and block all other requests.
    const url = "https://discord.com/__streamwindows_test";
    const local = session.fromPartition("fixture");
    local.webRequest.onBeforeRequest((r, cb) => cb({ cancel: r.url !== url && r.url !== "about:blank" }));
    local.protocol.handle("https", () => new Response("<!doctype html><main></main>", {
        headers: { "Content-Type": "text/html", "Content-Security-Policy": "default-src 'none'" }
    }));
    const prefs = { session: local, backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false };
    const host = new BrowserWindow({ show: false, webPreferences: { ...prefs, preload: join(__dirname, "preload.cjs") } });
    const contents = host.webContents;
    const children = new Map();
    contents.setWindowOpenHandler(({ url, frameName }) => {
        if (url !== "about:blank" || !/^DISCORD_CALL_TILE_POPOUT_QA_(camera|share|pinned)$/.test(frameName))
            return { action: "deny" };
        return { action: "allow", overrideBrowserWindowOptions: {
            show: false, frame: process.argv[2] === "framed", thickFrame: process.argv[2] !== "thin",
            transparent: process.argv[2] === "transparent", width: 680, height: 400,
            backgroundColor: "#263042", webPreferences: prefs
        } };
    });
    contents.on("did-create-window", (win, details) => {
        win.removeMenu();
        if (visible) {
            win.setTitle("StreamWindows · Silent placement test");
            win.showInactive();
        }
        children.set(details.frameName, win);
    });
    for (const method of ["snapshot", "move", "alignStreamWindowEdges", "split", "pin", "manager", "detach"]) ipcMain.handle(method, (event, ...args) => {
        if (event.sender !== contents) throw Error("Unexpected IPC sender");
        return native[method](event, ...args);
    });
    await host.loadURL(url);
    await contents.executeJavaScript(readFileSync(join(__dirname, "renderer.js"), "utf8"));
    const keys = await contents.executeJavaScript("probe.open()");
    const home = screen.getPrimaryDisplay();
    if (process.argv.includes("edges")) {
        assert.equal(process.argv[3], "edges");
        assert.equal(home.scaleFactor, Number(process.argv[4]));
        const event = { sender: contents, senderFrame: contents.mainFrame };
        const camera = children.get(keys[1]);
        const writes = [];
        const set = camera.setAccentColor.bind(camera);
        camera.setAccentColor = value => { writes.push(value); set(value); };
        const resize = () => {
            const rect = camera.getBounds();
            camera.setBounds({ ...rect, width: rect.width - 120 });
            native.snapshot(event, keys);
        };
        for (const [i, key] of keys.entries())
            assert.ok(native.split(event, key, children.get(key).id, home.id, i ? "right" : "left"));
        await wait(350);
        for (let i = 0; i < 2; i++) {
            const { windows } = native.snapshot(event, keys);
            assert.equal(windows.length, 2);
            for (const win of windows) {
                assert.ok(win.splitBorder, "Lost frame on arrival at " + home.scaleFactor);
                assert.equal(children.get(win.key).getAccentColor(), "#000000", "Premature release at " + home.scaleFactor);
            }
        }
        resize();
        for (const pinned of [true, false]) native.pin(event, keys[1], camera.id, pinned);
        assert.deepEqual(writes, ["#000000", null], "Restore inherited behavior, including when unfocused");
        camera.setAccentColor("#1c80ab");
        assert.ok(native.split(event, keys[1], camera.id, home.id, "right"));
        resize();
        assert.equal(camera.getAccentColor().toLowerCase(), "#1c80ab");
        native.detach(event);
        return app.exit(0);
    }
    const others = screen.getAllDisplays().filter(d => d.id !== home.id).sort((a, b) => b.workArea.x - a.workArea.x);
    const cases = [];
    const accents = keys.map(key => children.get(key).getAccentColor?.());
    // Keep a narrow, solid test strip behind the two test windows. Never
    // sample Discord content or save screen data.
    let marker;
    if (visible && process.platform === "win32") {
        const { x, y, width, height } = home.workArea;
        const center = { x: x + Math.round(width / 2), y: y + Math.round(height / 2) };
        const point = screen.dipToScreenPoint(center);
        marker = () => Number(execFileSync(join(__dirname, "FrameBounds.exe"), ["seam", String(point.x), String(point.y)],
            { windowsHide: true, timeout: 5000 }).toString());
        host.setBounds({ x: center.x - 150, y: center.y - 120, width: 300, height: 240 });
        host.setBackgroundColor("#ff00ff");
        await contents.insertCSS("html, body { background: #ff00ff !important; min-height: 100vh; }");
        host.showInactive();
        host.setAlwaysOnTop(true, "pop-up-menu");
        host.moveTop();
        await waitForSample(marker, n => n === 33, "test backdrop is obscured", wait);
        host.setAlwaysOnTop(false);
        // An unrelated pinned window can mask a seam with a false zero.
        host.moveTop();
        await waitForSample(marker, n => n === 33, "unpinned test backdrop is obscured", wait);
        for (const win of children.values()) win.moveTop();
    }
    // Reapply to already-sized windows even on a one-monitor machine.
    for (const source of [...(others.length ? others : [home]), home]) {
        const result = await contents.executeJavaScript(`probe.split(${home.id}, ${source.id})`);
        const native = keys.map(key => {
            const win = children.get(key);
            if (win.isVisible() !== visible) throw Error("Unexpected test window visibility");
            return area(win.getBounds());
        });
        const painted = process.platform === "win32"
            ? keys.map(key => frameBounds(children.get(key))) : undefined;
        if (marker) checkSeam(marker());
        cases.push({ source: (source.id === home.id ? "primary" : "secondary") + " " + source.scaleFactor + "×", native, painted, ...result });
    }
    if (marker) host.hide();
    // Change only the native size after a successful Apply. On Windows the
    // renderer can include invisible margins in both its origin and size.
    const camera = children.get(keys[1]);
    const initial = await contents.executeJavaScript(`probe.watchShrink(${home.id})`);
    const rect = camera.getBounds();
    camera.setBounds({ ...rect, width: rect.width - 96, height: rect.height - 96 });
    const result = await contents.executeJavaScript("probe.afterShrink()");
    const shrink = { initial, ...result, native: area(camera.getBounds()) };
    assert.equal(camera.getAccentColor?.(), accents[1], "Resizing should restore the original edge");
    // Exercise real window stacking and follow events. Only the manual
    // gesture boundary is simulated. Never move the user's mouse.
    const stream = children.get(keys[0]);
    const pinned = camera.isAlwaysOnTop();
    const originalParent = camera.getParentWindow();
    stream.setBounds({ x: home.workArea.x + 20, y: home.workArea.y + 20, width: 900, height: 600 });
    await contents.executeJavaScript("probe.enableSnapping()");
    const corner = () => {
        const { x, y, width, height } = stream.getBounds();
        return { x: x + width - 260, y: y + height - 160, width: 260, height: 160 };
    };
    async function until(ready, message) {
        for (let i = 0; i < 60; i++) {
            if (ready()) return;
            await wait(25);
        }
        assert.ok(ready(), message);
    }
    const attached = (tolerance = 0) => {
        const actual = camera.getBounds();
        return camera.getParentWindow() === originalParent &&
            Object.entries(corner()).every(([field, value]) => Math.abs(actual[field] - value) <= tolerance);
    };
    async function snap() {
        const near = { ...corner(), x: corner().x - 28 };
        camera.emit("will-move", {}, near);
        camera.setBounds(near);
        camera.emit("moved");
        await until(attached, "Camera did not attach to the stream");
    }
    await snap();
    stream.setBounds({ ...stream.getBounds(), x: home.workArea.x + 100, width: 830, height: 520 });
    await until(attached, "Camera lost its corner after move and resize");
    const api = "VencordNative.pluginHelpers.StreamWindows.";
    function checkCorner({ workArea, scaleFactor }) {
        const a = physicalFrame(stream), b = physicalFrame(camera);
        const dx = b.x + b.width - a.x - a.width, dy = b.y + b.height - a.y - a.height;
        assert.ok(Math.abs(dx) <= 1 && Math.abs(dy) <= 1, `Camera edge drift at ${scaleFactor}×: ${dx}, ${dy} px`);
        const box = camera.getBounds();
        assert.ok(box.x >= workArea.x && box.x + box.width <= workArea.x + workArea.width &&
            box.y >= workArea.y && box.y + box.height <= workArea.y + workArea.height, "Camera outside the test display");
    }
    for (const display of [...others, home]) {
        const { id, workArea, scaleFactor } = display;
        if (scaleFactor !== screen.getDisplayMatching(stream.getBounds()).scaleFactor &&
            workArea.width >= 660 && workArea.height >= 410) {
            // A second move can mask a camera sized at the old DPI. Check a
            // single layout request while both windows are still attached.
            const slot = { template: "Single", index: 0 };
            const args = [keys[0], stream.id, id, slot].map(arg => JSON.stringify(arg));
            assert.ok(await contents.executeJavaScript(api + "split(" + args.join(",") + ")"));
            await wait(300);
            assert.equal(screen.getDisplayMatching(stream.getBounds()).id, id);
            assert.ok(attached(2), "Camera changed size or corner after a split to " + scaleFactor + "×");
        }
        if (visible && process.platform === "win32" && scaleFactor === 1.25 && home.scaleFactor === 1 &&
            workArea.width >= 902 && workArea.height >= 600) {
            // Adjacent widths round differently when centered by Move.
            const move = target => contents.executeJavaScript(api + "move(" + JSON.stringify(keys[0]) + "," + stream.id + "," + target + ")");
            for (const width of [900, 901, 902]) {
                assert.ok(await move(home.id));
                stream.setBounds({ ...stream.getBounds(), width, height: 600 });
                await wait(250);
                assert.ok(await move(id));
                await wait(300);
                assert.equal(screen.getDisplayMatching(camera.getBounds()).id, id);
                checkCorner(display);
            }
        }
        const target = { x: workArea.x + 30, y: workArea.y + 30, width: 820, height: 510 };
        stream.setBounds(target);
        // Windows may scale the first size using the old monitor's DPI.
        // Settle the fixture on screen without moving the attached camera.
        await wait(200);
        stream.setBounds(target);
        for (const step of [0, 1]) {
            if (step) stream.setBounds({ ...target, x: target.x + 60, y: target.y + 10 });
            await wait(300);
            if (!visible || process.platform !== "win32" || scaleFactor === 1)
                await until(() => attached(1), "Camera lost its corner across displays");
            if (visible && process.platform === "win32") checkCorner(display);
        }
    }
    if (visible && process.platform === "win32") {
        const above = (upper, lower) => assert.equal(execFileSync(join(__dirname, "FrameBounds.exe"),
            [upper, lower].map(w => w.getNativeWindowHandle().readBigUInt64LE().toString()), { windowsHide: true, timeout: 5000 }).toString().trim(), "above", upper === host ? "Manager behind a popout" : "Camera behind share, pinned=" + stream.isAlwaysOnTop());
        stream.focus();
        await wait(300);
        above(camera, stream);
        const setPin = value => contents.executeJavaScript(api + "pin(" + JSON.stringify(keys[0]) + "," + stream.id + "," + value + ")");
        assert.ok(await setPin(true));
        await wait(300);
        assert.ok(camera.isAlwaysOnTop() && stream.isAlwaysOnTop());
        above(camera, stream);
        stream.minimize();
        await until(() => stream.isMinimized() && !camera.isAlwaysOnTop(), "Minimizing kept the borrowed camera pin");
        assert.ok(camera.isVisible());
        stream.restore();
        await until(() => !stream.isMinimized() && camera.isAlwaysOnTop(), "Camera lost its pin on restore");
        above(camera, stream);
        host.setBounds(stream.getBounds());
        await contents.executeJavaScript(api + "manager(true, [...window.popouts.keys()])");
        await wait(300);
        assert.ok(host.isAlwaysOnTop());
        above(host, stream);
        above(host, camera);
        await contents.executeJavaScript(api + "manager(false, [])");
        assert.ok(!host.isAlwaysOnTop() && stream.isAlwaysOnTop());
        above(stream, host);
        above(camera, host);
        // Focus and stacking can disagree when Windows removes topmost.
        // Probe the strip left of both pinned popouts, inside the host.
        const x = home.workArea.x, y = home.workArea.y;
        stream.setBounds({ ...stream.getBounds(), x: x + 100 });
        host.setBounds({ ...host.getBounds(), x });
        const other = new BrowserWindow({ x: x + 10, y: y + 140, width: 240, height: 160,
            frame: false, show: false, webPreferences: prefs });
        const point = screen.dipToScreenPoint({ x: x + 50, y: y + 210 });
        const checkFront = () => {
            assert.ok(other.isFocused() && !host.isAlwaysOnTop(), "Manager kept focus or priority");
            const hit = execFileSync(join(__dirname, "FrameBounds.exe"), ["front", String(point.x), String(point.y),
                other.getNativeWindowHandle().readBigUInt64LE().toString()], { windowsHide: true, timeout: 5000 });
            assert.equal(hit.toString().trim(), "fixture", "Manager covered the focused window");
            above(other, host);
        };
        try {
            other.show();
            await wait(400);
            checkFront();
            await contents.executeJavaScript(api + "manager(true, [...window.popouts.keys()])");
            await until(() => host.isFocused() && host.isAlwaysOnTop(), "Manager did not activate");
            other.focus();
            await wait(400);
            checkFront();
            host.focus();
            await until(() => host.isFocused() && host.isAlwaysOnTop(), "Manager stayed behind pins after refocus");
            above(host, stream);
            above(host, camera);
            other.focus();
            await wait(400);
            checkFront();
            assert.ok(stream.isAlwaysOnTop() && camera.isAlwaysOnTop());
        } finally {
            other.destroy();
            await contents.executeJavaScript(api + "manager(false, [])");
        }
        assert.equal(await setPin(false), false);
        await wait(300);
        assert.equal(camera.isAlwaysOnTop(), pinned);
        // A different pinned video can raise the manager while this share
        // and its attached camera are both ordinary windows.
        const key = "DISCORD_CALL_TILE_POPOUT_QA_pinned";
        await contents.executeJavaScript(`void window.open("about:blank", "${key}", "popup=yes")`);
        const extra = children.get(key);
        try {
            extra.setBounds({ x: x + 15, y: y + 50, width: 240, height: 160 });
            extra.setAlwaysOnTop(true, "pop-up-menu");
            assert.ok(extra.isAlwaysOnTop(), "Pinned fixture must be above ordinary windows");
            await contents.executeJavaScript(api + `manager(true, [...window.popouts.keys(), "${key}"])`);
            await until(() => host.isFocused() && host.isAlwaysOnTop(), "Pinned video did not raise manager");
            stream.focus();
            await wait(400);
            assert.ok(stream.isFocused() && !host.isAlwaysOnTop());
            above(stream, host);
            above(camera, stream);
        } finally {
            extra.destroy();
            children.delete(key);
            await contents.executeJavaScript(api + "manager(false, [])");
        }
        host.hide();
    }
    await contents.executeJavaScript("probe.stop()");
    assert.ok(camera.getParentWindow() === originalParent);
    assert.equal(camera.isAlwaysOnTop(), pinned);
    assert.equal(stream.getAccentColor?.(), accents[0], "Detach must release the tiled accent");
    await contents.executeJavaScript("probe.enableSnapping()");
    await snap();
    stream.once("close", event => event.preventDefault());
    stream.close();
    await wait(120);
    assert.ok(!stream.isDestroyed());
    stream.setBounds({ ...stream.getBounds(), width: 780 });
    await until(attached, "Vetoed close detached camera");
    await contents.executeJavaScript("window.popouts.values().next().value.close();true");
    await until(() => stream.isDestroyed(), "The share did not close");
    assert.ok(!camera.isDestroyed(), "Closing the share also closed the camera");
    assert.ok(camera.getParentWindow() === originalParent);
    if (process.platform === "win32" && process.argv[2] === "frameless") {
        for (const display of [home, ...others.filter(d => d.scaleFactor !== home.scaleFactor)])
            await checkStandaloneCamera(contents, camera, display);
    }
    await contents.executeJavaScript("probe.stop()");
    if (visible && process.argv[2] === "framed") {
        const event = { sender: contents, senderFrame: contents.mainFrame };
        const normal = camera.getBounds();
        camera.maximize();
        await until(() => camera.isMaximized(), "Camera did not maximize");
        native.snapshot(event, [keys[1]]);
        native.manager(event, true, [keys[1]]);
        await until(() => host.isFocused(), "Manager not focused before Undo");
        const saved = native.rememberBounds(event, keys[1], camera.id);
        assert.ok(saved);
        assert.ok(native.split(event, keys[1], camera.id, home.id, "right"));
        await until(() => !camera.isMaximized(), "Split did not restore the camera");
        assert.ok(host.isFocused(), "Split moved focus away from the manager");
        assert.ok(await native.restoreBounds(event, keys[1], camera.id, saved.display, saved.token));
        await until(() => camera.isMaximized(), "Undo left the camera windowed");
        await wait(300);
        assert.ok(host.isFocused(), "Undo moved focus away from the manager");
        camera.unmaximize();
        await until(() => !camera.isMaximized(), "Camera stayed maximized");
        assert.deepEqual(camera.getBounds(), normal);
        native.manager(event, false, []);
        native.detach(event);
    }
    writeFileSync(join(__dirname, "results.json"), JSON.stringify({ primary: area(home.workArea), cases, shrink }));
    app.exit(0);
}).catch(error => {
    console.error(error);
    app.exit(1);
});

function area({ x, y, width, height }) {
    return { left: x, top: y, width, height };
}

function physicalFrame(win, workArea = false) {
    const handle = win.getNativeWindowHandle().readBigUInt64LE().toString();
    const output = execFileSync(join(__dirname, "FrameBounds.exe"), workArea ? ["work", handle] : [handle], { windowsHide: true, timeout: 5000 });
    const [x, y, width, height] = output.toString().trim().split(" ").map(Number);
    return { x, y, width, height };
}

function frameBounds(win) {
    return area(screen.screenToDipRect(win, physicalFrame(win)));
}

async function checkStandaloneCamera(contents, camera, display) {
    const { x, y, width, height } = display.workArea;
    const size = { width: 480, height: display.scaleFactor === 1 ? 270 : 272 };
    // Let Windows finish a DPI change before measuring the drop.
    for (let i = 0; i < 2; i++) {
        camera.setBounds({ x: x + 60, y: y + 60, ...size });
        await wait(150);
    }
    assert.equal(screen.getDisplayMatching(camera.getBounds()).id, display.id);
    const work = physicalFrame(camera, true);
    const start = physicalFrame(camera);
    for (const right of [true, false]) {
        await contents.executeJavaScript("probe.standaloneCamera(true)");
        camera.setBounds({ x: right ? x + width - size.width - 6 : x + 6, y: right ? y + height - size.height - 6 : y + 6, ...size });
        await wait(120);
        const dropped = physicalFrame(camera);
        await contents.executeJavaScript("probe.standaloneCamera(false)");
        await wait(350);
        const frame = physicalFrame(camera);
        if (display.scaleFactor !== 1) {
            const dx = right ? work.x + work.width - frame.x - frame.width : frame.x - work.x;
            const dy = right ? work.y + work.height - frame.y - frame.height : frame.y - work.y;
            assert.ok(dx >= 0 && dy >= 0 && Math.max(dx, dy) <= Math.ceil(2 * display.scaleFactor),
                "Painted corner outside the Windows work area or too far inside: " + [dx, dy]);
            assert.ok(Math.abs(frame.width - dropped.width) <= 1 && Math.abs(frame.height - dropped.height) <= 1,
                "Scaled edge alignment changed the painted size beyond pixel rounding");
            continue;
        }
        assert.deepEqual(frame, {
            x: right ? work.x + work.width - start.width : work.x,
            y: right ? work.y + work.height - start.height : work.y,
            width: start.width, height: start.height
        }, "A standalone camera must snap its painted frame without resizing");
    }
}
