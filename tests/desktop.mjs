// Test boundary for Electron and Chromium. The renderer talks to the real
// native.ts through the same promise-shaped preload methods as on desktop.
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const tools = createRequire(resolve(process.env.STREAMWINDOWS_TEST_ROOT || ".", "package.json"));
const dom = createRequire(resolve(process.env.STREAMWINDOWS_DOM_ROOT || ".", "package.json"));
const { JSDOM, VirtualConsole } = dom("jsdom");

function compile(entry) {
    const { outputFiles } = tools("esbuild").buildSync({
        entryPoints: [fileURLToPath(new URL("../streamWindows/" + entry, import.meta.url))], bundle: true, write: false,
        platform: "node", format: "cjs", target: "es2022", packages: "external",
        loader: { ".css": "empty" }, jsx: "automatic"
    });
    return new vm.Script(outputFiles[0].text, { filename: entry });
}

export const renderer = compile("index.ts");
const native = compile("native.ts");
export { dom };

// Advance all documents and IPC on one timeline. Drain promises, mutations
// and React commits between callbacks, including callbacks at the same time.
export function timeline() {
    let now = 0, id = 0;
    const tasks = new Map();
    function schedule(fn, delay, interval) {
        tasks.set(++id, { fn, at: now + delay, interval });
        return id;
    }
    const timers = {
        setTimeout: (fn, ms = 0) => schedule(fn, ms, 0),
        setInterval: (fn, ms) => schedule(fn, ms, ms),
        clearTimeout: id => tasks.delete(id),
        clearInterval: id => tasks.delete(id)
    };
    // IPC settles in microtasks, which may enqueue a React task on the next turn.
    const drain = () => new Promise(resolve => setImmediate(() => setImmediate(resolve)));
    return {
        timers, now: () => now, get pending() { return tasks.size; },
        async advance(ms, sync) {
            const end = now + ms;
            await drain();
            for (let budget = 5000; budget; budget--) {
                // Map iteration preserves insertion order when deadlines tie.
                let key, task;
                for (const [id, candidate] of tasks) {
                    if (candidate.at <= end && (!task || candidate.at < task.at)) {
                        key = id;
                        task = candidate;
                    }
                }
                if (!task) { now = end; return; }
                now = task.at;
                if (task.interval) task.at += task.interval;
                else tasks.delete(key);
                sync(task.fn);
                await drain();
            }
            throw Error("Simulated call did not settle");
        }
    };
}

export function display(id, x, y, pixels, scaleFactor) {
    const [width, height] = pixels.map(n => Math.round(n / scaleFactor));
    return { id, pixels, scaleFactor, workArea: { x, y, width, height } };
}

function setScreen(w, d) {
    const { x, y, width, height } = d.workArea;
    Object.defineProperties(w.screen, {
        availLeft: { configurable: true, value: x }, availTop: { configurable: true, value: y },
        availWidth: { configurable: true, value: width }, availHeight: { configurable: true, value: height }
    });
    w.devicePixelRatio = d.scaleFactor;
}

export function desktop(clock, errors) {
    const displays = [
        display(70, 0, 0, [2401, 1351], 1.25),
        display(41, -1365, -123, [2048, 1154], 1.5),
        display(93, 1921, 80, [1601, 901], 1)
    ];
    const documents = [], windows = new Map(), opened = [], moves = [];
    let nextId = 0;
    function view(html) {
        const virtualConsole = new VirtualConsole();
        virtualConsole.on("jsdomError", error => errors.push(error));
        const { window: w } = new JSDOM(html, { pretendToBeVisual: true, virtualConsole });
        documents.push(w);
        Object.assign(w, clock.timers, { focus() { w.focused = true; } });
        w.performance.now = clock.now;
        w.HTMLElement.prototype.setPointerCapture = function () { this.captured = true; };
        const doc = w.document;
        doc.fullscreenElement = null;
        function fullscreen(element) {
            doc.fullscreenElement = element;
            doc.dispatchEvent(new w.Event("fullscreenchange"));
        }
        doc.exitFullscreen = async () => fullscreen(null);
        w.HTMLElement.prototype.requestFullscreen = async function () { fullscreen(this); };
        return w;
    }

    const main = view('<aside><video></video></aside><main></main><div id="modal"></div>');
    setScreen(main, displays[0]);
    const parent = Object.assign(new EventEmitter(), {
        mainFrame: { origin: "https://discord.com" }, session: {}, isDestroyed: () => false
    });
    const event = { sender: parent, senderFrame: parent.mainFrame };
    function at({ x, y }) {
        return displays.find(({ workArea: a }) => x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height)
            ?? displays[0];
    }
    const host = Object.assign(new EventEmitter(), {
        pinned: false, minimized: false, focused: false, webContents: parent,
        isDestroyed: () => false, isMinimized: () => host.minimized, restore() { host.minimized = false; },
        isAlwaysOnTop: () => host.pinned, setAlwaysOnTop(value) { host.pinned = value; },
        isVisible: () => !host.minimized, isFocused: () => host.focused, show() {}, moveTop() {}, focus() { host.focused = true; },
        getBounds: () => ({ x: 0, y: 0, width: 1920, height: 1080 })
    });
    const electron = {
        BrowserWindow: {
            fromWebContents: wc => wc === parent ? host : null, getAllWindows: () => [...windows.values()],
            getFocusedWindow: () => host.focused ? host : [...windows.values()].find(win => win.w.focused) ?? null
        },
        screen: {
            getAllDisplays: () => displays, getDisplayNearestPoint: at,
            getDisplayMatching(rect) {
                function overlap({ workArea: a }) {
                    const dx = Math.min(rect.x + rect.width, a.x + a.width) - Math.max(rect.x, a.x);
                    const dy = Math.min(rect.y + rect.height, a.y + a.height) - Math.max(rect.y, a.y);
                    return Math.max(0, dx) * Math.max(0, dy);
                }
                return displays.reduce((best, d) => overlap(d) > overlap(best) ? d : best);
            }
        }
    };
    const module = { exports: {} };
    native.runInNewContext({ module, ...clock.timers, require(name) {
        if (name === "electron") return electron;
        throw Error("Unexpected desktop import " + name);
    } });
    const helper = Object.fromEntries(Object.entries(module.exports).map(([name, fn]) => [name, async (...args) => {
        if (name !== "move") return structuredClone(await fn(event, ...args));
        // A renderer fallback can land in the right place after a native
        // failure. Record whether the desktop helper verified each move.
        const move = { destination: args[2] };
        moves.push(move);
        move.verified = await fn(event, ...args);
        return move.verified;
    }]));

    function open(key, destination) {
        const w = view('<div id="app-mount"><div data-popout-root><video></video></div></div>');
        const doc = w.document;
        Object.defineProperties(doc.querySelector("video"), { videoWidth: { value: 1600 }, videoHeight: { value: 1200 } });
        Object.defineProperty(doc, "hidden", { get: () => win.minimized });
        const win = new Proxy(Object.assign(new EventEmitter(), {
            id: ++nextId, w, doc, full: false, minimized: false, pinned: false, resizes: [], frameDelay: 0,
            webContents: { session: parent.session, opener: parent.mainFrame, isDestroyed: () => w.closed,
                mainFrame: { name: key, origin: parent.mainFrame.origin } },
            isDestroyed: () => w.closed, isMinimized: () => win.minimized, isMaximized: () => false,
            isAlwaysOnTop: () => win.pinned,
            setAlwaysOnTop(value) { win.pinned = value; win.emit("always-on-top-changed", {}, value); },
            visible: true, isVisible: () => win.visible && !win.minimized,
            raises: 0, moveTop() { win.raises++; win.visible = true; },
            parent: null,
            getParentWindow: () => win.parent,
            setParentWindow(parent) { win.parent = parent; },
            dragTo(x, y) {
                const next = { ...win.getBounds(), x, y };
                win.emit("will-move", {}, next);
                win.setBounds(next);
                win.emit("moved");
            },
            restore() { win.minimized = false; },
            focus: w.focus,
            isFullScreen: () => win.full,
            setFullScreen(full) {
                win.full = full;
                win.emit(full ? "enter-full-screen" : "leave-full-screen");
            },
            getBounds: () => ({ x: w.screenX, y: w.screenY, width: w.outerWidth, height: w.outerHeight }),
            getContentBounds: () => ({ ...win.getBounds(), y: w.screenY + 32, height: w.innerHeight - 32 }),
            setBounds({ x, y, width, height }) {
                const moved = w.screenX !== x || w.screenY !== y;
                const resized = w.outerWidth !== width || w.outerHeight !== height;
                w.screenX = x; w.screenY = y;
                w.innerWidth = w.outerWidth = width;
                w.innerHeight = w.outerHeight = height;
                setScreen(w, electron.screen.getDisplayMatching(win.getBounds()));
                if (moved) win.emit("move");
                if (resized) win.emit("resize");
            }
        }), {
            // Electron marshals rectangles across the native boundary.
            // A simulated window must not retain the helper VM's prototype.
            get(target, name) {
                const value = target[name];
                return name === "setBounds" ? rect => value({ ...rect }) : value;
            }
        });
        win.setBounds({ x: destination.workArea.x + 40, y: destination.workArea.y + 40, width: 854, height: 480 });
        w.moveTo = (x, y) => win.setBounds({ ...win.getBounds(), x, y });
        w.resizeTo = (width, height) => {
            win.resizes.push({ width, height });
            win.setBounds({ ...win.getBounds(), width, height });
            // Some builds acknowledge the content size before adding the OS frame.
            if (win.frameDelay) clock.timers.setTimeout(() => {
                w.outerWidth += 8;
                w.outerHeight += 30;
            }, win.frameDelay);
        };
        opened.push(win);
        windows.set(key, win);
        parent.emit("did-create-window", win, { frameName: key });
        return win;
    }

    return { main, host, documents, windows, opened, displays, helper, moves, open, parent };
}
