const { app, BrowserWindow, ipcMain, screen, session } = require("electron");
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const native = require("../../streamWindows/native.ts");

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
            show: false, frame: process.argv[2] === "framed", width: 680, height: 400, webPreferences: prefs
        } };
    });
    contents.on("did-create-window", (win, details) => {
        win.removeMenu();
        children.set(details.frameName, win);
    });
    for (const method of ["snapshot", "move", "pin", "detach"]) ipcMain.handle(method, (event, ...args) => {
        if (event.sender !== contents) throw Error("Unexpected IPC sender");
        return native[method](event, ...args);
    });
    await host.loadURL(url);
    await contents.executeJavaScript(readFileSync(join(__dirname, "renderer.js"), "utf8"));
    const keys = await contents.executeJavaScript("probe.open()");
    const home = screen.getPrimaryDisplay();
    const others = screen.getAllDisplays().filter(d => d.id !== home.id).sort((a, b) => b.workArea.x - a.workArea.x);
    const cases = [];
    // Reapply to already-sized windows even on a one-monitor machine.
    for (const source of [...(others.length ? others : [home]), home]) {
        const result = await contents.executeJavaScript(`probe.split(${home.id}, ${source.id})`);
        const native = keys.map(key => {
            const win = children.get(key);
            if (win.isVisible()) throw Error("A test window became visible");
            return area(win.getBounds());
        });
        cases.push({ source: (source.id === home.id ? "primary" : "secondary") + " " + source.scaleFactor + "×", native, ...result });
    }
    await contents.executeJavaScript("probe.stop()");
    writeFileSync(join(__dirname, "results.json"), JSON.stringify({ primary: area(home.workArea), cases }));
    app.exit(0);
}).catch(error => {
    console.error(error);
    app.exit(1);
});

function area({ x, y, width, height }) {
    return { left: x, top: y, width, height };
}
