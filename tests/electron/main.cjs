const { app, BrowserWindow, ipcMain, screen, session } = require("electron");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { execFileSync } = require("node:child_process");
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const native = require("../../streamWindows/native.ts");
const { checkSeam } = require("../hosted/contract.mjs");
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
        if (url !== "about:blank" || !/^DISCORD_CALL_TILE_POPOUT_QA_(camera|share)$/.test(frameName))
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
    for (const method of ["snapshot", "move", "split", "pin", "manager", "detach"]) ipcMain.handle(method, (event, ...args) => {
        if (event.sender !== contents) throw Error("Unexpected IPC sender");
        return native[method](event, ...args);
    });
    await host.loadURL(url);
    await contents.executeJavaScript(readFileSync(join(__dirname, "renderer.js"), "utf8"));
    const keys = await contents.executeJavaScript("probe.open()");
    const home = screen.getPrimaryDisplay();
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
        host.setAlwaysOnTop(true);
        host.showInactive();
        host.moveTop();
        for (let i = 0; i < 15 && marker() !== 33; i++) await wait(100);
        assert.equal(marker(), 33, "Test backdrop is obscured");
        host.setAlwaysOnTop(false);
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
    for (const { workArea } of [...others, home]) {
        stream.setBounds({ x: workArea.x + 30, y: workArea.y + 30, width: 820, height: 510 });
        await until(() => attached(1), "Camera lost its corner across displays");
    }
    if (visible && process.platform === "win32") {
        const above = (upper, lower) => assert.equal(execFileSync(join(__dirname, "FrameBounds.exe"),
            [upper, lower].map(w => w.getNativeWindowHandle().readBigUInt64LE().toString()), { windowsHide: true, timeout: 5000 }).toString().trim(), "above", upper === host ? "Manager behind a popout" : "Camera behind share, pinned=" + stream.isAlwaysOnTop());
        stream.focus();
        await wait(300);
        above(camera, stream);
        const api = "VencordNative.pluginHelpers.StreamWindows.";
        const setPin = value => contents.executeJavaScript(api + "pin(" + JSON.stringify(keys[0]) + "," + stream.id + "," + value + ")");
        assert.ok(await setPin(true));
        await wait(300);
        assert.ok(camera.isAlwaysOnTop() && stream.isAlwaysOnTop());
        above(camera, stream);
        host.setBounds(stream.getBounds());
        await contents.executeJavaScript(api + "manager(true, [...window.popouts.keys()])");
        await wait(300);
        assert.ok(host.isAlwaysOnTop());
        above(host, stream);
        above(host, camera);
        await contents.executeJavaScript(api + "manager(false, [])");
        assert.ok(!host.isAlwaysOnTop() && stream.isAlwaysOnTop());
        assert.equal(await setPin(false), false);
        await wait(300);
        assert.equal(camera.isAlwaysOnTop(), pinned);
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
    await contents.executeJavaScript("probe.stop()");
    writeFileSync(join(__dirname, "results.json"), JSON.stringify({ primary: area(home.workArea), cases, shrink }));
    app.exit(0);
}).catch(error => {
    console.error(error);
    app.exit(1);
});

function area({ x, y, width, height }) {
    return { left: x, top: y, width, height };
}

function frameBounds(win) {
    const handle = win.getNativeWindowHandle().readBigUInt64LE().toString();
    const output = execFileSync(join(__dirname, "FrameBounds.exe"), [handle], { windowsHide: true, timeout: 5000 });
    const [x, y, width, height] = output.toString().trim().split(" ").map(Number);
    return area(screen.screenToDipRect(win, { x, y, width, height }));
}
