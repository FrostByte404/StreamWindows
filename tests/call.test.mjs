import assert from "node:assert/strict";
import test from "node:test";
import { call, share, windowKey } from "./call.mjs";
import { display } from "./desktop.mjs";
import { splitCall } from "./tear/split-host.mjs";

const screen = share("11"), camera = "11";
const three = ["11", "12", "13"];
const launcher = root => root.querySelector(".vc-sw-launch");
const bar = win => win.doc.querySelector(".vc-sw-controls");
const manager = c => c.doc.querySelector("#vc-stream-windows-manager");

function styled(node, visible) {
    const css = node.ownerDocument.defaultView.getComputedStyle(node);
    // jsdom returns an empty string for the initial opacity of 1.
    assert.equal(css.opacity || "1", visible ? "1" : "0", "Control opacity");
    const button = node.querySelector("button");
    if (button) {
        assert.equal(css.pointerEvents, "none", "Padding never captures clicks");
        assert.equal(node.ownerDocument.defaultView.getComputedStyle(button).pointerEvents, visible ? "auto" : "none");
    } else assert.equal(css.pointerEvents, visible ? "auto" : "none", "Control hit testing");
}

function upperLeft(button, popout = false, full = false) {
    const css = button.ownerDocument.defaultView.getComputedStyle(button);
    assert.equal(css.position, popout ? "fixed" : "absolute");
    assert.equal(css.left, "12px");
    assert.equal(css.top, popout && !full ? "52px" : "12px");
}

function counts(c, expected) {
    const report = c.report();
    assert.deepEqual(report.compatibility.unavailable, []);
    for (const [field, count] of Object.entries(expected))
        assert.equal(report[field], count, field + " in " + JSON.stringify(report));
}

async function popAll(c) {
    c.click(manager(c).querySelectorAll(".vc-sw-video").length === 1 ? "Pop out" : "Pop out all");
    await c.advance(1800);
    counts(c, { opening: 0, windows: c.windows.size, popoutTargets: c.windows.size, popoutButtons: c.windows.size });
}

test("simulated call · duplicate share rows produce one card and one popout alongside the camera", async t => {
    const c = await call(t, { cameras: [camera] });
    const [share] = c.rtc.getStreamParticipants();
    c.rtc.getStreamParticipants = () => [share, { ...share }];
    c.change();
    await c.advance();
    counts(c, { streams: 1, cameras: 1, inlineButtons: 2 });
    assert.equal(manager(c).querySelectorAll(".vc-sw-video").length, 2);
    await popAll(c);
    assert.equal(c.windows.size, 2);
});

const targets = c => [...manager(c).querySelectorAll('[aria-label="Monitor map"] button')];
const displayButton = (c, index) => targets(c).find(b => b.getAttribute("aria-label").endsWith("Display " + index));
const selectSource = (c, id) => c.click(c.card(id).querySelector("button[aria-pressed][aria-label^='Select ']"));

test("simulated call · camera and share offer the same display and window actions", async t => {
    const c = await call(t, { cameras: [camera] });
    assert.ok(c.card(camera).querySelector('select[aria-label="Pop out Camera 11 to display"]'));
    move(c, camera, "2");
    await c.advance(1600);
    assert.equal(c.windows.size, 1);
    assert.equal(c.card(camera).querySelector("select").selectedOptions[0].textContent, "Display 3");
    move(c, screen, "1");
    await c.advance(1600);
    for (const id of [camera, screen]) {
        const card = c.card(id);
        for (const label of ["Pin", "Fullscreen", "Return", "Bring forward", "Set default"])
            assert.ok([...card.querySelectorAll("button")].some(b => b.textContent === label || b.getAttribute("aria-label") === label), label);
    }
    assert.equal(c.card(camera).querySelector(".vc-sw-level"), null);
    assert.equal(displayButton(c, 3).querySelectorAll(".vc-sw-webcam").length, 1);
    assert.equal(displayButton(c, 2).querySelectorAll(".vc-sw-webcam").length, 0);
    assert.equal(displayButton(c, 2).querySelectorAll(".vc-sw-landscape").length, 1);
});

test("simulated call · layout previews follow monitor map order without renumbering displays", async t => {
    const c = await call(t);
    c.click("Layouts");
    c.click("Design layout");
    const menus = [...manager(c).querySelectorAll(".vc-sw-displays select")];
    assert.deepEqual(menus.map(m => m.getAttribute("aria-label")), [2, 1, 3].map(n => "Template for display " + n));
    c.input(menus[0], "Single");
    assert.equal(layoutField(c, "Slot display").value, "1");
});

test("simulated call · monitor map opens only the selected camera, then moves the share independently", async t => {
    const c = await call(t, { cameras: [camera], audio: "discord" });
    c.settings({ autoTile: false, audio: true });
    c.click("Pop out", c.card(screen));
    await c.advance(1500);
    c.click("Pin", c.card(screen));
    const before = c.pop(screen).getBounds();
    assert.equal(targets(c).length, 3);
    assert.ok(displayButton(c, 1).getAttribute("aria-disabled") === "true", "the current display is not a move target");
    selectSource(c, camera);
    assert.match(displayButton(c, 3).getAttribute("aria-label"), /Camera 11/);
    c.click(displayButton(c, 3));
    await c.advance(2400);
    assert.deepEqual(c.pop(screen).getBounds(), before);
    assert.ok(c.pop(screen).pinned);
    assert.equal(c.pop(camera).pinned, false);
    assert.equal(c.card(camera).querySelector("select").selectedOptions[0].textContent, "Display 3");
    assert.equal(c.card(camera).querySelector("input[type=range]"), null);
    selectSource(c, screen);
    c.click(displayButton(c, 2));
    await c.advance(1600);
    assert.equal(c.card(screen).querySelector("select").selectedOptions[0].textContent, "Display 2");
    assert.ok(c.pop(screen).pinned);
    assert.equal(displayButton(c, 3).querySelectorAll(".vc-sw-scene").length, 1);
    assert.equal(manager(c).querySelector(".vc-sw-map :is(video,img,iframe)"), null);
    assert.ok(displayButton(c, 3).querySelector("canvas").hidden);
    assert.match(displayButton(c, 3).textContent, /Camera 11/);
    assert.equal(c.windows.size, 2);
    assert.equal(c.states.size, 1);
});

test("simulated call · playback readings distinguish one person's camera and share, including dropped frames", async t => {
    const c = await call(t, { cameras: [camera] });
    let total = 100;
    const mock = (id, width, height) => {
        const video = c.inline(id).querySelector("video");
        Object.defineProperties(video, {
            readyState: { value: 4 }, paused: { value: false }, videoWidth: { value: width }, videoHeight: { value: height }
        });
        video.getVideoPlaybackQuality = () => ({
            totalVideoFrames: id === screen ? total : total * 2,
            droppedVideoFrames: id === screen ? total / 10 : 0
        });
    };
    mock(screen, 1920, 1080);
    mock(camera, 640, 360);
    await c.advance(1000);
    total += 30;
    await c.advance(1000);
    assert.match(c.card(screen).textContent, /1920 × 1080 · 27 FPS/);
    assert.match(c.card(camera).textContent, /640 × 360 · 60 FPS/);
    c.view("focus");
    await c.advance(1100);
    assert.doesNotMatch(c.card(screen).textContent, /1920|27 FPS/);
    assert.doesNotMatch(c.card(camera).textContent, /640|60 FPS/);
    assert.match(c.card(camera).textContent, /Video stats unavailable/);
});

for (const mode of ["placeholder", "wrapper", "canvas", "unmarked", "conflict", "two ready"]) {
    test("regression131 · inline share and webcam statistics with " + mode, async t => {
        const c = await call(t, { cameras: [camera] });
        const ids = [screen, camera];
        for (const id of ids) {
            const host = c.inline(id), video = host.querySelector("video");
            const ready = node => Object.defineProperties(node, {
                readyState: { value: 4 }, paused: { value: false },
                videoWidth: { value: id === screen ? 1280 : 640 }, videoHeight: { value: id === screen ? 720 : 360 }
            });
            ready(video);
            if (mode === "placeholder") host.prepend(c.doc.createElement("video"));
            if (mode === "wrapper") video.parentElement.dataset.callTile = "";
            if (mode === "canvas") video.replaceWith(c.doc.createElement("canvas"));
            if (mode === "conflict") video.parentElement.dataset.callTile = "other";
            if (mode === "two ready") host.append(ready(c.doc.createElement("video")));
            if (mode === "unmarked") {
                delete host.dataset.seleniumVideoTile;
                host.className = "videoWrapper_mock";
            }
        }
        await c.advance(2500);
        assert.equal(c.doc.querySelectorAll(".vc-sw-launch").length, 2);
        for (const id of ids) {
            const match = mode === "placeholder" || mode === "wrapper";
            assert.match(c.card(id).textContent, match ? id === screen ? /1280 × 720/ : /640 × 360/ : /Video stats unavailable/);
        }
    });
}

test("simulated call · inline playback accepts an exact call tile and rejects ambiguous owners", async t => {
    const c = await call(t, { cameras: [camera] });
    const host = c.inline(camera);
    host.dataset.callTile = host.dataset.seleniumVideoTile;
    delete host.dataset.seleniumVideoTile;
    Object.defineProperties(host.querySelector("video"), {
        readyState: { value: 4 }, videoWidth: { value: 640 }, videoHeight: { value: 360 }
    });
    await c.advance(1100);
    assert.match(c.card(camera).textContent, /640 × 360/);
    assert.doesNotMatch(c.card(screen).textContent, /640 × 360/);
    const wrapper = c.doc.createElement("div");
    wrapper.dataset.seleniumVideoTile = host.dataset.callTile;
    host.before(wrapper);
    wrapper.append(host);
    await c.advance(1100);
    assert.match(c.card(camera).textContent, /640 × 360/, "Nested markers identify the same video");
    const duplicate = host.cloneNode(false);
    duplicate.append(c.doc.createElement("video"));
    host.after(duplicate);
    await c.advance(1100);
    assert.match(c.card(camera).textContent, /Video stats unavailable/);
    duplicate.remove();
    host.dataset.callTile = "unrelated";
    await c.advance(1100);
    assert.match(c.card(camera).textContent, /Video stats unavailable/, "Never borrow another participant's video");
});

test("simulated call · popout readings track the video, not window size, and forget stale counters", async t => {
    const c = await call(t);
    c.click("Pop out");
    await c.advance(1200);
    const video = c.pop(screen).w.document.querySelector("video");
    let total = 40;
    manager(c).querySelector(".vc-sw-feed canvas").getContext = () => null;
    Object.defineProperties(video, { readyState: { value: 4 }, paused: { value: false, writable: true } });
    video.getVideoPlaybackQuality = () => ({ totalVideoFrames: total, droppedVideoFrames: 0 });
    await c.advance(1000);
    total += 24;
    await c.advance(1000);
    assert.match(c.card(screen).textContent, /Screen share · Window \d+ × \d+/);
    assert.match(c.card(screen).textContent, /Video 1600 × 1200 · 24 FPS/);
    const statsTitle = () => c.card(screen).querySelector(".vc-sw-stats").title;
    assert.match(statsTitle(), /24 FPS.*average.*brief stalls/i);
    total = 3;
    await c.advance(1000);
    assert.doesNotMatch(c.card(screen).textContent, /24 FPS|-[0-9]+ FPS/);
    assert.doesNotMatch(statsTitle(), /average/i);
    video.getVideoPlaybackQuality = () => { throw Error("No counter"); };
    await c.advance(1000);
    assert.match(c.card(screen).textContent, /1600 × 1200 · — FPS/);
    video.paused = true;
    await c.advance(1000);
    assert.match(c.card(screen).textContent, /Paused/);
    c.click("Return");
    await c.advance(1200);
    assert.doesNotMatch(c.card(screen).textContent, /1600|24 FPS|Paused/);
});

test("simulated call · changing tabs clears the previous move confirmation", async t => {
    const c = await call(t);
    move(c, screen, 2);
    await c.advance(2500);
    assert.match(layoutStatus(c), /Moved stream/);
    c.settingsPage("Audio");
    assert.doesNotMatch(layoutStatus(c), /Moved stream/);
    c.click("Close Settings");
    assert.doesNotMatch(layoutStatus(c), /Moved stream/);
});

test("simulated call · map previews use only the single playing popout and clear stale frames", async t => {
    const c = await call(t);
    // Electron truncates fractional timer delays. A fixed 33 ms tick runs too fast.
    const owner = c.doc.defaultView;
    for (const method of ["setTimeout", "setInterval"]) {
        const timer = owner[method].bind(owner);
        t.mock.method(owner, method, (fn, ms, ...args) => timer(fn, Math.trunc(ms), ...args));
    }
    c.click("Pop out");
    await c.advance(1000);
    const doc = c.pop(screen).w.document;
    const video = doc.querySelector("video");
    const canvas = manager(c).querySelector(".vc-sw-feed canvas");
    const draws = [];
    canvas.getContext = () => ({ fillRect() {}, drawImage: source => draws.push(source) });
    Object.defineProperty(video, "readyState", { value: 4 });
    Object.defineProperty(video, "paused", { value: false });
    await c.advance(4000);
    const frames = draws.length;
    assert.ok(frames >= 119 && frames <= 120 && draws.every(source => source === video), "Smooth bounded preview updates");
    assert.equal(canvas.hidden, false);
    video.after(doc.createElement("video"));
    await c.advance(700);
    assert.equal(canvas.hidden, true);
    assert.equal(draws.length, frames);
    video.nextSibling.remove();
    await c.advance(700);
    assert.equal(canvas.hidden, false);
    c.click("Settings");
    const covered = draws.length;
    await c.advance(1200);
    assert.equal(draws.length, covered, "Settings suspends hidden video previews");
    assert.equal(canvas.hidden, true);
    c.click("Close Settings");
    await c.advance(500);
    assert.equal(manager(c).querySelector(".vc-sw-feed canvas"), canvas);
    assert.ok(draws.length > covered);
    const total = draws.length;
    assert.ok(total >= 2 && draws.every(source => source === video));
    // The new layout previews use a separate canvas. Only watch the map's canvas.
    c.doc.defaultView.HTMLCanvasElement.prototype.getContext = () => null;
    c.click("Layouts");
    await c.advance(1800);
    assert.equal(draws.length, total);
    assert.ok(!canvas.isConnected && canvas.hidden);
});

test("simulated call · the map samples fast video at 30 FPS without repainting slow or paused frames", async t => {
    const { c, stream, cam } = await cameraPair(t);
    const videos = [stream, cam].map(win => win.doc.querySelector("video"));
    const draws = [0, 0];
    c.doc.defaultView.HTMLCanvasElement.prototype.getContext = () => ({
        fillRect() {}, drawImage(video) { draws[videos.indexOf(video)]++; }
    });
    for (const [i, video] of videos.entries()) {
        Object.defineProperties(video, { readyState: { value: 4 }, paused: { value: false, configurable: true } });
        video.getVideoPlaybackQuality = () => ({
            totalVideoFrames: 1 + Math.floor(stream.w.performance.now() * (i ? 15 : 60) / 1000),
            droppedVideoFrames: 0
        });
    }
    await c.advance(1000);
    assert.ok(draws[0] >= 29 && draws[0] <= 30, "Share preview paints at most 30 new frames per second");
    assert.ok(draws[1] >= 15 && draws[1] <= 16, "The 15 FPS camera does not repaint the same frame");
    const steady = draws[0];
    const video = videos[0];
    video.getVideoPlaybackQuality = () => ({ totalVideoFrames: 777, droppedVideoFrames: 1 });
    await c.advance(300);
    assert.equal(draws[0], steady + 1, "No repeated paints while waiting for presentation");
    await c.advance(300);
    assert.equal(draws[0], steady + 2, "One final paint after the decoded frame settles");
    Object.defineProperty(video, "paused", { value: true });
    await c.advance(100);
    Object.defineProperty(video, "paused", { value: false });
    await c.advance(100);
    assert.equal(draws[0], steady + 3, "Resuming redraws even if the counter stayed the same");
    // The popout can drop a presentation while the manager can still sample the video.
    video.getVideoPlaybackQuality = () => ({ totalVideoFrames: 778, droppedVideoFrames: 2 });
    await c.advance(100);
    assert.equal(draws[0], steady + 4, "A new source frame is not a duplicate when the presented count is unchanged");
});

for (const lag of [0, 40, 66, 180, 300]) test("regression131 · last slide reaches the monitor map with a presentation lag of " + lag, async t => {
    const c = await call(t);
    c.click("Pop out");
    await c.advance(1000);
    const video = c.pop(screen).doc.querySelector("video");
    let count = 1, presented = 1;
    const draws = [];
    c.doc.defaultView.HTMLCanvasElement.prototype.getContext = () => ({
        fillRect() {}, drawImage(source) { if (source === video) draws.push(presented); }
    });
    Object.defineProperties(video, { readyState: { value: 4 }, paused: { value: false } });
    video.getVideoPlaybackQuality = () => ({ totalVideoFrames: count, droppedVideoFrames: 0 });
    await c.advance(100);
    assert.equal(draws.at(-1), 1);
    count++;
    if (lag) await c.advance(lag);
    presented++;
    await c.advance(1000);
    assert.equal(draws.at(-1), 2);
    const settled = draws.length;
    assert.ok(settled <= 3, "At most one trailing paint");
    await c.advance(3000);
    assert.equal(draws.length, settled, "An idle slide stops repainting");
});

test("audit131 · previews use the latest intersection and sleep behind Settings", async t => {
    const c = await call(t, { cameras: [camera] });
    const owner = c.doc.defaultView, callbacks = [];
    owner.IntersectionObserver = class {
        constructor(callback) { callbacks.push(callback); }
        observe() {}
        disconnect() {}
    };
    c.click("Layouts");
    for (const callback of callbacks) callback([{ isIntersecting: false }, { isIntersecting: true }]);
    const timer = t.mock.method(owner, "setTimeout");
    const frames = () => timer.mock.calls.filter(x => x.arguments[1] <= 34).length;
    await c.advance(240);
    assert.ok(frames() >= 6);
    c.click("Settings");
    await c.advance(100);
    const covered = frames();
    await c.advance(500);
    assert.equal(frames(), covered);
    c.click("Close Settings");
    await c.advance(250);
    assert.ok(frames() > covered);
});

test("audit131 · a camera arriving just before the shared tick needs a real FPS sample", async t => {
    const c = await call(t);
    await c.advance(875);
    c.state.cameras = [camera];
    c.change();
    const video = c.inline(camera).querySelector("video");
    Object.defineProperties(video, {
        readyState: { value: 4 }, paused: { value: false }, videoWidth: { value: 640 }, videoHeight: { value: 360 }
    });
    let total = 300;
    video.getVideoPlaybackQuality = () => ({ totalVideoFrames: total, droppedVideoFrames: 0 });
    await c.advance(123);
    assert.match(c.card(camera).textContent, /640 × 360/);
    total++;
    await c.advance(5);
    assert.doesNotMatch(c.card(camera).textContent, /\d+ FPS/);
    total += 59;
    await c.advance(1000);
    assert.match(c.card(camera).textContent, /60 FPS/);
});

test("audit131 · inline statistics share one document scan per second", async t => {
    const c = await call(t, { shares: ["11", "12", "13", "14"], cameras: [camera] });
    const query = t.mock.method(c.doc, "querySelectorAll");
    const reads = () => query.mock.calls.filter(call => call.arguments[0].startsWith("[data-selenium-video-tile]")).length;
    await c.advance(2100);
    assert.equal(reads(), 2);
    c.click("Settings");
    await c.advance(2100);
    assert.equal(reads(), 2);
});

test("audit131 · alternate call tile markers exclude self and unwatched participants", async t => {
    const c = await call(t, { cameras: [camera] });
    for (const id of [screen, camera, "self", "55", "66"]) {
        const tile = c.inline(id);
        delete tile.dataset.seleniumVideoTile;
        tile.dataset.callTile = id;
    }
    await c.advance(100);
    assert.ok(c.inline(screen).querySelector(".vc-sw-launch"));
    assert.ok(c.inline(camera).querySelector(".vc-sw-launch"));
    assert.equal(c.doc.querySelectorAll(".vc-sw-launch").length, 2);
});

test("regression131 · inline layout previews share one document scan per frame", async t => {
    const c = await call(t, { cameras: [camera] });
    c.click("Layouts");
    const queries = t.mock.method(c.doc, "querySelectorAll");
    const count = () => queries.mock.calls.filter(call => call.arguments[0].startsWith("[data-selenium-video-tile]")).length;
    await c.advance(600);
    assert.ok(count() >= 17 && count() <= 19, "Expected one call grid scan per tick, got " + count());
    c.close();
    const closed = count();
    await c.advance(650);
    assert.equal(count(), closed);
});

test("simulated call · shared layout previews stop while hidden and on close", async t => {
    const { c, stream } = await cameraPair(t);
    const video = stream.doc.querySelector("video");
    Object.defineProperties(video, { readyState: { value: 4 }, paused: { value: false } });
    let draws = 0;
    c.doc.defaultView.HTMLCanvasElement.prototype.getContext = () => ({
        fillRect() {}, drawImage(source) { if (source === video) draws++; }
    });
    c.click("Layouts");
    const measure = t.mock.method(stream.doc, "querySelector");
    const reads = () => measure.mock.calls.filter(call => call.arguments[0] === "[data-popout-root]").length;
    await c.advance(600);
    assert.ok(reads() >= 17 && reads() <= 19);
    assert.equal(draws, reads() * 2 + 2, "Two immediate paints, then one shared lookup per tick");
    const hide = hidden => {
        Object.defineProperty(c.doc, "hidden", { value: hidden, configurable: true });
        c.doc.dispatchEvent(new c.doc.defaultView.Event("visibilitychange"));
    };
    hide(true);
    const count = draws;
    await c.advance(700);
    assert.equal(draws, count);
    assert.ok([...manager(c).querySelectorAll("canvas")].every(canvas => canvas.hidden));
    hide(false);
    await c.advance(500);
    assert.ok(draws > count);
    c.close();
    const closed = draws;
    await c.advance(700);
    assert.equal(draws, closed);
});

for (const id of [screen, camera]) for (const change of ["steady", "rounding", "restore", "drag", "return"]) {
    test("regression131 · Open on during a delayed measurement, " + (id === screen ? "share " : "camera ") + change, async t => {
        const c = await call(t, { cameras: [camera] });
        c.settings({ autoTile: false, remember: change !== "rounding" });
        const measured = delayFirstMeasurement(c, 1, 750, id);
        if (id === camera) {
            c.click(c.card(id).querySelector(".vc-sw-source"));
            c.click(c.doc.querySelector('[aria-label="Monitor map"] button[aria-label$="Display 3"]'));
        } else move(c, id, 2);
        await c.advance(350);
        const win = c.pop(id), start = win.getBounds();
        if (change === "rounding") win.setBounds({ ...start, width: start.width - 1 });
        if (change === "restore") win.setBounds({ ...start, width: 1278, height: 1391 });
        if (change === "drag") win.dragTo(85, 100);
        if (change === "return") c.click("Return", c.card(id));
        await c.advance(10500);
        measured();
        if (change === "return" || change === "drag") {
            assert.equal(c.desk.moves.length, 0);
            if (change === "drag") assert.equal(win.getBounds().x, 85);
            else assert.ok(win.isDestroyed());
        } else {
            assert.ok(win.getBounds().x >= 1921, "The selected display should win");
            assert.match(c.card(id).querySelector("select").selectedOptions[0].textContent, /Display 3/);
        }
    });
}

for (const mode of ["autoTile", "remember", "default", "rescan", "other display removed", "replacement"]) {
    test("simulated call · explicit monitor choice while opening with " + mode, async t => {
        const c = await call(t);
        c.settings({ autoTile: mode === "autoTile", remember: mode === "remember", profiles: true });
        if (mode === "default" || mode === "remember") {
            await popAll(c);
            move(c, screen, 1);
            await c.advance(1500);
            if (mode === "default") {
                c.click("Pin", c.card(screen));
                c.click("Set default", c.card(screen));
            }
            c.click("Return all");
            await c.advance(1300);
        }
        c.state.openDelay = 1700;
        move(c, screen, 2);
        await c.advance(300);
        if (mode === "other display removed") c.displays.splice(1, 1);
        if (mode === "replacement") c.displays[2].id++;
        c.click("Find displays");
        await c.advance(4500);
        if (mode === "replacement") {
            assert.equal(c.desk.moves.length, 0, "Equal coordinates must not select a replacement monitor");
            return;
        }
        assert.ok(c.pop(screen).getBounds().x >= 1921);
        if (mode === "default") assert.ok(c.pop(screen).pinned);
    });
}

for (const mode of ["default", "remember", "drag"]) test("simulated call · replaced destination respects " + mode, async t => {
    const c = await call(t);
    c.settings({ profiles: true, autoTile: false, remember: mode === "remember" });
    await popAll(c);
    move(c, screen, 1);
    await c.advance(1500);
    const saved = c.pop(screen).getBounds();
    assert.ok(saved.x < 0);
    if (mode !== "remember") {
        c.click("Pin", c.card(screen));
        c.click("Set default", c.card(screen));
    }
    c.click("Return all");
    await c.advance(1300);
    c.state.openDelay = 900;
    move(c, screen, 2);
    c.displays[2].id++;
    c.click("Find displays");
    await c.advance(350);
    const measured = delayFirstMeasurement(c, 1, 900);
    await c.advance(850);
    const dragged = { x: 180, y: 130, width: 680, height: 390 };
    if (mode === "drag") c.pop(screen).setBounds(dragged);
    await c.advance(3000);
    measured();
    assert.deepEqual(c.pop(screen).getBounds(), mode === "drag" ? dragged : saved);
    if (mode !== "remember") assert.ok(c.pop(screen).pinned);
    if (mode === "remember") {
        c.click("Return all");
        await c.advance(1300);
        await popAll(c);
        assert.deepEqual(c.pop(screen).getBounds(), saved);
    }
});

for (const delay of [690, 710, 2500]) test("simulated call · auto-tile waits for a map choice during a slow scan " + delay, async t => {
    const c = await call(t, { shares: ["11", "12"] });
    c.settings({ autoTile: true });
    c.click("Pop out", c.card(screen));
    await c.advance(1400);
    const original = c.pop(screen).getBounds();
    const measured = delayFirstMeasurement(c, 2, delay);
    move(c, share("12"), 2);
    await c.advance(5200);
    measured();
    assert.ok(c.pop(share("12")).getBounds().x >= 1921);
    assert.deepEqual(c.pop(screen).getBounds(), original);
});

for (const retry of [6000, 12000]) test("simulated call · monitor choice during interrupted window lookup " + retry, async t => {
    const c = await call(t);
    c.state.openDelay = 1100;
    move(c, screen, 2);
    await c.advance(950);
    const get = c.popouts.getWindow;
    c.popouts.getWindow = key => {
        c.popouts.getWindow = get;
        throw Error("Lookup unavailable");
    };
    await c.advance(retry);
    assert.deepEqual(c.report().compatibility.unavailable, ["getWindow"]);
    if (retry > 10000) assert.match(layoutStatus(c), /Could not move/);
    c.click("Check again");
    await c.advance(2000);
    assert.ok(c.pop(screen));
    assert.equal(c.pop(screen).getBounds().x >= 1921, retry < 10000);
});

for (const selected of [true, false]) test("simulated call · Apply supersedes only its own pending monitor choices, selected=" + selected, async t => {
    const c = await call(t, { shares: three });
    c.settings({ autoTile: false });
    c.state.openDelay = 1560;
    const target = selected ? screen : share("13");
    selectSource(c, target);
    c.click(displayButton(c, 2));
    await c.advance(130);
    c.click("Layouts");
    c.click("Apply side by side");
    await c.advance(6500);
    assert.doesNotMatch(layoutStatus(c), /Could not/);
    assert.equal(c.pop(target).getBounds().x < 0, !selected);
    const left = c.pop(screen).getBounds(), right = c.pop(share("12")).getBounds();
    assert.equal(left.x + left.width, right.x);
    assert.equal(left.width + right.width, 1921);
});

test("simulated call · delayed monitor map destination survives a normal mount, but a newer Move wins", async t => {
    const c = await call(t, { shares: ["11", "12"] });
    c.state.openDelay = 1620;
    c.click(displayButton(c, 3));
    await c.advance(3000);
    assert.equal(c.card(screen).querySelector("select").selectedOptions[0].textContent, "Display 3");
    c.state.openDelay = 0;
    selectSource(c, share("12"));
    c.click(displayButton(c, 3));
    await c.advance(100);
    move(c, share("12"), "1");
    await c.advance(1600);
    assert.equal(c.card(share("12")).querySelector("select").selectedOptions[0].textContent, "Display 2");
});

for (const interrupt of ["Return all", "display removal", "call change"]) {
    test("simulated call · monitor map drops a delayed open after " + interrupt, async t => {
        const c = await call(t);
        c.state.openDelay = 1700;
        assert.equal(targets(c).length, 3);
        c.click(displayButton(c, 3));
        await c.advance(300);
        assert.ok(targets(c).every(b => b.getAttribute("aria-disabled") === "true"));
        if (interrupt === "Return all") c.click("Return all");
        if (interrupt === "display removal") {
            c.displays.pop();
            c.click("Find displays");
        }
        if (interrupt === "call change") {
            c.state.channel = "8";
            c.change();
        }
        await c.advance(4500);
        assert.equal(c.desk.moves.length, 0);
        if (interrupt === "Return all") assert.equal(c.windows.size, 0);
        if (interrupt === "display removal") assert.equal(targets(c).length, 2);
    });
}

test("simulated call · monitor map disables fullscreen destinations and clears a departed selection", async t => {
    const c = await call(t, { cameras: [camera] });
    await popAll(c);
    selectSource(c, camera);
    c.click("Fullscreen", c.card(camera));
    await c.advance(700);
    assert.ok(targets(c).every(b => b.getAttribute("aria-disabled") === "true"));
    c.state.cameras = [];
    c.change();
    await c.advance(1200);
    assert.match(displayButton(c, 2).getAttribute("aria-label"), /Stream 11/);
    assert.ok(displayButton(c, 2).getAttribute("aria-disabled") === "false");
});

test("simulated call · manager shares one window lookup per video across cards and group actions", async t => {
    const c = await call(t, { shares: three, cameras: [camera] });
    await c.advance(500);
    const windows = t.mock.method(c.popouts, "getWindow");
    const outside = t.mock.method(c.rtc, "isParticipantPoppedOut");
    c.settings({ snap: true });
    assert.equal(manager(c).querySelectorAll(".vc-sw-video").length, 4);
    assert.equal(windows.mock.callCount(), 4);
    assert.equal(outside.mock.callCount(), 4);
    assert.doesNotMatch(manager(c).textContent, /Return all/);
    await popAll(c);
    c.click("Return all");
    await c.advance();
    assert.equal(c.windows.size, 0);
});

test("simulated call · Pop out all checks slow openings together and respects individual cancellation", async t => {
    const shares = Array.from({ length: 8 }, (_, i) => String(11 + i));
    const c = await call(t, { shares });
    await c.advance(500);
    c.state.openDelay = 1200;
    const scans = t.mock.method(c.rtc, "getStreamParticipants");
    const states = t.mock.method(c.streaming, "getActiveStreamForStreamKey");
    c.click("Pop out all");
    await c.advance(1000);
    assert.equal(c.windows.size, 0);
    // Six opening polls, plus the command, normal refresh and store events.
    assert.ok(scans.mock.callCount() <= 12, scans.mock.callCount() + " participant scans while waiting");
    assert.equal(states.mock.callCount(), scans.mock.callCount() * shares.length);
    c.click("Cancel", c.card(screen));
    await c.advance(1600);
    assert.equal(c.pop(screen), undefined);
    counts(c, { opening: 0, windows: 7, popoutButtons: 7 });
});

test("simulated call · steady refresh reuses window lookups for recovery, controls and snapping", async t => {
    const c = await call(t, { shares: three, cameras: [], helper: false });
    c.settings({ autoTile: false, restore: true, floating: true, snap: true });
    await popAll(c);
    c.close();
    await c.advance(3000);
    const scans = t.mock.method(c.rtc, "getStreamParticipants");
    const states = t.mock.method(c.streaming, "getActiveStreamForStreamKey");
    const reads = t.mock.method(c.popouts, "getWindow");
    await c.advance(1200);
    const samples = scans.mock.callCount() * c.windows.size;
    assert.ok(samples > 0);
    assert.ok(reads.mock.callCount() <= 2 * samples, reads.mock.callCount() + " lookups for " + samples + " window samples");
    assert.equal(states.mock.callCount(), samples, "one stream state lookup per share per refresh");
});

test("simulated call · steady display tracking measures size and monitor together", async t => {
    const c = await call(t, { shares: three });
    await popAll(c);
    c.close();
    await c.advance(6000);
    const win = c.pop(screen);
    const width = win.w.outerWidth;
    let reads = 0;
    Object.defineProperty(win.w, "outerWidth", { configurable: true, get() { reads++; return width; } });
    const scans = t.mock.method(c.rtc, "getStreamParticipants");
    const snapshots = t.mock.method(c.desk.helper, "snapshot");
    const native = t.mock.method(win, "getBounds");
    await c.advance(2000);
    assert.ok(scans.mock.callCount() >= 2);
    // The simulated native getBounds also reads the renderer. Exclude it.
    const renderer = reads - native.mock.callCount();
    const limit = 2 * scans.mock.callCount() + snapshots.mock.callCount();
    assert.ok(renderer <= limit, renderer + " width reads, expected at most " + limit);
});

test("simulated call · mixer shares the video snapshot and rechecks before a volume write", async t => {
    const c = await call(t, { shares: three, cameras: [camera] });
    c.settings({ audio: true });
    await c.advance();
    const scans = t.mock.method(c.rtc, "getStreamParticipants");
    const states = t.mock.method(c.streaming, "getActiveStreamForStreamKey");
    c.states.set("12", "RECONNECTING");
    c.states.set("13", "PAUSED");
    c.change();
    await c.advance();
    const hasSlider = id => !!c.card(id).querySelector('input[type="range"]');
    assert.deepEqual([screen, share("12"), share("13"), camera].map(hasSlider), [true, false, true, false]);
    assert.ok(scans.mock.callCount() > 0);
    assert.equal(states.mock.callCount(), scans.mock.callCount() * three.length, "one state read per share per refresh");

    // The manager can still display a control when the connection starts reconnecting.
    c.states.set("11", "RECONNECTING");
    c.click("Mute", c.card(screen));
    assert.equal(c.engine.writes.length, 0);
});

test("simulated call · reconnecting mid-drag cancels the pending volume write", async t => {
    const c = await call(t);
    c.settings({ audio: true });
    await c.advance();
    const input = slider(c, "card");
    c.pointer(input, "pointerdown");
    c.input(input, 27);
    c.states.set("11", "RECONNECTING");
    await c.advance(20);
    c.pointer(input, "lostpointercapture");
    await c.advance();
    assert.equal(c.engine.writes.length, 0);
});

test("simulated call · participant refresh consumes a pending grid scan and follows later mounts", async t => {
    const c = await call(t);
    await c.advance(300); // Settle the manager's own recovery scan.
    const queries = t.mock.method(c.doc, "querySelectorAll");
    const scans = () => queries.mock.calls.filter(call => call.arguments[0] === "video,canvas").length;

    c.state.cameras = ["12"];
    c.rtc.emit();
    // Discord replaces the grid just before the 120 ms store refresh.
    await c.advance(100);
    c.view();
    await c.advance(100);
    assert.ok(launcher(c.inline(screen)));
    assert.ok(launcher(c.inline("12")));
    assert.equal(scans(), 1);

    c.view("focus");
    await c.advance(80);
    assert.ok(launcher(c.inline(screen)));
    assert.ok(launcher(c.inline("12")));
    assert.equal(scans(), 2);
});

test("simulated call · media mounts survive grid, focus and fullscreen with a share and camera", async t => {
    const c = await call(t, { cameras: [camera, camera] });
    counts(c, { streams: 1, cameras: 1, inlineTargets: 2, inlineButtons: 2 });
    assert.equal(manager(c).querySelector("footer").textContent, "");
    c.close();
    for (const view of ["grid", "focus", "fullscreen", "grid"]) {
        c.view(view);
        await c.advance(80);
        counts(c, { inlineTargets: 2, inlineButtons: 2 });
        if (view === "fullscreen") await idle(c, c.doc.fullscreenElement);
        assert.equal(launcher(c.doc.querySelector("aside")), null);
        for (const id of ["self", "55", "66"]) assert.equal(launcher(c.inline(id)), null);
        for (const id of [screen, camera]) {
            const tile = c.inline(id);
            assert.equal(tile.querySelectorAll(".vc-sw-launch").length, 1);
            c.pointer(tile, "pointermove");
            upperLeft(launcher(tile));
            styled(launcher(tile), true);
            c.click(launcher(tile));
            assert.ok(manager(c));
            c.close();
        }
    }
    c.key("KeyM");
    await popAll(c);
    counts(c, { inlineButtons: 0, windows: 2, floatingBars: 0 });
    c.click("Focus mode", c.card(camera));
    await c.advance();
    counts(c, { focus: true, popoutButtons: 2 });
    c.click("Restore windows");
    c.click("Return all");
    await c.advance();
    counts(c, { windows: 0, inlineButtons: 2 });
});

function cycle(c, host) {
    c.pointer(host, "pointermove");
    c.click(launcher(host));
    assert.ok(manager(c), "Manager opened in the main document");
    c.close();
    assert.equal(manager(c), null);
}

async function idle(c, host) {
    const button = launcher(host);
    c.pointer(host, "pointermove");
    await c.advance(2499);
    assert.equal(button.dataset.swIdle, "false");
    styled(button, true);
    await c.advance(1);
    assert.equal(button.dataset.swIdle, "true");
    styled(button, false);
    button.focus();
    button.toggleAttribute("data-test-focus"); // Invalidate jsdom's computed style cache.
    styled(button, true);
    button.blur();
    c.pointer(host, "pointermove");
    assert.equal(launcher(host), button);
    assert.equal(button.dataset.swIdle, "false");
    styled(button, true);
}

for (const floating of [false, true]) test("simulated call · launchers and delayed Return all, floating=" + floating, async t => {
    const c = await call(t, { cameras: [camera] });
    c.settings({ floating });
    await idle(c, c.inline(camera));
    await popAll(c);
    c.click("Tile windows");
    c.close();
    for (const id of [screen, camera]) {
        const win = c.pop(id), host = win.doc.getElementById("app-mount");
        upperLeft(launcher(host), true);
        for (let i = 0; i < 3; i++) cycle(c, host);
        assert.equal(c.desk.main.focused, true);
        c.key("KeyM");
        c.click("Fullscreen", c.card(id));
        await c.advance();
        assert.equal(win.full, true);
        assert.equal(launcher(host).dataset.popout, "full");
        upperLeft(launcher(host), true, true);
        c.close();
        await idle(c, host);
        cycle(c, host);
        assert.ok(c.key("Escape", host));
        await c.advance();
        counts(c, { popoutButtons: 2, floatingBars: floating ? 2 : 0 });
    }
    c.key("KeyM");
    c.state.closeDelay = 800;
    c.click("Return", c.card(screen));
    await c.advance(500);
    c.state.closeDelay = 0;
    c.click("Return all");
    c.close();
    await c.advance(180);
    assert.equal(c.windows.size, 1);
    cycle(c, c.inline(camera));
    assert.ok(c.key("KeyM"));
    c.close();
    await c.advance();
    assert.equal(c.windows.size, 0);
    cycle(c, c.inline(screen));
    assert.ok(c.key("KeyM"));
    c.settingsPage("General");
    c.click(c.doc.querySelector('[aria-label="Show Stream Manager button"]'));
    c.click("Close Settings");
    c.close();
    await c.advance();
    counts(c, { inlineButtons: 0, button: false });
    assert.ok(c.key("KeyM"));
    c.close();
    c.contextMenu("11");
    assert.ok(manager(c));
});

test("simulated call · launcher keys stay out of the call tile without blocking shortcuts", async t => {
    const c = await call(t);
    c.close();
    await c.advance(1300);
    const button = launcher(c.inline(screen)), leaked = [];
    for (const type of ["keydown", "keypress", "keyup"])
        c.inline(screen).parentElement.addEventListener(type, e => leaked.push(type + " " + e.key));
    button.focus();
    for (const key of ["Enter", " ", "Escape"]) for (const type of ["keydown", "keypress", "keyup"]) {
        const event = new c.doc.defaultView.KeyboardEvent(type, { key, charCode: type === "keypress" ? key === " " ? 32 : 13 : 0, bubbles: true, cancelable: true });
        button.dispatchEvent(event);
        assert.ok(!event.defaultPrevented, "The browser still has to click the button");
    }
    assert.deepEqual(leaked.filter(x => !x.includes("Escape")), []);
    assert.ok(leaked.includes("keydown Escape"), "Other keys belong to Discord");
    assert.ok(c.key("KeyM", button), "Ctrl+Alt+M on the launcher");
    await c.advance();
    assert.ok(manager(c));
});

test("simulated call · camera-only automation and share auto-open are independent", async t => {
    const c = await call(t, { shares: [] });
    assert.match(manager(c).textContent, /Ready for video/);
    c.settings({ audio: true, autoOpen: true });
    c.state.cameras = [camera];
    c.change();
    await c.advance(1100);
    counts(c, { streams: 0, cameras: 1, windows: 0, inlineButtons: 1 });
    await popAll(c);
    assert.equal(c.card(camera).querySelector("input"), null);
    c.click("Return all");
    await c.advance();
    c.state.cameras = [];
    c.change();
    await c.advance();
    c.settings({ autoOpen: false, autoCameras: true });
    c.state.cameras = [camera];
    c.change();
    await c.advance(1000);
    assert.ok(c.pop(camera));
    c.watch("11");
    await c.advance(1000);
    counts(c, { streams: 1, cameras: 1, windows: 1, independentStreams: 1 });
    assert.equal(c.pop(screen), undefined);
    c.click("Return all");
    await c.advance(5400);
    counts(c, { windows: 0, inlineButtons: 2 });
    assert.equal(c.engine.writes.length, 0);
});

for (const end of ["off", "switch", "timeout"]) test("simulated call · camera lookup gap then " + end, async t => {
    const c = await call(t, { cameras: [camera] });
    c.settings({ floating: true });
    await popAll(c);
    const win = c.pop(camera), button = launcher(win.doc);
    c.click("Fullscreen", c.card(camera));
    await c.advance();
    c.state.cameras = undefined;
    c.change();
    await c.advance(4900);
    assert.equal(launcher(win.doc), button);
    assert.ok(win.full && bar(win));
    c.state.cameras = [camera];
    c.change();
    await c.advance(650);
    assert.equal(launcher(win.doc), button);
    assert.ok(win.full);
    if (end === "switch") {
        c.state.channel = "8";
        c.channel.emit();
    }
    c.state.cameras = end === "off" ? [] : undefined;
    c.change();
    await c.advance(end === "timeout" ? 6200 : 300);
    assert.equal(launcher(win.doc), null);
    assert.equal(bar(win), null);
    assert.equal(win.full, false);
    counts(c, { cameras: 0, popoutButtons: end === "switch" ? 0 : 1 });
});

test("simulated call · Return all cancels auto-open and late windows but allows an explicit reopen", async t => {
    const c = await call(t, { shares: ["11", "12"] });
    c.settings({ autoOpen: true });
    c.state.openDelay = 900;
    c.click("Pop out all");
    counts(c, { opening: 2 });
    c.click("Return all");
    c.watch("13");
    await c.advance(500);
    counts(c, { opening: 1 });
    c.click("Return all");
    await c.advance(1200);
    assert.equal(c.windows.size, 0);
    c.state.openDelay = 0;
    c.click("Pop out", c.card(screen));
    await c.advance(5200);
    counts(c, { opening: 0, windows: 1, inlineButtons: 2 });
    assert.equal(c.windows.size, 1);
    assert.ok(c.pop(screen));
});

// Project each edge into physical pixels independently. Total area alone
// would miss an overlap masking a gap elsewhere on the same display.
function tiled(c, display) {
    const { pixels: [width, height], scaleFactor, workArea } = display;
    const boxes = [];
    let area = 0;
    for (const win of c.windows.values()) {
        const b = win.getBounds();
        assert.equal(win.w.devicePixelRatio, scaleFactor);
        const px = x => Math.round((x - workArea.x) * scaleFactor);
        const py = y => Math.round((y - workArea.y) * scaleFactor);
        const l = px(b.x), r = px(b.x + b.width), t = py(b.y), bottom = py(b.y + b.height);
        assert.ok(l >= 0 && t >= 0 && r > l && bottom > t && r <= width && bottom <= height, "Outside work area");
        for (const box of boxes)
            assert.ok(l >= box.r || r <= box.l || t >= box.bottom || bottom <= box.t, "Overlapping windows");
        boxes.push({ l, r, t, bottom });
        area += (r - l) * (bottom - t);
    }
    assert.equal(boxes.length, 3);
    assert.equal(area, width * height, "Gap between windows or at display edge");
}

function move(c, id, index) {
    const select = c.card(id).querySelector("select");
    assert.ok(!select.disabled);
    c.input(select, index);
}

function action(root, label) {
    const button = [...root.querySelectorAll("button")].find(b => b.textContent === label);
    assert.ok(button, "Missing action " + label);
    return button;
}

test("simulated call · layout availability follows movable peers on each display", async t => {
    const c = await call(t, { shares: three });
    await popAll(c);
    const peer = share("12"), third = share("13");
    const tile = () => action(manager(c), "Tile windows");
    const focus = id => action(c.card(id), "Focus mode");
    move(c, screen, 1);
    await c.advance(1000);
    assert.equal(focus(screen).disabled, true, "The only window on its display cannot focus");
    assert.equal(focus(peer).disabled, false);
    assert.equal(tile().disabled, false, "The other two can tile");
    move(c, third, 2);
    await c.advance(1000);
    assert.ok(tile().disabled);
    assert.ok(focus(peer).disabled && focus(third).disabled);
    move(c, third, 0);
    await c.advance(1000);
    assert.equal(tile().disabled, false);
    c.click(focus(peer));
    await c.advance();
    c.pop(third).minimized = true;
    await c.advance(2000);
    assert.ok(tile().disabled, "Minimized windows cannot tile");
    assert.match(c.doc.getElementById(tile().getAttribute("aria-describedby")).textContent, /same display/,
        "Two available windows are already restored on different displays");
    c.click("Exit focus", c.card(peer));
    await c.advance();
    assert.ok(focus(peer).disabled);
    c.pop(third).minimized = false;
    await c.advance(2000);
    assert.equal(focus(peer).disabled, false);
    assert.equal(tile().disabled, false);
});

test("simulated call · layout availability accounts for the size of each display", async t => {
    const c = await call(t, { shares: ["11", "12"] });
    Object.assign(c.displays[0].workArea, { width: 600, height: 400 });
    await popAll(c);
    assert.equal(action(manager(c), "Tile windows").disabled, false, "Two equal windows fit");
    assert.ok(action(c.card(screen), "Focus mode").disabled, "The narrow focus column does not fit");
});

for (const autoTile of [false, true]) test("simulated call · three shares fill odd scaled work areas, autoTile=" + autoTile, async t => {
    const c = await call(t, { shares: three });
    c.settings({ remember: false, autoTile });
    for (const display of c.displays.slice(0, 2)) {
        c.state.destination = display;
        await popAll(c);
        tiled(c, display);
        const win = c.pop(screen);
        win.setBounds({ ...win.getBounds(), width: 450 });
        c.click("Tile windows");
        await c.advance(1300);
        tiled(c, display);
        c.click("Return all");
        await c.advance();
    }
});

test("simulated call · discover empty displays, race native moves, unplug and rescale the left display", async t => {
    const c = await call(t);
    await popAll(c);
    const win = c.pop(screen);
    const [primary, left, right] = c.displays;
    c.click("Find displays");
    await c.advance();
    counts(c, { desktopHelper: true, displays: 3 });
    const choices = () => c.card(screen).querySelector("select").options;
    assert.match(choices()[2].textContent, /1365 × 769 · -1365, -123/);
    for (const index of [1, 0, 2, 0]) {
        move(c, screen, index);
        await c.advance(850);
        const { workArea: a, scaleFactor } = c.displays[index];
        const b = win.getBounds();
        assert.equal(b.x, a.x + Math.round((a.width - b.width) / 2));
        assert.equal(b.y, a.y + Math.round((a.height - b.height) / 2));
        assert.equal(win.w.devicePixelRatio, scaleFactor);
    }
    move(c, screen, 2);
    move(c, screen, 1);
    await c.advance(2000);
    assert.deepEqual(c.desk.moves.map(m => m.destination), [left.id, primary.id, right.id, primary.id, right.id, left.id]);
    assert.deepEqual(c.desk.moves.map(m => m.verified), [true, true, true, true, false, true]);
    assert.equal(win.w.screen.availLeft, -1365);
    c.displays.splice(1, 1);
    await c.advance(2400);
    counts(c, { displays: 2 });
    assert.equal(choices().length, 4); // Two destinations, placeholder and Find displays.
    assert.equal(win.w.screen.availLeft, 0);
    assert.ok(win.w.screenX >= 0);
    c.displays.push(display(left.id, -1638, -123, left.pixels, 1.25));
    await c.advance(2400);
    counts(c, { displays: 3 });
    assert.equal(win.w.screen.availLeft, -1638);
    assert.equal(win.w.devicePixelRatio, 1.25);
    assert.equal(win.w.outerWidth, 1025);
});

// Replay the first cross-monitor write on Windows. Electron can apply the
// old DPI to the requested size until the window reaches its new display.
async function mixedDpiMove(t, scale, back, width = 820, height = 510, holdScale = false) {
    const c = await call(t, { cameras: [camera] });
    const primary = display(70, 0, 0, [2560, 1392], 1);
    const secondary = scale === 2 ? display(71, 2560, 0, [2560, 1344], 2) : display(72, -1463, 0, [2560, 1356], 1.75);
    Object.assign(c.displays[0], primary);
    c.displays.splice(1, 2, secondary);
    c.settings({ autoTile: false, snap: true, aspect: false });
    await popAll(c);
    const stream = c.pop(screen), cam = c.pop(camera);
    const source = back ? secondary : primary, target = back ? primary : secondary;
    const x = source.workArea.x + 70;
    stream.setBounds({ x, y: 56, width, height });
    cam.setBounds({ x: x + 435, y: 150, width: 260, height: 160 });
    await c.advance(1800);
    cam.dragTo(x + width - 260, 56 + height - 160);
    await c.advance(600);
    for (const win of [stream, cam]) {
        const set = win.setBounds;
        win.setBounds = rect => {
            if (holdScale && win === stream) {
                if (rect.x >= 0 || win.w.devicePixelRatio === scale) return set(rect);
            } else win.setBounds = set;
            const factor = target.scaleFactor / source.scaleFactor;
            set({ ...rect, width: Math.round(rect.width * factor), height: Math.round(rect.height * factor) });
        };
    }
    move(c, screen, back ? 0 : 1);
    return { c, stream, cam, target };
}

for (const scale of [2, 1.75]) for (const back of [false, true]) {
    test("simulated call · one Move " + (back ? "from " : "to ") + scale * 100 + "% preserves share and camera size", async t => {
        const { c, stream, cam, target } = await mixedDpiMove(t, scale, back);
        await c.advance(6400);
        const [x, y] = back ? [870, 441] : scale === 2 ? [2790, 81] : [-1141, 133];
        assert.deepEqual(stream.getBounds(), { x, y, width: 820, height: 510 });
        assert.deepEqual(cam.getBounds(), { x: x + 560, y: y + 350, width: 260, height: 160 });
        assert.deepEqual(c.desk.moves, [{ destination: target.id, verified: true }]);
    });
}

test("simulated call · Move corrects a first write that overlaps more of the old display", async t => {
    const { c, stream, cam } = await mixedDpiMove(t, 1.75, false, 1280, 740);
    await c.advance(6400);
    assert.deepEqual(stream.getBounds(), { x: -1371, y: 18, width: 1280, height: 740 });
    assert.deepEqual(cam.getBounds(), { x: -351, y: 598, width: 260, height: 160 });
    assert.ok(c.desk.moves[0].verified);
});

test("simulated call · Move escapes the old DPI when the enlarged share keeps it on the original display", async t => {
    const { c, stream, cam } = await mixedDpiMove(t, 1.75, false, 1280, 740, true);
    await c.advance(2500);
    assert.deepEqual(stream.getBounds(), { x: -1371, y: 18, width: 1280, height: 740 });
    assert.deepEqual(cam.getBounds(), { x: -351, y: 598, width: 260, height: 160 });
    assert.deepEqual(c.desk.moves, [{ destination: 72, verified: true }]);
    assert.match(manager(c).textContent, /Moved stream/);
});

async function startMove(t, width = 600, height = 400) {
    const c = await call(t);
    Object.assign(c.displays[0], display(70, 0, 0, [2560, 1392], 1));
    c.displays[1] = display(72, -1463, 0, [2560, 1356], 1.75);
    c.settings({ autoTile: false, snap: false, aspect: false });
    await popAll(c);
    const win = c.pop(screen), set = win.setBounds;
    const initial = { x: 100, y: 90, width, height };
    set(initial);
    await c.advance(900);
    return { c, win, set, initial };
}

for (const action of ["valid", "detach", "resubscribe", "navigate", "will-move", "will-resize", "move back", "minimize"])
    test("Electron 44 · one opening correction per live popout · " + action, async t => {
        const c = await call(t);
        const { helper, parent } = c.desk;
        const key = windowKey(screen);
        const win = c.desk.open(key, c.displays[0]);
        win.getContentBounds = win.getBounds;
        const read = async () => (await helper.snapshot([key])).windows[0];
        const { openingToken, display } = await read();
        assert.ok(Number.isSafeInteger(openingToken));
        const before = win.getBounds();
        if (action === "detach" || action === "resubscribe") await helper.detach();
        if (action === "resubscribe") await read();
        if (action === "navigate") parent.emit("did-navigate");
        if (action.startsWith("will-")) win.emit(action, {}, before);
        if (action === "move back") {
            win.setBounds({ ...before, x: before.x + 8 });
            win.setBounds(before);
        }
        if (action === "minimize") win.minimized = true;
        const writes = t.mock.method(win, "setBounds");
        const correct = (margin, token = openingToken, target = display) =>
            helper.restoreStreamWindowOrigin(key, win.id, target, token, margin);
        if (action === "valid") {
            await assert.rejects(helper.restoreStreamWindowOrigin(key, win.id + 1, display, openingToken, 8));
            for (const margin of [-1, 0, 1.5, 17, "8", NaN]) assert.equal(await correct(margin), false);
            assert.equal(await correct(8, openingToken + 1), false);
            assert.equal(await correct(8, openingToken, display + 1), false);
            assert.equal(await correct(8), true);
            assert.deepEqual(win.getBounds(), { ...before, x: before.x + 8 });
        }
        assert.equal(await correct(8), false);
        assert.equal(writes.mock.callCount(), Number(action === "valid"));
    });

for (const size of ["oversized", "ordinary"]) test("simulated call · frameless Move at 200% · " + size, async t => {
    const c = await call(t);
    const home = display(70, 0, 0, [2560, 1392], 1), right = display(71, 2560, 0, [2560, 1344], 2);
    c.displays.splice(0, c.displays.length, home, right);
    c.state.destination = home;
    c.settings({ autoTile: false, snap: false, aspect: false });
    await popAll(c);
    const win = c.pop(screen);
    framelessWindow(win, "electron44");
    win.getContentBounds = win.getBounds;
    const large = size === "oversized";
    win.setBounds({ x: 28, y: 38, width: large ? 2280 : 820, height: large ? 1310 : 510 });
    await c.advance(1600);
    const writes = t.mock.method(win, "setBounds");
    move(c, screen, 1);
    await c.advance(6400);
    assert.deepEqual(c.desk.moves, [{ destination: right.id, verified: true }]);
    assert.equal(writes.mock.callCount(), 1);
    // The visible resize border extends three DIP on the sides and bottom.
    assert.deepEqual(win.getBounds(), large ? { x: 2563, y: 0, width: 1274, height: 669 }
        : { x: 2790, y: 81, width: 820, height: 510 });
});

for (const change of ["disconnected", "unowned", "stale id", "rejected", "missing helper"]) {
    test("simulated call · Move renderer fallback when " + change, async t => {
        const { c, win, initial } = await startMove(t);
        const renderer = t.mock.method(win.w, "moveTo");
        if (change === "disconnected") c.displays.splice(1, 1);
        if (change === "unowned") win.webContents.session = {};
        if (change === "stale id") win.id++;
        if (change === "rejected") c.desk.helper.move = async () => { throw Error("Rejected"); };
        if (change === "missing helper") delete c.desk.helper.move;
        move(c, screen, 1);
        await c.advance(700);
        if (change === "missing helper") {
            assert.equal(renderer.mock.callCount(), 1);
            assert.equal(win.w.screen.availLeft, -1463);
        } else {
            assert.equal(renderer.mock.callCount(), 0);
            assert.deepEqual(win.getBounds(), initial);
        }
    });
}

for (const change of ["unowned", "disconnected", "fullscreen"]) {
    test("simulated call · Move loses its target during verification · " + change, async t => {
        const { c, win, initial } = await startMove(t);
        const renderer = t.mock.method(win.w, "moveTo");
        // Hold the old bounds so an unsafe renderer retry would be observable.
        win.setBounds = () => {};
        move(c, screen, 1);
        await c.advance(50);
        if (change === "unowned") win.webContents.session = {};
        if (change === "disconnected") c.displays.splice(1, 1);
        if (change === "fullscreen") win.full = true;
        await c.advance(600);
        assert.equal(c.desk.moves[0].verified, null);
        assert.equal(renderer.mock.callCount(), 0);
        assert.deepEqual(win.getBounds(), initial);
    });
}

for (const kind of ["refused", "rounding", "center arrived"]) {
    test("simulated call · Move restores the original bounds when the destination never accepts the requested size · " + kind, async t => {
        const small = kind === "center arrived";
        const { c, win, set, initial } = await startMove(t, small ? 600 : 1280, small ? 400 : 740);
        let attempts = 0;
        win.setBounds = rect => {
            if (rect.x >= 0) return set(rect);
            const extra = kind === "rounding" && ++attempts === 2 ? 1 : 0;
            set({ ...rect, width: (small ? 1050 : 2240) + extra, height: small ? 700 : 1295 });
        };
        move(c, screen, 1);
        await c.advance(2500);
        assert.deepEqual(win.getBounds(), initial);
        assert.match(manager(c).textContent, /Could not move/);
    });
}

for (const event of ["will-move", "will-resize"]) {
    test("simulated call · no renderer retry when " + event + " precedes the native arrival", async t => {
        const { c, win } = await startMove(t);
        win.setBounds = () => {};
        let retries = 0;
        win.w.moveTo = win.w.moveBy = () => { retries++; };
        move(c, screen, 1);
        await c.advance(20);
        win.emit(event);
        await c.advance(1500);
        assert.equal(retries, 0);
    });
}

for (const scale of [1.5, 1.75, 2]) for (const back of [true, false]) for (const delay of [0, 60]) {
    const route = back ? scale * 100 + "% to 100%" : "100% to " + scale * 100 + "%";
    test(`simulated call · wrong-scale Move ${route}, arrival after ${delay} ms`, async t => {
        const c = await call(t);
        c.displays.splice(0, c.displays.length, display(70, 0, 0, [2560, 1392], 1), display(71, 2560, 0, [2560, 1350], scale));
        c.settings({ autoTile: false, aspect: false, snap: false });
        await popAll(c);
        const win = c.pop(screen), set = win.setBounds;
        const before = { x: back ? 2660 : 100, y: 90, width: 600, height: 420 };
        set(before);
        await c.advance(900);
        win.setBounds = rect => {
            win.setBounds = set;
            const ratio = back ? 1 / scale : scale;
            const arrive = () => set({ ...rect, width: Math.round(600 * ratio), height: Math.round(420 * ratio) });
            if (delay) win.w.setTimeout(arrive, delay);
            else arrive();
        };
        move(c, screen, back ? 0 : 1);
        await c.advance(1500);
        if (delay) {
            assert.match(layoutStatus(c), /Could not move/);
            assert.deepEqual(win.getBounds(), before);
        } else {
            assert.match(layoutStatus(c), /Moved stream/);
            assert.equal(win.w.devicePixelRatio, back ? 1 : scale);
            assert.equal(win.getBounds().width, 600);
            assert.equal(win.getBounds().height, 420);
        }
    });
}

for (const action of ["wait", "drag", "resize", "new move", "stop"]) {
    test("simulated call · a late enlarged arrival after Move and " + action, async t => {
        const { c, win, set, initial } = await startMove(t);
        win.setBounds = rect => {
            win.setBounds = set;
            win.w.setTimeout(() => set({ ...rect, width: 1050, height: 700 }), 60);
        };
        move(c, screen, 1);
        await c.advance(100);
        if (action === "drag") win.dragTo(-1220, 50);
        if (action === "resize") win.emit("will-resize");
        if (action === "new move") move(c, screen, 0);
        const chosen = win.getBounds();
        if (action === "stop") {
            c.stop();
            await c.advance(0);
            assert.deepEqual(win.eventNames(), []);
            return;
        }
        await c.advance(1500);
        assert.deepEqual(win.getBounds(), action === "wait" ? initial : chosen);
        assert.match(manager(c).textContent, action === "new move" ? /Moved stream/ : /Could not move/);
    });
}

for (const action of ["normal", "maximized", "drag", "stop"]) {
    test("simulated call · verify a delayed reverse DPI correction during " + action, async t => {
        const { c, win, set, initial } = await startMove(t);
        let maximized = action === "maximized";
        const maximizations = [];
        win.isMaximized = () => maximized;
        win.getNormalBounds = () => initial;
        win.unmaximize = () => { maximized = false; };
        win.maximize = () => { maximized = true; maximizations.push(win.getBounds()); };
        win.setBounds = rect => {
            if (rect.x < 0) {
                win.w.setTimeout(() => set({ ...rect, width: 1051, height: 700 }), 60);
            } else {
                win.setBounds = set;
                win.w.setTimeout(() => set({ ...rect, width: 343, height: 229 }), 60);
            }
        };
        move(c, screen, 1);
        await c.advance(260);
        if (action === "drag") win.dragTo(800, 500);
        if (action === "stop") c.stop();
        const chosen = win.getBounds();
        await c.advance(1200);
        assert.deepEqual(win.getBounds(), action === "drag" || action === "stop" ? chosen : initial);
        assert.deepEqual(maximizations, action === "maximized" ? [initial] : []);
    });
}

test("simulated call · fractional Move rounding never compounds or masks a manual resize", async t => {
    const { c, stream } = await mixedDpiMove(t, 1.75, true);
    await c.advance(900);
    const set = stream.setBounds;
    stream.setBounds = rect => set(rect.x < 0 ? { ...rect, width: rect.width + 1, height: rect.height + 1 } : rect);
    for (let i = 0; i < 3; i++) {
        move(c, screen, 1);
        await c.advance(900);
        assert.equal(stream.getBounds().width, 821);
        move(c, screen, 0);
        await c.advance(900);
        assert.deepEqual(stream.getBounds(), { x: 870, y: 441, width: 820, height: 510 });
    }
    move(c, screen, 1);
    await c.advance(900);
    set({ ...stream.getBounds(), width: 767, height: 487 });
    move(c, screen, 0);
    await c.advance(900);
    assert.deepEqual(stream.getBounds(), { x: 897, y: 453, width: 767, height: 487 });
});

test("simulated call · an oversized Move cannot report success just because its center landed", async t => {
    const c = await call(t);
    await popAll(c);
    const win = c.pop(screen), set = win.setBounds;
    win.setBounds = rect => set({ ...rect, width: 1620, height: 950 });
    move(c, screen, 1);
    await c.advance(1200);
    assert.equal(c.desk.moves[0].verified, false);
    assert.match(manager(c).textContent, /Could not move/);
});

test("simulated call · Move leaves a window that cannot fit on its original display", async t => {
    const c = await call(t);
    await popAll(c);
    const win = c.pop(screen), set = win.setBounds;
    const initial = { x: 100, y: 90, width: 1700, height: 900 };
    win.getMinimumSize = () => [1700, 900];
    win.setBounds = rect => set({ ...rect, width: Math.max(rect.width, 1700), height: Math.max(rect.height, 900) });
    win.setBounds(initial);
    move(c, screen, 1);
    await c.advance(2500);
    assert.deepEqual(win.getBounds(), initial);
    assert.match(manager(c).textContent, /Could not move/);
});

test("simulated call · renderer Move rejects an unexpected size even at the right position", async t => {
    const c = await call(t);
    await popAll(c);
    const win = c.pop(screen);
    c.desk.helper.move = async () => false;
    win.w.moveTo = (x, y) => win.setBounds({ x, y, width: 420, height: 230 });
    move(c, screen, 1);
    await c.advance(1200);
    assert.match(manager(c).textContent, /Could not move/);
});

test("simulated call · dragging during Move verification keeps the user's new position", async t => {
    const c = await call(t);
    c.settings({ autoTile: false, snap: false });
    await popAll(c);
    const win = c.pop(screen);
    move(c, screen, 1);
    await c.advance(70);
    win.dragTo(-1300, -70);
    await c.advance(1600);
    assert.equal(win.getBounds().x, -1300);
    assert.equal(win.getBounds().y, -70);
});

for (const change of ["none", "rounding", "delayed resize", "drag", "resize"]) test("simulated call · renderer Move after a size clamp and " + change, async t => {
    const c = await call(t);
    c.settings({ autoTile: false, snap: false });
    await popAll(c);
    const win = c.pop(screen);
    win.setBounds({ x: 90, y: 70, width: 1570, height: 920 });
    c.desk.helper.move = async () => false;
    win.w.moveTo = () => {};
    const resize = win.w.resizeTo;
    if (change === "rounding") win.w.resizeTo = (width, height) => resize(width - 1, height - 1);
    if (change === "delayed resize") win.w.resizeTo = (width, height) => win.w.setTimeout(() => resize(width, height), 80);
    let retries = 0;
    win.w.moveBy = (x, y) => {
        retries++;
        const rect = win.getBounds();
        win.setBounds({ ...rect, x: rect.x + x, y: rect.y + y });
    };
    move(c, screen, 1);
    await c.advance(100);
    if (change === "drag") win.dragTo(110, 120);
    if (change === "resize") win.setBounds({ ...win.getBounds(), width: 950 });
    const manual = win.getBounds();
    await c.advance(1100);
    assert.equal(retries, change === "drag" || change === "resize" ? 0 : 1);
    assert.deepEqual(win.getBounds(), retries ? { ...manual, x: -1365, y: -123 } : manual);
    if (retries) assert.match(manager(c).textContent, /Moved stream/);
});

for (const helper of [true, false]) for (const transient of [true, false]) {
    test(`simulated call · ${transient ? "brief" : "lasting"} account switch during Pop Out and Pin with helper ${helper}`, async t => {
        const c = await call(t, { helper });
        c.state.openDelay = 440;
        c.contextMenu("11", "Pop Out and Pin");
        await c.advance(430);
        // The old key is visible to the 450 ms poll before the account refresh.
        const user = t.mock.method(c.user, "getCurrentUser", () => ({ id: "second" }));
        c.change();
        await c.advance(40);
        assert.equal(c.pop(screen).pinned, false);
        if (transient) {
            user.mock.restore();
            c.change();
        }
        await c.advance(1800);
        counts(c, { opening: 0 });
        assert.equal(c.pop(screen).pinned, transient);
    });
}

for (const helper of [true, false]) for (const mounted of [true, false]) {
    const phase = mounted ? "after arrival" : "before arrival";
    test(`simulated call · Apply overrides Pop Out and Pin ${phase} with helper ${helper}`, async t => {
        const c = await call(t, { helper });
        await popAll(c);
        assert.equal(c.pop(screen).pinned, false);
        c.click("Layouts");
        c.input(c.doc.querySelector('[aria-label="Layout name"]'), "Unpinned");
        c.click("Save current");
        c.click("Streams");
        c.click("Return all");
        await c.advance(450);

        // The store can publish the window between the 1200 and 1350 ms opening polls.
        c.state.openDelay = 1205;
        c.contextMenu("11", "Pop Out and Pin");
        await c.advance(mounted ? 1230 : 800);
        assert.equal(!!c.pop(screen), mounted);
        assert.equal(c.report().opening, 1);
        c.click("Layouts");
        c.click("Apply");
        await c.advance(2200);
        counts(c, { opening: 0, windows: 1 });
        assert.equal(c.pop(screen).pinned, false);
    });
}

async function savedPair(t, helper, pinned, webcam = false) {
    const c = await call(t, webcam ? { cameras: [camera], helper } : { shares: ["11", "12"], helper });
    const second = webcam ? camera : share("12");
    const saved = { x: 200, y: 160, width: 450, height: 320 };
    await popAll(c);
    c.pop(second).setBounds(saved);
    if (pinned) c.click("Pin", c.card(second));
    await c.advance(700);
    c.click("Layouts");
    c.input(manager(c).querySelector('[aria-label="Layout name"]'), "Pair");
    c.click("Save current");
    c.click("Streams");
    c.click("Return all");
    await c.advance(450);
    return { c, second, saved };
}

async function retryLayout(t, { helper, phase, pinned = true, webcam = false, retry, card = false }) {
    const { c, second, saved } = await savedPair(t, helper, pinned, webcam);
    const arrived = phase !== "opening";
    const measured = phase === "measuring" && delayFirstMeasurement(c, 1, 850, second);
    c.state.openDelay = arrived ? 1205 : 1200;
    if (webcam || card) c.click("Pop out", c.card(second));
    else c.contextMenu("12", "Pop Out and Pin");
    if (arrived) {
        await c.advance(1210);
        if (phase === "loading") c.pop(second).doc.getElementById("app-mount").id = "loading";
        await c.advance(120);
    } else await c.advance(310);
    counts(c, { opening: 1, windows: arrived ? 1 : 0, popoutButtons: arrived && phase !== "loading" ? 1 : 0 });
    c.click("Layouts");
    const getWindow = c.popouts.getWindow;
    c.popouts.getWindow = key => {
        if (key !== windowKey(arrived ? second : screen)) return getWindow(key);
        c.popouts.getWindow = getWindow;
        throw Error("Temporary popout lookup failure");
    };
    c.click("Apply");
    assert.deepEqual(c.report().compatibility.unavailable, ["getWindow"]);
    if (retry === null) return { c, second, saved };
    // The next opening check is 20 ms away after arrival, 140 ms before it.
    await c.advance(retry ?? (arrived ? 10 : 130));
    c.click("Check again");
    if (measured) {
        await c.advance(35);
        measured();
    }
    return { c, second, saved };
}

function checkRetry({ phase, helper, webcam, retry, pinned, card }) {
    const kind = webcam ? "camera" : "share";
    const label = retry == null ? `rapid retry preserves layout while ${phase}`
        : `retry across opening poll · ${kind} ${phase} after ${retry} ms`;
    test(`simulated call · ${label}, pinned=${pinned}, helper=${helper}`, async t => {
        const { c, second, saved } = await retryLayout(t, { phase, helper, webcam, retry, pinned, card });
        if (phase === "loading") {
            await c.advance(200);
            c.pop(second).doc.getElementById("loading").id = "app-mount";
            c.change();
        }
        await c.advance(retry == null ? 3500 : 6500);
        counts(c, { opening: 0, windows: phase === "opening" ? 1 : 2 });
        const win = c.pop(second);
        assert.ok(win, "The original opening must survive a temporary lookup failure");
        assert.deepEqual(win.getBounds(), saved);
        assert.equal(win.pinned, pinned);
        assert.match(layoutStatus(c), phase === "opening" ? /Could not place 1 of 2/ : /Applied Pair/);
    });
}

for (const phase of ["opening", "loading", "mounted"]) for (const helper of [true, false]) {
    const poll = phase === "opening" ? 140 : 20;
    for (const pinned of [true, false]) checkRetry({ phase, helper, pinned });
    for (const webcam of [false, true]) {
        for (const retry of [poll - 1, poll, 600])
            for (const pinned of [true, false]) checkRetry({ phase, helper, webcam, retry, pinned });
        for (const retry of [1000, 2500, 5500])
            checkRetry({ phase, helper, webcam, retry, pinned: true, card: true });
    }
}

for (const helper of [true, false]) for (const webcam of [true, false]) for (const stalled of [true, false]) {
    test(`simulated call · mount after a paused arrival, webcam=${webcam}, helper=${helper}, stalled=${stalled}`, async t => {
        const { c, second, saved } = await retryLayout(t, { phase: "opening", helper, webcam, retry: null });
        await c.advance(900);
        const win = c.pop(second), original = win.getBounds();
        const mount = win.doc.getElementById("app-mount");
        mount.id = "loading";
        await c.advance(600);
        c.click("Check again");
        await c.advance(stalled ? 11000 : 450);
        if (stalled) assert.match(layoutStatus(c), /Could not place 2 of 2/);
        mount.id = "app-mount";
        c.change();
        await c.advance(2000);
        counts(c, { opening: 0, windows: 1 });
        assert.deepEqual(win.getBounds(), stalled ? original : saved);
        assert.equal(win.pinned, !stalled);
    });
}

for (const action of ["return", "replacement", "expiry"]) {
    test("simulated call · paused layout yields to " + action, async t => {
        const { c, second } = await retryLayout(t, { phase: "opening", helper: true, webcam: true, retry: null });
        await c.advance(action === "expiry" ? 11000 : 1600);
        const win = c.pop(second);
        assert.ok(win);
        const initial = win.getBounds();
        assert.equal(win.pinned, false);
        if (action === "return") assert.ok(c.key("KeyR"));
        if (action === "replacement") {
            win.w.closed = true;
            win.emit("closed");
            c.desk.open(windowKey(second), c.state.destination);
            c.change();
        }
        c.click("Check again");
        await c.advance(6500);
        counts(c, { opening: 0 });
        if (action === "return") assert.equal(c.windows.size, 0);
        else {
            assert.equal(c.pop(second).pinned, false);
            assert.deepEqual(c.pop(second).getBounds(), initial);
        }
    });
}

for (const helper of [true, false]) for (const [change, phase] of [
    ["replacement", "mounted"], ["unmounted", "mounted"], ["delayed replacement", "mounted"],
    ["replacement before mount", "loading"], ["replacement after arrival", "opening"]
]) {
    test(`simulated call · rapid retry skips stale windows · ${change}, helper=${helper}`, async t => {
        const { c, second } = await retryLayout(t, { helper, phase });
        if (phase === "opening") {
            await c.advance(760);
            c.pop(second).doc.getElementById("app-mount").id = "loading";
            await c.advance(600);
        }
        let win = c.pop(second);
        if (change !== "unmounted") {
            win.w.closed = true;
            win.emit("closed");
            if (change === "delayed replacement") {
                c.windows.delete(windowKey(second));
                c.change();
                await c.advance(210); // Let Discord report the old window gone.
            }
            win = c.desk.open(windowKey(second), c.state.destination);
        }
        if (change === "unmounted" || change === "delayed replacement") win.doc.getElementById("app-mount").id = "loading";
        const original = win.getBounds();
        c.change();
        await c.advance(3500);
        counts(c, { opening: 0, windows: phase === "opening" ? 1 : 2 });
        assert.equal(win.pinned, false);
        assert.deepEqual(win.getBounds(), original);
        assert.match(layoutStatus(c), phase === "opening" ? /Could not place 2 of 2/ : /Could not place 1 of 2/);
    });
}

test("simulated call · rapid retry skips a popout unmounted during measurement", async t => {
    const { c, second } = await retryLayout(t, { helper: true, phase: "measuring" });
    const win = c.pop(second), original = win.getBounds();
    win.doc.getElementById("app-mount").id = "loading";
    await c.advance(3500);
    assert.equal(win.pinned, false);
    assert.deepEqual(win.getBounds(), original);
    assert.match(layoutStatus(c), /Could not place 1 of 2/);
});

for (const helper of [true, false]) for (const loading of [true, false]) {
    test(`simulated call · rapid retry after an external close, loading=${loading}, helper=${helper}`, async t => {
        const { c, second, saved } = await savedPair(t, helper, true);
        c.contextMenu("12", "Pop Out This Stream");
        await c.advance(30);
        const old = c.pop(second);
        if (loading) old.doc.getElementById("app-mount").id = "loading";
        await c.advance(350);
        counts(c, { opening: 0, windows: 1 });

        // Discord drops the store entry before the old window closes.
        c.windows.delete(windowKey(second));
        c.popped.delete(second);
        c.change();
        c.state.openDelay = 750;
        c.contextMenu("12", "Pop Out and Pin");
        await c.advance(25);
        c.click("Layouts");
        c.click("Apply");
        await c.advance(290);
        old.w.closed = true;
        old.emit("closed");
        await c.advance(4100);
        counts(c, { opening: 0, windows: 2 });
        assert.deepEqual(c.pop(second).getBounds(), saved);
        assert.equal(c.pop(second).pinned, true);
        assert.match(layoutStatus(c), /Applied Pair/);
    });
}

test("simulated call · independent camera and share defaults, layout beats Pin new and an in-flight move", async t => {
    const c = await call(t, { cameras: [camera] });
    c.settings({ audio: true, floating: true, autoTile: false });
    await popAll(c);
    c.click("Tile windows");
    await c.advance();
    move(c, screen, 1);
    move(c, camera, 2);
    await c.advance(1000);
    assert.equal(c.card(screen).querySelector("select").selectedOptions[0].textContent, "Display 2");
    assert.equal(c.card(camera).querySelector("select").selectedOptions[0].textContent, "Display 3");
    assert.equal(manager(c).querySelector("button.vc-sw-primary"), null, "Separate displays have no group to tile");
    c.click("Pin", c.card(camera));
    assert.equal(c.pop(camera).pinned, true);
    assert.equal(c.pop(screen).pinned, false);
    assert.ok(bar(c.pop(screen)).querySelector("input"));
    assert.equal(bar(c.pop(camera)).querySelector("input"), null);
    assert.equal(c.card(camera).querySelector("input"), null);
    const saved = [screen, camera].map(id => c.pop(id).getBounds());
    assert.ok(saved[0].x < 0 && saved[1].x >= 1921);
    c.click("Set default", c.card(camera));
    c.click("Set default", c.card(screen));
    c.click("Layouts");
    c.input(c.doc.querySelector('[aria-label="Layout name"]'), "Across monitors");
    c.click("Save current");
    counts(c, { streamerDefaults: 2, layouts: 1 });
    c.click("Streams");
    c.click("Return all");
    await c.advance();
    await popAll(c);
    function verify() {
        assert.deepEqual([screen, camera].map(id => c.pop(id).getBounds()), saved);
        assert.ok(c.pop(camera).pinned && !c.pop(screen).pinned);
    }
    verify();
    c.click("Return all");
    await c.advance();
    c.settings({ profiles: false, pinNew: true });
    c.click("Layouts");
    c.state.openDelay = 1200;
    const scans = t.mock.method(c.rtc, "getStreamParticipants");
    c.click("Apply");
    await c.advance(1000);
    assert.ok(scans.mock.callCount() <= 12, scans.mock.callCount() + " participant scans during Apply");
    await c.advance(1600);
    verify();
    c.click("Streams");
    move(c, screen, 0);
    assert.equal(c.pop(screen).w.screen.availLeft, 0);
    c.click("Layouts");
    c.click("Apply");
    await c.advance(2000);
    verify();
    assert.deepEqual(c.engine.writes, []);
});

// The Windows regression used a share and camera belonging to the same person.
const halves = [0, 1280].map(x => ({ x, y: 0, width: 1280, height: 1392 }));
const rectangles = c => [screen, camera].map(id => c.pop(id).getBounds());

function restrictToMonitor(win) {
    // Renderer moves across monitor boundaries are ignored. Native moves still work.
    const moveTo = win.w.moveTo;
    win.w.moveTo = (x, y) => {
        if ((win.w.screenX >= 2560) === (x >= 2560)) moveTo(x, y);
    };
}

async function sideBySide(t, { right = false, frame = false } = {}) {
    const c = await call(t, { cameras: [camera] });
    c.displays.splice(0, c.displays.length, ...[0, 2560, -2560].map((x, i) =>
        display(70 + i, x, 0, [2560, 1392], 1)));
    c.state.destination = c.displays[0];
    c.settings({ remember: false, autoTile: false, floating: true });
    await popAll(c);
    c.click("Find displays");
    await c.advance(1100);
    c.click("Layouts");
    c.click("Design layout");
    c.click("Templates and slots");
    c.input(manager(c).querySelector('[aria-label="Design name"]'), "Two");
    c.input(manager(c).querySelector('[aria-label="Template for display 1"]'), "Side by side");
    c.click("Save layout");
    c.click("Streams");
    for (const [i, id] of [screen, camera].entries()) {
        const win = c.pop(id);
        win.setBounds({ x: right && i ? 2700 : i * 1100 + 40, y: 90, width: 821, height: 487 });
        if (right && i) restrictToMonitor(win);
        if (frame) {
            const resize = win.w.resizeTo;
            win.w.resizeTo = (width, height) => {
                resize(width + 32, height + 8);
                win.w.innerWidth = width;
                win.w.innerHeight = height;
            };
        }
    }
    await c.advance(1300);
    return c;
}

function applyTwo(c) {
    c.click("Layouts");
    c.click("Apply");
    c.click("Streams");
}
const layoutStatus = c => manager(c).querySelector("footer").textContent;

const layoutField = (c, label) => manager(c).querySelector('[aria-label="' + label + '"]');

test("simulated call · layout preview warns before covering a third popout and moves nothing", async t => {
    const c = await call(t, { shares: ["11", "12"], cameras: [camera] });
    await popAll(c);
    const third = c.pop(share("12"));
    third.setBounds({ x: 300, y: 200, width: 540, height: 310 });
    await c.advance(1200);
    const prior = [...c.windows.values()].map(w => w.getBounds());
    c.click("Layouts");
    const overlay = layoutField(c, "Camera overlay preview");
    assert.equal(overlay.querySelectorAll("button").length, 4);
    for (const corner of ["Top left", "Top right", "Bottom left", "Bottom right"]) {
        c.click("Pin camera at " + corner);
        assert.equal(layoutField(c, "Camera corner").value, corner);
        assert.equal(overlay.dataset.corner, corner);
        assert.equal(overlay.querySelector('[aria-pressed="true"]').getAttribute("aria-label"), "Pin camera at " + corner);
    }
    assert.match(overlay.parentElement.textContent, /may cover Stream 12/i);
    c.input(layoutField(c, "Layout display"), "1");
    assert.doesNotMatch(overlay.parentElement.textContent, /may cover Stream 12/i);
    assert.deepEqual([...c.windows.values()].map(w => w.getBounds()), prior);
    assert.ok(!layoutField(c, "Undo placement"));
});

test("simulated call · Undo layout restores existing bounds and pins and returns only windows it opened", async t => {
    const c = await call(t, { cameras: [camera] });
    c.click("Pop out", c.card(screen));
    await c.advance(2200);
    const host = c.pop(screen), before = { x: 104, y: 86, width: 850, height: 452 };
    host.setBounds(before);
    c.click("Pin", c.card(screen));
    await c.advance(1200);
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4100);
    assert.ok(follows(c.pop(camera), host));
    c.click("Undo placement");
    await c.advance(4800);
    assert.equal(c.windows.size, 1);
    assert.equal(c.pop(screen), host);
    assert.deepEqual(host.getBounds(), before);
    assert.ok(host.pinned);
    assert.ok(!layoutField(c, "Undo placement"));
});

test("simulated call · Undo layout can return a new pair and cannot close a replacement", async t => {
    const c = await call(t, { cameras: [camera] });
    c.click("Layouts");
    c.click("Apply side by side");
    await c.advance(4200);
    c.click("Undo placement");
    await c.advance(1100);
    assert.equal(c.windows.size, 0);
    c.click("Apply side by side");
    await c.advance(4200);
    c.click("Streams");
    c.click("Return", c.card(camera));
    await c.advance(1000);
    c.click("Pop out", c.card(camera));
    await c.advance(1200);
    assert.equal(c.windows.size, 2);
    assert.ok(!layoutField(c, "Undo placement"));
});

for (const [delay, rounded] of [[0], [1500], [1500, true]]) test(
    "simulated call · Undo restores the resized Electron 44 overlay after " + delay + "ms" + (rounded ? " · fractional Undo" : ""), async t => {
    const c = await sideBySide(t);
    if (rounded) c.displays[0].scaleFactor = 1.5;
    useFramelessBounds(c, "electron44");
    const stream = c.pop(screen), cam = c.pop(camera);
    for (const w of [stream, cam]) {
        w.getContentBounds = w.getBounds;
        w.setBounds(w.getBounds());
    }
    await c.advance(1300);
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4700);
    const rect = stream.getBounds();
    stream.setBounds({ ...rect, width: rect.width - 64, height: rect.height - 48 });
    await c.advance(delay);
    const prior = [stream.getBounds(), cam.getBounds()];
    c.click("Apply side by side");
    await c.advance(4300);
    assert.ok(!cam.pinned);
    if (rounded) {
        const set = stream.setBounds;
        stream.setBounds = r => set({ ...r, width: r.width + 1 });
        prior[0] = { ...prior[0], width: prior[0].width + 1 };
    }
    c.click("Undo placement");
    await c.advance(5000);
    assert.deepEqual([stream.getBounds(), cam.getBounds()], prior);
    assert.match(layoutStatus(c), /Restored/);
    assert.ok(follows(cam, stream) && cam.pinned);
});

// Electron 44 on Windows can round a native restore while the client still
// reports the saved width. A renderer move then forwards the invisible margins.
for (const [scale, drift, late] of [[1.5, 0], [1.5, 1], [1.75, 2], [1.5, 3], [2, 1], [1.5, 1, true]]) {
    test(`simulated call · fractional Undo arrival +${drift} DIP at ${scale * 100}%${late ? " then late shrink" : ""}`, async t => {
        const c = await sideBySide(t);
        c.displays[1] = display(71, 2560, 0, [Math.round(1708 * scale), Math.round(913 * scale)], scale);
        const win = c.pop(screen);
        framelessWindow(win, "electron44");
        win.getContentBounds = win.getBounds;
        const initial = { x: 2774, y: 0, width: 1281, height: 913 };
        win.setBounds(initial);
        c.click("Find displays");
        await c.advance(1500);
        assert.equal(win.w.devicePixelRatio, scale);
        c.click("Layouts");
        c.click("Apply side by side");
        await c.advance(6000);
        assert.match(layoutStatus(c), /Applied/);
        assert.equal(win.w.devicePixelRatio, 1);

        const set = win.setBounds;
        const writes = [];
        let moves = 0;
        win.setBounds = rect => {
            if (rect.x !== initial.x) return set(rect);
            writes.push(rect.width);
            set({ ...rect, width: rect.width + drift });
            win.w.innerWidth = initial.width;
        };
        win.w.moveTo = (x, y) => {
            moves++;
            const width = win.w.outerWidth + 16, height = Math.min(initial.height, win.w.outerHeight + 8);
            queueMicrotask(() => win.setBounds({ x, y, width, height }));
        };
        win.resizes.length = 0;
        c.click("Undo placement");
        await c.advance(2600);
        assert.equal(writes[0], initial.width);
        assert.equal(win.w.devicePixelRatio, scale);
        if (drift > 2 || Number.isInteger(scale)) {
            assert.match(layoutStatus(c), /Could not place 1 of 2/);
            return;
        }
        assert.deepEqual(win.resizes, [], "Undo amplified a rounded native width");
        assert.equal(moves, 0);
        assert.deepEqual(win.getBounds(), initial);
        assert.match(layoutStatus(c), /Restored/);
        if (late) {
            const smaller = { ...initial, width: 1120 };
            set(smaller);
            await c.advance(3900);
            assert.deepEqual(win.getBounds(), smaller);
            assert.match(layoutStatus(c), /Could not place 1 of 2/);
        }
    });
}

test("simulated call · Undo after camera overlay restores free camera", async t => {
    const { c, stream, cam } = await cameraPair(t);
    const before = cam.getBounds();
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4600);
    assert.ok(follows(cam, stream));
    c.click("Undo placement");
    await c.advance(4400);
    stream.setBounds({ ...stream.getBounds(), x: 271 });
    assert.deepEqual(cam.getBounds(), before);
    assert.ok(!follows(cam, stream) && !cam.pinned);
});

for (const delay of [0, 100]) test("simulated call · Undo after custom layout waits for sampling " + delay, async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.click("Layouts");
    c.input(layoutField(c, "Layout name"), "Custom");
    c.click("Save current");
    for (const w of [stream, cam]) w.getContentBounds = w.getBounds;
    stream.setBounds({ x: 320, y: 135, width: 720, height: 410 });
    cam.setBounds({ x: 1200, y: 250, width: 400, height: 220 });
    await c.advance(1800);
    const before = [stream.getBounds(), cam.getBounds()];
    const read = c.desk.helper.rememberBounds;
    if (delay) c.desk.helper.rememberBounds = async (...args) => {
        await new Promise(resolve => stream.w.setTimeout(resolve, delay));
        return read(...args);
    };
    c.click("Apply");
    await c.advance(4500);
    assert.notDeepEqual([stream.getBounds(), cam.getBounds()], before);
    c.click("Undo placement");
    await c.advance(4400);
    assert.deepEqual([stream.getBounds(), cam.getBounds()], before);
});

for (const action of ["pin other", "move other", "timeout", "pin target", "return target"]) test("simulated call · action during Apply measurement · " + action, async t => {
    const c = await call(t, { shares: three });
    c.settings({ autoTile: false });
    await popAll(c);
    const first = c.pop(screen), third = share("13");
    first.setBounds({ x: 130, y: 90, width: 700, height: 450 });
    for (const win of c.windows.values()) win.getContentBounds = win.getBounds;
    await c.advance(1600);
    const read = c.desk.helper.rememberBounds;
    let reads = 0;
    c.desk.helper.rememberBounds = async (...args) => {
        reads++;
        const result = await read(...args);
        await new Promise(resolve => first.w.setTimeout(resolve, action === "timeout" ? 1410 : 310));
        return result;
    };
    c.click("Layouts");
    c.click("Apply side by side");
    await c.advance(75);
    assert.equal(reads, 2);
    c.click("Streams");
    if (action === "move other") move(c, third, 1);
    else if (action === "return target") c.click("Return", c.card(screen));
    else c.click("Pin", c.card(action === "pin target" ? screen : third));
    await c.advance(4500);
    assert.ok(!layoutField(c, "Undo placement"));
    if (action.endsWith("target")) {
        assert.match(layoutStatus(c), /windows changed/i);
        if (action === "return target") assert.ok(!c.pop(screen));
        else assert.ok(first.pinned);
    } else {
        const right = c.pop(share("12")).getBounds(), left = first.getBounds();
        assert.equal(left.x + left.width, right.x);
        assert.equal(left.width + right.width, 1921);
        if (action === "move other") assert.ok(c.pop(third).getBounds().x < 0);
        else assert.ok(c.pop(third).pinned);
    }
});

for (const resize of ["before", "after"]) test("simulated call · native resize " + resize + " Apply while the renderer catches up", async t => {
    const { c, stream, cam } = await cameraPair(t);
    for (const win of [stream, cam]) win.getContentBounds = win.getBounds;
    c.settings({ autoTile: true });
    await c.advance(2600);
    const resized = { ...stream.getBounds(), width: 705, height: 422 };
    const original = stream.getBounds, read = c.desk.helper.rememberBounds;
    c.desk.helper.rememberBounds = async (...args) => {
        if (resize === "before") stream.getBounds = () => resized;
        const saved = await read(...args);
        stream.getBounds = original;
        await new Promise(resolve => stream.w.setTimeout(resolve, 260));
        return saved;
    };
    c.click("Layouts");
    c.click("Apply side by side");
    await c.advance(50);
    stream.setBounds(resized);
    await c.advance(4000);
    if (resize === "before") {
        assert.match(layoutStatus(c), /Applied Side by side/);
        assert.equal(c.report().autoTile, false);
        c.click("Undo placement");
        await c.advance(4000);
    } else {
        assert.match(layoutStatus(c), /windows changed/);
        assert.ok(!layoutField(c, "Undo placement"));
    }
    assert.equal(c.report().autoTile, true);
    assert.deepEqual(stream.getBounds(), resized);
});

for (const action of ["drag", "return", "timeout"]) test("simulated call · delayed Undo measurement during " + action, async t => {
    const { c, stream, cam } = await cameraPair(t);
    for (const win of [stream, cam]) win.getContentBounds = win.getBounds;
    await c.advance(1600);
    const read = c.desk.helper.rememberBounds;
    c.desk.helper.rememberBounds = async (...args) => {
        const saved = await read(...args);
        await new Promise(resolve => stream.w.setTimeout(resolve, 1500));
        return saved;
    };
    const before = stream.getBounds();
    c.click("Layouts");
    c.click("Apply side by side");
    await c.advance(100);
    assert.deepEqual(stream.getBounds(), before);
    if (action === "drag") stream.dragTo(180, 200);
    if (action === "return") {
        c.click("Streams");
        c.click("Return all");
    }
    await c.advance(4500);
    if (action === "return") assert.equal(c.windows.size, 0);
    if (action === "drag") assert.deepEqual(stream.getBounds(), { ...before, x: 180, y: 200 });
    if (action === "timeout") assert.match(layoutStatus(c), /Applied Side by side/);
    assert.ok(!layoutField(c, "Undo placement"));
});

test("simulated call · Undo cannot split an overlay restore across a minimized share", async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4400);
    c.click("Apply side by side");
    await c.advance(4400);
    const split = [stream.getBounds(), cam.getBounds()];
    stream.minimized = true;
    stream.emit("minimize");
    c.click("Undo placement");
    await c.advance(4400);
    assert.deepEqual([stream.getBounds(), cam.getBounds()], split);
    assert.ok(!cam.pinned);
    assert.match(layoutStatus(c), /windows changed/i);
});

test("simulated call · late Discord confirmation after a dropped first pin preserves the Windows level", async t => {
    const { c, stream } = await cameraPair(t);
    c.state.ignorePin = true;
    const set = stream.setAlwaysOnTop;
    let drop = true, level;
    stream.setAlwaysOnTop = (value, next) => {
        if (value && drop) {
            drop = false;
            return stream.emit("always-on-top-changed", {}, true);
        }
        level = next;
        set(value);
    };
    c.click("Pin", c.card(screen));
    await c.advance(275);
    assert.ok(stream.pinned);
    stream.setAlwaysOnTop(true);
    await c.advance(1020);
    assert.equal(level, "pop-up-menu");
});

for (const source of ["Discord control", "late Discord confirmation"]) test("simulated call · protect the share pin on focus after " + source, async t => {
    const { c, stream } = await cameraPair(t);
    const listeners = stream.listenerCount("focus");
    let behindTaskbar = false;
    const set = stream.setAlwaysOnTop;
    stream.setAlwaysOnTop = (value, level) => {
        behindTaskbar = value && level !== "pop-up-menu";
        set(value);
    };
    if (source === "Discord control") c.discordPin(screen, true);
    else {
        c.state.ignorePin = true;
        c.click("Pin", c.card(screen));
        await c.advance(250);
        // A second Windows request for the same flag can reset the level
        // without an always-on-top-changed event.
        behindTaskbar = true;
    }
    await c.advance(1500);
    if (behindTaskbar) stream.pinned = false;
    stream.emit("focus");
    await c.advance(1200);
    assert.ok(stream.pinned);
    c.discordPin(screen, false);
    stream.emit("focus");
    await c.advance(500);
    assert.ok(!stream.pinned);
    assert.equal(stream.listenerCount("focus"), listeners);
});

test("simulated call · Undo does not move a window after native validation rejects its saved bounds", async t => {
    const { c, stream } = await cameraPair(t);
    stream.getContentBounds = stream.getBounds;
    await c.advance(1300);
    c.click("Layouts");
    c.click("Apply side by side");
    await c.advance(4300);
    const split = stream.getBounds();
    c.desk.helper.restoreBounds = async () => false;
    c.click("Undo placement");
    await c.advance(4300);
    assert.deepEqual(stream.getBounds(), split);
    assert.ok(!layoutField(c, "Undo placement"));
    assert.match(manager(c).textContent, /Could not place/);
});

test("simulated call · Undo scales the previous slots when the work area changes", async t => {
    const c = await sideBySide(t);
    const stream = c.pop(screen);
    c.click("Layouts");
    c.click("Apply side by side");
    await c.advance(4300);
    c.displays[0].workArea.height -= 48;
    await c.advance(2000);
    c.click("Undo placement");
    await c.advance(4500);
    const { x, y, width, height } = stream.getBounds();
    assert.deepEqual([x, y, width, height], [40, 87, 821, 470]);
});

test("simulated call · Undo layout restores the previous overlay and its automatic pin", async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4700);
    const corner = cam.getBounds();
    c.click("Apply side by side");
    await c.advance(4300);
    assert.ok(!cam.pinned);
    c.click("Undo placement");
    await c.advance(4300);
    assert.deepEqual(cam.getBounds(), corner);
    assert.ok(follows(cam, stream) && cam.pinned);
    c.click("Apply side by side");
    await c.advance(4300);
    assert.ok(!cam.pinned);
});

for (const pinned of [true, false]) test("simulated call · Undo restores a manually unpinned overlay, host pin=" + pinned, async t => {
    const c = await call(t, { cameras: [camera] });
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4500);
    c.click("Streams");
    const cam = c.pop(camera), host = c.pop(screen);
    if (pinned) c.click("Pin", c.card(screen));
    c.click("Unpin", c.card(camera));
    await c.advance(1500);
    assert.ok(follows(cam, host));
    c.click("Layouts");
    c.click("Apply side by side");
    await c.advance(4500);
    c.click("Undo placement");
    await c.advance(4500);
    assert.match(layoutStatus(c), /Restored/);
    assert.ok(follows(cam, host));
    assert.equal(cam.pinned, pinned);
    c.click("Streams");
    assert.ok(c.card(camera).querySelector('[aria-label="Pin"]'));
});

test("simulated call · losing the selected layout display requires an explicit replacement", async t => {
    const c = await call(t, { cameras: [camera] });
    c.click("Layouts");
    const pick = () => layoutField(c, "Layout display");
    c.input(pick(), "1");
    c.displays.splice(1, 1);
    c.click("Find displays");
    await c.advance(2300);
    assert.equal(pick().value, "");
    assert.ok(layoutField(c, "Apply camera overlay").disabled && layoutField(c, "Apply side by side").disabled);
    c.input(pick(), "1");
    assert.ok(!layoutField(c, "Apply camera overlay").disabled);
});

test("simulated call · Save current identifies the previous placement as the target of Undo", async t => {
    const c = await call(t, { cameras: [camera] });
    c.click("Layouts");
    c.click("Apply side by side");
    await c.advance(4500);
    c.input(layoutField(c, "Layout name"), "Demo");
    c.click("Save current");
    await c.advance();
    assert.match(layoutField(c, "Undo placement").textContent, /Undo (layout|placement)/);
    c.click("Undo placement");
    await c.advance(3500);
    assert.match(manager(c).textContent, /Demo/);
    assert.equal(c.report().windows, 0);
});

for (const moved of [false, true]) test("simulated call · Undo reattaches cameras outside a split, host moved=" + moved, async t => {
    const c = await call(t, { shares: ["11", "12"], cameras: [camera, "12"] });
    c.click("Layouts");
    for (const [i, id] of [camera, "12"].entries()) {
        c.input(layoutField(c, "Layout display"), String(i));
        c.input(layoutField(c, "Stream video"), windowKey(share(id)));
        c.input(layoutField(c, "Camera video"), windowKey(id));
        c.click("Apply camera overlay");
        await c.advance(4500);
        assert.ok(follows(c.pop(id), c.pop(share(id))));
    }
    c.input(layoutField(c, "Left video"), windowKey(camera));
    c.input(layoutField(c, "Right video"), windowKey("12"));
    c.click("Apply side by side");
    await c.advance(4300);
    if (moved) {
        const host = c.pop(screen);
        const b = host.getBounds();
        host.setBounds({ x: b.x + 130, y: b.y + 70, width: b.width - 310, height: b.height - 190 });
        await c.advance(2100);
    }
    c.click("Undo placement");
    await c.advance(4800);
    for (const id of [camera, "12"]) {
        const a = c.pop(id).getBounds(), b = c.pop(share(id)).getBounds();
        assert.equal(a.x + a.width, b.x + b.width);
        assert.equal(a.y + a.height, b.y + b.height);
        assert.ok(follows(c.pop(id), c.pop(share(id))), "Each camera must follow its original host");
        assert.ok(c.pop(id).pinned);
    }
    c.click("Apply side by side");
    await c.advance(4300);
    for (const id of [camera, "12"]) assert.ok(!c.pop(id).pinned);
});

for (const fail of [true, false]) test("simulated call · Undo layout restores Auto-tile even on a failed placement, fail=" + fail, async t => {
    const { c, stream } = await cameraPair(t);
    c.settings({ autoTile: true });
    await c.advance(2400);
    const before = stream.getBounds();
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4100);
    assert.equal(c.report().autoTile, false);
    if (fail) {
        stream.setBounds = () => {};
        stream.w.resizeTo = () => {};
        stream.w.moveTo = () => {};
    }
    c.click("Undo placement");
    await c.advance(7200);
    assert.match(layoutStatus(c), fail ? /Could not place/ : /Restored/);
    if (!fail) assert.deepEqual(stream.getBounds(), before);
    assert.equal(c.report().autoTile, true);
});

test("simulated call · Undo layout keeps newer display feedback while the placement settles", async t => {
    const { c, stream } = await cameraPair(t);
    const before = stream.getBounds();
    c.click("Layouts");
    c.click("Apply side by side");
    await c.advance(4200);
    c.click("Undo placement");
    c.click("Streams");
    c.click("Find displays");
    await c.advance(4400);
    assert.deepEqual(stream.getBounds(), before);
    assert.match(layoutStatus(c), /Detected \d+ desktop displays/);
});

for (const failure of ["refused", "timeout"]) test("simulated call · camera attachment " + failure + " keeps Undo without reporting success on tab change", async t => {
    const { c } = await cameraPair(t);
    c.desk.helper.dockCamera = async () => failure === "timeout" ? new Promise(() => {}) : false;
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(8000);
    assert.match(layoutStatus(c), /Could not (attach|confirm)/);
    c.click("Streams");
    assert.ok(layoutField(c, "Undo placement"));
    assert.doesNotMatch(layoutStatus(c), /Layout applied/i);
});

for (const manual of [false, true]) test("simulated call · Undo layout preserves pin ownership after docking fails, manual=" + manual, async t => {
    const { c, cam } = await cameraPair(t);
    if (manual) c.click("Pin", c.card(camera));
    c.desk.helper.dockCamera = async () => false;
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4100);
    assert.match(layoutStatus(c), /Could not attach/);
    assert.ok(cam.pinned);
    c.click("Apply side by side");
    await c.advance(4100);
    assert.equal(cam.pinned, manual);
    c.click("Undo placement");
    await c.advance(4300);
    assert.ok(cam.pinned);
    c.click("Apply side by side");
    await c.advance(4100);
    assert.equal(cam.pinned, manual);
});

for (const interrupt of ["leave", "apply"]) test("simulated call · Undo layout restores Auto-tile before a quick " + interrupt, async t => {
    const { c } = await cameraPair(t);
    c.settings({ autoTile: true });
    await c.advance(1800);
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4400);
    c.click("Undo placement");
    if (interrupt === "leave") {
        c.state.channel = "8";
        c.channel.emit();
    } else {
        c.click("Apply side by side");
        await c.advance(4600);
        c.click("Undo placement");
    }
    await c.advance(4600);
    assert.equal(c.report().autoTile, true);
});

test("simulated call · Undo layout stays dismissed when Auto-tile takes over during Apply", async t => {
    const { c } = await cameraPair(t);
    c.click("Layouts");
    c.click("Apply side by side");
    c.settings({ autoTile: true });
    await c.advance(4800);
    assert.ok(!layoutField(c, "Undo placement"));
});

test("simulated call · layout preview warns about an unrelated popout and skips a camera following the share", async t => {
    const c = await call(t, { shares: ["11", "12", "13"], cameras: [camera] });
    await popAll(c);
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4100);
    const warning = layoutField(c, "Apply side by side").parentElement.querySelector(".vc-sw-warning");
    assert.match(warning?.textContent, /Stream 13/);
    assert.doesNotMatch(warning.textContent, /Camera 11/);
    c.click("Apply side by side");
    await c.advance(4400);
    assert.ok(follows(c.pop(camera), c.pop(screen)));
});

test("simulated call · layout preview permits resizing the share while the first docked snapshot is pending", async t => {
    const { c, stream, cam } = await cameraPair(t);
    const api = c.desk.helper, dock = api.dockCamera, read = api.snapshot;
    let attached = false;
    api.dockCamera = async (...args) => {
        attached = await dock(...args);
        api.snapshot = async (...params) => {
            api.snapshot = read;
            const box = stream.getBounds();
            stream.setBounds({ ...box, width: box.width - 128, height: box.height - 80 });
            await new Promise(resolve => stream.w.setTimeout(resolve, 1250));
            return read(...params);
        };
        return attached;
    };
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(6000);
    assert.ok(attached && follows(cam, stream));
    assert.match(layoutStatus(c), /Applied Camera over stream/);
    assert.ok(layoutField(c, "Undo placement"));
});

test("simulated call · Undo layout leaves the free camera detached after restoring its pin and position", async t => {
    const { c, stream, cam } = await cameraPair(t);
    const original = cam.getBounds();
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4100);
    c.click("Undo placement");
    await c.advance(4400);
    stream.setBounds({ x: 140, y: 80, width: 1000, height: 720 });
    await c.advance(1600);
    assert.deepEqual(cam.getBounds(), original);
    assert.ok(!cam.pinned && !follows(cam, stream));
});

for (const action of ["move", "pin"]) test("simulated call · Undo layout respects a newer " + action + " while placement settles", async t => {
    const { c } = await cameraPair(t);
    c.click("Layouts");
    c.click("Apply side by side");
    await c.advance(700);
    c.click("Streams");
    if (action === "pin") c.click("Pin", c.card(camera));
    else {
        selectSource(c, screen);
        c.click(displayButton(c, 2));
    }
    await c.advance(4800);
    assert.ok(!layoutField(c, "Undo placement"));
    if (action === "pin") assert.ok(c.pop(camera).pinned);
    else assert.equal(c.card(screen).querySelector("select").selectedOptions[0].textContent, "Display 2");
});

test("simulated call · Undo layout applies to custom templates without modifying the saved layout", async t => {
    const { c, stream, cam } = await cameraPair(t);
    const prior = [stream, cam].map(w => w.getBounds());
    applyTemplate(c, "Vertical stack");
    await c.advance(4200);
    c.click("Undo placement");
    await c.advance(4300);
    assert.deepEqual([stream, cam].map(w => w.getBounds()), prior);
    c.click("Layouts");
    assert.match(manager(c).textContent, /Test/);
});

test("simulated call · layout preview distinguishes inline sources and clears ambiguous video", async t => {
    const c = await call(t, { cameras: [camera] });
    c.click("Layouts");
    const preview = layoutField(c, "Camera overlay preview");
    for (const canvas of manager(c).querySelectorAll("canvas")) canvas.getContext = () => null;
    for (const [i, id] of [screen, camera].entries()) {
        const host = c.inline(id), video = host.querySelector("video"), draws = [];
        const canvas = preview.querySelectorAll("canvas")[i];
        canvas.getContext = () => ({ fillRect() {}, drawImage: source => draws.push(source) });
        Object.defineProperties(video, {
            readyState: { value: 4 }, paused: { value: false }, videoWidth: { value: 640 }, videoHeight: { value: 360 }
        });
        await c.advance(700);
        assert.ok(draws.length && draws.every(source => source === video));
        host.append(c.doc.createElement("video"));
        await c.advance(700);
        assert.equal(canvas.hidden, true);
    }
    assert.equal(c.windows.size, 0);
});

test("simulated call · layout preview reads only selected live videos and clears the last frame", async t => {
    const { c, cam, stream } = await cameraPair(t);
    c.click("Layouts");
    const preview = layoutField(c, "Camera overlay preview");
    assert.ok(preview);
    for (const canvas of manager(c).querySelectorAll("canvas")) canvas.getContext = () => null;
    for (const [i, win] of [stream, cam].entries()) {
        const doc = win.w.document, video = doc.querySelector("video"), draws = [];
        const canvas = preview.querySelectorAll("canvas")[i];
        canvas.getContext = () => ({ fillRect() {}, drawImage: source => draws.push(source) });
        Object.defineProperties(video, { readyState: { value: 4 }, paused: { value: false } });
        await c.advance(700);
        assert.ok(draws.length && draws.every(source => source === video));
        assert.equal(canvas.hidden, false);
        video.after(doc.createElement("video"));
        await c.advance(700);
        assert.equal(canvas.hidden, true);
    }
    c.click("Streams");
    assert.ok(!preview.isConnected);
});

test("simulated call · built-in layouts stay separate from custom layouts with no videos", async t => {
    const c = await call(t, { shares: [] });
    c.click("Layouts");
    const list = layoutField(c, "Built-in layouts");
    assert.ok(list);
    assert.match(list.textContent, /Side by side/);
    assert.match(list.textContent, /Camera over stream/);
    assert.doesNotMatch(list.textContent, /Three columns|Three pillars/i);
    assert.ok([...list.querySelectorAll('button[aria-label^="Apply"]')].every(b => b.disabled));
    assert.deepEqual([...layoutField(c, "Camera corner").options].map(o => o.textContent),
        ["Top left", "Top right", "Bottom left", "Bottom right"]);
    c.click("Design layout");
    c.click("Add custom slot");
    c.input(layoutField(c, "Design name"), "My own");
    c.click("Save layout");
    assert.match(manager(c).textContent, /My own/);
    assert.ok(layoutField(c, "Built-in layouts"));
    assert.equal(c.windows.size, 0);
});

test("simulated call · built-in side by side fills an odd display with exactly the chosen videos", async t => {
    const c = await call(t, { shares: ["11", "12"], cameras: [camera] });
    c.click("Layouts");
    c.input(layoutField(c, "Right video"), windowKey(camera));
    c.input(layoutField(c, "Layout display"), "1");
    c.click("Apply side by side");
    await c.advance(5100);
    assert.equal(c.windows.size, 2);
    const { x, y, width, height } = c.displays[1].workArea;
    const half = Math.round(width / 2);
    assert.deepEqual(c.pop(screen).getBounds(), { x, y, width: half, height });
    assert.deepEqual(c.pop(camera).getBounds(), { x: x + half, y, width: width - half, height });
    assert.match(layoutStatus(c), /Applied Side by side/);
    assert.ok(!c.pop(camera).pinned);
});

for (const corner of ["Top left", "Top right", "Bottom left", "Bottom right"]) {
    test("simulated call · built-in camera overlay pins and follows " + corner, async t => {
        const c = await call(t, { shares: ["12", "11"], cameras: [camera] });
        c.settings({ snap: corner.startsWith("Top"), autoTile: true });
        c.state.openDelay = 680;
        c.click("Layouts");
        c.input(layoutField(c, "Camera corner"), corner);
        c.click("Apply camera overlay");
        await c.advance(5600);
        assert.equal(c.windows.size, 2);
        const host = c.pop(screen), cam = c.pop(camera);
        assert.deepEqual(host.getBounds(), c.displays[0].workArea);
        assert.ok(cam.pinned);
        assert.ok(!host.pinned);
        assert.match(layoutStatus(c), /Applied Camera over stream/);
        function check() {
            const a = host.getBounds(), b = cam.getBounds();
            assert.ok(b.width < a.width / 2 && b.height < a.height / 2);
            assert.equal(b.x, a.x + (corner.endsWith("right") ? a.width - b.width : 0));
            assert.equal(b.y, a.y + (corner.startsWith("Bottom") ? a.height - b.height : 0));
        }
        check();
        c.click("Streams");
        assert.equal(manager(c).querySelector(".vc-sw-feed[data-overlay]")?.dataset.overlay, corner);
        host.setBounds({ x: 60, y: 70, width: 1000, height: 700 });
        await c.advance(1500);
        check();
        cam.dragTo(290, 270);
        const manual = cam.getBounds();
        host.setBounds({ x: 90, y: 95, width: 1200, height: 730 });
        await c.advance(1600);
        assert.deepEqual(cam.getBounds(), manual);
        assert.equal(manager(c).querySelector(".vc-sw-feed[data-overlay]"), null);
        assert.ok(cam.pinned);
    });
}

test("simulated call · built-in camera overlay reports a drag just after shrinking with snapping off", async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.settings({ snap: false, aspect: true });
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(5200);
    assert.ok(follows(cam, stream));
    stream.setBounds({ x: 240, y: 160, width: 550, height: 413 });
    const { x, y, width, height } = cam.getBounds();
    assert.equal(x + width, 790);
    const snapshot = c.desk.helper.snapshot;
    let first;
    c.desk.helper.snapshot = async (...args) => {
        const result = await snapshot(...args);
        first ??= result.windows.find(w => w.id === cam.id);
        return result;
    };
    cam.dragTo(1140, 400);
    await c.advance(8400);
    assert.deepEqual(cam.getBounds(), { x: 1140, y: 400, width, height });
    assert.deepEqual(first.detachedFrom, { left: x, top: y, width, height });
    assert.equal(cam.listenerCount("will-move"), 0);
});

test("simulated call · built-in camera overlay tolerates a dropped pin action and a left-hand camera", async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.state.ignorePin = true;
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4600);
    assert.ok(follows(cam, stream) && cam.pinned);
    c.input(layoutField(c, "Left video"), windowKey(camera));
    c.click("Apply side by side");
    await c.advance(5100);
    assert.match(layoutStatus(c), /Applied Side by side/);
    assert.equal(cam.getBounds().x + cam.getBounds().width, stream.getBounds().x);
    assert.ok(!follows(cam, stream) && !cam.pinned);
});

test("simulated call · built-in side by side drops an overlay pin after returning the camera", async t => {
    const c = await call(t, { cameras: [camera] });
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4500);
    assert.ok(c.pop(camera).pinned);
    c.click("Streams");
    c.click("Return", c.card(camera));
    await c.advance(1300);
    assert.equal(c.windows.size, 1);
    c.click("Layouts");
    c.click("Apply side by side");
    await c.advance(4700);
    assert.ok(!c.pop(camera).pinned);
});

test("simulated call · built-in camera overlay needs a real share and a real camera", async t => {
    const c = await call(t, { shares: ["11","12"] });
    c.click("Layouts");
    assert.ok(layoutField(c, "Apply camera overlay").disabled);
    assert.ok(!layoutField(c, "Apply side by side").disabled);
    assert.equal(c.windows.size, 0);
});

for (const pin of ["automatic", "existing", "manual", "borrowed"]) {
    test("simulated call · side by side restores the camera pin after an overlay, " + pin, async t => {
        const { c, stream, cam } = await cameraPair(t);
        if (pin === "existing") c.click("Pin", c.card(camera));
        if (pin === "borrowed") {
            c.click("Pin", c.card(screen));
            cam.dragTo(240, 160);
        }
        await c.advance(900);
        c.click("Layouts");
        c.click("Apply camera overlay");
        await c.advance(4100);
        assert.ok(cam.pinned && follows(cam, stream));
        if (pin === "manual") {
            c.click("Streams");
            c.click("Unpin", c.card(camera));
            await c.advance(600);
            c.click("Pin", c.card(camera));
            await c.advance(600);
            c.click("Layouts");
        }
        c.click("Apply side by side");
        await c.advance(5100);
        assert.ok(!follows(cam, stream));
        assert.equal(cam.pinned, pin === "existing" || pin === "manual");
        assert.equal(stream.pinned, pin === "borrowed");
    });
}

test("simulated call · built-in camera overlay can change share, corner and scaled display", async t => {
    const c = await call(t, { shares: ["11", "12"], cameras: [camera] });
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4000);
    const cam = c.pop(camera), old = c.pop(screen);
    assert.ok(follows(cam, old));
    c.input(layoutField(c, "Camera corner"), "Top left");
    c.input(layoutField(c, "Layout display"), "1");
    c.input(layoutField(c, "Stream video"), windowKey(share("12")));
    c.click("Apply camera overlay");
    await c.advance(7000);
    const next = c.pop(share("12"));
    assert.match(layoutStatus(c), /Applied Camera over stream/);
    assert.equal(cam.getBounds().x, c.displays[1].workArea.x);
    assert.equal(cam.getBounds().y, c.displays[1].workArea.y);
    assert.ok(!follows(cam, old) && follows(cam, next));
    c.click("Streams");
    c.click("Return", c.card(share("12")));
    await c.advance(1600);
    assert.equal(c.pop(camera), cam);
    assert.equal(cam.listenerCount("will-move"), 0);
});

test("simulated call · built-in camera overlay cancels cleanly during Return all", async t => {
    const c = await call(t, { cameras: [camera] });
    c.state.openDelay = 1000;
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(150);
    c.click("Streams");
    c.click("Return all");
    await c.advance(7000);
    assert.equal(c.windows.size, 0);
    assert.doesNotMatch(layoutStatus(c), /Applied Camera over stream/);
});

test("simulated call · built-in camera overlay explains an outdated helper before opening anything", async t => {
    const c = await call(t, { cameras: [camera] });
    delete c.desk.helper.dockCamera;
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(2400);
    assert.equal(c.windows.size, 0);
    assert.match(layoutStatus(c), /quit and reopen Discord/);
});

test("simulated call · saved corner cells work with a helper from before camera layouts", async t => {
    const { c, cam } = await cameraPair(t);
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4600);
    const corner = cam.getBounds();
    c.input(layoutField(c, "Layout name"), "Saved corner");
    c.click("Save current");
    cam.getContentBounds = cam.getBounds;
    cam.dragTo(100, 360);
    await c.advance(1300);
    const api = c.desk.helper, split = api.split;
    delete api.dockCamera;
    api.split = async (...args) => args[3]?.template === "Bottom right" ? false : split(...args);
    c.click("Apply");
    await c.advance(4300);
    assert.match(layoutStatus(c), /Applied Saved corner/);
    assert.deepEqual(cam.getBounds(), corner);
});

for (const snap of [false, true]) test("simulated call · resizing the share after docking keeps success, snap=" + snap, async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.settings({ snap, aspect: false });
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(2300);
    assert.match(layoutStatus(c), /Applied Camera over stream/);
    const a = stream.getBounds();
    stream.setBounds({ ...a, width: a.width - 160, height: a.height - 90 });
    await c.advance(3900);
    assert.ok(follows(cam, stream));
    assert.match(layoutStatus(c), /Applied Camera over stream/);
});

for (const pinned of [false, true]) test("simulated call · Discord can repin an overlay with snap off, pinned=" + pinned, async t => {
    const { c, cam } = await cameraPair(t);
    c.settings({ snap: false });
    if (pinned) c.click("Pin", c.card(camera));
    c.click("Pin", c.card(screen));
    await c.advance(600);
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4000);
    c.click("Streams");
    c.discordPin(camera, false);
    await c.advance(900);
    assert.ok(cam.pinned, "A camera over a pinned share temporarily borrows its pin");
    c.discordPin(camera, true);
    await c.advance(900);
    c.click("Unpin", c.card(screen));
    await c.advance(900);
    assert.ok(cam.pinned, "An explicit camera pin must survive unpinning the share");
});

test("simulated call · built-in camera overlay rejects invalid native targets", async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.click("Pin", c.card(camera));
    await c.advance(500);
    const attach = c.desk.helper.dockCamera;
    const a = windowKey(camera), b = windowKey(screen);
    assert.equal(await attach(a, cam.id, a, cam.id, "Top left"), false);
    assert.equal(await attach(a, cam.id, b, stream.id, "Elsewhere"), false);
    await assert.rejects(attach(a, cam.id + 1, b, stream.id, "Top left"), /window changed/);
    await assert.rejects(attach(a, cam.id, b, stream.id + 1, "Top left"), /window changed/);
    assert.ok(!follows(cam, stream));
});

test("simulated call · built-in camera overlay hands back control to a later side by side", async t => {
    const c = await call(t, { cameras: [camera] });
    c.click("Layouts");
    c.click("Apply camera overlay");
    await c.advance(4300);
    c.click("Apply side by side");
    await c.advance(4700);
    const host = c.pop(screen), cam = c.pop(camera);
    const before = cam.getBounds();
    assert.ok(!cam.pinned);
    assert.equal(host.getBounds().x + host.getBounds().width, before.x);
    host.setBounds({ x: 10, y: 20, width: 800, height: 500 });
    await c.advance(500);
    assert.deepEqual(cam.getBounds(), before);
    assert.match(layoutStatus(c), /Applied Side by side/);
});


// Replay the two native sizes recorded on the 175% and 200% desktops.
// Only the first move off the source display can change the destination size.
async function scaledSplit(t, scale, delay, clamped = false, arrival) {
    const c = await sideBySide(t);
    c.displays.splice(1, 2, display(71, 2560, 0, [2560, 1344], 2), display(72, -1463, 0, [2560, 1356], 1.75));
    c.click("Find displays");
    await c.advance(1000);
    const win = c.pop(camera), moveTo = win.w.moveTo;
    const { x: left, height } = c.displays.find(d => d.scaleFactor === scale).workArea;
    const observed = { 2: { width: 632, height: 332 }, 1.75: { width: 725, height: 439 } };
    const landed = { ...halves[1], ...(arrival ?? (clamped ? { height } : observed[scale])) };
    c.pop(screen).setBounds(halves[0]);
    win.setBounds({ x: left + 64, y: 80, width: 680, height: 400 });
    await c.advance(600);
    win.resizes.length = 0;
    let injected = false;
    win.w.moveTo = (x, y) => {
        const from = win.w.screen.availLeft;
        moveTo(x, y);
        if (injected || from !== left || x !== 1280 || y !== 0) return;
        injected = true;
        win.w.setTimeout(() => {
            assert.deepEqual(win.getBounds(), halves[1]);
            win.setBounds(landed);
        }, delay);
    };
    applyTwo(c);
    assert.ok(injected);
    return { c, win, landed };
}

for (const scale of [1, 1.75, 2]) test("simulated call · split arriving from " + scale + "× uses the destination size", async t => {
    const { c, win } = await scaledSplit(t, scale, 80);
    await c.advance(6000);
    assert.deepEqual(rectangles(c), halves);
    assert.match(layoutStatus(c), /Applied Two/);
    assert.equal(win.resizes.length, scale === 1 ? 1 : 2);
});

for (const scale of [1.75, 2]) test("simulated call · split releases the " + scale + "× source height clamp", async t => {
    const { c, win } = await scaledSplit(t, scale, 80, true);
    await c.advance(6000);
    assert.deepEqual(rectangles(c), halves);
    assert.equal(win.resizes.length, 2);
    assert.match(layoutStatus(c), /Applied Two/);
});

for (const scale of [1.75, 2]) for (const delay of [1200, 1499, 1500, 1501, 1800, 2500]) {
    test("simulated call · Apply after a " + scale + "× destination shrink at " + delay + " ms", async t => {
        const { c, win, landed } = await scaledSplit(t, scale, delay);
        await c.advance(6000);
        assert.deepEqual(win.getBounds(), landed, "Do not chase a resize after the initial move settled");
        assert.equal(win.resizes.length, 1);
        assert.match(layoutStatus(c), /Could not place 1 of 2/);
    });
}

test("simulated call · moving the camera cancels a pending destination resize", async t => {
    const { c, win, landed } = await scaledSplit(t, 2, 80);
    await c.advance(100);
    win.w.moveTo(1100, 100);
    await c.advance(6000);
    assert.deepEqual(win.getBounds(), { ...landed, x: 1100, y: 100 });
    assert.equal(win.resizes.length, 1);
    assert.doesNotMatch(layoutStatus(c), /Applied Two/);
});

test("simulated call · a manual corner resize on arrival is not a DPI correction", async t => {
    const { c, win } = await scaledSplit(t, 2, 80);
    await c.advance(100);
    const manual = { ...halves[1], width: 920, height: 780 };
    win.setBounds(manual);
    await c.advance(6000);
    assert.deepEqual(win.getBounds(), manual);
    assert.equal(win.resizes.length, 1);
    assert.doesNotMatch(layoutStatus(c), /Applied Two/);
});

for (const option of ["aspect", "snap", "eco"]) test("simulated call · a late shrink withdraws success with " + option, async t => {
    const { c } = await scaledSplit(t, 2, 2500);
    c.settings({ [option]: true });
    await c.advance(1800);
    assert.match(layoutStatus(c), /Applied Two/);
    await c.advance(4200);
    assert.match(layoutStatus(c), /Could not place 1 of 2/);
});

for (const refresh of [true, false]) test("simulated call · wait for the 175% screen to update, refresh=" + refresh, async t => {
    const { c, win, landed } = await scaledSplit(t, 1.75, 80);
    await c.advance(100);
    const left = c.displays[2].workArea;
    // Electron sees the primary while the renderer still limits resizeTo
    // to the old monitor's height.
    for (const [name, value] of Object.entries({ availLeft: left.x, availWidth: left.width, availHeight: left.height }))
        Object.defineProperty(win.w.screen, name, { configurable: true, value });
    win.w.devicePixelRatio = 1.75;
    await c.advance(1100);
    assert.equal(win.resizes.length, 1);
    if (refresh) win.setBounds(win.getBounds());
    await c.advance(5000);
    assert.deepEqual(win.getBounds(), refresh ? halves[1] : landed);
    assert.equal(win.resizes.length, refresh ? 2 : 1);
    assert.match(layoutStatus(c), refresh ? /Applied Two/ : /Could not place 1 of 2/);
});

// Frameless Windows popouts can report an invisible border in the renderer
// even when the Electron rectangles meet exactly at the shared edge.
function framelessWindow(win, mode = "immediate", margin = 8) {
    const set = win.setBounds;
    let rect = win.getBounds(), sized;
    win.getBounds = () => rect;
    win.setBounds = next => {
        rect = next;
        set(next);
        const margins = () => {
            if (rect !== next) return;
            win.w.screenX -= margin;
            win.w.outerWidth += 2 * margin;
            win.w.outerHeight += margin;
        };
        if (mode === "delayed") queueMicrotask(margins);
        else margins();
    };
    const resize = win.w.resizeTo;
    win.w.resizeTo = (width, height) => {
        sized = { width, height };
        if (mode === "electron44") {
            win.resizes.push(sized);
            Object.assign(win.w, { outerWidth: width, outerHeight: height });
        } else resize(width, height);
    };
    win.w.moveTo = (x, y) => {
        if (mode === "electron44") {
            // The requested rectangle is visible synchronously. The outer
            // size and right/bottom work-area clamp land on the next turn.
            const width = Math.min(2560, sized ? sized.width + 2 * margin : win.w.outerWidth);
            const height = Math.min(1392, sized ? sized.height + margin : win.w.outerHeight);
            Object.assign(win.w, { screenX: x, screenY: y });
            queueMicrotask(() => win.setBounds({ x: Math.min(x, 2560 - width), y: Math.min(y, 1392 - height), width, height }));
        } else win.setBounds({ x, y, ...(sized ?? { width: win.w.outerWidth, height: win.w.outerHeight }) });
        sized = undefined;
    };
    win.resizes.length = 0;
}

function useFramelessBounds(c, mode) {
    for (const id of [screen, camera]) framelessWindow(c.pop(id), mode);
}

// DWM paints a one-pixel border outside the frameless client on three sides.
const painted = ({ x, y, width, height }) => ({ x: x - 1, y, width: width + 2, height: height + 1 });

// Chromium's outer rectangle includes invisible margins that Electron's omits.
// Keep a second display on the left, clear of the host's right-edge clamp.
async function framelessCall(t, settings = {}, { scale = 1, framed = false, ...options } = {}) {
    const c = await call(t, options);
    c.displays.splice(0, 3, ...[[70, 0], [71, -2560]].map(([id, x]) => ({ ...display(id, x, 0, [2560, 1392], 1), scaleFactor: scale })));
    c.state.destination = c.displays[0];
    c.settings({ autoTile: false, remember: false, aspect: false, snap: false, ...settings });
    const open = c.desk.open;
    c.desk.open = (...args) => {
        const win = open(...args);
        if (!framed) {
            // Electron reports 7-DIP margins at fractional scales.
            framelessWindow(win, "electron44", scale === 1 ? 8 : 7);
            win.getContentBounds = win.getBounds;
        }
        win.setBounds({ x: 80 + 700 * (c.windows.size - 1), y: 80, width: 680, height: 400 });
        return win;
    };
    c.click("Find displays");
    await c.advance(950);
    c.click(c.doc.querySelectorAll(".vc-sw-video").length === 1 ? "Pop out" : "Pop out all");
    await c.advance(4000);
    // Undo the initial grid so a test starts with ordinary windows.
    [...c.windows.values()].forEach((win, i) => win.setBounds({ x: 80 + 700 * i, y: 80, width: 680, height: 400 }));
    await c.advance(5000);
    return c;
}
const nativeBounds = win => {
    const { x, y, width, height } = win.getBounds();
    return [x, y, width, height];
};

for (const framed of [false, true]) for (const order of ["window first", "display first", "display only", "late relocation"]) for (const eco of [false, true])
    test("simulated call · windows return to a reconnected monitor · framed=" + framed + " " + order + " eco=" + eco, async t => {
        const c = await framelessCall(t, { eco }, { framed, shares: ["11", "12"] });
        const wins = [c.pop(screen), c.pop(share("12"))];
        wins[0].setBounds({ x: -2200, y: 200, width: 1000, height: 600 });
        wins[1].setBounds({ x: -1100, y: 300, width: 800, height: 450 });
        await c.advance(4000);
        const home = wins.map(nativeBounds);
        const relocate = () => wins.forEach((win, i) => win.setBounds({ ...win.getBounds(), x: 900 + 40 * i }));
        if (order === "window first") { relocate(); await c.advance(800); }
        const [removed] = c.displays.splice(1, 1);
        if (order === "display first") { await c.advance(50); relocate(); }
        if (order === "late relocation") { await c.advance(1500); relocate(); }
        await c.advance(8000);
        assert.ok(wins.every(win => win.getBounds().x >= 0));
        c.displays.push(removed);
        await c.advance(8000);
        assert.deepEqual(wins.map(nativeBounds), home);
    });

for (const way of ["drag", "display menu"]) test("simulated call · a window moved while its monitor is away stays put after " + way, async t => {
    const c = await framelessCall(t, {}, { shares: ["11", "12"] });
    c.displays.push(display(72, 2560, 0, [2560, 1392], 1));
    const win = c.pop(screen), peer = c.pop(share("12"));
    for (const [i, w] of [win, peer].entries()) w.setBounds({ x: -2200 + 900 * i, y: 200, width: 800, height: 500 });
    await c.advance(4000);
    const home = nativeBounds(peer), [removed] = c.displays.splice(1, 1);
    for (const w of [win, peer]) w.setBounds({ ...w.getBounds(), x: 900 });
    await c.advance(8000);
    if (way === "drag") win.dragTo(win.getBounds().x + 12, win.getBounds().y);
    else move(c, screen, 1);
    await c.advance(4000);
    const moved = nativeBounds(win);
    c.displays.push(removed);
    await c.advance(8000);
    assert.deepEqual(nativeBounds(win), moved);
    assert.deepEqual(nativeBounds(peer), home);
});

for (const scaleFactor of [1.25, 1.5, 1.75]) test("simulated call · rescaling a connected monitor to " + scaleFactor + " never treats it as removed", async t => {
    const c = await framelessCall(t), win = c.pop(screen);
    win.setBounds({ x: -2200, y: 200, width: 1000, height: 600 });
    await c.advance(4000);
    const width = Math.round(2560 / scaleFactor), { id } = c.displays[1];
    const rescaled = { id, scaleFactor, workArea: { x: -width, y: 0, width, height: Math.round(1392 / scaleFactor) } };
    // Chromium can publish the new screen before the next desktop snapshot.
    c.displays[1] = rescaled;
    win.setBounds({ x: 40 - width, y: 100, width: 700, height: 420 });
    await c.advance(8000);
    assert.deepEqual(nativeBounds(win), [40 - width, 100, 700, 420]);
});

for (const snap of [false, true]) for (const tiled of [false, true]) for (const scale of [1, 1.25, 1.5, 1.75])
    test("simulated call · Match video shape ignores moves · snap=" + snap + " tiled=" + tiled + " scale=" + scale, async t => {
        const eco = snap !== tiled;
        const c = await framelessCall(t, { aspect: true, snap, eco }, { scale, shares: ["11", "12"] });
        const win = c.pop(screen), size = () => nativeBounds(win).slice(2);
        if (tiled) {
            c.click("Tile windows");
            await c.advance(8000);
        }
        const before = size();
        win.resizes.length = 0;
        for (let i = 1; i <= 4; i++) {
            win.dragTo(300 + 90 * i, 200 + 30 * i);
            await c.advance(3000 + 170 * i);
            assert.deepEqual(size(), before, "Drag " + i);
        }
        // Move keeps the scaled resize border of a full-height window on screen.
        if (tiled && scale > 1) before[1] = 1389;
        for (const index of [1, 0]) {
            move(c, screen, index);
            await c.advance(3170);
            assert.deepEqual(size(), before, "Move to display " + index);
        }
        assert.equal(win.resizes.length, 0);
        win.setBounds({ ...win.getBounds(), width: 900 });
        await c.advance(6500);
        assert.equal(win.resizes.length, 1, "A manual resize is still corrected once");
        assert.ok(Math.abs(size()[0] / size()[1] - 4 / 3) < .02);
    });

test("simulated call · Match video shape ignores a Move clamped by a smaller display", async t => {
    const c = await framelessCall(t, { aspect: true }), win = c.pop(screen);
    c.displays[1] = display(71, -1463, 0, [2560, 1356], 1.75);
    win.setBounds({ x: 100, y: 0, width: 900, height: 1300 });
    await c.advance(8000);
    const { x, y } = win.getBounds();
    win.setBounds({ x, y, width: 900, height: 1300 });
    c.settings({ aspect: false });
    await c.advance(3000);
    c.settings({ aspect: true });
    await c.advance(3000);
    move(c, screen, 1);
    await c.advance(5000);
    assert.equal(win.getBounds().width, 900);
    assert.equal(win.getBounds().height, 772);
});

for (const scale of [1, 1.25, 1.5, 1.75]) for (const tiled of [false, true]) test("simulated call · Focus mode windows meet and restore at " + scale + " tiled=" + tiled, async t => {
    const c = await framelessCall(t, {}, { scale, shares: three });
    const wins = three.map(id => c.pop(share(id)));
    if (tiled) {
        c.click("Tile windows");
        await c.advance(8000);
    }
    const before = wins.map(nativeBounds);
    const focused = order => {
        const frames = order.map(i => painted(wins[i].getBounds()));
        assert.deepEqual(frames.map(({ x, y, width, height }) => [x, y, width, height]),
            [[0, 0, 1843, 1392], [1843, 0, 717, 696], [1843, 696, 717, 696]]);
    };
    c.click(action(c.card(screen), "Focus mode"));
    await c.advance(7000);
    focused([0, 1, 2]);
    // Changing the focused stream keeps the sizes from before focus.
    c.click(action(c.card(share("12")), "Focus mode"));
    await c.advance(7000);
    focused([1, 0, 2]);
    c.click("Exit focus", c.card(share("12")));
    await c.advance(7000);
    assert.deepEqual(wins.map(nativeBounds), before);
});

test("simulated call · Focus mode keeps working with an older desktop helper", async t => {
    const c = await framelessCall(t, {}, { shares: ["11", "12"] }), { split } = c.desk.helper;
    c.desk.helper.split = async (key, id, target, cell, frame) => cell.focus ? false : split(key, id, target, cell, frame);
    c.click(action(c.card(screen), "Focus mode"));
    await c.advance(7000);
    assert.deepEqual(nativeBounds(c.pop(screen)), [0, 0, 1843, 1392]);
    assert.deepEqual(nativeBounds(c.pop(share("12"))), [1843, 0, 717, 1392]);
});

for (const gesture of ["move", "resize"]) for (const wait of [100, 800]) for (const tiled of [false, true]) for (const scale of [1, 1.25, 1.5, 1.75])
    test("simulated call · Remember each call saves the native frame " + wait + " ms after a " + gesture + " tiled=" + tiled + " scale=" + scale, async t => {
        const c = await framelessCall(t, { remember: true }, { scale, shares: ["11", "12"] }), win = c.pop(screen);
        if (tiled) {
            c.click("Tile windows");
            await c.advance(8000);
        }
        if (gesture === "move") win.dragTo(300, 0);
        else win.setBounds({ ...win.getBounds(), width: 900, height: 520 });
        await c.advance(wait);
        const expected = nativeBounds(win);
        c.click("Return", c.card(screen));
        await c.advance(1200);
        c.click("Pop out", c.card(screen));
        await c.advance(8000);
        assert.deepEqual(nativeBounds(c.pop(screen)), expected);
    });

for (const gesture of ["move", "resize"]) for (const wait of [0, 400]) test("simulated call · Set default saves the native frame " + wait + " ms after a " + gesture, async t => {
    const c = await framelessCall(t, { profiles: true }, { shares: ["11", "12"] }), win = c.pop(screen);
    if (gesture === "move") win.dragTo(300, 300);
    else win.setBounds({ ...win.getBounds(), width: 900, height: 520 });
    await c.advance(wait);
    const expected = nativeBounds(win);
    c.click("Set default", c.card(screen));
    c.click("Return", c.card(screen));
    await c.advance(1200);
    c.click("Pop out", c.card(screen));
    await c.advance(8000);
    assert.deepEqual(nativeBounds(c.pop(screen)), expected);
});

for (const way of ["one", "all"]) for (const left of [false, true]) for (const scale of [1, 1.25, 1.5, 1.75])
    test("simulated call · streamer defaults reopen tiled frames exactly · " + way + " left=" + left + " scale=" + scale, async t => {
        const c = await framelessCall(t, { profiles: true }, { scale, cameras: [camera] });
        const ids = [screen, camera], frames = () => ids.map(id => nativeBounds(c.pop(id)));
        if (left) for (const id of ids) move(c, id, 1);
        await c.advance(2000);
        c.click("Tile windows");
        await c.advance(7000);
        const before = frames(), x = left ? -2560 : 0;
        assert.deepEqual(before, [[x + 1, 0, 1278, 1391], [x + 1281, 0, 1278, 1391]]);
        for (const id of ids) c.click("Set default", c.card(id));
        for (const id of way === "one" ? ids : [undefined]) {
            c.click(...id ? ["Return", c.card(id)] : ["Return all"]);
            await c.advance(800);
            c.click(...id ? ["Pop out", c.card(id)] : ["Pop out all"]);
            await c.advance(1500);
        }
        assert.deepEqual(frames(), before, "Applied soon after opening");
        await c.advance(7000);
        assert.deepEqual(frames(), before);
    });

for (const mode of ["missing", "stalled", "no split"]) test("simulated call · a streamer default still applies with the helper " + mode, async t => {
    const c = await call(t, { helper: mode !== "missing" });
    c.settings({ profiles: true, autoTile: false, remember: false });
    await popAll(c);
    c.pop(screen).setBounds({ x: 300, y: 200, width: 700, height: 420 });
    await c.advance(2000);
    c.click("Set default", c.card(screen));
    c.click("Return", c.card(screen));
    await c.advance(1000);
    if (mode === "stalled") c.desk.helper.snapshot = () => new Promise(() => {});
    if (mode === "no split") delete c.desk.helper.split;
    c.click("Pop out", c.card(screen));
    await c.advance(mode === "stalled" ? 6000 : 700);
    assert.deepEqual(nativeBounds(c.pop(screen)), [300, 200, 700, 420]);
});

test("simulated call · standalone camera corner snaps keep the same size and painted border on one display", async t => {
    const c = await call(t, { shares: [], cameras: [camera] });
    const home = display(70, 0, 0, [2560, 1392], 1);
    c.displays.splice(0, c.displays.length, home, display(71, 2560, 0, [2560, 1392], 1));
    c.state.destination = home;
    c.settings({ snap: true, aspect: false, autoTile: false, borderless: true, compactBar: true });
    c.click("Pop out");
    await c.advance(1800);
    const win = c.pop(camera);
    framelessWindow(win, "electron44");
    win.getContentBounds = win.getBounds;
    win.setBounds({ x: 80, y: 80, width: 480, height: 270 });
    await c.advance(3000);
    for (const [x, y] of [[2075, 1117], [5, 5], [2080, 0], [0, 1122], [2075, 1117]]) {
        win.dragTo(x, y);
        await c.advance(3000);
        assert.deepEqual(painted(win.getBounds()), {
            x: x > 12 ? 2560 - 482 : 0, y: y > 12 ? 1392 - 271 : 0, width: 482, height: 271
        });
        assert.equal(win.resizes.length, 0, "A drag should never request a renderer resize");
    }
    win.dragTo(2066, 1108);
    await c.advance(3000);
    assert.deepEqual(win.getBounds(), { x: 2066, y: 1108, width: 480, height: 270 });
    // An ordinary drop in the middle must not suppress the next drag.
    const snap = t.mock.method(c.desk.helper, "alignStreamWindowEdges");
    win.dragTo(800, 300);
    for (let i = 0; !snap.mock.callCount() && i < 30; i++) await c.advance(50);
    win.dragTo(5, 5);
    await c.advance(3000);
    assert.equal(painted(win.getBounds()).x, 0);
    c.settings({ snap: false });
    win.dragTo(2075, 1117);
    await c.advance(3000);
    assert.deepEqual(win.getBounds(), { x: 2075, y: 1117, width: 480, height: 270 });
});

test("simulated call · borderless snaps beside a second window align the painted edges", async t => {
    const c = await call(t, { cameras: [camera] });
    Object.assign(c.displays[0], display(70, 0, 0, [2560, 1392], 1));
    c.settings({ snap: true, aspect: false, autoTile: false });
    await popAll(c);
    useFramelessBounds(c, "electron44");
    const stream = c.pop(screen), cam = c.pop(camera);
    for (const win of [stream, cam]) win.getContentBounds = win.getBounds;
    stream.setBounds({ x: 600, y: 120, width: 720, height: 480 });
    cam.setBounds({ x: 100, y: 130, width: 260, height: 160 });
    await c.advance(3000);
    cam.dragTo(335, 215);
    await c.advance(2500);
    const beside = painted(cam.getBounds()), host = painted(stream.getBounds());
    assert.equal(beside.x + beside.width, host.x);
    cam.dragTo(680, 607);
    await c.advance(2500);
    assert.equal(cam.getBounds().y, host.y + host.height);
});

test("simulated call · borderless snaps ignore fractional rounding across repeated drags and respect a real resize", async t => {
    const c = await call(t, { shares: [], cameras: [camera] });
    const home = display(70, 0, 0, [2560, 1350], 1.5);
    // Electron rounds the real 2560px desktop out to 1708 logical pixels.
    home.workArea.width = 1708;
    c.displays.splice(0, c.displays.length, home);
    c.state.destination = home;
    c.settings({ snap: true, aspect: false, autoTile: false });
    c.click("Pop out");
    await c.advance(1800);
    const win = c.pop(camera);
    framelessWindow(win, "electron44");
    const write = win.setBounds;
    // On Windows a 480 × 272 request can read back as 481 × 273 at 150%.
    win.setBounds = r => write({ ...r, width: r.width + 1, height: r.height + 1 });
    win.getContentBounds = () => {
        const r = win.getBounds();
        return { ...r, x: r.x + 1, width: r.width - 1, height: r.height - 1 };
    };
    for (const width of [480, 320]) {
        win.setBounds({ x: 120, y: 90, width, height: 272 });
        await c.advance(2500);
        for (let i = 0; i < 10; i++) {
            const right = i % 2;
            write({ ...win.getBounds(), x: right ? 1708 - width - 9 : 6, y: right ? 620 : 6 });
            await c.advance(2500);
            const box = win.getBounds();
            assert.equal(box.width, width + 1);
            assert.equal(box.height, 273);
            // DWM reports the trailing edge five physical pixels beyond
            // the scaled client on this Windows frame.
            const edge = Math.round((box.x + width) * 1.5) + 5;
            assert.ok(right ? edge <= 2560 && edge >= 2557 : box.x >= 2 && box.x <= 3);
            assert.ok(right ? box.y >= 624 && box.y <= 625 : box.y === 0);
        }
    }
    const before = win.getBounds();
    assert.equal(win.resizes.length, 0, "No renderer resize before enabling aspect correction");
    c.settings({ aspect: true });
    await c.advance(2500);
    write({ ...before, x: 6, y: 6, height: before.height + 1 });
    await c.advance(2500);
    assert.equal(win.resizes.length, 0, "One DIP of rounding during a drag is not an aspect change");
    assert.equal(win.getBounds().width, before.width);
    c.settings({ aspect: false });
    c.settings({ aspect: true });
    write({ ...win.getBounds(), x: 500, y: 240 });
    await c.advance(2500);
    assert.equal(win.resizes.length, 0, "An immediate drag must not use the invisible margins as its baseline");
});

const threeCells = [[0, 0, 1280, 696], [1280, 0, 1280, 696], [0, 696, 2560, 696]];

function delayFirstMeasurement(c, count, ms, target = screen) {
    const snapshot = c.desk.helper.snapshot;
    let delayed = false;
    c.desk.helper.snapshot = async keys => {
        const state = await snapshot(keys);
        if (!delayed && keys.length === count) {
            delayed = true;
            await new Promise(resolve => c.pop(target).w.setTimeout(resolve, ms));
        }
        return state;
    };
    return () => assert.ok(delayed, "The first measurement must span the tiling timer");
}

async function groupCall(t, count, { autoTile = false, framed = false, monitor = display(70, 0, 0, [2560, 1392], 1) } = {}) {
    const shares = Array.from({ length: count }, (_, i) => String(11 + i));
    const c = await call(t, { shares });
    c.displays.splice(0, c.displays.length, monitor);
    c.state.destination = c.displays[0];
    c.settings({ remember: false, autoTile, floating: true, aspect: false });
    const open = c.desk.open;
    if (!framed) c.desk.open = (...args) => {
        const win = open(...args);
        framelessWindow(win, "electron44");
        win.getContentBounds = win.getBounds;
        win.setBounds({ x: 80, y: 80, width: 680, height: 400 });
        return win;
    };
    c.click("Find displays");
    await c.advance(950);
    const windows = () => shares.map(id => c.pop(share(id)));
    const frames = () => windows().map(win => {
        const rect = win.getBounds();
        const { x, y, width, height } = framed ? rect : painted(rect);
        return [x, y, width, height];
    });
    return { c, get windows() { return windows(); }, frames };
}

async function freshGroup(t, count, { wait = 6400, scanDelay = 0, ...options } = {}) {
    const group = await groupCall(t, count, options);
    const { c } = group;
    const checkDelay = scanDelay ? delayFirstMeasurement(c, count, scanDelay) : undefined;
    c.click("Pop out all");
    await c.advance(wait);
    checkDelay?.();
    return group;
}

for (const unpin of [false, true]) test("simulated call · Discord pin before the first measurement, unpin=" + unpin, async t => {
    const { c } = await freshGroup(t, 2, { wait: 310, scanDelay: 950 });
    const win = c.pop(screen), set = win.setAlwaysOnTop;
    let level;
    win.setAlwaysOnTop = (value, next) => {
        level = value ? next : undefined;
        set(value);
    };
    c.discordPin(screen, true);
    await c.advance(210);
    if (unpin) c.discordPin(screen, false);
    await c.advance(3000);
    assert.equal(win.pinned, !unpin);
    assert.equal(level, unpin ? undefined : "pop-up-menu");
});

for (const n of [2, 3]) test("simulated call · Electron 44 fresh group separates " + n + " popouts after the first native snapshot", async t => {
    const { frames } = await freshGroup(t, n);
    assert.equal(new Set(frames().map(([x, y]) => x + "," + y)).size, n);
});

for (const autoTile of [false, true]) test("simulated call · wait for the first grid measurement, Auto-tile=" + autoTile, async t => {
    const { frames, windows } = await freshGroup(t, 3, { autoTile, scanDelay: 950 });
    assert.deepEqual(frames(), threeCells);
    assert.ok(windows.every(win => !win.resizes.length), "No provisional renderer resize");
});

for (const count of [2, 3]) test("simulated call · manual Tile windows waits for " + count + " mounted popouts to be measured", async t => {
    const { c, frames, windows } = await freshGroup(t, count, { wait: 425, scanDelay: 950 });
    c.click("Tile windows");
    await c.advance(8500);
    assert.deepEqual(frames(), count === 3 ? threeCells : [[0, 0, 1280, 1392], [1280, 0, 1280, 1392]]);
    assert.ok(windows.every(win => !win.resizes.length));
});

function saveTemplate(c, mode, firstOwner) {
    c.click("Layouts");
    c.click("Design layout");
    if (manager(c).querySelector(".vc-sw-percentages")) c.click("Templates and slots");
    c.input(manager(c).querySelector('[aria-label="Design name"]'), "Test");
    c.input(manager(c).querySelector('[aria-label="Template for display 1"]'), mode);
    if (firstOwner) c.input(layoutField(c, "Assign stream"), firstOwner);
    c.click("Save layout");
}

function applyTemplate(c, mode) {
    saveTemplate(c, mode);
    c.click("Apply");
    c.click("Streams");
}

for (const delay of [650, 4450]) test("simulated call · Tile windows includes a third popout arriving after " + delay + " ms", async t => {
    const { c, frames } = await freshGroup(t, 2, { wait: 310, scanDelay: 1200 });
    c.watch("13");
    await c.advance(170);
    c.state.openDelay = delay;
    c.click("Pop out", c.card(share("13")));
    await c.advance(80);
    c.click("Tile windows");
    await c.advance(8500);
    assert.deepEqual(frames(), threeCells.slice(0, 2));
    assert.deepEqual(painted(c.pop(share("13")).getBounds()), { x: 0, y: 696, width: 2560, height: 696 });
});

async function startPendingTile(t, delay, beforeReturn = 140) {
    const { c } = await freshGroup(t, 2, { wait: 310, scanDelay: 1200 });
    c.watch("13");
    await c.advance(170);
    c.state.openDelay = delay;
    c.click("Pop out", c.card(share("13")));
    await c.advance(80);
    c.click("Tile windows");
    await c.advance(beforeReturn);
    return c;
}

async function returnDuringTile(t, delay, closeDelay = 0) {
    const c = await startPendingTile(t, delay);
    const returned = c.pop(share("12"));
    c.state.closeDelay = closeDelay;
    c.click("Return", c.card(share("12")));
    return { c, returned };
}

for (const delay of [650, 4450]) test("simulated call · returning one window during Tile arranges the remaining pair on the first request at " + delay + " ms", async t => {
    const { c, returned } = await returnDuringTile(t, delay);
    await c.advance(8500);
    assert.equal(c.pop(share("12")), undefined);
    assert.ok(returned.isDestroyed());
    assert.deepEqual(returned.eventNames(), []);
    assert.match(c.card(share("12")).textContent, /In call/);
    assert.equal(c.windows.size, 2);
    const frames = () => ["11", "13"].map(id => painted(c.pop(share(id)).getBounds())).sort((a, b) => a.x - b.x);
    const pair = [
        { x: 0, y: 0, width: 1280, height: 1392 }, { x: 1280, y: 0, width: 1280, height: 1392 }
    ];
    assert.deepEqual(frames(), pair, "The original Tile must finish without a second click");
    assert.doesNotMatch([layoutStatus(c), ...c.state.notifications].join(" "), /cancel|skipped|try.*again/i);
    c.click("Tile windows");
    await c.advance(6500);
    assert.equal(c.windows.size, 2);
    assert.deepEqual(frames(), pair);
});

for (const closeDelay of [40, 400, 1400]) test("simulated call · Tile tolerates a Return taking " + closeDelay + " ms", async t => {
    const { c, returned } = await returnDuringTile(t, 4450, closeDelay);
    await c.advance(8500);
    assert.ok(returned.isDestroyed());
    assert.deepEqual(["11", "13"].map(id => painted(c.pop(share(id)).getBounds()).width), [1280, 1280]);
    assert.deepEqual(c.state.notifications, []);
});

test("simulated call · Return all cancels the rest of a pending Tile after a single Return", async t => {
    const { c } = await returnDuringTile(t, 4450);
    await c.advance(250);
    c.click("Return all");
    await c.advance(9000);
    counts(c, { windows: 0, opening: 0, inlineButtons: 3 });
    assert.equal(c.windows.size, 0);
    assert.deepEqual(c.state.notifications, []);
});

test("simulated call · a Return already in progress cannot occupy a slot in a new Tile", async t => {
    const { c } = await freshGroup(t, 3);
    const returned = c.pop(share("12")), before = returned.getBounds();
    c.state.closeDelay = 400;
    c.click("Return", c.card(share("12")));
    c.click("Tile windows");
    await c.advance(3000);
    assert.ok(returned.isDestroyed());
    assert.deepEqual(returned.getBounds(), before);
    assert.deepEqual(["11", "13"].map(id => painted(c.pop(share(id)).getBounds()).x), [0, 1280]);
    assert.deepEqual(c.state.notifications, []);
});

// The middle case cancels just five milliseconds before arrival. The late
// window can be closed and removed between two measurement checks.
for (const [delay, beforeReturn] of [[650, 140], [790, 705], [4450, 140]]) test("simulated call · cancelling the opening member of Tile at " + delay + " ms", async t => {
    const c = await startPendingTile(t, delay, beforeReturn);
    c.click("Cancel", c.card(share("13")));
    await c.advance(8500);
    counts(c, { windows: 2, opening: 0 });
    assert.equal(c.pop(share("13")), undefined);
    assert.deepEqual(["11", "12"].map(id => painted(c.pop(share(id)).getBounds())), [
        { x: 0, y: 0, width: 1280, height: 1392 }, { x: 1280, y: 0, width: 1280, height: 1392 }
    ]);
    assert.deepEqual(c.state.notifications, []);
});

test("simulated call · the original Tile ignores a replacement opened before its next poll", async t => {
    const c = await startPendingTile(t, 4450);
    c.click("Cancel", c.card(share("13")));
    await c.advance(25);
    c.state.openDelay = 0;
    c.click("Pop out", c.card(share("13")));
    await c.advance(0);
    const replacement = c.pop(share("13")), before = replacement.getBounds();
    await c.advance(8500);
    assert.deepEqual(replacement.getBounds(), before);
    assert.deepEqual(["11", "12"].map(id => painted(c.pop(share(id)).getBounds()).height), [1392, 1392]);
    assert.deepEqual(c.state.notifications, []);
});

test("simulated call · the original Tile ignores a reopened window with the same key", async t => {
    const { c, returned } = await returnDuringTile(t, 4450);
    await c.advance(350);
    c.state.openDelay = 0;
    c.click("Pop out", c.card(share("12")));
    await c.advance(500);
    const replacement = c.pop(share("12"));
    assert.notEqual(replacement, returned);
    const original = replacement.getBounds();
    await c.advance(8500);
    assert.deepEqual(replacement.getBounds(), original);
    assert.deepEqual(["11", "13"].map(id => painted(c.pop(share(id)).getBounds()).width), [1280, 1280]);
});

test("simulated call · a newer Apply wins over Tile after a single Return", async t => {
    const { c } = await returnDuringTile(t, 4450);
    await c.advance(350);
    c.states.delete("12");
    c.change();
    await c.advance(150);
    applyTemplate(c, "Vertical stack");
    await c.advance(9000);
    assert.match(layoutStatus(c), /Applied Test/);
    assert.deepEqual(["11", "13"].map(id => painted(c.pop(share(id)).getBounds()).height), [696, 696]);
    assert.equal(c.windows.size, 2);
});

test("simulated call · Tile shortcut before any arrival preserves the startup grid", async t => {
    const { c, frames } = await groupCall(t, 3);
    c.state.openDelay = 700;
    c.click("Pop out all");
    c.close();
    await c.advance(200);
    assert.ok(c.key("KeyG"));
    await c.advance(8500);
    assert.deepEqual(frames(), threeCells);
});

for (const firstDelay of [0, 900]) test("simulated call · Tile shortcut includes separate openings, first delay " + firstDelay, async t => {
    const { c, frames } = await groupCall(t, 2);
    c.state.openDelay = firstDelay;
    c.click("Pop out", c.card(share("11")));
    if (!firstDelay) await c.advance(800);
    c.state.openDelay = 900;
    c.click("Pop out", c.card(share("12")));
    c.close();
    await c.advance(100);
    assert.ok(c.key("KeyG"));
    await c.advance(8500);
    assert.deepEqual(frames(), [[0, 0, 1280, 1392], [1280, 0, 1280, 1392]]);
});

test("simulated call · Tile windows still arranges the ready pair when a third never mounts", async t => {
    const { c, frames } = await freshGroup(t, 2, { wait: 310, scanDelay: 1200 });
    c.watch("13");
    await c.advance(170);
    const open = c.desk.open;
    c.desk.open = (...args) => {
        const win = open(...args);
        win.doc.getElementById("app-mount").id = "loading";
        return win;
    };
    c.state.openDelay = 650;
    c.click("Pop out", c.card(share("13")));
    await c.advance(80);
    c.click("Tile windows");
    await c.advance(8500);
    assert.deepEqual(frames(), [[0, 0, 1280, 1392], [1280, 0, 1280, 1392]]);
    assert.deepEqual(c.pop(share("13")).getBounds(), { x: 80, y: 80, width: 680, height: 400 });
});

for (const repeat of [false, true]) test("simulated call · Tile windows " +
    (repeat ? "twice before bounds refresh" : "before tracking starts"), async t => {
    const { c, frames, windows } = await freshGroup(t, 3, { wait: repeat ? 310 : 100 });
    c.click("Tile windows");
    if (repeat) {
        await c.advance(175);
        c.click("Tile windows");
    }
    await c.advance(8500);
    assert.deepEqual(frames(), threeCells);
    assert.ok(windows.every(win => !win.resizes.length), "Use native margins on every placement");
});

test("simulated call · Four-grid saved at 175% and applied at 100% keeps exact painted edges", async t => {
    const { c, frames } = await groupCall(t, 4, { monitor: display(70, 0, 0, [2560, 1392], 1.75) });
    saveTemplate(c, "Four-grid");
    c.click("Streams");
    c.displays[0] = c.state.destination = display(70, 0, 0, [2560, 1392], 1);
    c.click("Find displays");
    await c.advance(1200);
    c.click("Pop out all");
    await c.advance(400);
    applyTwo(c);
    await c.advance(9000);
    assert.deepEqual(frames(), [[0, 0, 1280, 696], [1280, 0, 1280, 696], [0, 696, 1280, 696], [1280, 696, 1280, 696]]);
    assert.match(layoutStatus(c), /Applied Test/);
});

test("simulated call · Ultrawide fits 180 DIP outer cells on a portrait display", async t => {
    const { c, frames } = await freshGroup(t, 3, { wait: 400, monitor: display(70, 0, 0, [1080, 1848], 1.5) });
    applyTemplate(c, "Ultrawide");
    await c.advance(8000);
    assert.deepEqual(frames(), [[180, 0, 360, 1232], [0, 0, 180, 1232], [540, 0, 180, 1232]]);
    assert.match(layoutStatus(c), /Applied Test/);
});

test("simulated call · a host minimum that exceeds the cell fails Apply without a renderer resize", async t => {
    const { c, windows } = await freshGroup(t, 3, { wait: 400, monitor: display(70, 0, 0, [1080, 1848], 1.5) });
    const side = windows[1], before = side.getBounds();
    side.getMinimumSize = () => [180, 100];
    applyTemplate(c, "Ultrawide");
    await c.advance(8000);
    assert.match(layoutStatus(c), /Could not place 1 of 3/);
    assert.deepEqual(side.getBounds(), before);
    assert.equal(side.resizes.length, 0);
});

for (const autoTile of [false, true]) for (const [mode, wait, scanDelay] of [
    ["Side by side", 300, 350], ["Side by side", 425, 950], ["Vertical stack", 425, 950]
]) test("simulated call · Apply " + mode + " during the first " + scanDelay + " ms scan of mounted popouts, Auto-tile=" + autoTile, async t => {
    const { c, frames, windows } = await freshGroup(t, 2, { wait, scanDelay, autoTile });
    applyTemplate(c, mode);
    await c.advance(8500);
    assert.match(layoutStatus(c), /Applied Test/);
    assert.deepEqual(frames(), mode === "Vertical stack"
        ? [[0, 0, 2560, 696], [0, 696, 2560, 696]] : [[0, 0, 1280, 1392], [1280, 0, 1280, 1392]]);
    assert.ok(windows.every(win => !win.resizes.length));
});

test("simulated call · a drag cancels a pending manual grid during the first scan", async t => {
    const { c, windows } = await freshGroup(t, 3, { wait: 425, scanDelay: 950 });
    c.click("Tile windows");
    const moved = { ...windows[0].getBounds(), x: 430 };
    windows[0].setBounds(moved);
    await c.advance(6500);
    assert.deepEqual(windows[0].getBounds(), moved);
    assert.equal(windows[1].getBounds().x, 80);
});

for (const last of ["Tile windows", "Apply"]) test("simulated call · last layout wins during measurement, " + last, async t => {
    const { c, frames } = await freshGroup(t, 2, { wait: 425, scanDelay: 950 });
    if (last === "Apply") c.click("Tile windows");
    applyTemplate(c, "Vertical stack");
    if (last === "Tile windows") c.click("Tile windows");
    await c.advance(6500);
    assert.deepEqual(frames(), last === "Apply"
        ? [[0, 0, 2560, 696], [0, 696, 2560, 696]] : [[0, 0, 1280, 1392], [1280, 0, 1280, 1392]]);
    if (last === "Apply") assert.match(layoutStatus(c), /Applied Test/);
    else assert.doesNotMatch(layoutStatus(c), /Applied Test|Could not place/);
});

for (const remember of [false, true]) test("regression131 · Electron 44 reopens painted halves, Remember=" + remember, async t => {
    const group = await groupCall(t, 2);
    const { c, frames } = group;
    c.settings({ remember });
    c.click("Pop out all");
    await c.advance(1200);
    applyTemplate(c, "Side by side");
    await c.advance(6500);
    const expected = [[0, 0, 1280, 1392], [1280, 0, 1280, 1392]];
    assert.deepEqual(frames(), expected);
    c.click("Return all");
    await c.advance(800);
    // Chromium exposes the opener's rectangle or (0,0) for a new window
    // before publishing its centered frame. No user drag occurs here.
    if (!remember) {
        const open = c.desk.open;
        c.desk.open = (...args) => {
            const win = open(...args);
            win.setBounds({ x: 1020, y: 526, width: 520, height: 340 });
            Object.assign(win.w, { screenX: 0, screenY: 0, outerWidth: 520, outerHeight: 340 });
            win.w.setTimeout(() => win.setBounds({ x: 1020, y: 526, width: 520, height: 340 }), 250);
            return win;
        };
    }
    c.click("Pop out all");
    await c.advance(6000);
    assert.deepEqual(frames(), expected);
    assert.ok(group.windows.every(win => !win.resizes.length), "No forwarded frame margins");
});

for (const [action, scanDelay, manualFrame, openerDelay = 40] of [
    ["immediate scan", 0], ["reply during opener", 1], ["reply after centering", 350],
    ["return after restore", 0], ["return while waiting", 2000],
    ["slow publication", 1], ["covered until placement", 1],
    ["drag", 350, [429, 90, 522, 341]], ["resize", 350, [251, 190, 522, 411]],
    ["drag at reply", 350, [429, 90, 522, 341]], ["resize at reply", 350, [251, 190, 522, 411]],
    ["drag at reply", 350, [429, 90, 522, 341], 180], ["resize at reply", 350, [251, 190, 522, 411], 180]
]) {
    test(`Electron 44 · remembered split through an off-center opener at ${openerDelay} ms, ${action}`, async t => {
        const group = await groupCall(t, 2, { monitor: display(70, 0, 0, [1024, 720], 1) });
        const { c, frames } = group;
        const opener = { screenX: 96, screenY: 72, outerWidth: 728, outerHeight: 468 };
        Object.assign(c.desk.main, opener);
        c.settings({ remember: true });
        applyTemplate(c, "Side by side");
        await c.advance(6400);
        const halves = [[0, 0, 512, 720], [512, 0, 512, 720]];
        assert.deepEqual(frames(), halves);
        c.click("Return all");
        await c.advance(800);

        // Only the first renderer briefly reports the opener. The second
        // goes straight from the origin to its actual frame on the same scan.
        const open = c.desk.open;
        c.desk.open = (key, destination) => {
            const win = open(key, destination);
            win.setBounds({ x: 252, y: 190, width: 520, height: 340 });
            Object.assign(win.w, { screenX: 0, screenY: 0, outerWidth: 520, outerHeight: 340 });
            if (key === windowKey(screen)) win.w.setTimeout(() => Object.assign(win.w, opener), openerDelay);
            if (key !== windowKey(screen) || action !== "covered until placement")
                win.w.setTimeout(() => win.setBounds(win.getBounds()), action === "slow publication" ? 750 : 250);
            return win;
        };
        // Hold the reply, not the native measurement. Chromium can publish
        // its centered frame or a user change while the sample is in flight.
        const snapshot = c.desk.helper.snapshot;
        let requested = false, firstReplyX;
        if (scanDelay) c.desk.helper.snapshot = async (...args) => {
            const result = await snapshot(...args);
            if (args[0].includes(windowKey(screen)) && firstReplyX === undefined) {
                requested = true;
                await new Promise(resolve => c.desk.main.setTimeout(resolve, scanDelay));
                const win = c.pop(screen);
                if (action === "drag at reply") win.dragTo(430, 90);
                if (action === "resize at reply") win.setBounds({ ...win.getBounds(), height: 410 });
                firstReplyX ??= win.w.screenX;
            } else if (action === "covered until placement")
                await new Promise(resolve => c.desk.main.setTimeout(resolve, 500));
            return result;
        };
        c.click("Pop out all");
        await c.advance(200);
        const first = group.windows[0];
        assert.equal(first.w.screenX, opener.screenX, "The renderer should expose the off-center opener");
        if (scanDelay) {
            assert.ok(requested, "The native sample should already be in flight");
            assert.equal(firstReplyX, scanDelay > 200 ? undefined : opener.screenX);
        }
        if (action === "drag") first.dragTo(430, 90);
        if (action === "resize") first.setBounds({ ...first.getBounds(), height: 410 });
        if (action.startsWith("return")) {
            // Returning before the native reply must not save startup bounds over the split.
            await c.advance(1100);
            if (scanDelay) {
                assert.equal(firstReplyX, undefined);
                assert.deepEqual(frames()[0], [251, 190, 522, 341]);
            } else assert.deepEqual(frames(), halves);
            c.click("Return all");
            await c.advance(1000);
            assert.equal(c.windows.size, 0);
            c.desk.open = open;
            c.desk.helper.snapshot = snapshot;
            c.click("Pop out all");
        }
        await c.advance(5800);
        if (scanDelay === 350) assert.equal(firstReplyX, action.startsWith("drag") ? 422 : 244);
        assert.deepEqual(frames(), [manualFrame ?? halves[0], halves[1]]);
        if (action === "slow publication" || action === "covered until placement") {
            c.click("Return all");
            await c.advance(800);
            c.desk.open = open;
            c.desk.helper.snapshot = snapshot;
            c.click("Pop out all");
            await c.advance(6000);
            assert.deepEqual(frames(), halves);
        }
    });
}

test("Open on · delayed clamped frame beside a negative-origin display", async t => {
    const c = await call(t);
    c.settings({ autoTile: false, remember: false });
    Object.assign(c.desk.main, { screenX: -2300, screenY: 100, outerWidth: 1900, outerHeight: 1100 });
    Object.defineProperty(c.desk.main.screen, "availLeft", { configurable: true, value: -2560 });
    const create = c.desk.open;
    c.desk.open = (...args) => {
        const win = create(...args);
        framelessWindow(win, "electron44");
        win.getContentBounds = win.getBounds;
        win.setBounds({ x: 80, y: 80, width: 680, height: 400 });
        Object.assign(win.w, { screenX: -520, screenY: 80, outerWidth: 520, outerHeight: 340 });
        win.w.setTimeout(() => win.setBounds(win.getBounds()), 250);
        return win;
    };
    move(c, screen, 2);
    await c.advance(6400);
    assert.ok(c.pop(screen).getBounds().x >= 1921, "Selected display should win");
});

for (const [delay, scan, start] of [[40, 1, "origin"], [250, 1, "origin"], [250, 350, "origin"],
    [40, 1, "opener"], [40, 1, "clamped"], [40, 1, "opener to center"]]) {
    test(`Electron 44 · remember reversed slots on two reopens from ${start} at ${delay} ms, scan ${scan} ms`, async t => {
        const group = await groupCall(t, 2);
        const { c, frames } = group;
        c.settings({ remember: true });
        c.displays.push(display(71, -2560, 0, [2560, 1392], 1));
        const opener = { screenX: -680, screenY: 80, outerWidth: 680, outerHeight: 400 };
        Object.assign(c.desk.main, opener);
        Object.defineProperty(c.desk.main.screen, "availLeft", { configurable: true, value: -2560 });
        c.click("Pop out all");
        await c.advance(6400);
        saveTemplate(c, "Side by side", "12");
        c.click("Apply");
        c.click("Streams");
        await c.advance(6400);
        const expected = [[1280, 0, 1280, 1392], [0, 0, 1280, 1392]];
        assert.deepEqual(frames(), expected);

        const open = c.desk.open, reopened = [];
        const placeholder = start.startsWith("opener") ? opener : start === "clamped"
            ? { screenX: -1278, screenY: 0, outerWidth: 1278, outerHeight: 1391 }
            : { screenX: 0, screenY: 0, outerWidth: 520, outerHeight: 340 };
        for (let cycle = 0; cycle < 2; cycle++) {
            // Model a host reusing each video's previous Chromium outer origin as its native origin.
            const origins = new Map(group.windows.map(win => [win.webContents.mainFrame.name, win.w.screenX]));
            c.click("Return all");
            await c.advance(800);
            c.desk.open = (key, destination) => {
                const win = open(key, destination);
                win.setBounds(start === "opener to center"
                    ? { x: 1020, y: 526, width: 520, height: 340 }
                    : { x: origins.get(key), y: 0, width: 1278, height: 1391 });
                Object.assign(win.w, placeholder);
                win.w.setTimeout(() => win.setBounds(win.getBounds()), delay);
                return win;
            };
            const measured = delayFirstMeasurement(c, 2, scan);
            c.click("Pop out all");
            await c.advance(200);
            for (const win of group.windows) assert.equal(win.w.screenX, delay === 40 ? win.getBounds().x - 8 : placeholder.screenX);
            await c.advance(6200);
            measured();
            reopened.push(frames());
        }
        assert.deepEqual(reopened, [expected, expected]);
    });
}

// Reuse the exact outer origin from each prior close, even for windows
// outside the assigned split. A second reopen must not accumulate the margin.
for (const remember of [false, true]) for (const drag of [false, true]) {
    const workflow = remember ? "extra camera outside a remembered split" : "individual cards with Remember off";
    test(`Electron 44 · split drift on reopen, ${workflow}, ${drag ? "drag" : "stable"}`, async t => {
        const { frames, returnWindows, reopen } = await splitCall(t, remember);
        const right = [1280, 0, 1280, 1392];
        const expected = [[0, 0, 1280, 1392], right];
        if (remember) expected.push(right);
        assert.deepEqual(frames(), expected);

        const reopened = [];
        for (let i = 0; i < (drag ? 1 : 2); i++) {
            await returnWindows();
            await reopen(40, drag);
            reopened.push(frames());
        }
        if (drag) assert.deepEqual(reopened[0].at(-1), [1264, 0, 1280, 1392], "Keep the manual eight-pixel move");
        else assert.deepEqual(reopened, [expected, expected]);
    });
}

for (const remember of [false, true]) test("Electron 44 · reuse the last origin with default opening dimensions, remember=" + remember, async t => {
    const { frames, returnWindows, reopen } = await splitCall(t, remember);
    const initial = frames();
    for (let i = 0; i < 2; i++) {
        await returnWindows();
        await reopen(40, false, 0, true);
        assert.deepEqual(frames(), initial);
    }
});

for (const gesture of ["will-move", "will-resize", "move", "resize", "drag"])
    test("Electron 44 · automatic template repair yields to " + gesture, async t => {
        const { c, frames, returnWindows, reopen } = await splitCall(t, false);
        await returnWindows();
        let writes;
        const api = c.desk.helper;
        for (const method of ["split", "restoreStreamWindowOrigin"]) {
            const apply = api[method];
            api[method] = async (...args) => {
                if (args[0] === windowKey(camera)) {
                    // A gesture starts after the final snapshot, before the native write.
                    const win = c.pop(camera);
                    if (gesture === "drag") win.dragTo(1193, 0);
                    else win.emit(gesture, {}, win.getBounds());
                    writes = t.mock.method(win, "setBounds");
                }
                return apply(...args);
            };
        }
        await reopen(40);
        assert.ok(writes, "Reached automatic repair");
        assert.equal(writes.mock.callCount(), 0);
        assert.equal(frames()[1][0], gesture === "drag" ? 1192 : 1272);
    });

for (const centered of [false, true]) test("Electron 44 · remember the manually shifted extra camera, centered=" + centered, async t => {
    const { frames, returnWindows, reopen } = await splitCall(t, true);
    await returnWindows();
    await reopen(40, true);
    const moved = frames();
    assert.equal(moved[2][0], 1264);
    for (let i = 0; i < 2; i++) {
        await returnWindows();
        await reopen(40, false, 0, centered ? "centered" : false);
        assert.deepEqual(frames(), moved);
    }
});

for (const [open, publish] of [[50, 250], [0, 900]]) for (const drag of [false, true])
    test(`Electron 44 · split callbacks open at ${open} ms, publish at ${publish} ms, drag=${drag}`, async t => {
        const { frames, returnWindows, reopen } = await splitCall(t, false);
        const original = frames();
        for (let i = 0; i < (drag ? 1 : 2); i++) {
            await returnWindows();
            await reopen(publish, drag, open);
            if (drag) assert.deepEqual(frames()[1], [1264, 0, 1280, 1392]);
            else assert.deepEqual(frames(), original);
        }
    });

for (const { remember = false, origin, delay = 250, clamped, priorDrift = 0, mixed = false } of [
    {}, { remember: true }, { remember: true, origin: true }, { remember: true, origin: true, delay: 40 },
    { clamped: true }, { clamped: true, delay: 40 },
    { clamped: true, delay: 40, priorDrift: 8 }, { clamped: true, delay: 40, priorDrift: 16 },
    { clamped: true, delay: 40, mixed: true }
]) for (const dragAt of priorDrift || mixed ? [0] : [0, 40, 200, 365]) {
    const opening = clamped ? "clamped at " + delay + " ms" : origin ? "remember from origin at " + delay + " ms" : "Remember=" + remember;
    const action = mixed ? "early and late pair" : priorDrift ? "prior drift of " + priorDrift + " px"
        : dragAt === 365 ? "bottom resize" : dragAt ? "drag at " + dragAt + " ms" : "stable";
    test("Electron 44 · delayed renderer on reopen, " + opening + ", " + action, async t => {
        const group = await groupCall(t, 2);
        const { c, frames } = group;
        c.settings({ remember });
        c.displays.push(display(71, -2560, 0, [2560, 1392], 1));
        const opener = clamped
            ? { screenX: -2560, screenY: 0, outerWidth: 2560, outerHeight: 1392 }
            : { screenX: -680, screenY: 80, outerWidth: 680, outerHeight: 400 };
        Object.assign(c.desk.main, opener);
        Object.defineProperty(c.desk.main.screen, "availLeft", { configurable: true, value: -2560 });
        c.close();
        assert.ok(c.key("KeyP"));
        await c.advance(6400);
        assert.ok(c.key("KeyG"));
        await c.advance(6400);
        const halves = [[0, 0, 1280, 1392], [1280, 0, 1280, 1392]];
        assert.deepEqual(frames(), halves);
        // The host reuses Chromium's outer origin for the new native frame.
        const origins = new Map(group.windows.map(win => [win.webContents.mainFrame.name, win.w.screenX]));
        assert.ok(c.key("KeyR"));
        await c.advance(800);
        const open = c.desk.open;
        // The left display can clamp the opening frame against x=0. Publish
        // the restored frame either before or after the first native scan.
        let placeholder = { screenX: 0, screenY: 0, outerWidth: 520, outerHeight: 340 };
        if (remember && !origin) placeholder = opener;
        if (clamped) placeholder = { screenX: -1278, screenY: 0, outerWidth: 1278, outerHeight: 1391 };
        c.desk.open = (key, destination) => {
            const win = open(key, destination);
            win.setBounds({ x: origins.get(key) - priorDrift, y: 0, width: 1278, height: 1391 });
            Object.assign(win.w, placeholder);
            const publish = mixed && key !== windowKey(screen) ? 250 : delay;
            win.w.setTimeout(() => win.setBounds(win.getBounds()), publish);
            return win;
        };
        const measured = origin && delayFirstMeasurement(c, 2, 1);
        assert.ok(c.key("KeyP"));
        const elapsed = Math.min(dragAt || 200, 200);
        await c.advance(elapsed);
        const first = group.windows[0];
        assert.equal(first.w.screenX, delay <= elapsed ? first.getBounds().x - 8 : placeholder.screenX);
        if (mixed) assert.equal(group.windows[1].w.screenX, placeholder.screenX);
        assert.equal(painted(first.getBounds()).x, -8 - priorDrift);
        if (dragAt === 365) {
            await c.advance(165);
            first.setBounds({ ...first.getBounds(), height: 900 });
        } else if (dragAt) first.dragTo(430, 90);
        await c.advance(6400);
        measured?.();
        if (dragAt === 365) assert.equal(first.getBounds().height, 900);
        else if (dragAt) assert.deepEqual(frames()[0], [429, 90, 1280, 1392]);
        else assert.deepEqual(frames(), halves);
        if (origin && !dragAt) {
            assert.ok(c.key("KeyR"));
            await c.advance(800);
            c.desk.open = open;
            assert.ok(c.key("KeyP"));
            await c.advance(6000);
            assert.deepEqual(frames(), halves);
        }
    });
}

test("regression131 · applying a single slot leaves another pending restore alone", async t => {
    const { c, frames } = await groupCall(t, 2);
    c.settings({ remember: true });
    c.click("Pop out all");
    await c.advance(1200);
    c.click("Tile windows");
    await c.advance(6000);
    c.click("Return all");
    await c.advance(800);
    const measured = delayFirstMeasurement(c, 2, 950);
    c.click("Pop out all");
    await c.advance(450);
    measured();
    applyTemplate(c, "Single");
    await c.advance(8000);
    assert.deepEqual(frames(), [[0, 0, 2560, 1392], [1280, 0, 1280, 1392]]);
});

test("regression131 · Apply waits for Chromium to publish the visible resize frame", async t => {
    const { c, frames } = await groupCall(t, 2);
    const open = c.desk.open;
    c.desk.open = (...args) => {
        const win = open(...args);
        const rect = { x: 1020, y: 526, width: 520, height: 340 };
        win.setBounds(rect);
        Object.assign(win.w, { screenX: 0, screenY: 0, outerWidth: 520, outerHeight: 340 });
        win.w.setTimeout(() => win.setBounds(rect), 220);
        return win;
    };
    applyTemplate(c, "Side by side");
    await c.advance(8000);
    assert.match(layoutStatus(c), /Applied Test/);
    assert.deepEqual(frames(), [[0, 0, 1280, 1392], [1280, 0, 1280, 1392]]);
});

// A fully occluded Electron window can report its opener until the first
// placement actually uncovers it. No amount of polling reveals the inset.
for (const index of [0, 1]) for (const manual of [false, true])
    test("regression131 · late frame after split, window " + index + ", manual resize=" + manual, async t => {
        const group = await groupCall(t, 2);
        const { c } = group;
        const open = c.desk.open;
        let order = 0;
        c.desk.open = (...args) => {
            const win = open(...args);
            if (order++ === index) {
                win.setBounds({ x: 1020, y: 526, width: 520, height: 340 });
                const host = c.doc.defaultView;
                for (const prop of ["screenX", "screenY", "outerWidth", "outerHeight"]) win.w[prop] = host[prop];
            }
            return win;
        };
        c.click("Pop out all");
        await c.advance(1150);
        const win = group.windows[index];
        const next = { ...win.getBounds(), width: 937 };
        if (manual) win.setBounds(next);
        await c.advance(6000);
        if (manual) assert.deepEqual(win.getBounds(), next, "A manual resize takes precedence");
        else assert.deepEqual(group.frames(), [[0, 0, 1280, 1392], [1280, 0, 1280, 1392]]);
    });

for (const index of [0, 1]) for (const change of [1, 200]) test("regression131 · resize before fresh grid, window " + index + ", width change " + change, async t => {
    const { c, windows, frames } = await freshGroup(t, 2, { wait: 300 });
    const before = windows[index].getBounds();
    const resized = { ...before, width: before.width + change };
    windows[index].setBounds(resized);
    await c.advance(6400);
    if (change === 1) assert.deepEqual(frames(), [[0, 0, 1280, 1392], [1280, 0, 1280, 1392]]);
    else {
        assert.deepEqual(windows[index].getBounds(), resized, "A manual resize cancels the initial grid");
        assert.equal(windows[1 - index].getBounds().x, 80);
    }
});

for (const action of ["Apply", "Tile", "resize", "rescan"]) test("regression131 · " + action + " during a pending remembered split", async t => {
    const group = await groupCall(t, 2);
    const { c, frames } = group;
    c.settings({ remember: true });
    c.click("Pop out all");
    await c.advance(1500);
    if (action === "Tile") applyTemplate(c, "Vertical stack");
    else c.click("Tile windows");
    await c.advance(6500);
    const horizontal = [[0, 0, 1280, 1392], [1280, 0, 1280, 1392]], vertical = [[0, 0, 2560, 696], [0, 696, 2560, 696]];
    assert.deepEqual(frames(), action === "Tile" ? vertical : horizontal);
    c.click("Return all");
    await c.advance(800);
    const measured = delayFirstMeasurement(c, 2, 950);
    c.click("Pop out all");
    await c.advance(450);
    measured();
    const win = group.windows[0], resized = { ...win.getBounds(), width: 910 };
    if (action === "resize") win.setBounds(resized);
    if (action === "rescan") {
        c.displays.push(display(73, 2560, 0, [1920, 1080], 1));
        c.click("Find displays");
    }
    if (action === "Apply") applyTemplate(c, "Vertical stack");
    if (action === "Tile") c.click("Tile windows");
    await c.advance(8500);
    if (action === "resize") assert.deepEqual(win.getBounds(), resized);
    else assert.deepEqual(frames(), action === "Apply" ? vertical : horizontal);
});

test("simulated call · Electron 44 fresh group respects a drag before the first grid", async t => {
    const { c, windows } = await freshGroup(t, 2, { wait: 300 });
    const moved = { ...windows[0].getBounds(), x: 430 };
    windows[0].setBounds(moved);
    await c.advance(6400);
    assert.deepEqual(windows[0].getBounds(), moved);
    assert.equal(windows[1].getBounds().x, 80);
});

test("simulated call · Electron 44 fresh group leaves framed grid cells at their native size", async t => {
    const { frames } = await freshGroup(t, 3, { framed: true });
    assert.deepEqual(frames(), threeCells);
});

for (const autoTile of [false, true]) test("simulated call · Electron 44 painted edges for " + (autoTile ? "Auto-tile" : "Tile windows"), async t => {
    const { c, frames, windows } = await freshGroup(t, 3, { autoTile });
    if (!autoTile) {
        windows[0].setBounds({ x: 80, y: 80, width: 680, height: 400 });
        await c.advance(1100);
        c.click("Tile windows");
        await c.advance(6500);
    }
    assert.deepEqual(frames(), threeCells);
});

for (const [mode, expected] of [
    ["Side by side", [[0, 0, 1280, 1392], [1280, 0, 1280, 1392]]],
    ["Vertical stack", [[0, 0, 2560, 696], [0, 696, 2560, 696]]],
    ["Four-grid", [[0, 0, 1280, 696], [1280, 0, 1280, 696], [0, 696, 1280, 696], [1280, 696, 1280, 696]]],
    ["One large + two small", [[0, 0, 1707, 1392], [1707, 0, 853, 696], [1707, 696, 853, 696]]],
    ["Ultrawide", [[640, 0, 1280, 1392], [0, 0, 640, 1392], [1920, 0, 640, 1392]]]
]) test("simulated call · Electron 44 painted edges for " + mode, async t => {
    const { c, frames } = await freshGroup(t, expected.length);
    applyTemplate(c, mode);
    await c.advance(6500);
    const order = cells => cells.toSorted(([x, y], [u, v]) => y - v || x - u);
    assert.deepEqual(order(frames()), order(expected), layoutStatus(c));
    assert.match(layoutStatus(c), /Applied Test/);
});

test("simulated call · measured Electron 44 margins never cross the seam, including on reapply", async t => {
    const c = await sideBySide(t);
    useFramelessBounds(c, "electron44");
    const pair = [c.pop(screen), c.pop(camera)];
    // Publish the same discrepancy as the Windows desktop before Apply.
    for (const win of pair) {
        win.getContentBounds = win.getBounds;
        win.setBounds(win.getBounds());
    }
    c.click("Find displays");
    await c.advance(1100);
    const writes = [];
    for (const win of pair) {
        const set = win.setBounds;
        win.setBounds = rect => { writes.push(rect); set(rect); };
    }
    for (let i = 0; i < 2; i++) {
        applyTwo(c);
        await c.advance(6200);
        assert.deepEqual(rectangles(c).map(painted), halves);
        assert.match(layoutStatus(c), /Applied Two/);
    }
    assert.ok(writes.length >= 2);
    for (const rect of writes) assert.deepEqual(painted(rect), halves[Number(rect.x > 1280)]);
    assert.ok(pair.every(win => !win.resizes.length));
    const right = pair[1].getBounds();
    pair[1].setBounds({ ...right, width: right.width - 96, height: right.height - 96 });
    await c.advance(2400);
    assert.match(layoutStatus(c), /Could not place 1 of 2/);
});

test("simulated call · Electron 44 move forwards invisible margins without overlapping slots", async t => {
    const c = await sideBySide(t);
    useFramelessBounds(c, "electron44");
    for (let i = 0; i < 2; i++) {
        applyTwo(c);
        await c.advance(6200);
        assert.deepEqual(rectangles(c), halves);
        assert.match(layoutStatus(c), /Applied Two/);
    }
    for (const id of [screen, camera]) assert.ok(c.pop(id).resizes.length <= 4, "At most one correction per Apply");
});

// Final rectangles from three visible Windows arrivals on Electron 44.
// Inject them early, before the first verification. Later changes are user-owned.
for (const [scale, x, width, height] of [[1.75, 1279, 732, 443], [1.75, 1269, 730, 442], [2, 1270, 636, 334]]) {
    test("simulated call · shifted DPI arrival from " + scale + "× at x=" + x, async t => {
        const { c, win } = await scaledSplit(t, scale, 80, false, { x, width, height });
        await c.advance(6200);
        assert.deepEqual(rectangles(c), halves);
        assert.equal(win.resizes.length, 2);
        assert.match(layoutStatus(c), /Applied Two/);
    });
}

async function loadingSplit(t, mode, applyAfter = 300) {
    const c = await call(t, { cameras: [camera] });
    c.displays.splice(0, c.displays.length, display(70, 0, 0, [2560, 1392], 1));
    c.state.destination = c.displays[0];
    c.settings({ remember: false, autoTile: false, floating: true });
    const open = c.desk.open;
    c.desk.open = (...args) => {
        const win = open(...args);
        win.doc.getElementById("app-mount").id = "loading";
        framelessWindow(win, mode);
        if (mode === "electron44") win.setBounds(win.getBounds());
        return win;
    };
    c.click("Find displays");
    await c.advance(1100);
    c.click("Layouts");
    c.click("Design layout");
    c.input(manager(c).querySelector('[aria-label="Design name"]'), "Two");
    c.input(manager(c).querySelector('[aria-label="Template for display 1"]'), "Side by side");
    c.click("Save layout");
    c.click("Streams");
    c.click("Pop out all");
    await c.advance(applyAfter);
    applyTwo(c);
    await c.advance(600);
    return { c, mount() {
        for (const id of [screen, camera]) c.pop(id).doc.getElementById("loading").id = "app-mount";
    } };
}

test("simulated call · Apply leaves a camera alone if it disappears during measurement", async t => {
    const { c, mount } = await loadingSplit(t, "electron44");
    const win = c.pop(camera);
    for (const popout of [win, c.pop(screen)]) popout.getContentBounds = popout.getBounds;
    const delayed = delayFirstMeasurement(c, 2, 1100);
    mount();
    c.change();
    await c.advance(400);
    delayed();
    const before = win.getBounds();
    c.state.cameras = [];
    c.change();
    await c.advance(8600);
    assert.deepEqual(win.getBounds(), before);
    assert.equal(win.resizes.length, 0);
    assert.match(layoutStatus(c), /Could not place 1 of 2/);
});

for (const eco of [false, true]) test("simulated call · staggered Apply measures both videos, Reduce background checks=" + eco, async t => {
    const { c } = await loadingSplit(t, "electron44");
    c.settings({ eco });
    const pair = [c.pop(screen), c.pop(camera)];
    for (const win of pair) win.getContentBounds = win.getBounds;
    const first = delayFirstMeasurement(c, 1, 550);
    const both = delayFirstMeasurement(c, 2, 700);
    pair[0].doc.getElementById("loading").id = "app-mount";
    c.change();
    await c.advance(360);
    pair[1].doc.getElementById("loading").id = "app-mount";
    c.change();
    await c.advance(1500);
    first();
    both();
    assert.deepEqual(rectangles(c).map(painted), halves);
    await c.advance(7500);
    assert.deepEqual(rectangles(c).map(painted), halves);
    assert.match(layoutStatus(c), /Applied Two/);
    assert.ok(pair.every(win => !win.resizes.length));
});

for (const mode of ["immediate", "delayed", "electron44"]) {
    test("simulated call · Apply before popout mount, " + mode + " frameless margins", async t => {
        const { c, mount } = await loadingSplit(t, mode);
        const pair = [c.pop(screen), c.pop(camera)];
        mount();
        await c.advance(6000);
        assert.ok(pair.every(win => win.doc.querySelector(".vc-sw-layer")));
        assert.deepEqual(rectangles(c), halves);
        assert.match(layoutStatus(c), /Applied Two/);
        if (mode === "electron44") assert.ok(pair.every(win => !win.resizes.length), "Measure before moving");
    });
}

for (const ms of [50, 300]) test("simulated call · the startup grid cannot overtake Apply at " + ms + " ms during the first desktop scan", async t => {
    const { c, mount } = await loadingSplit(t, "electron44", ms);
    const pair = [c.pop(screen), c.pop(camera)];
    for (const win of pair) win.getContentBounds = win.getBounds;
    const checkDelay = delayFirstMeasurement(c, 2, 350);
    mount();
    await c.advance(6500);
    checkDelay();
    assert.match(layoutStatus(c), /Applied Two/);
    assert.deepEqual(rectangles(c).map(painted), halves);
    assert.ok(pair.every(win => !win.resizes.length), "Only the requested native split should run");
});

test("simulated call · an expired Apply cannot move a late popout", async t => {
    const { c, mount } = await loadingSplit(t, "immediate");
    await c.advance(5200);
    assert.match(layoutStatus(c), /Could not place 2 of 2/);
    const before = rectangles(c);
    mount();
    await c.advance(2200);
    assert.deepEqual(rectangles(c), before);
});

test("simulated call · returning both loading windows cancels their pending Apply", async t => {
    const { c } = await loadingSplit(t, "immediate");
    c.click("Return all");
    await c.advance(6100);
    assert.equal(c.windows.size, 0);
    assert.doesNotMatch(layoutStatus(c), /Applied Two|Could not place/);
});

test("simulated call · frameless splits verify and display the native bounds", async t => {
    const c = await sideBySide(t);
    useFramelessBounds(c);
    applyTwo(c);
    await c.advance(6000);
    assert.deepEqual(rectangles(c), halves);
    assert.match(layoutStatus(c), /Applied Two/);
    for (const id of [screen, camera]) {
        assert.equal(c.pop(id).resizes.length, 1);
        assert.equal(c.pop(id).w.outerWidth, 1296);
        assert.match(c.card(id).textContent, /1280 × 1392/);
    }
    c.pop(camera).setBounds({ ...halves[1], x: -1920 });
    c.click("Find displays");
    await c.advance(1100);
    applyTwo(c);
    await c.advance(6000);
    assert.deepEqual(rectangles(c), halves, "Reapplying must not add the invisible margins again");
    assert.match(layoutStatus(c), /Applied Two/);
});

for (const [style, index] of [["framed", 1], ["frameless", 1], ["frameless", 0]]) {
    test("simulated call · late shrink at the same native origin, " + style + " slot " + (index + 1), async t => {
        const c = await sideBySide(t);
        if (style === "frameless") useFramelessBounds(c);
        applyTwo(c);
        await c.advance(2300);
        assert.deepEqual(rectangles(c), halves);
        assert.match(layoutStatus(c), /Applied Two/);
        const win = c.pop(index ? camera : screen);
        const smaller = { ...halves[index], width: 1184, height: 1296 };
        const attempts = win.resizes.length;
        win.setBounds(smaller);
        await c.advance(3900);
        assert.deepEqual(win.getBounds(), smaller);
        assert.equal(win.resizes.length, attempts, "A late shrink cannot trigger another resize");
        assert.match(layoutStatus(c), /Could not place 1 of 2/);
    });
}

for (const first of [0, 1]) test("simulated call · count both late shrinks starting with slot " + (first + 1), async t => {
    const c = await sideBySide(t);
    const pair = [c.pop(screen), c.pop(camera)];
    const smaller = halves.map(rect => ({ ...rect, width: 960, height: 740 }));
    applyTwo(c);
    await c.advance(1900);
    assert.match(layoutStatus(c), /Applied Two/);
    pair[first].setBounds(smaller[first]);
    await c.advance(1400);
    assert.match(layoutStatus(c), /Could not place 1 of 2/);
    pair[1 - first].setBounds(smaller[1 - first]);
    await c.advance(2700);
    assert.deepEqual(rectangles(c), smaller);
    assert.match(layoutStatus(c), /Could not place 2 of 2/);
});

test("simulated call · a late failure count leaves newer feedback alone", async t => {
    const c = await sideBySide(t);
    applyTwo(c);
    await c.advance(1900);
    c.pop(screen).setBounds({ ...halves[0], width: 960 });
    await c.advance(1200);
    assert.match(layoutStatus(c), /Could not place 1 of 2/);
    c.click("Find displays");
    await c.advance(300);
    assert.match(layoutStatus(c), /Detected 3 desktop displays/);
    c.pop(camera).setBounds({ ...halves[1], height: 740 });
    await c.advance(2600);
    assert.match(layoutStatus(c), /Detected 3 desktop displays/);
});

test("simulated call · a covered camera can move with stale renderer coordinates", async t => {
    const c = await sideBySide(t, { right: true });
    const win = c.pop(camera);
    win.minimized = true; // The simulated document is hidden, but Electron says the window is open.
    win.isMinimized = () => false;
    win.doc.dispatchEvent(new win.w.Event("visibilitychange"));
    await c.advance(1800);
    assert.equal(win.doc.hidden, true);
    assert.doesNotMatch(c.card(camera).textContent, /Minimized/);
    assert.equal(c.card(camera).querySelector(".vc-sw-display").disabled, false);
    let rect = win.getBounds();
    win.getBounds = () => rect;
    win.setBounds = next => { rect = next; };
    win.w.moveTo = (x, y) => { if (rect.x < 2560) rect = { ...rect, x, y }; };
    applyTwo(c);
    await c.advance(6000);
    assert.equal(win.w.screen.availLeft, 2560);
    assert.deepEqual(rectangles(c), halves);
    assert.match(layoutStatus(c), /Applied Two/);
    assert.equal(c.card(camera).querySelector("select").selectedOptions[0].textContent, "Display 1");
});

for (const helper of [true, false]) test("simulated call · minimize protection without matching visibility, helper=" + helper, async t => {
    const c = await call(t, { helper });
    await popAll(c);
    const win = c.pop(screen);
    win.minimized = !helper;
    win.isMinimized = () => helper;
    win.doc.dispatchEvent(new win.w.Event("visibilitychange"));
    await c.advance(2000);
    assert.match(c.card(screen).textContent, /Minimized/);
    assert.equal(c.card(screen).querySelector(".vc-sw-display").disabled, true);
});

function checkPin(c, id, pinned) {
    const win = c.pop(id);
    assert.equal(win.pinned, pinned, "Electron window");
    for (const root of [c.card(id), bar(win)])
        assert.ok(root.querySelector(pinned ? '[aria-label="Unpin"]' : '[aria-label="Pin"]'));
}

for (const stale of [false, true]) test("simulated call · both pins survive Save current and export, stale store=" + stale, async t => {
    const c = await call(t, { cameras: [camera] });
    c.settings({ floating: true });
    await popAll(c);
    if (stale) {
        c.state.pinReadback = false;
        c.state.ignorePin = true;
    }
    c.click("Pin", bar(c.pop(camera)));
    await c.advance(1200);
    checkPin(c, screen, false);
    checkPin(c, camera, true);
    c.click("Pin", c.card(screen));
    await c.advance(2000);
    for (const id of [screen, camera]) checkPin(c, id, true);
    c.click("Layouts");
    c.input(manager(c).querySelector('[aria-label="Layout name"]'), "Both pinned");
    c.click("Save current");
    const preview = manager(c).querySelector(".vc-sw-saved-map");
    assert.equal(preview.querySelectorAll("[data-pinned]").length, 2);
    assert.equal(preview.querySelectorAll(".vc-sw-webcam").length, 1);
    assert.equal(preview.querySelector("canvas,video"), null);
    c.click("Export");
    const saved = JSON.parse(manager(c).querySelector('[aria-label="Layout JSON"]').value);
    assert.deepEqual(saved.windows.map(slot => slot.pin), [true, true]);
    c.click("Streams");
    c.click("Unpin", c.card(camera));
    await c.advance(1800);
    checkPin(c, screen, true);
    checkPin(c, camera, false);
    // A change made outside the plugin wins after the next desktop snapshot.
    c.pop(screen).pinned = false;
    await c.advance(2500);
    checkPin(c, screen, false);
});

for (const helper of [true, false]) test("simulated call · refused pin reports the actual state, helper=" + helper, async t => {
    const c = await call(t, { helper });
    c.settings({ floating: true });
    await popAll(c);
    c.state.ignorePin = true;
    c.pop(screen).setAlwaysOnTop = () => {};
    c.click("Pin", c.card(screen));
    await c.advance(2000);
    checkPin(c, screen, false);
    assert.match(layoutStatus(c), /could not.*pin/i);
});

test("simulated call · a late pin reply cannot override a newer unpin", async t => {
    const c = await call(t);
    c.settings({ floating: true });
    await popAll(c);
    const pin = c.desk.helper.pin;
    let resume;
    c.desk.helper.pin = () => new Promise(resolve => { resume = resolve; });
    c.click("Pin", c.card(screen));
    await c.advance(300);
    c.desk.helper.pin = pin;
    c.click("Unpin", bar(c.pop(screen)));
    await c.advance(300);
    resume(true);
    await c.advance(20);
    checkPin(c, screen, false);
    assert.doesNotMatch(layoutStatus(c), /could not.*pin/i);
});

test("simulated call · saved layout places both ordinary windows without a helper move", async t => {
    const c = await sideBySide(t);
    c.pop(camera).setBounds({ x: 2700, y: 60, width: 850, height: 500 });
    applyTwo(c);
    await c.advance(2000);
    assert.deepEqual(rectangles(c), halves);
    assert.deepEqual(c.desk.moves, []);
    assert.match(layoutStatus(c), /Applied Two/);
});

test("simulated call · a pin reply during a placement snapshot cannot turn a correct split into a failure", async t => {
    const c = await sideBySide(t);
    const snapshot = c.desk.helper.snapshot;
    c.desk.helper.snapshot = async keys => {
        const state = await snapshot(keys);
        await new Promise(resolve => c.pop(camera).w.setTimeout(resolve, 45));
        return state;
    };
    applyTwo(c);
    await c.advance(5000);
    assert.deepEqual(rectangles(c), halves);
    assert.match(layoutStatus(c), /Applied Two/);
});

test("simulated call · explicit Move reaches the primary when a renderer move cannot", async t => {
    const c = await sideBySide(t, { right: true });
    move(c, camera, 0);
    await c.advance(2000);
    assert.equal(c.desk.moves.at(-1).verified, true);
    assert.equal(c.pop(camera).w.screen.availLeft, 0);
});

test("simulated call · saved layout verifies a blocked cross-display move before reporting success", async t => {
    const c = await sideBySide(t, { right: true, frame: true });
    applyTwo(c);
    assert.doesNotMatch(layoutStatus(c), /Applied Two/);
    await c.advance(6000);
    assert.deepEqual(rectangles(c), halves);
    assert.deepEqual(c.desk.moves, [{ destination: 70, verified: true }]);
    assert.match(layoutStatus(c), /Applied Two/);
    assert.equal(c.card(camera).querySelector("select").selectedOptions[0].textContent, "Display 1");
    assert.deepEqual(c.engine.writes, []);
});

test("simulated call · saved layout reports a partial failure if the display cannot be reached", async t => {
    const c = await sideBySide(t, { right: true });
    c.desk.helper.move = async () => false;
    applyTwo(c);
    await c.advance(6000);
    assert.equal(c.pop(camera).w.screen.availLeft, 2560);
    assert.deepEqual(c.pop(screen).getBounds(), halves[0]);
    assert.doesNotMatch(layoutStatus(c), /Applied Two/);
    assert.match(layoutStatus(c), /could not|failed|unavailable/i);
});

for (const [origin, delay] of [[2560, 0], [2560, 80], [-2560, 199]]) test("simulated call · saved layout leaves a monitor at " + origin + " after a " + delay + " ms clamp", async t => {
    const c = await sideBySide(t);
    const win = c.pop(camera);
    win.setBounds({ x: origin + 140, y: 60, width: 850, height: 500 });
    const moveTo = win.w.moveTo;
    win.w.moveTo = (x, y) => {
        if (win.w.screen.availLeft === 0) return moveTo(x, y);
        const clamp = () => moveTo(origin > 0 ? origin : origin + 2560 - win.w.outerWidth, y);
        if (delay) win.w.setTimeout(clamp, delay);
        else clamp();
    };
    applyTwo(c);
    await c.advance(3000);
    assert.deepEqual(rectangles(c), halves);
    assert.deepEqual(c.desk.moves, [{ destination: 70, verified: true }]);
    assert.equal(manager(c).querySelector("button.vc-sw-primary").disabled, false);
    assert.match(layoutStatus(c), /Applied Two/);
});

test("simulated call · moving within the original monitor cancels a pending cross-display retry", async t => {
    const c = await sideBySide(t, { right: true });
    applyTwo(c);
    await c.advance(80);
    const win = c.pop(camera);
    win.w.moveTo(2820, 50);
    await c.advance(5000);
    assert.equal(win.w.screenX, 2820);
    assert.equal(c.desk.moves.length, 0);
    assert.doesNotMatch(layoutStatus(c), /Applied Two/);
});

// Outer frames can arrive after a content-size acknowledgement. Neither the
// client inset nor the order of the two acknowledgements is fixed on Windows.
for (const [delay, inset] of [[300, 0], [300, 1], [300, 16], [1100, 0], [1101, 0], [1300, 16]]) {
    test("simulated call · Apply verifies a frame after " + delay + " ms with inset " + inset, async t => {
        const c = await sideBySide(t);
        const wins = [c.pop(screen), c.pop(camera)];
        for (const win of wins) {
            win.resizes.length = 0;
            const resize = win.w.resizeTo;
            win.w.resizeTo = (width, height) => {
                resize(width, height);
                win.w.setTimeout(() => {
                    win.w.outerWidth = width + 32;
                    win.w.outerHeight = height + 8;
                    win.w.innerWidth = width - inset;
                    win.w.innerHeight = height - inset;
                }, delay);
            };
        }
        applyTwo(c);
        await c.advance(delay - 1);
        assert.doesNotMatch(layoutStatus(c), /Applied Two/);
        await c.advance(6000);
        assert.deepEqual(rectangles(c), halves);
        assert.match(layoutStatus(c), /Applied Two/);
        assert.deepEqual(wins.map(win => win.resizes.length), [2, 2]);
    });
}

// A throttled popout can take just as long to add the frame to the
// correction as it did to the original resize.
for (const inset of [0, 1, null]) {
    const mode = inset == null ? "correction never framed" : "inset " + inset;
    test("simulated call · Apply verifies two slow frame updates, " + mode, async t => {
        const c = await sideBySide(t);
        const wins = [c.pop(screen), c.pop(camera)];
        for (const win of wins) {
            win.resizes.length = 0;
            const resize = win.w.resizeTo;
            win.w.resizeTo = (width, height) => {
                resize(width, height);
                if (inset == null && win.resizes.length > 1) return;
                win.w.setTimeout(() => {
                    win.w.outerWidth = width + 32;
                    win.w.outerHeight = height + 8;
                    win.w.innerWidth = width - (inset ?? 0);
                    win.w.innerHeight = height - (inset ?? 0);
                }, 2500);
            };
        }
        applyTwo(c);
        await c.advance(4500);
        assert.doesNotMatch(layoutStatus(c), /Applied Two|Could not place/);
        await c.advance(6000);
        assert.deepEqual(wins.map(win => win.resizes.length), [2, 2]);
        if (inset == null) {
            assert.notDeepEqual(rectangles(c), halves);
            assert.match(layoutStatus(c), /Could not place 2 of 2/);
        } else {
            assert.deepEqual(rectangles(c), halves);
            assert.match(layoutStatus(c), /Applied Two/);
        }
    });
}

test("simulated call · a small manual resize with a persistent inset cancels correction", async t => {
    const c = await sideBySide(t);
    const win = c.pop(camera);
    applyTwo(c);
    win.w.innerWidth -= 16;
    await c.advance(400);
    win.w.innerWidth += 10;
    win.w.outerWidth += 10;
    await c.advance(3000);
    assert.equal(win.w.outerWidth, 1290);
    assert.doesNotMatch(layoutStatus(c), /Applied Two/);
});

// A helper move or a second Apply can reuse the provisional size, so no
// second resizeTo needs to be sent until the frame actually arrives.
for (const mode of ["native move", "reapply", "late edge clamp"]) {
    test("simulated call · a delayed camera frame still settles after " + mode, async t => {
        const c = await sideBySide(t, { right: mode === "native move" });
        const win = c.pop(camera), resize = win.w.resizeTo;
        win.resizes.length = 0;
        win.w.resizeTo = (width, height) => {
            resize(width, height);
            win.w.setTimeout(() => {
                win.w.outerWidth = width + 32;
                win.w.outerHeight = height + 8;
                win.w.innerWidth = width - 1;
                win.w.innerHeight = height - 1;
                if (mode === "late edge clamp") win.w.screenX = 2560 - win.w.outerWidth;
            }, mode === "late edge clamp" ? 1800 : 1200);
        };
        applyTwo(c);
        if (mode === "reapply") {
            await c.advance(250);
            applyTwo(c);
        }
        await c.advance(6000);
        assert.deepEqual(rectangles(c), halves);
        assert.equal(win.resizes.length, 2);
        assert.match(layoutStatus(c), /Applied Two/);
    });
}

for (const dragged of [false, true]) test("simulated call · late frame after verification, user moved=" + dragged, async t => {
    const c = await sideBySide(t);
    const win = c.pop(camera);
    applyTwo(c);
    await c.advance(1800);
    assert.match(layoutStatus(c), /Applied Two/);
    if (dragged) {
        win.w.moveTo(1270, 0);
        await c.advance(1000);
    }
    let attempts = 0;
    win.w.resizeTo = () => { attempts++; }; // This host refuses a second resize.
    win.w.outerWidth += 32;
    win.w.outerHeight += 8;
    await c.advance(5000);
    if (dragged) {
        assert.equal(attempts, 0);
        assert.equal(win.w.screenX, 1270);
    } else {
        assert.equal(attempts, 1);
        assert.match(layoutStatus(c), /Could not place 1 of 2/);
    }
});

test("simulated call · saved layout waits for a delayed frame and respects a manual resize", async t => {
    const c = await sideBySide(t);
    const win = c.pop(camera);
    win.frameDelay = 900;
    applyTwo(c);
    await c.advance(450);
    assert.doesNotMatch(layoutStatus(c), /Applied Two/);
    await c.advance(2600);
    assert.deepEqual(rectangles(c), halves);
    assert.match(layoutStatus(c), /Applied Two/);

    win.frameDelay = 0;
    win.setBounds({ ...win.getBounds(), width: 821 });
    applyTwo(c);
    await c.advance(400);
    win.setBounds({ ...win.getBounds(), width: 1290 });
    await c.advance(2000);
    assert.equal(win.w.outerWidth, 1290);
    assert.doesNotMatch(layoutStatus(c), /Applied Two/);
});

test("simulated call · a saved layout waits for both newly opened popouts and native moves", async t => {
    const c = await sideBySide(t);
    c.click("Return all");
    await c.advance();
    c.state.destination = c.displays[1];
    c.state.openDelay = 600;
    const open = c.desk.open;
    c.desk.open = (...args) => {
        const win = open(...args);
        restrictToMonitor(win);
        return win;
    };
    applyTwo(c);
    await c.advance(500);
    assert.doesNotMatch(layoutStatus(c), /Applied Two/);
    await c.advance(3000);
    assert.deepEqual(rectangles(c), halves);
    assert.match(layoutStatus(c), /Applied Two/);
    assert.equal(c.desk.moves.filter(m => m.verified).length, 2);
});

for (const next of ["Move", "Return all", "Apply"]) test("simulated call · " + next + " supersedes a saved layout during native placement", async t => {
    const c = await sideBySide(t, { right: true });
    const original = c.desk.helper.move;
    let resume;
    c.desk.helper.move = (...args) => {
        c.desk.helper.move = original;
        return new Promise(resolve => { resume = resolve; });
    };
    applyTwo(c);
    await c.advance(700);
    assert.equal(typeof resume, "function");
    if (next === "Move") move(c, camera, 2);
    else if (next === "Apply") applyTwo(c);
    else c.click("Return all");
    await c.advance(1500);
    resume(true);
    await c.advance(3000);
    if (next === "Return all") assert.equal(c.windows.size, 0);
    else if (next === "Move") assert.equal(c.pop(camera).w.screen.availLeft, -2560);
    else assert.deepEqual(rectangles(c), halves);
    if (next !== "Apply") assert.doesNotMatch(layoutStatus(c), /Applied Two/);
});

test("simulated call · a small manual drag supersedes saved frame correction", async t => {
    const c = await sideBySide(t, { frame: true });
    applyTwo(c);
    c.pop(camera).w.moveTo(1289, 7);
    await c.advance(3000);
    assert.equal(c.pop(camera).w.screenX, 1289);
    assert.equal(c.pop(camera).w.screenY, 7);
    assert.doesNotMatch(layoutStatus(c), /Applied Two/);
});

for (const action of ["Tile windows", "Apply"]) test("simulated call · " + action + " corrects both oversized outer frames once", async t => {
    const c = await sideBySide(t, { frame: true });
    const counts = [...c.windows.values()].map(win => win.resizes.length);
    if (action === "Apply") applyTwo(c);
    else c.click(action);
    await c.advance(6000);
    assert.deepEqual(rectangles(c), halves);
    assert.deepEqual([...c.windows.values()].map((win, i) => win.resizes.length - counts[i]), [2, 2]);
});

test("simulated call · minimized cards hide placeholder bounds, block moves and retain fullscreen and return", async t => {
    const c = await call(t);
    c.settings({ autoTile: false, aspect: true, eco: true });
    c.click("Pop out", c.card(screen));
    await c.advance(3000);
    const win = c.pop(screen);
    const original = win.getBounds();
    const caption = () => c.card(screen).querySelector("small").textContent;
    const move = () => c.card(screen).querySelector(".vc-sw-display");
    const size = caption();
    assert.equal(move().disabled, false);
    // Some clients keep the original bounds and only hide the document.
    win.minimized = true;
    await c.advance(4500);
    assert.match(caption(), /Minimized/);
    assert.equal(move().disabled, true);
    win.setBounds({ x: -32000, y: -32000, width: 160, height: 28 });
    // The placeholder can outlive the visibility change during restoration.
    win.minimized = false;
    await c.advance(4500);
    assert.match(caption(), /Minimized/);
    assert.doesNotMatch(caption(), /160 × 28/);
    assert.equal(move().disabled, true);
    win.minimized = true;
    win.setBounds(original);
    c.click("Fullscreen", c.card(screen));
    await c.advance(3500);
    assert.ok(!win.minimized && win.full);
    assert.match(caption(), /Fullscreen/);
    assert.equal(move().disabled, true);
    c.click("Exit fullscreen", c.card(screen));
    await c.advance(4500);
    assert.equal(caption(), size);
    assert.equal(move().disabled, false);
    win.minimized = true;
    await c.advance(4500);
    c.click("Return", c.card(screen));
    await c.advance(4500);
    assert.equal(c.report().windows, 0);
});

for (const eco of [false, true]) test("simulated call · 4:3 manual resize settles after a late frame, minimize and fullscreen, eco=" + eco, async t => {
    const c = await call(t);
    c.settings({ autoTile: false, aspect: true, eco });
    await popAll(c);
    const win = c.pop(screen);
    win.frameDelay = 900;
    for (const width of [800, 920, 720]) {
        await c.advance(15000);
        const before = win.resizes.length;
        win.setBounds({ ...win.getBounds(), width });
        await c.advance(15000);
        assert.deepEqual(win.resizes.slice(before), [{ width, height: width * 3 / 4 }]);
        assert.equal(win.w.outerHeight, width * 3 / 4 + 30);
        const settled = win.getBounds();
        await c.advance(15000);
        assert.deepEqual(win.getBounds(), settled);
        assert.equal(win.resizes.length, before + 1, "Unexpected repeated resize");
        if (width === 800) {
            win.minimized = true;
            win.setBounds({ ...settled, width: 500 });
            await c.advance(3500);
            assert.equal(win.resizes.length, before + 1, "Resized a minimized window");
            win.setBounds(settled);
            win.restore();
        } else if (width === 920) {
            c.click("Fullscreen", c.card(screen));
            await c.advance(3500);
            assert.ok(win.full);
            c.click("Exit fullscreen", c.card(screen));
            await c.advance();
        }
    }
});

// A snapped camera stays above its share without becoming an owned window.
// Focusing an unrelated or detached share must not raise it.
function follows(cam, stream) {
    const listeners = stream.listenerCount("focus");
    const before = cam.raises;
    stream.emit("focus");
    assert.equal(stream.listenerCount("focus"), listeners, "Focus must not hide a missed detach");
    assert.equal(cam.getParentWindow(), null);
    return cam.raises > before;
}

async function cameraPair(t, shares = ["11"]) {
    const c = await call(t, { cameras: [camera], shares });
    c.settings({ snap: true, autoTile: false });
    await popAll(c);
    const stream = c.pop(screen), cam = c.pop(camera);
    stream.setBounds({ x: 240, y: 160, width: 1200, height: 800 });
    cam.setBounds({ x: 1610, y: 400, width: 320, height: 180 });
    await c.advance(2500);
    return { c, stream, cam };
}

for (const side of ["left", "right"]) for (const edge of ["top", "bottom"])
    test("simulated call · dragging a camera to the " + edge + " " + side + " corner follows just that stream", async t => {
        const { c, stream, cam } = await cameraPair(t);
        const corner = () => {
            const { x, y, width, height } = stream.getBounds();
            return { x: x + (side === "left" ? 0 : width - 320), y: y + (edge === "top" ? 0 : height - 180), width: 320, height: 180 };
        };
        const { x, y } = corner();
        cam.dragTo(x + 32, y - 28);
        assert.ok(follows(cam, stream), "The camera must stay above its stream");
        assert.deepEqual(cam.getBounds(), corner());
        assert.equal(cam.pinned, false, "Snapping must not pin the camera above other apps");
        stream.setBounds({ x: 130, y: 210, width: 1100, height: 700 });
        await c.advance(2000);
        assert.deepEqual(cam.getBounds(), corner());
        cam.dragTo(1800, 150);
        assert.ok(!follows(cam, stream));
        const detached = cam.getBounds();
        stream.w.moveTo(300, 200);
        await c.advance(1500);
        assert.deepEqual(cam.getBounds(), detached);
        assert.deepEqual(stream.eventNames(), []);
    });

test("simulated call · a snapped webcam follows its stream into and out of fullscreen", async t => {
    const { c, stream, cam } = await cameraPair(t);
    const windowed = stream.getBounds();
    cam.dragTo(1117, 775);
    assert.ok(follows(cam, stream));
    c.click("Fullscreen", c.card(screen));
    await c.advance(1500);
    assert.ok(stream.full);
    stream.setBounds({ x: 0, y: 0, width: 2560, height: 1440 });
    await c.advance(1800);
    assert.deepEqual(cam.getBounds(), { x: 2240, y: 1260, width: 320, height: 180 });
    assert.ok(follows(cam, stream) && !cam.pinned && !cam.full);
    stream.setBounds(windowed);
    c.click("Exit fullscreen", c.card(screen));
    await c.advance(1500);
    assert.ok(!stream.full);
    assert.deepEqual(cam.getBounds(), { x: 1120, y: 780, width: 320, height: 180 });
    cam.dragTo(1800, 150);
    assert.deepEqual(stream.eventNames(), []);
});

test("simulated call · camera snapping requires a drag near both edges, respects Pin and releases on Return", async t => {
    const { c, stream, cam } = await cameraPair(t);
    cam.w.moveTo(240, 160);
    await c.advance(1500);
    assert.ok(!follows(cam, stream), "Programmatic placement is not a drag");
    cam.dragTo(240, 193);
    assert.ok(!follows(cam, stream));
    c.click("Pin", c.card(camera));
    await c.advance();
    cam.dragTo(245, 164);
    assert.ok(follows(cam, stream));
    assert.equal(cam.pinned, true);
    c.click("Return", c.card(screen));
    await c.advance(1400);
    assert.ok(!follows(cam, stream));
    assert.ok(!cam.isDestroyed() && cam.pinned);
    assert.deepEqual(stream.eventNames(), []);
    assert.deepEqual(cam.eventNames(), []);
});

test("simulated call · camera snapping follows a newly opened share and ignores unavailable popouts", async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.watch("12");
    await c.advance();
    c.click("Pop out", c.card(share("12")));
    await c.advance(2200);
    const next = c.pop(share("12"));
    next.setBounds({ x: 1300, y: 300, width: 1000, height: 700 });
    stream.minimized = true;
    cam.dragTo(240, 160);
    assert.ok(!follows(cam, stream));
    next.setFullScreen(true);
    cam.dragTo(1304, 304);
    assert.ok(!follows(cam, next));
    next.setFullScreen(false);
    cam.dragTo(1305, 303);
    assert.ok(follows(cam, next), "A later share should become a snap target");
    stream.setBounds({ x: 0, y: 70, width: 1000, height: 700 });
    assert.equal(cam.getBounds().x, 1300);
    c.settings({ autoTile: true });
    await c.advance(1600);
    assert.ok(!follows(cam, next));
});

test("simulated call · camera snapping rechecks ownership at drop and releases listeners on renderer loss", async t => {
    const { c, stream, cam } = await cameraPair(t);
    const frame = stream.webContents.mainFrame, origin = frame.origin;
    frame.origin = "https://example.invalid";
    cam.dragTo(240, 160);
    assert.ok(!follows(cam, stream));
    frame.origin = origin;
    cam.dragTo(242, 161);
    assert.ok(follows(cam, stream));
    const before = cam.getBounds();
    cam.webContents.mainFrame.origin = "https://example.invalid";
    stream.w.moveTo(160, 300);
    assert.deepEqual(cam.getBounds(), before);
    assert.ok(!follows(cam, stream));
    cam.webContents.mainFrame.origin = origin;
    cam.dragTo(158, 301);
    assert.ok(follows(cam, stream));
    c.desk.parent.emit("render-process-gone");
    assert.ok(!follows(cam, stream));
    assert.deepEqual(stream.eventNames(), []);
    assert.deepEqual(cam.eventNames(), []);
});

test("simulated call · a restored webcam catches up to its stream without moving while minimized", async t => {
    const { c, stream, cam } = await cameraPair(t);
    cam.dragTo(1123, 783);
    const original = cam.getBounds();
    cam.minimized = true;
    cam.emit("minimize");
    stream.setBounds({ x: 100, y: 100, width: 1000, height: 700 });
    await c.advance(2000);
    assert.deepEqual(cam.getBounds(), original);
    cam.restore();
    cam.emit("restore");
    await c.advance(2000);
    assert.deepEqual(cam.getBounds(), { x: 780, y: 620, width: 320, height: 180 });
});

test("simulated call · resizing or returning the camera releases its share without moving it", async t => {
    const { c, stream, cam } = await cameraPair(t);
    const original = stream.getBounds();
    cam.dragTo(241, 162);
    assert.ok(follows(cam, stream));
    cam.setBounds({ ...cam.getBounds(), width: 300, height: 170 });
    assert.ok(!follows(cam, stream));
    assert.deepEqual(stream.eventNames(), []);
    cam.dragTo(243, 162);
    assert.ok(follows(cam, stream));
    c.click("Return", c.card(camera));
    await c.advance(1600);
    assert.ok(cam.isDestroyed());
    assert.deepEqual(cam.eventNames(), []);
    assert.deepEqual(stream.eventNames(), []);
    assert.deepEqual(stream.getBounds(), original);
});

test("simulated call · camera snapping respects native minimum sizes on a smaller stream", async t => {
    const { stream, cam } = await cameraPair(t);
    stream.setBounds({ x: 240, y: 160, width: 700, height: 400 });
    cam.getMinimumSize = () => [320, 180];
    cam.dragTo(242, 163);
    assert.ok(follows(cam, stream));
    assert.deepEqual(cam.getBounds(), { x: 240, y: 160, width: 320, height: 180 });
});

test("simulated call · malformed camera lists leave desktop snapshots usable without attaching anything", async t => {
    const { c, cam, stream } = await cameraPair(t);
    for (const invalid of [null, "x", [1], ["other-window"]]) {
        const result = await c.desk.helper.snapshot([...c.windows.keys()], invalid);
        assert.equal(result.windows.length, 2);
        cam.dragTo(246, 165);
        assert.ok(!follows(cam, stream));
    }
});

test("simulated call · a snapped webcam keeps its aspect and detaches for focus mode", async t => {
    const { c, cam, stream } = await cameraPair(t);
    c.settings({ aspect: true });
    cam.setBounds({ x: 1600, y: 300, width: 800, height: 450 });
    await c.advance(2800);
    cam.dragTo(245, 162);
    await c.advance(3200);
    assert.ok(follows(cam, stream), "Shape correction must leave a snapped camera alone");
    assert.deepEqual(cam.getBounds(), { x: 240, y: 160, width: 480, height: 270 });
    c.click("Focus mode", c.card(screen));
    await c.advance(100);
    assert.ok(!follows(cam, stream));
    cam.dragTo(stream.getBounds().x, stream.getBounds().y);
    assert.ok(!follows(cam, stream));
});

for (const eco of [false, true]) test("simulated call · first manual resize of a snapped webcam matches video shape, eco=" + eco, async t => {
    const { c, cam, stream } = await cameraPair(t);
    c.settings({ aspect: true, eco });
    cam.setBounds({ x: 1610, y: 400, width: 320, height: 240 });
    await c.advance(4500);
    cam.dragTo(244, 165);
    await c.advance(4500);
    assert.ok(follows(cam, stream));
    const before = cam.resizes.length;
    cam.setBounds({ ...cam.getBounds(), width: 400 });
    assert.ok(!follows(cam, stream));
    await c.advance(8000);
    assert.deepEqual(cam.getBounds(), { x: 240, y: 160, width: 400, height: 300 });
    await c.advance(6000);
    assert.deepEqual(cam.resizes.slice(before), [{ width: 400, height: 300 }]);
});

for (const eco of [false, true]) test("simulated call · dragging away just after the share shrinks keeps the webcam size, eco=" + eco, async t => {
    const { c, cam, stream } = await cameraPair(t);
    cam.dragTo(246, 165);
    await c.advance(2800);
    c.settings({ aspect: true, eco });
    await c.advance(3000);
    stream.setBounds({ x: 240, y: 160, width: 550, height: 413 });
    await c.advance(100);
    assert.ok(follows(cam, stream));
    assert.deepEqual(cam.getBounds(), { x: 240, y: 160, width: 220, height: 124 });
    const before = cam.resizes.length;
    cam.dragTo(1140, 400);
    await c.advance(8400);
    assert.ok(!follows(cam, stream));
    assert.deepEqual(cam.resizes.slice(before), []);
    assert.deepEqual(cam.getBounds(), { x: 1140, y: 400, width: 220, height: 124 });
    cam.setBounds({ ...cam.getBounds(), width: 320 });
    await c.advance(8400);
    assert.deepEqual(cam.getBounds(), { x: 1140, y: 400, width: 320, height: 240 });
});

for (const eco of [false, true]) test("simulated call · third drag keeps the shrunken camera size through desktop scans, eco=" + eco, async t => {
    const { c, cam, stream } = await cameraPair(t);
    cam.dragTo(240, 160);
    await c.advance(2800);
    cam.dragTo(1120, 160);
    await c.advance(2800);
    c.settings({ aspect: true, eco });
    await c.advance(3000);
    stream.setBounds({ x: 240, y: 160, width: 550, height: 413 });
    await c.advance(100);
    const before = cam.resizes.length;
    cam.emit("will-move", {}, cam.getBounds());
    cam.w.moveTo(1140, 400);
    await c.advance(2600);
    cam.emit("moved");
    await c.advance(8400);
    assert.deepEqual(cam.getBounds(), { x: 1140, y: 400, width: 220, height: 124 });
    assert.deepEqual(cam.resizes.slice(before), []);
});

for (const eco of [false, true]) test("simulated call · aspect correction waits for the snapped camera resize to end, eco=" + eco, async t => {
    const { c, cam } = await cameraPair(t);
    c.settings({ aspect: true, eco });
    await c.advance(3000);
    cam.dragTo(240, 160);
    await c.advance(5000);
    const before = cam.resizes.length;
    for (const width of [390, 410]) {
        const next = { ...cam.getBounds(), width };
        cam.emit("will-resize", {}, next);
        cam.setBounds(next);
        await c.advance(6500);
        assert.deepEqual(cam.resizes.slice(before), [], "Never adjust the user's window mid-gesture");
    }
    cam.emit("resized");
    await c.advance(9000);
    assert.deepEqual(cam.resizes.slice(before), [{ width: 410, height: 308 }]);
});

test("simulated call · disabling snapping supersedes a pending desktop scan", async t => {
    const { c, cam, stream } = await cameraPair(t);
    const snapshot = c.desk.helper.snapshot;
    let pending;
    c.desk.helper.snapshot = async (...args) => {
        const state = await snapshot(...args);
        if (!pending) await new Promise(resolve => { pending = resolve; });
        return state;
    };
    await c.advance(1300);
    assert.ok(pending);
    cam.dragTo(247, 161);
    assert.ok(follows(cam, stream));
    c.settings({ snap: false });
    await c.advance(50);
    assert.ok(!follows(cam, stream));
    pending();
    await c.advance(1200);
    cam.dragTo(248, 165);
    assert.ok(!follows(cam, stream));
});

test("simulated call · a Discord navigation releases camera ownership immediately", async t => {
    const { c, cam, stream } = await cameraPair(t);
    cam.dragTo(240, 168);
    assert.ok(follows(cam, stream));
    c.desk.parent.emit("did-navigate");
    assert.ok(!follows(cam, stream));
    assert.deepEqual(cam.eventNames(), []);
    assert.deepEqual(stream.eventNames(), []);
});

test("simulated call · camera snapping releases for Tile, disabled snapping and shutdown", async t => {
    const { c, stream, cam } = await cameraPair(t);
    cam.dragTo(248, 165);
    assert.ok(follows(cam, stream));
    c.click("Tile windows");
    await c.advance(5000);
    assert.ok(!follows(cam, stream));
    assert.equal(cam.getBounds().width, stream.getBounds().width);
    cam.dragTo(5, 5);
    assert.ok(follows(cam, stream));
    assert.ok(cam.getBounds().width <= stream.getBounds().width / 2, "A full-size camera must leave the stream visible");
    c.settings({ snap: false });
    await c.advance(1600);
    cam.dragTo(6, 6);
    assert.ok(!follows(cam, stream));
    c.settings({ snap: true });
    await c.advance(1600);
    cam.dragTo(8, 8);
    assert.ok(follows(cam, stream));
    c.stop();
    assert.ok(!follows(cam, stream));
    assert.equal(cam.pinned, false);
});

for (const floating of [false, true]) test("simulated call · borderless drag handle hides 1500 ms after the last movement, floating=" + floating, async t => {
    const c = await call(t, { cameras: [camera] });
    c.settings({ floating, borderless: true, compactBar: true });
    await popAll(c);
    const win = c.pop(screen), other = c.pop(camera);
    const grip = w => w.doc.getElementById("vc-stream-windows-grip");
    const move = () => c.pointer(win.doc.querySelector("video"), "pointermove", { clientX: 90, clientY: 80 });
    await c.advance(3000);
    styled(grip(win), false);
    move();
    styled(grip(win), true);
    styled(grip(other), false);
    await c.advance(1400);
    move();
    await c.advance(1499);
    styled(grip(win), true);
    await c.advance(1);
    styled(grip(win), false);
    styled(launcher(win.doc), true);
    if (floating) {
        c.pointer(win.doc.body, "pointermove", { clientX: win.w.innerWidth / 2, clientY: win.w.innerHeight - 1 });
        await c.advance(1500);
        styled(grip(win), false);
        assert.equal(bar(win).dataset.visible, "true", "The bottom controls use their own hover state");
    }
    move();
    styled(grip(win), true);
    c.settings({ borderless: false });
    await c.advance();
    assert.equal(grip(win), null);
    c.settings({ borderless: true });
    await c.advance();
    styled(grip(win), true);
    c.click("Return", c.card(screen));
    await c.advance();
    assert.equal(grip(win), null);
    c.pointer(other.doc.body, "pointermove");
    c.stop(); // The harness checks for live timers, portals and listeners at shutdown.
});

test("simulated call · borderless drag handle stays available while native movement absorbs pointer events", async t => {
    const c = await call(t);
    c.settings({ borderless: true, compactBar: true, floating: false });
    await popAll(c);
    const win = c.pop(screen);
    const grip = win.doc.getElementById("vc-stream-windows-grip");
    win.doc.hasFocus = () => true;
    c.pointer(win.doc.body, "pointermove");
    for (let i = 0; i < 2; i++) {
        await c.advance(1499);
        win.w.moveTo(win.w.screenX + 30, win.w.screenY);
        await c.advance(1);
        styled(grip, true);
    }
    await c.advance(1500);
    styled(grip, false);
    c.pointer(win.doc.body, "pointermove");
    await c.advance(50);
    win.w.moveTo(win.w.screenX + 20, win.w.screenY);
    await c.advance(1600);
    styled(grip, false);
});

test("simulated call · borderless fullscreen respects editors and claimed keys in the popout", async t => {
    const c = await call(t);
    c.settings({ borderless: true, shortcuts: false });
    await popAll(c);
    const { doc, w } = c.pop(screen);
    const editor = doc.createElement("div");
    editor.innerHTML = '<div role="textbox"><span></span></div><div contenteditable="true"></div>';
    doc.body.append(editor);
    for (const target of [editor.querySelector("span"), editor.lastElementChild])
        assert.equal(c.key("F11", target), false, "Leave editor keystrokes alone");
    for (const modifierAltGraph of [true, false]) {
        const event = new w.KeyboardEvent("keydown", { code: "F11", bubbles: true, cancelable: true, modifierAltGraph });
        if (!modifierAltGraph) event.preventDefault();
        doc.body.dispatchEvent(event);
        await c.advance();
        assert.equal(doc.fullscreenElement, null, modifierAltGraph ? "AltGraph" : "Already canceled");
    }
    assert.ok(c.key("F11", doc.body), "Main window shortcuts are independent");
    await c.advance();
    assert.equal(doc.fullscreenElement, doc.getElementById("app-mount"));
    assert.ok(c.key("Escape", doc.body));
    await c.advance();
    assert.equal(doc.fullscreenElement, null);
});

test("simulated call · snapshot-only helpers leave external fullscreen to Discord", async t => {
    const c = await call(t);
    delete c.desk.helper.fullscreen;
    c.settings({ borderless: true });
    await popAll(c);
    const win = c.pop(screen);
    win.setFullScreen(true);
    await c.advance(2000);
    assert.equal(launcher(win.doc).dataset.popout, "full");
    const captured = c.key("Escape", win.doc.body);
    await c.advance();
    assert.equal(win.doc.fullscreenElement, null, "Escape started DOM fullscreen");
    assert.equal(captured, false);
    assert.equal(c.key("F11", win.doc.body), false);
    c.click("Exit fullscreen", c.card(screen));
    await c.advance();
    assert.equal(win.doc.fullscreenElement, null);
    assert.equal(win.full, true);
    win.setFullScreen(false);
    await c.advance(2000);
    c.click("Fullscreen", c.card(screen));
    await c.advance();
    assert.ok(win.doc.fullscreenElement, "Ordinary DOM fallback is still available");
});

for (const borderless of [false, true]) test("simulated call · fullscreen ownership, re-entry and Escape, borderless=" + borderless, async t => {
    const c = await call(t, { shares: three });
    c.settings({ borderless, compactBar: true, floating: false });
    await popAll(c);
    const first = c.pop(screen), external = c.pop(share("12")), third = c.pop(share("13"));
    const grip = () => first.doc.querySelector("#vc-stream-windows-grip");
    assert.equal(!!grip(), borderless);
    if (borderless) assert.equal(first.w.getComputedStyle(grip()).display, "grid");
    for (const exit of ["manager", "Escape", null]) {
        c.click("Fullscreen", c.card(screen));
        await c.advance();
        assert.deepEqual([first.full, external.full, third.full], [true, false, false]);
        assert.deepEqual(first.eventNames(), [], "Fullscreen entry left native listeners");
        assert.ok(c.card(screen).querySelector("select").disabled);
        if (borderless) assert.equal(first.w.getComputedStyle(grip()).display, "none");
        if (!exit) break;
        if (exit === "manager") c.click("Exit fullscreen", c.card(screen));
        else assert.ok(c.key("Escape", first.doc.body));
        await c.advance();
        assert.deepEqual([first.full, external.full, third.full], [false, false, false]);
        assert.deepEqual(first.eventNames(), [], "Fullscreen exit left native listeners");
        assert.equal(c.card(screen).querySelector("select").disabled, false);
        if (borderless) {
            assert.ok(c.key("F11", first.doc.body));
            await c.advance();
            assert.equal(first.doc.fullscreenElement, first.doc.getElementById("app-mount"));
            assert.ok(c.key("Escape", first.doc.body));
            await c.advance();
            assert.equal(first.doc.fullscreenElement, null);
        }
    }
    const initial = first.getBounds(), second = external.getBounds();
    c.click("Tile windows");
    await c.advance();
    assert.deepEqual(first.getBounds(), initial);
    assert.notDeepEqual(external.getBounds(), second, "Remaining windows retiled");
    external.setFullScreen(true);
    third.minimized = true;
    await c.advance(2000);
    assert.equal(launcher(external.doc).dataset.popout, "full");
    const before = [...c.windows.values()].map(w => w.getBounds());
    assert.ok(action(manager(c), "Tile windows").disabled);
    c.close();
    assert.ok(c.key("KeyG"), "The shortcut still checks the window state");
    await c.advance();
    assert.deepEqual([...c.windows.values()].map(w => w.getBounds()), before);
    assert.equal(c.desk.parent.listenerCount("did-create-window"), 1);
    c.stop();
    await c.advance();
    assert.deepEqual([first.full, external.full, third.full], [false, true, false]);
    assert.equal(c.desk.parent.listenerCount("did-create-window"), 0, "Fullscreen cleanup reattached the native observer");
});

test("simulated call · stopping before the native fullscreen reply leaves no observer", async t => {
    const c = await call(t);
    await popAll(c);
    const win = c.pop(screen);
    c.click("Fullscreen", c.card(screen));
    // Electron has entered fullscreen, but the renderer is still awaiting IPC.
    assert.equal(win.full, true);
    c.stop();
    await c.advance();
    assert.equal(win.full, false);
    assert.equal(c.desk.parent.listenerCount("did-create-window"), 0, "Late fullscreen reply reattached the native observer");
});

test("simulated call · blocked cross-window fullscreen offers a local entry without the helper", async t => {
    const c = await call(t, { helper: false });
    await popAll(c);
    counts(c, { desktopHelper: false });
    const win = c.pop(screen), mount = win.doc.getElementById("app-mount");
    const request = mount.requestFullscreen;
    mount.requestFullscreen = async () => { throw Error("Local gesture required"); };
    c.click("Fullscreen", c.card(screen));
    await c.advance(120);
    mount.requestFullscreen = request;
    c.click("Enter fullscreen", win.doc);
    await c.advance();
    assert.equal(win.doc.fullscreenElement, mount);
    assert.equal(launcher(mount).dataset.popout, "full");
    c.stop();
    assert.equal(win.doc.fullscreenElement, null);
});

function slider(c, where) {
    const node = (where === "card" ? c.card(screen) : bar(c.pop(screen))).querySelector('input[type="range"]');
    assert.ok(node, where + " volume slider");
    return node;
}

function drag(c, node, ...values) {
    c.pointer(node, "pointerdown");
    assert.ok(node.captured);
    for (const value of values) c.input(node, value);
    c.pointer(node, "lostpointercapture");
}

test("regression131 · crossing either windowed bar survives a portal repair and entering the controls", async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.settings({ floating: true, audio: true });
    for (const win of [stream, cam]) {
        win.setBounds({ x: 0, y: 0, width: 1278, height: 1391 });
        const { body } = win.doc;
        for (const clientX of [4, 1274]) {
            c.pointer(body, "pointermove", { clientX, clientY: 1361 });
            assert.equal(bar(win).dataset.visible, "true");
            const target = bar(win).querySelector("input") ?? bar(win).querySelector("button");
            c.pointer(body, "pointerleave", { relatedTarget: target, clientX: 639, clientY: 1361 });
            assert.equal(bar(win).dataset.visible, "true", "An internal handoff is not a window exit");
            c.pointer(target, "pointermove", { clientX: 639, clientY: 1361 });
            bar(win).closest(".vc-sw-layer").remove();
            await c.advance(600);
            assert.equal(bar(win).dataset.visible, "true", "A stationary pointer must not need a second approach");
            c.pointer(body, "pointerleave");
            assert.equal(bar(win).dataset.visible, "false");
            assert.equal(win.w.getComputedStyle(bar(win).querySelector("button")).pointerEvents, "none");
        }
    }
});

test("simulated call · controls lost during a settings change release their listeners and remount once", async t => {
    const c = await call(t);
    c.settings({ floating: true });
    await popAll(c);
    const win = c.pop(screen), host = win.doc.getElementById("app-mount");
    const original = bar(win);
    const discarded = original.closest(".vc-sw-layer");
    win.doc.createDocumentFragment().append(discarded);
    await c.advance(600);
    assert.equal(discarded.childElementCount, 0, "The old layer retained its controls");
    assert.equal(host.querySelectorAll(".vc-sw-layer").length, 1);
    c.pointer(win.doc.body, "pointermove", { clientX: 20, clientY: win.w.innerHeight - 8 });
    assert.equal(bar(win).dataset.visible, "true");
    assert.equal(original.dataset.visible, "false");
    bar(win).remove();
    c.settings({ floating: false });
    await c.advance(600);
    assert.equal(host.querySelectorAll(".vc-sw-layer").length, 1);
    assert.ok(launcher(host));
    assert.equal(bar(win), null);
    launcher(host).remove();
    c.stop();
});

test("regression131 · React can withdraw the portal without leaving a ghost layer", async t => {
    const c = await call(t);
    c.settings({ floating: true });
    await popAll(c);
    const win = c.pop(screen), layers = () => win.doc.querySelectorAll(".vc-sw-layer").length;
    assert.equal(layers(), 1);
    const get = c.popouts.getWindow;
    c.popouts.getWindow = () => {
        c.popouts.getWindow = get;
        return undefined;
    };
    c.settings({ floating: false });
    await c.advance(800);
    assert.equal(layers(), 1);
    c.stop();
    assert.equal(layers(), 0);
});

test("regression131 · changing the window settings preserves the current approach", async t => {
    const { c, cam } = await cameraPair(t);
    c.settings({ floating: true, borderless: false });
    c.pointer(cam.doc.body, "pointermove", { clientX: 10, clientY: cam.w.innerHeight - 30 });
    assert.equal(bar(cam).dataset.visible, "true");
    c.settings({ borderless: true });
    await c.advance(500);
    assert.equal(bar(cam).dataset.visible, "true");
    bar(cam).closest(".vc-sw-layer").remove();
    await c.advance(600);
    assert.equal(bar(cam).dataset.visible, "true");
    c.pointer(cam.doc.body, "pointerleave", { clientX: 160, clientY: cam.w.innerHeight - 30 });
    await c.advance(650);
    assert.equal(bar(cam).dataset.visible, "true", "A slow handoff should not strand the cursor");
    c.pointer(cam.doc.body, "pointerover", { clientX: 160, clientY: cam.w.innerHeight - 30 });
    await c.advance(1800);
    assert.equal(bar(cam).dataset.visible, "true", "Reentry must cancel the pending hide");
    c.pointer(cam.doc.body, "pointerleave", { clientX: 160, clientY: cam.w.innerHeight - 30 });
    await c.advance(1600);
    assert.equal(bar(cam).dataset.visible, "false", "A missed exit must eventually release the video");
});

test("regression131 · a document handler cannot swallow the approach to a windowed bar", async t => {
    const { c, stream } = await cameraPair(t);
    c.settings({ floating: false });
    const stop = e => e.stopImmediatePropagation();
    stream.doc.addEventListener("pointermove", stop, true);
    c.settings({ floating: true });
    c.pointer(stream.doc.body, "pointermove", { clientX: 15, clientY: stream.w.innerHeight - 30 });
    assert.equal(bar(stream).dataset.visible, "true");
    c.pointer(stream.doc.body, "pointermove", { clientY: 1 });
    assert.equal(bar(stream).dataset.visible, "false");
    stream.doc.removeEventListener("pointermove", stop, true);
});

test("simulated call · both floating bars reveal along the bottom and tolerate a small overshoot", async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.settings({ floating: true });
    for (const [win, width, height] of [[stream, 2560, 1392], [cam, 640, 348]]) {
        win.setBounds({ x: 0, y: 0, width, height });
        const move = (x, bottom) => c.pointer(win.doc.body, "pointermove", { clientX: x, clientY: height - bottom });
        const shown = () => bar(win).dataset.visible === "true";
        move(0, height / 2);
        assert.ok(!shown());
        move(width - 40, 35);
        assert.ok(shown(), "No need to aim at the center");
        move(25, 85);
        assert.ok(shown());
        const beyond = width > 1000 ? 160 : 105;
        move(25, beyond);
        await c.advance(150);
        assert.ok(shown(), "A brief overshoot should keep the bar reachable");
        move(25, 30);
        await c.advance(350);
        assert.ok(shown(), "Returning to the bar cancels its pending hide");
        move(25, beyond);
        await c.advance(400);
        assert.ok(!shown());
        move(width / 2, 50);
        move(width / 2, beyond);
        c.pointer(win.doc.body, "pointerleave");
        assert.ok(!shown(), "Leaving the popout hides immediately");
        c.pointer(win.doc.body, "pointerenter", { clientX: 1, clientY: height - 12 });
        assert.ok(shown());
        c.pointer(win.doc.body, "pointercancel");
        assert.ok(!shown());
        move(10, 12);
        c.pointer(win.doc.body, "blur");
        assert.ok(!shown());
        assert.equal(win.w.getComputedStyle(bar(win).querySelector("button")).pointerEvents, "none");
    }
});

test("simulated call · compact floating controls leave the top clear and cancel pending hides on disable", async t => {
    const { c, stream } = await cameraPair(t);
    c.settings({ floating: true, audio: true });
    stream.setBounds({ x: 0, y: 0, width: 240, height: 108 });
    const move = y => c.pointer(stream.doc.body, "pointermove", { clientX: 8, clientY: y });
    move(1);
    assert.equal(bar(stream).dataset.visible, "false");
    move(20);
    assert.equal(bar(stream).dataset.visible, "true", "Top row of the wrapped controls stays reachable");
    stream.setBounds({ x: 0, y: 0, width: 240, height: 180 });
    move(60);
    c.settings({ floating: false });
    assert.ok(!stream.doc.querySelector(".vc-sw-controls"));
    await c.advance(1);
    c.settings({ floating: true });
    assert.equal(bar(stream).dataset.visible, "false");
    move(170);
    await c.advance(350);
    assert.equal(bar(stream).dataset.visible, "true");
});

test("simulated call · floating controls after focus, drag, fullscreen and a monitor change", async t => {
    const c = await call(t);
    c.settings({ floating: true, audio: true });
    await popAll(c);
    const win = c.pop(screen);
    function hover() {
        const controls = bar(win), content = controls.firstElementChild;
        assert.equal(controls.dataset.visible, "false");
        styled(content, false);
        assert.equal(win.w.getComputedStyle(content.querySelector("button")).pointerEvents, "none");
        assert.equal(win.w.getComputedStyle(controls).pointerEvents, "none");
        c.pointer(win.doc.body, "pointermove", { clientX: win.w.innerWidth / 2, clientY: win.w.innerHeight - 6 });
        assert.equal(controls.dataset.visible, "true");
        styled(content, true);
        assert.deepEqual([...controls.querySelectorAll("button")].map(b => b.getAttribute("aria-label") || b.textContent),
            [win.pinned ? "Unpin" : "Pin", win.full ? "Exit fullscreen" : "Fullscreen", "Mute", "Return"]);
    }
    function leave() {
        c.pointer(win.doc.body, "pointermove");
        assert.equal(bar(win).dataset.visible, "false");
    }
    hover();
    c.click("Pin", bar(win));
    assert.ok(win.pinned);
    leave();
    c.card(screen).querySelector("button").focus();
    hover();
    leave();
    const input = slider(c, "floating");
    input.focus();
    assert.equal(win.doc.activeElement, input);
    input.toggleAttribute("data-test-focus");
    styled(bar(win).firstElementChild, true);
    input.blur();
    input.toggleAttribute("data-test-focus");
    hover();
    c.pointer(input, "pointerdown");
    c.input(input, 44);
    assert.equal(bar(win).querySelector("span").textContent, "44%");
    c.pointer(win.doc.body, "pointermove");
    assert.equal(bar(win).dataset.visible, "true", "Dragging keeps the buttons visible");
    styled(bar(win).firstElementChild, true);
    c.pointer(input, "lostpointercapture");
    assert.equal(bar(win).dataset.visible, "false");
    assert.equal(slider(c, "card").value, "44");
    move(c, screen, 1);
    await c.advance(1000);
    assert.equal(win.w.devicePixelRatio, 1.5);
    hover();
    leave();
    c.click("Fullscreen", c.card(screen));
    await c.advance();
    hover();
    c.click("Exit fullscreen", bar(win));
    await c.advance();
    assert.equal(win.full, false);
    c.click("Return", bar(win));
    await c.advance();
    assert.equal(c.windows.size, 0);
    assert.ok(launcher(c.inline(screen)));
});

// Reference readings for Discord's perceptual slider. Keep these independent
// of the conversion functions in audio.ts.
const levels = [[1, 0.000251188643], [2, 0.001749379318], [44, 10.038469277], [100, 100], [137, 129.121927361]];

function both(c, value) {
    for (const where of ["card", "floating"]) assert.equal(slider(c, where).valueAsNumber, value, where);
    assert.equal(c.card(screen).querySelector(".vc-sw-level span").textContent, value + "%");
}

for (const audio of ["discord", "percent", "gain"]) test("simulated call · audio readings, refresh, mute, solo and restore, " + audio, async t => {
    const c = await call(t, { shares: three, cameras: [camera], audio });
    const { live, writes } = c.engine;
    const first = live.get("11"), peer = live.get("12"), other = live.get("13");
    const native = audio === "discord", unit = audio === "percent" ? 1 : 100;
    c.settings({ floating: true, audio: true });
    await popAll(c);
    counts(c, { independentStreams: 3, discordVolumeStreams: native ? 3 : 0 });
    assert.equal(bar(c.pop(camera)).querySelector("input"), null);
    c.settingsPage("Audio");
    assert.equal(manager(c).querySelector('[aria-label="Volume units for Stream 11"]').selectedOptions[0].textContent, native ? "Auto · Discord" : "Auto · Connection");
    c.click("Close Settings");
    assert.equal(c.doc.querySelectorAll(".vc-sw-level").length, 3);
    for (const where of ["card", "floating"]) {
        for (const [value, amplitude] of levels) {
            drag(c, slider(c, where), value);
            await c.advance(2400);
            both(c, value);
            const expected = native ? amplitude : value / unit;
            assert.ok(Math.abs((native ? first.amplitude : first.raw) - expected) < 1e-8, "Wrong host level at " + value);
        }
    }
    assert.equal(writes.length, 10);
    assert.ok(writes.every(write => write.connection === first));
    if (native) first.amplitude = 36.836173686;
    else first.raw = 70 / unit;
    await c.advance(1700);
    both(c, 70);
    c.click("Mute", c.card(screen));
    await c.advance();
    both(c, 0);
    c.click("Restore", bar(c.pop(screen)));
    await c.advance();
    both(c, 70);
    const raw = peer.raw;
    c.click("Solo", c.card(screen));
    assert.deepEqual([peer.raw, other.raw], [0, 0]);
    assert.equal(peer.amplitude, 100, "Solo cannot change the saved Discord setting");
    c.click("Restore mix");
    assert.deepEqual([peer.raw, other.raw], [raw, raw]);
    c.click("Mute all streams");
    assert.deepEqual([first.raw, peer.raw, other.raw], [0, 0, 0]);
    peer.raw = 37 / unit;
    c.click("Restore mix");
    assert.equal(peer.raw, 37 / unit, "An external change takes precedence");
    assert.equal(other.raw, raw);
    c.settingsPage("Audio");
    c.click("Refresh audio");
    c.click("Close Settings");
    both(c, 70);
    c.click("Solo", c.card(screen));
    assert.equal(peer.raw, 0);
    c.stop();
    assert.equal(peer.raw, 37 / unit);
    assert.equal(other.raw, raw);
});

for (const scenario of ["stop", "manual", "repeat", "rounded", "slow", "ordered", "partial", "reverse"]) test("Tear · delayed Discord volume during Solo · " + scenario, async t => {
    const c = await call(t, { shares: ["11", "12"], audio: "discord" });
    const { live, writes } = c.engine;
    const peer = live.get("12");
    c.settings({ audio: true });
    await c.advance();
    peer.stale = true;
    const multiple = ["ordered", "partial", "reverse"].includes(scenario);
    if (multiple) drag(c, c.card(share("12")).querySelector('input[type="range"]'), 70);
    drag(c, c.card(share("12")).querySelector('input[type="range"]'), scenario === "reverse" ? 100 : 44);
    peer.stale = false;
    // The connection applies the new level before the store publishes it.
    const amplitude = writes.at(-1).volume;
    assert.ok(amplitude > 0 && amplitude <= peer.amplitude);
    const adjusted = amplitude / 100;
    peer.raw = adjusted;
    if (scenario === "partial") {
        peer.amplitude = Math.round(writes[0].volume);
        c.streaming.emit();
        await c.advance(350);
    }
    await c.advance(scenario === "slow" ? 1000 : 50);
    c.click("Solo", c.card(screen));
    assert.equal(peer.raw, 0);
    if (scenario === "repeat") {
        c.click("Restore mix");
        assert.equal(peer.raw, adjusted);
        c.click("Solo", c.card(screen));
        assert.equal(peer.raw, 0);
    }
    if (scenario === "ordered" || scenario === "reverse") {
        peer.amplitude = writes[0].volume;
        c.streaming.emit();
        await c.advance(350);
        counts(c, { temporaryMix: true });
    }
    peer.amplitude = scenario === "rounded" ? Math.round(amplitude) : amplitude;
    c.streaming.emit();
    await c.advance(2000);
    counts(c, { temporaryMix: true });
    assert.equal(peer.raw, 0);
    const manual = scenario === "manual";
    if (manual) {
        peer.amplitude = 37;
        peer.raw = 0.37;
        c.streaming.emit();
        await c.advance(2000);
        counts(c, { temporaryMix: false });
    }
    c.stop();
    assert.equal(peer.raw, manual ? 0.37 : adjusted);
    const expected = [amplitude, 0];
    if (multiple) expected.unshift(writes[0].volume);
    if (scenario === "repeat") expected.push(adjusted, 0);
    if (!manual) expected.push(adjusted);
    assert.deepEqual(writes.map(w => w.volume), expected);
});

for (const delivery of ["latest", "ordered", "repeat", "restore", "stop", "manual", "replacement", "expired", "duplicate"])
    test("Solo · Discord store precedes the connection · " + delivery, async t => {
        const c = await call(t, { shares: ["11", "12"], audio: "discord" });
        const { live, writes } = c.engine;
        const first = live.get("11"), peer = live.get("12");
        // Start at 200% and 148% with a consistent store and connection.
        first.amplitude = 100 * 10 ** 0.3;
        first.raw = first.amplitude / 100;
        peer.amplitude = 100 * 10 ** (0.3 * 0.48);
        peer.raw = peer.amplitude / 100;
        c.settings({ audio: true });
        await c.advance();
        const level = () => c.card(share("12")).querySelector('input[type="range"]');
        for (const value of [70, 44]) drag(c, level(), value);
        assert.equal(writes.length, 2);
        const [earlier, latest] = writes.map(w => w.volume);
        assert.equal(peer.amplitude, latest);
        assert.equal(level().valueAsNumber, 44);
        c.click("Solo", c.card(screen));
        if (delivery === "repeat") {
            c.click("Restore mix");
            c.click("Solo", c.card(screen));
        }
        if (delivery === "restore" || delivery === "stop") {
            if (delivery === "restore") c.click("Restore mix");
            else c.stop();
            assert.equal(peer.raw, latest / 100, "Restore the accepted slider value before the connection catches up");
            return;
        }
        await c.advance(1186);
        assert.equal(peer.raw, 0);
        counts(c, { temporaryMix: true });

        // The store stays at 44%. Only the independent connection changes.
        const refresh = async () => {
            c.streaming.emit();
            await c.advance(815);
        };
        const deliver = async amplitude => {
            peer.raw = amplitude / 100;
            await refresh();
            counts(c, { temporaryMix: true });
            assert.deepEqual([first.raw, peer.raw, peer.amplitude], [first.amplitude / 100, 0, latest]);
            assert.equal(slider(c, "card").valueAsNumber, 200);
            assert.equal(level().valueAsNumber, 0);
        };
        if (delivery === "ordered") await deliver(earlier);
        if (delivery === "latest" || delivery === "ordered" || delivery === "repeat") {
            await deliver(latest);
            c.click("Restore mix");
            assert.equal(peer.raw, latest / 100);
            assert.equal(level().valueAsNumber, 44);
            return;
        }
        // A matching gain on a new connection, after expiry, or a second time
        // is no longer evidence of a pending slider write.
        if (delivery === "duplicate") await deliver(latest);
        if (delivery === "expired") await c.advance(2400);
        const target = delivery === "replacement" ? c.engine.connect("12") : peer;
        target.amplitude = latest;
        target.raw = delivery === "manual" ? 0.62 : latest / 100;
        const manual = target.raw, before = writes.length;
        await refresh();
        counts(c, { temporaryMix: false });
        assert.equal(target.raw, manual);
        assert.equal(writes.length, before);
    });

for (const repeat of [
    "together", "store first", "engine first", "before Solo", "expired", "external edit", "second gain",
    "store before Solo", "engine before Solo", "restore and reselect", "gain acknowledged first"
])
    test("Solo · repeated confirmed slider setting · " + repeat, async t => {
        const c = await call(t, { shares: ["11", "12"], audio: "discord" });
        const first = c.engine.live.get("11"), peer = c.engine.live.get("12");
        first.amplitude = Math.fround(100 * 10 ** 0.3);
        first.raw = first.amplitude / 100;
        peer.amplitude = Math.fround(100 * 10 ** (0.3 * 0.48));
        peer.raw = peer.amplitude / 100;
        c.settings({ audio: true });
        await c.advance();
        const level = () => c.card(share("12")).querySelector('input[type="range"]');
        const refresh = async ms => {
            c.streaming.emit();
            await c.advance(ms);
        };
        // Both slider writes have reached the store and engine before Solo.
        for (const [value, delay, interval] of [[70, 123, 483], [44, 136, 599]]) {
            const gainFirst = value === 44 && repeat === "gain acknowledged first";
            peer.stale = gainFirst;
            drag(c, level(), value);
            peer.stale = false;
            await c.advance(delay);
            const target = c.engine.writes.at(-1).volume;
            peer.raw = target / 100;
            if (gainFirst) {
                assert.notEqual(peer.amplitude, target);
                await refresh(250);
                peer.amplitude = target;
            }
            assert.equal(peer.amplitude, target);
            await refresh(interval - delay - (gainFirst ? 250 : 0));
            assert.equal(level().valueAsNumber, value);
        }
        const rounded = Math.fround(peer.amplitude);
        assert.notEqual(rounded, peer.amplitude);
        const solo = async ms => {
            c.click("Solo", c.card(screen));
            await refresh(ms);
            assert.equal(peer.raw, 0);
            counts(c, { temporaryMix: true });
        };
        if (repeat === "before Solo") await c.advance(1686);
        else if (repeat === "store before Solo" || repeat === "engine before Solo") {
            if (repeat === "store before Solo") peer.amplitude = rounded;
            else peer.raw = rounded / 100;
            await refresh(350);
            await solo(1336);
        } else if (repeat === "restore and reselect") {
            await solo(350);
            c.click("Restore mix");
            assert.equal(peer.raw, peer.amplitude / 100);
            await refresh(350);
            await solo(986);
        } else await solo(repeat === "expired" ? 2500 : 1686);
        // Neither the original gain after three seconds nor an unrelated
        // setting inside the window belongs to the completed drag.
        if (repeat === "expired" || repeat === "external edit") {
            if (repeat === "external edit") peer.amplitude = 37;
            const manual = peer.amplitude / 100;
            peer.raw = manual;
            await refresh(350);
            counts(c, { temporaryMix: false });
            c.stop();
            assert.equal(peer.raw, manual);
            return;
        }
        // The host republishes the same 44% at float precision. Either
        // source can change first, with a separate reconciliation in between.
        if (repeat === "store first" || repeat === "engine first") {
            if (repeat === "store first") peer.amplitude = rounded;
            else peer.raw = peer.amplitude / 100;
            await refresh(250);
            counts(c, { temporaryMix: true });
            assert.equal(peer.raw, 0);
        }
        if (repeat !== "engine first" && repeat !== "engine before Solo") peer.raw = rounded / 100;
        peer.amplitude = rounded;
        await refresh(350);
        if (repeat === "before Solo") await solo(1686);
        assert.deepEqual([slider(c, "card").valueAsNumber, level().valueAsNumber], [200, 0]);
        assert.deepEqual([first.raw, peer.raw, peer.amplitude], [first.amplitude / 100, 0, rounded]);
        counts(c, { temporaryMix: true });
        if (repeat === "together" || repeat === "second gain") {
            // Observe the reapplied zero before the next gain change.
            if (repeat === "second gain") await refresh(180);
            // A second nonzero gain must win even within the original three seconds.
            const manual = repeat === "second gain" ? rounded / 100 : 0.62;
            peer.raw = manual;
            await refresh(350);
            counts(c, { temporaryMix: false });
            c.stop();
            assert.equal(peer.raw, manual);
        } else {
            c.click("Restore mix");
            assert.equal(level().valueAsNumber, 44);
            assert.ok(Math.abs(peer.raw - rounded / 100) < 1e-7);
        }
    });

for (const capped of [true, false]) test("Solo · delayed boosted stream, capped=" + capped, async t => {
    const c = await call(t, {
        shares: ["11", "12"], audio: "discord", plugins: { VolumeBooster: { enabled: true, multiplier: 2 } }
    });
    const peer = c.engine.live.get("12");
    c.settings({ audio: true });
    await c.advance();
    drag(c, c.card(share("12")).querySelector('input[type="range"]'), 400);
    const saved = peer.amplitude;
    assert.ok(saved > 790);
    c.click("Solo", c.card(screen));
    await c.advance(900);
    assert.equal(peer.raw, 0);
    const received = capped ? 2 : saved / 100;
    peer.raw = received;
    c.streaming.emit();
    await c.advance(900);
    counts(c, { temporaryMix: true });
    assert.equal(peer.raw, 0);
    c.click("Restore mix");
    assert.equal(peer.raw, received);
    assert.equal(peer.amplitude, saved);
});

for (const mode of ["lower", "restore", "stop"]) test("Solo · delayed boosted stream from 400% · " + mode, async t => {
    const c = await call(t, {
        shares: ["11", "12"], audio: "discord", plugins: { VolumeBooster: { enabled: true, multiplier: 2 } }
    });
    const peer = c.engine.live.get("12");
    peer.amplitude = 100 * 10 ** (0.3 * 3);
    peer.raw = mode === "lower" ? 2 : peer.amplitude / 100;
    const original = peer.raw;
    c.settings({ audio: true });
    await c.advance();
    const adjust = value => drag(c, c.card(share("12")).querySelector('input[type="range"]'), value);
    if (mode === "lower") adjust(44);
    else {
        adjust(300);
        adjust(400);
    }
    const target = peer.amplitude / 100;
    c.click("Solo", c.card(screen));
    if (mode === "lower") {
        await c.advance(900);
        peer.raw = target;
        c.streaming.emit();
        await c.advance(900);
        counts(c, { temporaryMix: true });
        assert.equal(peer.raw, 0);
    }
    if (mode === "stop") c.stop();
    else c.click("Restore mix");
    assert.equal(peer.raw, mode === "lower" ? target : original);
});

test("simulated call · boosted Discord readings keep both sliders on the same capped connection", async t => {
    const c = await call(t, { audio: "discord", cameras: [camera] });
    const { live, writes } = c.engine, share = live.get("11");
    share.raw = 2;
    c.settings({ floating: true, audio: true });
    await popAll(c);
    for (const [percent, amplitude] of [[200, 199.526231497], [201, 200.909281261], [200, 199.526231497], [400, 794.328234724]]) {
        share.amplitude = amplitude;
        await c.advance(2000);
        counts(c, { independentStreams: 1, discordVolumeStreams: 1 });
        both(c, percent);
    }
    assert.equal(writes.length, 0);
    assert.equal(bar(c.pop(camera)).querySelector("input"), null);
    assert.equal(c.card(camera).querySelector('input[type="range"]'), null);
    drag(c, slider(c, "floating"), 201);
    await c.advance(1600);
    both(c, 201);
    assert.ok(Math.abs(share.amplitude - 200.909281261) < 1e-8);
    drag(c, slider(c, "card"), 137);
    await c.advance(1600);
    both(c, 137);
    assert.equal(share.raw, 2);
    assert.equal(c.engine.voice.raw, 73);
});

test("simulated call · boosted Discord controls follow VolumeBooster and preserve temporary mixes", async t => {
    const booster = { enabled: true, multiplier: 2 };
    const c = await call(t, { audio: "discord", plugins: { VolumeBooster: booster } });
    const { live, writes } = c.engine, share = live.get("11");
    share.raw = 2;
    c.settings({ floating: true, audio: true });
    await popAll(c);
    for (const where of ["card", "floating"]) assert.equal(slider(c, where).max, "400");
    assert.equal(writes.length, 0);
    drag(c, slider(c, "card"), 201, 400);
    await c.advance(1600);
    both(c, 400);
    assert.ok(Math.abs(share.amplitude - 794.328234724) < 1e-8);
    c.click("Mute", c.card(screen));
    await c.advance();
    both(c, 0);
    c.click("Restore", bar(c.pop(screen)));
    await c.advance();
    both(c, 400);
    const original = share.amplitude;
    c.click("Mute all streams");
    assert.deepEqual([share.raw, share.amplitude], [0, original]);
    c.click("Restore mix");
    assert.deepEqual([share.raw, share.amplitude], [2, original]);
    c.click("Mute all streams");
    share.amplitude = 200.909281261;
    await c.advance(2000);
    counts(c, { temporaryMix: false });
    both(c, 201);
    assert.equal(writes.length, 6, "A manual Discord change takes precedence over the temporary mix");
});

test("simulated call · boosted range changes leave a higher Discord reading intact", async t => {
    const booster = { enabled: true };
    const c = await call(t, { audio: "discord", plugins: { VolumeBooster: booster } });
    const share = c.engine.live.get("11");
    c.settings({ floating: true, audio: true });
    await popAll(c);
    share.amplitude = 794.328234724;
    await c.advance(2000);
    both(c, 400);
    booster.multiplier = 1.5;
    await c.advance(2000);
    for (const where of ["card", "floating"]) {
        assert.equal(slider(c, where).max, "300");
        assert.match(slider(c, where).getAttribute("aria-valuetext"), /400%/);
    }
    assert.equal(c.engine.writes.length, 0);
    c.click("Mute", c.card(screen));
    await c.advance();
    c.click("Restore", c.card(screen));
    await c.advance();
    assert.equal(share.amplitude, 0, "do not substitute a different boost on restore");
    booster.multiplier = 2;
    await c.advance(2000);
    c.click("Restore", c.card(screen));
    await c.advance();
    assert.equal(share.amplitude, 794.328234724);
});

test("simulated call · boosted mute memory follows the last audible level on this connection only", async t => {
    const c = await call(t, { audio: "discord", plugins: { VolumeBooster: { enabled: true, multiplier: 5 } } });
    const share = c.engine.live.get("11");
    c.settings({ floating: true, audio: true });
    await popAll(c);
    drag(c, slider(c, "floating"), 1000);
    await c.advance(1600);
    c.click("Mute", c.card(screen));
    await c.advance();
    c.click("Restore", c.card(screen));
    await c.advance();
    drag(c, slider(c, "card"), 50);
    await c.advance(1600);
    share.amplitude = 0;
    await c.advance(1600);
    c.click("Restore", c.card(screen));
    await c.advance();
    both(c, 50);
    c.click("Mute", c.card(screen));
    const next = c.engine.connect("11");
    next.amplitude = 0;
    await c.advance(1600);
    c.click("Restore", c.card(screen));
    await c.advance();
    assert.equal(next.amplitude, 100);
});

for (const [limit, amplitude] of [[500, 1585], [700, 6310]]) test("simulated call · boosted rounded endpoint at " + limit + "%", async t => {
    const c = await call(t, { audio: "discord", plugins: { VolumeBooster: { enabled: true, multiplier: limit / 200 } } });
    const share = c.engine.live.get("11");
    share.amplitude = amplitude;
    c.settings({ floating: true, audio: true });
    await popAll(c);
    both(c, limit);
    c.click("Mute", c.card(screen));
    await c.advance();
    assert.equal(share.amplitude, 0);
    c.click("Restore", c.card(screen));
    await c.advance();
    assert.equal(share.amplitude, amplitude);
    c.click("Save level", c.card(screen));
    await c.advance();
    const next = c.engine.connect("11");
    await c.advance(2000);
    assert.equal(Math.round(next.amplitude), amplitude);
    both(c, limit);
});

test("simulated call · boosted saved Discord level survives restart and a new connection", async t => {
    const c = await call(t, { audio: "discord", plugins: { VolumeBooster: { enabled: true, multiplier: 5 } } });
    c.settings({ floating: true, audio: true });
    await popAll(c);
    for (const where of ["card", "floating"]) assert.equal(slider(c, where).max, "1000");
    drag(c, slider(c, "floating"), 1000);
    await c.advance(1600);
    both(c, 1000);
    c.click("Save level", c.card(screen));
    await c.advance();
    c.stop();
    const next = c.engine.connect("11");
    c.restart();
    await c.advance();
    assert.ok(c.key("KeyM"));
    await c.advance(1600);
    assert.ok(Math.abs(next.amplitude - 50118.723362727) < 1e-8);
    assert.equal(slider(c, "card").valueAsNumber, 1000);
    assert.equal(c.engine.writes.length, 2);
});

for (const where of ["card", "floating"]) test("simulated call · interrupted slider on " + where + " releases its connection", async t => {
    const c = await call(t);
    c.settings({ audio: true, floating: true });
    await popAll(c);
    const win = c.pop(screen), input = slider(c, where);
    c.pointer(input, "pointerdown");
    c.input(input, 137);
    await c.advance(100);
    c.engine.live.delete("11");
    c.streaming.emit();
    await c.advance(1400);
    assert.ok(!input.isConnected);
    // The removed slider never receives the release.
    const body = input.ownerDocument.body;
    c.pointer(body, "pointerup");
    c.pointer(body, "lostpointercapture");
    c.pointer(win.doc.body, "pointermove");
    const next = c.engine.connect("11", 0.44);
    c.streaming.emit();
    await c.advance(1800);
    assert.equal(next.raw, 0.44);
    c.click("Mute", c.card(screen));
    await c.advance();
    assert.equal(next.raw, 0, "Mute must work on the replacement connection");
    assert.equal(bar(win).dataset.visible, "false", "The old drag cannot pin the bar open");
});

test("simulated call · a cancelled volume drag discards the pending value on both sliders", async t => {
    const c = await call(t);
    c.settings({ audio: true, floating: true });
    await popAll(c);
    for (const where of ["card", "floating"]) {
        const input = slider(c, where);
        c.pointer(input, "pointerdown");
        c.input(input, 137);
        both(c, 137);
        c.pointer(input, "pointercancel");
        c.pointer(input, "lostpointercapture");
        await c.advance();
        assert.equal(c.engine.writes.length, 0);
        both(c, 100);
        assert.equal(bar(c.pop(screen)).dataset.visible, "false");
    }
});

test("simulated call · interrupted slider cleanup cannot cancel a newer drag", async t => {
    const c = await call(t);
    c.settings({ audio: true, floating: true });
    await popAll(c);
    const floating = slider(c, "floating"), card = slider(c, "card");
    c.pointer(floating, "pointerdown");
    c.pointer(card, "pointerdown");
    c.input(card, 44);
    c.settings({ floating: false });
    assert.ok(!floating.isConnected);
    c.pointer(card, "lostpointercapture");
    assert.equal(c.engine.live.get("11").raw, 0.44);
});

for (const where of ["card", "floating"]) test("simulated call · zero drag, stale read, replacement connection and fresh drag on " + where, async t => {
    const c = await call(t, { shares: ["11", "12"] });
    c.settings({ audio: true, floating: true });
    await popAll(c);
    const { live, writes, connect } = c.engine, old = live.get("11");
    old.stale = true;
    drag(c, slider(c, where), 40, 18, 0);
    assert.deepEqual(writes.map(w => w.volume), [0]);
    assert.equal(old.raw, 1);
    c.streaming.emit();
    await c.advance(350);
    both(c, 0);
    old.stale = false;
    old.raw = 0;
    await c.advance(900);
    both(c, 0);
    old.raw = 0.81;
    await c.advance(1200);
    both(c, 81);
    const sliderBefore = slider(c, where);
    c.pointer(sliderBefore, "pointerdown");
    c.input(sliderBefore, 0);
    const next = connect("11", 0.44);
    c.streaming.emit();
    await c.advance(25);
    c.pointer(sliderBefore, "lostpointercapture");
    await c.advance(1100);
    assert.equal(writes.length, 1, "Old gesture wrote after the connection changed");
    assert.equal(next.raw, 0.44);
    both(c, 44);
    drag(c, slider(c, where), 0);
    await c.advance(1100);
    both(c, 0);
    assert.equal(writes.length, 2);
    assert.equal(writes.at(-1).connection, next);
    assert.equal(next.raw, 0);
    next.raw = 1.37;
    await c.advance(1100);
    both(c, 137);
    assert.equal(old.raw, 0.81);
    assert.equal(live.get("12").raw, 1);
});

test("simulated call · Solo, muted stream reconnect and immediate audio disable", async t => {
    const c = await call(t, { shares: ["11", "12"], cameras: [camera] });
    const peer = c.engine.live.get("12");
    peer.raw = 0.73;
    c.settings({ audio: true, floating: true });
    await popAll(c);
    c.click("Solo", c.card(screen));
    assert.equal(peer.raw, 0);
    c.states.set("12", "RECONNECTING");
    c.streaming.emit();
    await c.advance();
    counts(c, { independentStreams: 1 });
    c.states.set("12", "ACTIVE");
    c.streaming.emit();
    c.settingsPage("Audio");
    c.click(c.doc.querySelector('[aria-label="Enable stream volume"]'));
    assert.equal(peer.raw, 0.73);
    await c.advance(11000);
    assert.deepEqual(c.engine.writes.map(w => [w.owner, w.volume]), [["12", 0], ["12", 0.73]]);
    counts(c, { audio: false, temporaryMix: false, independentStreams: 0 });
    assert.equal(bar(c.pop(screen)).querySelector("input"), null);
});

test("simulated call · opening locks only the pending destination and explains why Tile is unavailable", async t => {
    const c = await call(t, { cameras: [camera] });
    c.state.openDelay = 1500;
    c.click("Pop out", c.card(screen));
    await c.advance(300);
    const destination = c.card(screen).querySelector("select");
    assert.equal(destination.getAttribute("aria-disabled"), "true");
    assert.ok(c.key("Enter", destination), "Opening should block a second display choice");
    assert.ok(!c.card(camera).querySelector("select").disabled);
    assert.equal(c.card(screen).querySelector(".vc-sw-source").getAttribute("aria-busy"), "true");
    c.click("Cancel", c.card(screen));
    await c.advance(2000);
    assert.ok(!c.card(screen).querySelector("select").disabled);
    c.state.openDelay = 0;
    await popAll(c);
    move(c, camera, "1");
    await c.advance(1800);
    const tile = action(manager(c), "Tile windows");
    assert.ok(tile.disabled);
    assert.match(c.doc.getElementById(tile.getAttribute("aria-describedby")).textContent, /same display/);
    move(c, camera, "0");
    await c.advance(1800);
    assert.ok(!tile.disabled && !tile.hasAttribute("aria-describedby"));
    c.pop(camera).minimized = true;
    await c.advance(2000);
    assert.ok(tile.disabled);
    assert.match(c.doc.getElementById(tile.getAttribute("aria-describedby")).textContent, /restore/i);
});

test("simulated call · the speaker shows the same state in the popout and manager", async t => {
    const c = await call(t, { audio: "discord", shares: ["11", "12"] });
    c.settings({ audio: true, floating: true });
    await popAll(c);
    const controls = [c.card(screen), bar(c.pop(screen))];
    const initial = c.engine.live.get("11").raw;
    for (const label of ["Mute", "Restore"]) {
        const [card, floating] = controls.map(n => n.querySelector('[aria-label="' + label + '"]'));
        assert.equal(card.querySelector("path").getAttribute("d"), floating.querySelector("path").getAttribute("d"));
        c.click(floating);
        await c.advance(500);
    }
    assert.equal(c.engine.live.get("11").raw, initial);
    const path = (root, label) => root.querySelector('[aria-label="' + label + '"] path').getAttribute("d");
    for (const mix of ["Mute all streams", "Solo"]) {
        c.click(mix, mix === "Solo" ? c.card(screen) : manager(c));
        await c.advance(500);
        for (const id of [screen, share("12")]) {
            const label = mix === "Solo" && id === screen ? "Mute" : "Restore";
            assert.equal(path(bar(c.pop(id)), "Restore mix"), path(c.card(id), label), mix + " " + id);
        }
        c.click("Restore mix", manager(c));
        await c.advance(500);
        assert.equal(path(bar(c.pop(screen)), "Mute"), path(c.card(screen), "Mute"));
    }
});

test("simulated call · volume speaks percent and forgotten levels require explicit confirmation", async t => {
    const c = await call(t, { audio: "discord", cameras: [camera] });
    c.settings({ audio: true, floating: true });
    await popAll(c);
    const range = n => n.querySelector("input[type=range]");
    c.input(range(c.card(screen)), "137");
    await c.advance(500);
    for (const root of [c.card(screen), bar(c.pop(screen))])
        assert.equal(range(root).getAttribute("aria-valuetext"), "137%");
    assert.ok(!range(c.card(camera)) && !range(bar(c.pop(camera))));
    c.click("Save level", c.card(screen));
    c.settingsPage("Audio");
    c.click("Forget level");
    c.click("Cancel");
    assert.match(manager(c).textContent, /137%/);
    c.click("Forget level");
    c.click("Remove level");
    c.click("Close Settings");
    assert.match(c.card(screen).textContent, /Save level/);
    assert.equal(range(c.card(screen)).value, "137");
});

test("simulated call · one main action, separate camera controls and current displays", async t => {
    const c = await call(t, { shares: ["11", "12"], cameras: [camera] });
    c.settings({ audio: true });
    const primary = () => [...manager(c).querySelectorAll("button.vc-sw-primary")].map(b => b.textContent);
    assert.deepEqual(primary(), ["Pop out all"]);
    await popAll(c);
    assert.deepEqual(primary(), ["Tile windows"]);
    for (const id of [screen, share("12"), camera]) {
        const card = c.card(id);
        assert.match(card.querySelector("select").selectedOptions[0].textContent, /^Display \d/);
        const more = card.querySelector("button[popovertarget]");
        assert.match(more.getAttribute("aria-label"), /^More actions for /);
        assert.equal(more.getAttribute("popovertarget"), card.querySelector("[popover]").id);
        assert.match(card.querySelector("[popover]").textContent, /Bring forward.*Set default/);
        assert.equal(card.querySelectorAll("input[type=range]").length, id === camera ? 0 : 1);
    }
    c.click("Return", c.card(camera));
    await c.advance();
    assert.ok(c.pop(screen));
    assert.ok(!c.pop(camera));
});

test("simulated call · idle monitor map shows available work areas and follows a camera into and out of the call", async t => {
    const c = await call(t, { shares: [] });
    c.state.channel = null;
    c.change();
    await c.advance();
    const map = () => manager(c).querySelector('[role="group"][aria-label="Monitor map"]');
    const screens = () => [...map().querySelectorAll(".vc-sw-monitor")].map(node =>
        [node.querySelector(".vc-sw-caption").textContent, node.querySelector("small").textContent]);
    const idle = () => {
        assert.ok(map(), "Show detected displays before a call");
        assert.equal(map().querySelector("button, [tabindex], canvas, .vc-sw-feed"), null);
        assert.doesNotMatch(map().textContent, /Open here|Move here/);
        assert.equal(c.windows.size, 0);
        assert.equal(c.states.size, 0);
    };
    idle();
    assert.deepEqual(screens(), [
        ["Display 2", "1365 × 769"], ["Display 1", "1921 × 1081"], ["Display 3", "1601 × 901"]
    ]);
    c.displays.splice(1, 2, display(41, -720, 0, [1080, 1920], 1.5));
    c.click("Find displays");
    await c.advance();
    idle();
    const refreshed = [["Display 2", "720 × 1280"], ["Display 1", "1921 × 1081"]];
    assert.deepEqual(screens(), refreshed);
    c.state.channel = "7";
    c.state.cameras = [camera];
    c.change();
    await c.advance();
    assert.deepEqual(screens(), refreshed);
    assert.equal(targets(c).length, 2);
    assert.match(displayButton(c, 2).getAttribute("aria-label"), /Pop out Camera/);
    c.state.cameras = [];
    c.state.channel = null;
    c.change();
    await c.advance();
    idle();
    assert.deepEqual(screens(), refreshed);
    c.displays.pop();
    await c.advance(3000);
    assert.deepEqual(screens(), [refreshed[1]], "Unplugging a display refreshes the idle map");
});

test("simulated call · idle monitor map falls back to Discord's screen when display access is denied", async t => {
    const c = await call(t, { shares: [], helper: false });
    c.click("Find displays");
    await c.advance();
    assert.match(manager(c).querySelector("footer").textContent, /Only screens currently in use/);
    assert.equal(manager(c).querySelectorAll(".vc-sw-monitor").length, 1);
    assert.equal(targets(c).length, 0);
    c.settingsPage("Windows");
    const hint = manager(c).querySelector('[role="tabpanel"]').textContent;
    assert.doesNotMatch(hint, /connected/);
    assert.match(hint, /1 detected.*Drag a popout/);
    c.click("Close Settings");
    c.click("Design a layout");
    assert.ok(manager(c).querySelector('[aria-label="Template for display 1"]'));
});

test("simulated call · pre-call design and single-video actions", async t => {
    const c = await call(t, { shares: [] });
    const pane = () => manager(c).querySelector("section");
    assert.match(pane().querySelector("kbd").textContent, /Ctrl.*Alt.*M/i);
    c.settings({ shortcuts: false });
    assert.equal(pane().querySelector("kbd"), null);
    c.click("Find displays");
    await c.advance();
    assert.match(manager(c).querySelector("footer").textContent, /3 desktop displays\./);
    c.displays.splice(1);
    c.click("Find displays");
    await c.advance();
    assert.match(manager(c).querySelector("footer").textContent, /1 desktop display\./);
    c.click("Design a layout");
    assert.ok(pane().querySelector('[aria-label="Design name"]'));
    assert.equal(c.states.size, 0);
    c.input(pane().querySelector('[aria-label="Design name"]'), "Single");
    c.input(pane().querySelector('[aria-label="Template for display 1"]'), "Single");
    c.click("Save layout");
    assert.ok([...pane().querySelectorAll("small")].some(n => n.textContent === "1 window"));
    c.click("Streams");
    c.watch("11");
    await c.advance();
    assert.match(pane().querySelector(".vc-sw-count").textContent, /1 video\b.*1 display\b/);
    assert.doesNotMatch(pane().textContent, /Pop out all/);
    assert.equal(pane().querySelector(".vc-sw-primary").textContent, "Pop out");
    c.click("Pop out");
    await c.advance(1000);
    assert.ok(c.pop(screen));
});

test("simulated call · Settings dialog opens on General and restores focus and a dirty layout", async t => {
    const c = await call(t, { shares: [] });
    const root = manager(c);
    const gear = root.querySelector('button[aria-label="Settings"]');
    const dialog = () => root.querySelector('[role="dialog"]');
    const active = () => c.doc.activeElement;
    assert.equal(gear.getAttribute("aria-haspopup"), "dialog");
    c.click("Design a layout");
    const name = root.querySelector('[aria-label="Design name"]');
    c.input(name, "In progress");
    c.click(gear);
    assert.equal(dialog().getAttribute("aria-modal"), "true");
    assert.ok(c.doc.getElementById(gear.getAttribute("aria-controls")) === dialog(), "The gear controls the current dialog");
    assert.ok(name.closest("[inert]"));
    assert.equal(gear.getAttribute("aria-expanded"), "true");
    assert.equal(active().textContent, "General");
    const general = () => dialog().querySelector('[role="tabpanel"]');
    assert.deepEqual([...general().querySelectorAll('[role="switch"]')].map(s => s.getAttribute("aria-label")),
        ["Show Stream Manager button", "Pin new popouts", "Use streamer defaults"]);
    const pin = general().querySelector('[aria-label="Pin new popouts"]');
    const before = pin.checked;
    c.click(pin);
    c.key("ArrowUp", active());
    assert.equal(active().textContent, "Advanced");
    c.key("Home", active());
    c.key("ArrowDown", active());
    assert.equal(active().textContent, "Appearance");
    assert.equal(active().getAttribute("aria-selected"), "true");
    assert.ok(general().querySelector('[aria-label="Floating controls"]'));
    c.key("End", active());
    assert.equal(active().textContent, "Advanced");
    assert.ok(c.key("Escape", active()));
    assert.equal(dialog(), null);
    assert.equal(gear.getAttribute("aria-expanded"), "false");
    assert.equal(gear.hasAttribute("aria-controls"), false);
    assert.equal(active(), gear);
    assert.equal(name.closest("[inert]"), null);
    assert.equal(root.querySelector('[aria-label="Design name"]'), name);
    assert.equal(name.value, "In progress");
    c.click(gear);
    assert.equal(general().querySelector('[aria-label="Pin new popouts"]').checked, !before);
    c.close(); // Discord can ask the outer modal to close directly.
    assert.equal(dialog(), null);
    assert.equal(active(), gear);
    assert.equal(name.value, "In progress");
    c.close();
    assert.match(root.textContent, /Discard your unsaved layout/);
    c.click("Keep editing");
    assert.equal(root.querySelector('[aria-label="Design name"]').value, "In progress");
    c.click(gear);
    c.stop();
    assert.equal(manager(c), null, "Stopping with Settings over a draft closes both layers");
});

for (const via of ["backdrop", "close button", "Escape", "discard"]) test("simulated call · manager disappears before Discord finishes its exit via " + via, async t => {
    const c = await call(t);
    c.close();
    const opener = c.doc.body.appendChild(c.doc.createElement("button"));
    opener.focus();
    c.key("KeyM");
    c.state.modalExitDelay = 1000;
    const first = manager(c);
    c.click("Layouts");
    if (via === "discard") {
        c.click("Design layout");
        c.input(layoutField(c, "Design name"), "Draft");
        c.click("Settings");
        c.close();
        assert.equal(layoutField(c, "Design name").value, "Draft");
        c.close();
        assert.ok(first.isConnected, "The discard prompt must stay usable");
        c.click("Discard and close");
    } else {
        if (via === "backdrop") c.close();
        if (via === "close button") c.click("Close Stream Manager");
        if (via === "Escape") {
            c.key("Escape", first);
            assert.ok(first.querySelector('section[aria-label="Streams"]'));
            c.key("Escape", first);
        }
    }
    assert.ok(!first.isConnected, "Do not wait for Discord to remove the outgoing modal");
    assert.equal(c.doc.activeElement, opener, "Closing should restore focus to the opener");
    c.state.modalExitDelay = 0;
    c.key("KeyM");
    const next = manager(c);
    assert.ok(next?.querySelector('section[aria-label="Streams"]'));
    await c.advance(1100);
    assert.equal(manager(c), next, "An old close callback must not dismiss the reopened manager");
    c.close();
    assert.equal(manager(c), null);
});

for (const reason of ["account switch", "shutdown"]) test("audit131 · delayed modal exit on " + reason, async t => {
    const c = await call(t);
    c.state.modalExitDelay = 1000;
    c.click("Layouts");
    const old = manager(c);
    if (reason === "account switch") {
        t.mock.method(c.user, "getCurrentUser", () => ({ id: "second" }));
        c.change();
        await c.advance(200);
    } else c.stop();
    const gone = !old.isConnected;
    await c.advance(1100);
    assert.ok(gone, "The old account's manager must not wait for Discord's exit animation");
});

test("audit131 · a discarded idle manager releases the polling timer", async t => {
    const c = await call(t, { shares: [] });
    manager(c).removeAttribute("id");
    await c.advance(4500);
    const reads = t.mock.method(c.desk.helper, "snapshot");
    await c.advance(4000);
    assert.equal(reads.mock.callCount(), 0);
    assert.ok(c.key("KeyM"));
    assert.ok(manager(c));
});

test("audit131 · losing a popout frame during focus isolates just that window", async t => {
    const { c, stream, cam } = await cameraPair(t);
    cam.dragTo(240, 160);
    const key = stream.webContents.mainFrame.name;
    Object.defineProperty(cam.webContents.mainFrame, "origin", { get() { throw Error("Frame disposed"); } });
    assert.doesNotThrow(() => stream.emit("focus"));
    stream.dragTo(320, 180);
    assert.equal(cam.getBounds().x, 240);
    const next = await c.desk.helper.snapshot([key]);
    assert.equal(next.windows.length, 1);
    assert.equal(next.windows[0].id, stream.id);
    c.click("Pin", c.card(screen));
    await c.advance(800);
    assert.ok(stream.pinned);
});

test("audit131 · malformed desktop lookups leave camera management intact", async t => {
    const { c, stream, cam } = await cameraPair(t);
    cam.dragTo(240, 160);
    await assert.rejects(c.desk.helper.snapshot({}), /Invalid/);
    stream.dragTo(320, 180);
    assert.equal(cam.getBounds().x, 320);
});

test("audit131 · a failed borrowed-pin return cannot interrupt native cleanup", async t => {
    const { c, cam } = await cameraPair(t);
    cam.dragTo(240, 160);
    c.click("Pin", c.card(screen));
    await c.advance(800);
    assert.equal(cam.pinned, true);
    const unpin = t.mock.method(cam, "setAlwaysOnTop", () => { throw Error("Window closing"); });
    c.stop();
    await c.advance(0);
    assert.ok(unpin.mock.callCount());
    assert.deepEqual(cam.eventNames(), []);
    assert.equal(c.desk.parent.listenerCount("did-create-window"), 0);
});

test("audit131 · queued intersections cannot restart a detached preview clock", async t => {
    const c = await call(t, { cameras: [camera] });
    const late = [];
    c.doc.defaultView.IntersectionObserver = class {
        constructor(callback) { late.push(callback); }
        observe() {}
        disconnect() {}
    };
    c.click("Layouts");
    assert.ok(late.length);
    c.close();
    for (const callback of late) callback([{ isIntersecting: true }]);
    await c.advance(500);
    // The call harness checks for orphaned timers after plugin.stop().
});

test("simulated call · compact navigation and labelled switches preserve dependent choices", async t => {
    const c = await call(t);
    c.settings({ borderless: false, compactBar: true, floating: false });
    const input = name => manager(c).querySelector('input[aria-label="' + name + '"]');
    const pages = ["General", "Appearance", "Windows", "Automation", "Audio", "Shortcuts", "Advanced"];
    c.click("Settings");
    const tabs = manager(c).querySelector('[role="tablist"]');
    assert.deepEqual([...tabs.querySelectorAll('[role="tab"]')].map(o => o.textContent), pages);
    for (const name of pages) {
        c.click(name, tabs);
        assert.equal(manager(c).querySelector('[role="tabpanel"] h3').textContent, name);
        assert.equal(tabs.querySelector('[aria-selected="true"]').textContent, name);
    }
    c.settingsPage("Appearance");
    assert.ok(input("Compact bar").disabled && input("Compact bar").checked);
    assert.ok(input("Control opacity").disabled);
    c.click(input("Borderless fullscreen").closest("label").querySelector("strong"));
    assert.ok(!input("Compact bar").disabled && input("Compact bar").checked);
    c.click(input("Compact bar"));
    c.click(input("Borderless fullscreen"));
    c.click(input("Borderless fullscreen"));
    assert.equal(input("Compact bar").checked, false);
    c.click(input("Floating controls"));
    assert.equal(input("Control opacity").disabled, false);
});

test("simulated call · Streams has quick mixing and per-share saved levels, Settings has the audio configuration", async t => {
    const c = await call(t, { shares: ["11", "12"], cameras: [camera], audio: "discord" });
    c.settings({ audio: true });
    const root = manager(c);
    assert.deepEqual([...root.querySelectorAll("nav button")].map(b => b.getAttribute("aria-label")), ["Streams", "Layouts"]);
    assert.ok(root.querySelector('button[aria-label="Settings"] svg'));
    assert.equal(root.querySelectorAll(".vc-sw-level input").length, 2);
    assert.doesNotMatch(c.card(camera).textContent, /Save level|Solo/);
    const card = c.card(screen);
    c.click(card.querySelector("button[popovertarget]"));
    c.click("Save level", card);
    assert.match(card.textContent, /Update level/);
    c.click("Mute all streams");
    assert.equal(c.engine.live.get("11").raw, 0);
    c.click("Restore mix");
    assert.ok(c.engine.live.get("11").raw > 0);
    c.settingsPage("Audio");
    const pane = root.querySelector('[role="tabpanel"]');
    assert.equal(pane.querySelectorAll('input[type="range"]').length, 0);
    assert.equal(pane.querySelectorAll('select[aria-label^="Volume units"]').length, 2);
    assert.match(pane.textContent, /Saved levels/);
    c.click("Forget level");
    c.click("Remove level");
    c.click("Close Settings");
    assert.match(c.card(screen).textContent, /Save level/);
    await popAll(c);
    assert.match(c.card(screen).textContent, /Set default.*Save level/);
    c.settingsPage("Audio");
    c.click(root.querySelector('[aria-label="Enable stream volume"]'));
    c.click("Close Settings");
    assert.equal(root.querySelectorAll(".vc-sw-level").length, 0);
    assert.doesNotMatch(root.querySelector("section").textContent, /Save level|Mute all streams/);
});

for (const action of ["Solo", "Mute all streams"]) test("simulated call · Audio explains locked units during " + action, async t => {
    const c = await call(t, { shares: ["11", "12"], audio: "discord" });
    c.settings({ audio: true });
    c.click(action, action === "Solo" ? c.card(screen) : c.doc);
    c.settingsPage("Audio");
    const text = () => manager(c).querySelector('[role="tabpanel"]').textContent;
    const units = () => manager(c).querySelector('select[aria-label^="Volume units"]');
    assert.match(text(), action === "Solo" ? /Solo · Stream 11/ : /Streams muted/);
    assert.match(text(), /Restore mix on Streams/);
    assert.ok(units().disabled);
    c.click("Close Settings");
    c.click("Restore mix");
    c.settingsPage("Audio");
    assert.doesNotMatch(text(), /Restore mix on Streams/);
    assert.ok(!units().disabled);
});

test("simulated call · audio settings list only independent share connections before help", async t => {
    const c = await call(t, { shares: ["11", "12"], cameras: [camera], audio: "discord" });
    c.settings({ audio: true });
    c.settingsPage("Audio");
    const pane = manager(c).querySelector('[role="tabpanel"]');
    const levels = pane.querySelectorAll('select[aria-label^="Volume units"]');
    assert.equal(levels.length, 2);
    assert.match(pane.textContent, /voice.*unchanged/i);
    const help = pane.querySelector("details");
    assert.ok(help && !help.open && (levels[1].compareDocumentPosition(help) & 4));
    assert.match(help.textContent, /Gain.*Percent/i);
    assert.doesNotMatch(pane.textContent, /Camera 11/);
});

test("simulated call · Layouts is an inline page and starts collapsed even with saved layouts and defaults", async t => {
    const c = await call(t);
    c.click("Pop out");
    await c.advance(1500);
    c.click("Set default", c.card(screen));
    const root = manager(c), header = root.querySelector("header");
    const custom = () => root.querySelector(".vc-sw-custom");
    for (let visit = 0; visit < 2; visit++) {
        c.click("Layouts");
        assert.equal(manager(c), root);
        assert.equal(root.querySelector("header"), header);
        assert.ok(!header.hasAttribute("inert"), "The Layouts tab leaves the manager toolbar active");
        assert.equal(header.querySelector("nav").dataset.swPage, "Layouts");
        assert.equal(header.querySelector('[aria-pressed="true"]').textContent, "Layouts");
        assert.equal(root.querySelector(".vc-sw-underlay, .vc-sw-map"), null);
        assert.equal(custom().open, false);
        c.click(custom().querySelector("summary"));
        await c.advance();
        if (!visit) {
            c.input(layoutField(c, "Layout name"), "My layout");
            c.click("Save current");
        }
        c.click("Settings");
        c.click("Close Settings");
        assert.ok(custom().open);
        assert.match(custom().textContent, /My layout/);
        c.click("Streams");
        assert.equal(header.querySelector("nav").dataset.swPage, "Streams");
        assert.ok(root.querySelector(".vc-sw-map"));
    }
});

test("simulated call · discarding a saved layout edit keeps Custom layouts open until the next visit", async t => {
    const c = await call(t);
    c.click("Pop out");
    await c.advance(1500);
    c.click("Layouts");
    const custom = () => manager(c).querySelector(".vc-sw-custom");
    // jsdom queues the native details event outside the simulated call clock.
    const opened = new Promise(resolve => custom().addEventListener("toggle", resolve, { once: true }));
    c.click(custom().querySelector("summary"));
    await opened;
    await c.advance();
    c.input(layoutField(c, "Layout name"), "Original");
    c.click("Save current");
    for (const choice of ["Discard and close", "Keep editing"]) {
        c.click("Edit / rename");
        c.click("Percentages");
        c.input(layoutField(c, "Design name"), "Unfinished");
        c.click("Close layout editor");
        c.click(choice);
        if (choice === "Keep editing") c.click("Cancel");
        assert.ok(custom().open, choice + " collapsed the list");
        assert.match(custom().textContent, /Original/);
    }
    c.click("Streams");
    c.click("Layouts");
    assert.ok(!custom().open);
});

test("simulated call · the percentage editor and its discard prompt block the header until closed", async t => {
    const c = await call(t);
    c.click("Pop out");
    await c.advance(1500);
    const header = manager(c).querySelector("header");
    const locked = () => header.hasAttribute("inert");
    c.click("Layouts");
    assert.ok(!locked());
    c.click("Design layout");
    assert.ok(locked());
    c.input(layoutField(c, "Design name"), "Draft");
    c.click("Templates and slots");
    assert.ok(!locked(), "The full editor still has normal navigation");
    c.click("Percentages");
    assert.ok(locked());
    c.click("Close layout editor");
    assert.ok(locked(), "The discard prompt must keep the header locked");
    c.click("Keep editing");
    assert.ok(locked());
    assert.equal(layoutField(c, "Design name").value, "Draft");
    c.click("Close layout editor");
    c.click("Discard and close");
    assert.ok(!locked());
    c.click("Streams");
    assert.ok(!locked());
    c.click("Settings");
    c.click("Close Settings");
    assert.ok(!locked());
});

test("simulated call · the design table edits a draft in percentages without moving the real windows", async t => {
    const c = await call(t, { shares: ["11"], cameras: [camera] });
    await popAll(c);
    c.click("Find displays");
    await c.advance(1100);
    const original = [screen, camera].map(id => c.pop(id).getBounds());
    c.click("Layouts");
    c.click("Design layout");
    const field = name => layoutField(c, name);
    assert.equal(manager(c).querySelectorAll(".vc-sw-slot-row input[type=number]").length, 8);
    c.input(field("Design name"), "Corner");
    c.input(field("Slot 2 display"), "1");
    const width = field("Slot 2 width percent");
    width.focus();
    c.input(width, "25");
    c.key("Enter", width);
    assert.equal(field("Slot 2 width percent").value, "25");
    assert.equal(c.doc.activeElement, width, "Enter leaves the next field one Tab away");
    const pin = field("Pin slot 2"), initial = pin.checked;
    c.click(pin);
    c.click("Templates and slots");
    assert.equal(field("Design name").value, "Corner");
    c.input(field("Selected slot"), "1");
    assert.equal(field("Slot display").value, "1");
    assert.equal(manager(c).querySelector('.vc-sw-assignment button[aria-pressed]').getAttribute("aria-pressed"), String(!initial));
    c.click("Percentages");
    assert.equal(field("Slot 2 width percent").value, "25");
    c.click("Save layout");
    assert.equal(c.report().layouts, 1);
    assert.deepEqual([screen, camera].map(id => c.pop(id).getBounds()), original);
});

test("Tear · editing one slot after a resolution change keeps the layout portable on one display", async t => {
    const c = await call(t);
    c.displays.splice(0, c.displays.length, display(70, 0, 0, [1920, 1080], 1));
    c.click("Find displays");
    await c.advance(1100);
    c.click("Layouts");
    c.click("Design layout");
    c.input(layoutField(c, "Design name"), "Pair");
    c.input(layoutField(c, "Template for display 1"), "Side by side");
    c.input(layoutField(c, "Selected slot"), "1");
    c.click("Pin", manager(c).querySelector(".vc-sw-assignment"));
    c.input(layoutField(c, "Selected slot"), "0");
    c.displays[0] = display(70, 0, 0, [2560, 1440], 1);
    c.click("Find displays");
    await c.advance(1100);
    const width = manager(c).querySelectorAll(".vc-sw-dimensions input")[2];
    assert.equal(width.valueAsNumber, 1280);
    width.focus();
    c.input(width, "1260");
    c.key("Enter", width);
    c.click("Save layout");
    c.click("Export");
    const code = layoutField(c, "Layout JSON").value;
    const { windows } = JSON.parse(code);
    assert.deepEqual(windows.map(w => w.display), [0, 0]);
    assert.deepEqual(windows.map(w => w.pin), [false, true]);
    assert.equal(windows[0].width, 1260 / 2560);
    c.click("Back");
    c.click("Import");
    c.input(layoutField(c, "Layout JSON"), code);
    c.click("Preview import");
    assert.ok(layoutField(c, "Design name"), layoutStatus(c));
});

test("simulated call · the design table clamps tiny slots and discards only the editor", async t => {
    const c = await call(t);
    c.click("Pop out");
    await c.advance(1500);
    c.click("Layouts");
    c.click("Design layout");
    for (const dimension of ["width", "height"]) {
        const field = layoutField(c, "Slot 1 " + dimension + " percent");
        field.focus();
        c.input(field, "0");
        c.key("Enter", field);
    }
    c.click("Templates and slots");
    const dimensions = manager(c).querySelectorAll(".vc-sw-dimensions input");
    assert.deepEqual([...dimensions].slice(2).map(input => input.valueAsNumber), [180, 100]);
    c.click("Percentages");
    c.click("Close layout editor");
    c.click("Discard and close");
    assert.ok(manager(c)?.querySelector(".vc-sw-builtins"), "The editor's X returns to Layouts");
    assert.equal(c.report().layouts, 0);
});

test("simulated call · percentage Escape returns to Layouts and protects an unfinished field", async t => {
    const c = await call(t);
    c.click("Pop out");
    await c.advance(1500);
    c.click("Layouts");
    c.click("Design layout");
    c.key("Escape", layoutField(c, "Design name"));
    assert.ok(manager(c)?.querySelector(".vc-sw-builtins"));
    c.click("Design layout");
    const width = layoutField(c, "Slot 1 width percent");
    width.focus();
    c.input(width, "37");
    c.key("Escape", width);
    c.click("Keep editing");
    assert.equal(layoutField(c, "Slot 1 width percent").value, "37");
    c.key("Escape", layoutField(c, "Design name"));
    c.click("Discard and close");
    assert.ok(manager(c)?.querySelector(".vc-sw-builtins"));
});

async function pixelEditor(t) {
    const c = await call(t);
    c.click("Pop out");
    await c.advance(1500);
    c.click("Layouts");
    c.click("Design layout");
    c.input(layoutField(c, "Design name"), "Desk");
    c.click("Save layout");
    c.click("Edit / rename");
    return { c, field: i => manager(c).querySelectorAll(".vc-sw-dimensions input")[i] };
}

test("simulated call · layouts and shortcuts never claim to be saved without storage", async t => {
    const c = await call(t, { storage: false });
    await popAll(c);
    c.click("Layouts");
    assert.match(layoutStatus(c), /^Local storage unavailable/);
    c.click("Design layout");
    c.input(layoutField(c, "Design name"), "Desk");
    c.click("Save layout");
    assert.equal(c.report().layouts, 1);
    assert.match(layoutStatus(c), /temporary until restart/);
});

test("simulated call · Enter previews a pixel value and keeps focus in its field", async t => {
    const { c, field } = await pixelEditor(t);
    field(2).focus();
    for (const [typed, shown] of [["900", 900], ["901.6", 902], ["12", 180], ["", 180]]) {
        c.input(field(2), typed);
        c.key("Enter", field(2));
        assert.ok(c.doc.activeElement === field(2), "Focus moved to " + c.doc.activeElement.id + " after " + typed);
        assert.equal(field(2).valueAsNumber, shown);
    }
});

test("simulated call · Escape protects an unfinished pixel value", async t => {
    const { c, field } = await pixelEditor(t);
    field(2).focus();
    c.input(field(2), "900");
    c.key("Escape", field(2));
    assert.ok(manager(c), "Escape closed the manager without asking");
    c.click("Keep editing");
    assert.equal(field(2).valueAsNumber, 900);
    c.click("Save changes");
    c.click("Edit / rename");
    assert.equal(field(2).valueAsNumber, 900);
    c.key("Escape", field(2));
    assert.ok(!manager(c), "An unchanged layout still closes directly");
});

test("simulated call · percentages outside the display use the nearest limit and still save", async t => {
    const c = await call(t, { shares: ["11", "12"] });
    c.click("Layouts");
    c.click("Design layout");
    c.input(layoutField(c, "Design name"), "Limits");
    c.input(layoutField(c, "Template for display 1"), "Side by side");
    c.click("Percentages");
    const field = dimension => layoutField(c, "Slot 1 " + dimension + " percent");
    function enter(dimension, value) {
        field(dimension).focus();
        c.input(field(dimension), value);
        c.key("Enter", field(dimension));
        const [left, top, width, height] = ["left", "top", "width", "height"].map(d => field(d).valueAsNumber);
        assert.ok(left >= 0 && top >= 0 && width > 0 && height > 0 && left + width <= 100.1 && top + height <= 100.1,
            dimension + " " + value + " left the display: " + [left, top, width, height]);
        return field(dimension).valueAsNumber;
    }
    assert.equal(enter("left", "150"), 50, "The right edge stops at the display");
    assert.equal(enter("left", ""), 50, "An empty value keeps the last one");
    assert.equal(enter("left", "-5"), 0);
    assert.equal(enter("height", "400"), 100);
    assert.equal(enter("top", "150"), 0, "A full-height slot has no room to move");
    const smallest = enter("width", "-20");
    assert.ok(smallest > 0 && smallest < 50, "Width stops at the smallest window");
    assert.equal(enter("width", "1e9"), 100);
    c.click("Save layout");
    assert.equal(c.report().layouts, 1, layoutStatus(c));
});

test("simulated call · percentage previews focus and reveal even the already selected slot", async t => {
    const c = await call(t, { shares: ["11", "12"] });
    await popAll(c);
    c.click("Layouts");
    c.click("Design layout");
    const revealed = [];
    c.doc.defaultView.HTMLElement.prototype.scrollIntoView = function () { revealed.push(this); };
    for (const i of [0, 1]) {
        const previews = manager(c).querySelectorAll(".vc-sw-preview button");
        c.click([...previews].find(button => button.ariaLabel.startsWith("Slot " + (i + 1) + " ·")));
        const selected = layoutField(c, "Selected slot");
        assert.equal(selected.value, String(i));
        assert.ok(revealed.at(-1) === selected.closest(".vc-sw-assignment"), "Reveal slot " + i);
        assert.ok(c.doc.activeElement === selected, "Focus slot " + i);
        c.click("Percentages");
        assert.ok(c.doc.activeElement === layoutField(c, "Design name"), "Focus the percentage editor");
    }
});

test("simulated call · a scroll promise is never treated as layout editor cleanup", async t => {
    const c = await call(t, { shares: ["11", "12"], cameras: [camera] });
    const field = label => manager(c).querySelector('[aria-label="' + label + '"]');
    const revealed = [];
    c.doc.defaultView.HTMLElement.prototype.scrollIntoView = async function ({ block }) {
        revealed.push([this.querySelector("strong")?.textContent, block]);
    };
    c.click("Layouts");
    c.click("Design layout");
    c.click("Add custom slot");
    c.click("Add custom slot");
    assert.equal(field("Selected slot").value, "1");
    c.input(field("Selected slot"), "0");
    assert.match(revealed.at(-1)[0], /Slot 1/);
    assert.ok(revealed.every(([, block]) => block === "nearest"));
    c.click("Remove slot");
    c.click("Streams");
    c.click("Layouts");
    assert.equal(field("Selected slot").options.length, 1);
    c.click("Cancel");
    assert.equal(c.report().layouts, 0);
    c.click("Design layout");
    c.input(field("Design name"), "Two windows");
    c.input(field("Template for display 1"), "Side by side");
    c.input(field("Selected slot"), "1");
    c.click("Save layout");
    assert.equal(c.report().layouts, 1);
    assert.match(manager(c).textContent, /Two windows.*2 windows/);
});

test("simulated call · custom slots fill free quarters on the selected display and reuse gaps", async t => {
    const c = await call(t);
    c.click("Find displays");
    await c.advance(1100);
    c.click("Layouts");
    c.click("Design layout");
    const field = label => manager(c).querySelector('[aria-label="' + label + '"]');
    const positions = i => {
        const display = field("Template for display " + (i + 1)).parentElement;
        return [...display.querySelectorAll(".vc-sw-preview button")].map(({ style }) =>
            [Math.round(parseFloat(style.left)), Math.round(parseFloat(style.top))]);
    };
    for (let i = 0; i < 4; i++) c.click("Add custom slot");
    assert.deepEqual(positions(0), [[0, 0], [50, 0], [0, 50], [50, 50]]);
    c.click("Add custom slot");
    assert.equal(field("Selected slot").options.length, 4);
    assert.match(layoutStatus(c), /No room on this display/);
    c.input(field("Selected slot"), "1");
    c.click("Remove slot");
    c.click("Add custom slot");
    assert.deepEqual(positions(0).at(-1), [50, 0]);
    c.input(field("Slot display"), "1");
    c.click("Add custom slot");
    assert.deepEqual(positions(1), [[50, 0], [0, 0]]);
    assert.equal(positions(0).length, 3);
});

async function fullDraft(t) {
    const c = await call(t);
    c.click("Find displays");
    await c.advance(1100);
    c.click("Layouts");
    c.click("Design layout");
    for (let i = 0; i < 5; i++) c.click("Add custom slot");
    assert.match(layoutStatus(c), /No room on this display/);
    return c;
}

test("simulated call · freeing a quarter retires the full display warning", async t => {
    const c = await fullDraft(t);
    const count = () => manager(c).querySelectorAll(".vc-sw-preview button").length;
    c.input(manager(c).querySelector('[aria-label="Selected slot"]'), "0");
    c.click("Remove slot");
    assert.equal(count(), 3);
    assert.doesNotMatch(layoutStatus(c), /No room/);
    c.click("Add custom slot");
    assert.equal(count(), 4);
    c.click("Cancel");
    c.click("Streams");
    await c.advance(1000);
    assert.doesNotMatch(layoutStatus(c), /No room/);
});

for (const action of ["Cancel", "Streams", "Remove slot"]) {
    test("simulated call · dismiss the slot warning on " + action, async t => {
        const c = await fullDraft(t);
        c.click(action);
        assert.doesNotMatch(layoutStatus(c), /No room/);
        if (action === "Streams") {
            c.click("Layouts");
            assert.equal(manager(c).querySelectorAll(".vc-sw-preview button").length, 4);
            assert.doesNotMatch(layoutStatus(c), /No room/);
        }
    });
}

test("simulated call · editing slots leaves newer display feedback visible", async t => {
    const c = await fullDraft(t);
    c.click("Find displays");
    await c.advance(1100);
    c.click("Remove slot");
    c.click("Cancel");
    assert.match(layoutStatus(c), /Detected \d+ desktop displays/);
});

test("simulated call · deleting the last layout replaces its save confirmation", async t => {
    const c = await call(t);
    c.click("Layouts");
    c.click("Design layout");
    c.input(manager(c).querySelector('[aria-label="Design name"]'), "Split");
    c.input(manager(c).querySelector('[aria-label="Template for display 1"]'), "Side by side");
    c.click("Save layout");
    assert.match(layoutStatus(c), /Layout saved/);
    assert.ok(manager(c).querySelector(".vc-sw-custom").open, "Show the new layout after leaving the editor");
    assert.equal(c.report().layouts, 1);
    c.click("Delete");
    c.click("Cancel");
    assert.equal(c.report().layouts, 1);
    assert.doesNotMatch(layoutStatus(c), /deleted/);
    c.click("Delete");
    c.click("Delete layout");
    await c.advance(1000);
    assert.equal(c.report().layouts, 0);
    assert.equal(layoutStatus(c), "Layout deleted.");
});

test("simulated call · selected layout slot identifies owner and display beside its controls", async t => {
    const c = await call(t);
    c.click("Layouts");
    c.click("Design layout");
    const pane = manager(c).querySelector("section");
    const select = pane.querySelector('[aria-label="Template for display 1"]');
    c.input(select, "Side by side");
    assert.equal(select.selectedOptions[0].textContent, "Change template…");
    const revealed = [];
    pane.ownerDocument.defaultView.HTMLElement.prototype.scrollIntoView = function (options) {
        revealed.push([this.querySelector("strong")?.textContent, options.block]);
    };
    c.click(pane.querySelectorAll(".vc-sw-preview button")[1]);
    const assignment = pane.querySelector('[aria-label="Assign stream"]').closest(".vc-sw-card");
    assert.match(assignment.querySelector("strong").textContent, /Slot 2.*Display 1.*Any stream/);
    c.input(assignment.querySelector('[aria-label="Assign stream"]'), "11");
    assert.match(assignment.querySelector("strong").textContent, /Slot 2.*Display 1.*Stream 11/);
    c.click("Pin", assignment);
    assert.match(pane.querySelector('.vc-sw-preview [aria-pressed="true"]').textContent, /Pinned/);
    assert.ok(assignment.querySelector('details:not([open]) input[type="number"]'));
    c.input(pane.querySelector('[aria-label="Selected slot"]'), "0");
    assert.match(revealed[0][0], /Slot 2.*Display 1/);
    assert.match(revealed.at(-1)[0], /Slot 1.*Display 1/);
    assert.ok(revealed.every(([, block]) => block === "nearest"));
});

for (const singleReturn of [false, true]) for (const delay of [4650, 4651, 5000]) {
    test("simulated call · third opening during Tile, return one=" + singleReturn + ", " + delay + " ms", async t => {
        const c = await call(t, { shares: ["11", "12"] });
        c.displays.splice(0, c.displays.length, display(70, 0, 0, [2560, 1392], 1));
        c.state.destination = c.displays[0];
        c.settings({ autoTile: false, remember: false, aspect: false });
        c.click("Find displays");
        await c.advance(950);
        c.click("Pop out all");
        await c.advance(5300);
        c.watch("13");
        await c.advance(300);
        c.state.openDelay = delay;
        c.click("Pop out", c.card(share("13")));
        await c.advance(80);
        c.click("Tile windows");
        await c.advance(140);
        if (singleReturn) c.click("Return", c.card(share("12")));
        await c.advance(9000);
        if (singleReturn) assert.equal(c.pop(share("12")), undefined);
        assert.equal(c.windows.size, singleReturn ? 2 : 3, JSON.stringify(c.state.notifications));
        const frames = [...c.windows.values()].map(w => w.getBounds()).sort((a,b) => a.y-b.y || a.x-b.x);
        assert.deepEqual(frames.map(({ x, y, width, height }) => [x, y, width, height]), singleReturn
            ? [[0, 0, 1280, 1392], [1280, 0, 1280, 1392]]
            : [[0, 0, 1280, 696], [1280, 0, 1280, 696], [0, 696, 2560, 696]]);
        assert.deepEqual(c.state.notifications, []);
    });
}

for (const dx of [0, 25]) test("simulated call · resize on second attachment after moving the share by " + dx + " DIP", async t => {
    const c = await call(t, { cameras: ["11"] });
    c.settings({ snap: true, autoTile: false, aspect: true, eco: true });
    c.click("Pop out all");
    await c.advance(3000);
    const stream = c.pop(share("11")), cam = c.pop("11");
    stream.setBounds({ x: 240, y: 160, width: 550, height: 413 });
    cam.setBounds({ x: 1140, y: 400, width: 320, height: 240 });
    await c.advance(3500);
    cam.dragTo(243, 161);
    assert.ok(follows(cam, stream));
    await c.advance(950);
    cam.setBounds({ ...cam.getBounds(), width: 320 });
    await c.advance(8000);
    assert.deepEqual(cam.getBounds(), { x: 240, y: 160, width: 320, height: 240 });
    cam.dragTo(1140, 400);
    if (dx) stream.w.moveTo(240 + dx, 160);
    await c.advance(4500);
    cam.dragTo(243 + dx, 161);
    assert.ok(follows(cam, stream));
    await c.advance(700);
    for (let i = 1; i <= 5; i++) {
        cam.setBounds({ ...cam.getBounds(), width: 220 + 20 * i });
        await c.advance(50);
    }
    assert.ok(!follows(cam, stream));
    await c.advance(8000);
    assert.deepEqual(cam.getBounds(), { x: 240 + dx, y: 160, width: 320, height: 240 });
});

for (const floating of [false, true]) for (const gap of [1499, 1501]) {
    test("simulated call · native drag resumes after " + gap + " ms with floating=" + floating, async t => {
        const c = await call(t);
        c.settings({ borderless: true, compactBar: true, floating });
        c.click("Pop out");
        await c.advance(4000);
        const pop = c.pop(share("11")), grip = pop.doc.getElementById("vc-stream-windows-grip");
        pop.doc.hasFocus = () => true;
        c.pointer(pop.doc.body, "pointermove");
        pop.w.moveTo(100, 125);
        await c.advance(100);
        assert.equal(grip.dataset.swIdle, "false");
        await c.advance(gap);
        // Windows can consume DOM pointer events while moving the window.
        for (let i = 1; i <= 10; i++) {
            pop.w.moveTo(100 + i * 4, 125 + i * 2);
            await c.advance(50);
        }
        assert.equal(grip.dataset.swIdle, "false", "The grip should be visible during renewed movement");
        await c.advance(1600);
        assert.equal(grip.dataset.swIdle, "true");
    });
}

for (const title of [false, true]) test("simulated call · retain the fallback grip only when needed, native title=" + title, async t => {
    const c = await call(t);
    c.settings({ borderless: true, compactBar: false, floating: false });
    c.click("Pop out");
    await c.advance(2000);
    const pop = c.pop(share("11"));
    if (title) pop.doc.querySelector("[data-popout-root]").insertAdjacentHTML("afterbegin",
        '<div class="popout_test"><div class="titleBar_test"></div></div>');
    await c.advance(3000);
    const grip = pop.doc.getElementById("vc-stream-windows-grip");
    assert.equal(pop.w.getComputedStyle(grip).display, title ? "none" : "grid");
    const original = pop.w.setTimeout;
    let ticks = 0;
    pop.w.setTimeout = (fn, delay) => {
        if (delay === 100) ticks++;
        return original(fn, delay);
    };
    c.pointer(pop.doc.querySelector("video"), "pointermove");
    if (!title) assert.equal(grip.dataset.swIdle, "false");
    await c.advance(1500);
    if (title) assert.equal(ticks, 0, "Hidden grip should not poll position");
    else {
        assert.ok(ticks > 0, "Visible grip should observe native movement");
        assert.equal(grip.dataset.swIdle, "true");
    }
});

for (const scale of [1.25, 1.5]) test("simulated call · fractional camera frame rounds one DIP wider than its content at " + scale, async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.displays[0] = display(70, 0, 0, [2880, 1620], scale);
    cam.dragTo(1120, 780);
    const set = cam.setBounds;
    cam.setBounds = box => set({ ...box, width: box.width + 3, height: box.height + 1 });
    cam.getContentBounds = () => ({ ...cam.getBounds(), width: cam.getBounds().width - 1 });
    stream.getContentBounds = stream.getBounds;
    for (const x of [200, 260, 300]) {
        stream.setBounds({ ...stream.getBounds(), x });
        await c.advance(500);
        const b = cam.getContentBounds();
        assert.equal(b.x + b.width, x + 1200);
        assert.equal(b.y + b.height, 960);
        assert.equal(b.width, 322);
    }
});

test("simulated call · round a fractional-scale camera back into its corner without cumulative growth", async t => {
    const { c, stream, cam } = await cameraPair(t);
    cam.dragTo(1120, 780);
    const write = cam.setBounds;
    cam.setBounds = bounds => write({ ...bounds, width: bounds.width + 2, height: bounds.height + 1 });
    for (const x of [200, 260, 340]) {
        stream.setBounds({ ...stream.getBounds(), x });
        await c.advance(500);
        const b = cam.getBounds();
        assert.equal(b.x + b.width, x + 1200);
        assert.equal(b.y + b.height, 960);
        assert.equal(b.width, 322);
        assert.equal(b.height, 181);
    }
});

// Electron 44 on the left 125% display. At x = -832 and -833 the reported
// widths differ, but Windows paints the same right edge at both positions.
test("simulated call · framed 125% camera stays inside the painted share edge", async t => {
    const c = await call(t, { cameras: [camera] });
    c.displays[1] = display(41, -2048, 0, [2560, 1380], 1.25);
    c.settings({ snap: true, autoTile: false, aspect: false });
    await popAll(c);
    const stream = c.pop(screen), cam = c.pop(camera);
    stream.setBounds({ x: 240, y: 160, width: 1200, height: 800 });
    cam.setBounds({ x: 1510, y: 400, width: 260, height: 160 });
    await c.advance(1800);
    cam.dragTo(1180, 800);
    await c.advance(350);
    // Requested x, outer width, content width and measured physical right edge.
    const readings = new Map([
        [-831, [262, 247, -721]], [-832, [260, 246, -723]], [-833, [261, 247, -723]],
        [-834, [262, 247, -725]], [-835, [262, 247, -726]]
    ]);
    const set = cam.setBounds;
    cam.setBounds = rect => set({ ...rect, width: readings.get(rect.x)?.[0] ?? rect.width });
    const content = (win, width) => ({ x: win.w.screenX + 7, y: win.w.screenY + 30, width, height: win.w.outerHeight - 37 });
    cam.getContentBounds = () => content(cam, readings.get(cam.w.screenX)?.[1]);
    // Captured outer and content sizes for 900, 901, 902 and 899 DIP requests.
    for (const [x, width, inner, edge] of [
        [-1474, 902, 887, -725], [-1474, 903, 888, -724], [-1475, 904, 888, -724], [-1473, 901, 886, -724]
    ]) {
        stream.getContentBounds = () => content(stream, inner);
        stream.setBounds({ x, y: 252, width, height: 600 });
        await c.advance(500);
        const painted = readings.get(cam.w.screenX)?.[2];
        assert.ok(Math.abs(painted - edge) <= 1, `Camera edge ${painted}, share edge ${edge}`);
        assert.equal(cam.w.screenY, 692);
    }
});

test("simulated call · keep an already small snapped camera at its input size", async t => {
    const c = await call(t, { cameras: ["11"] });
    c.settings({ snap: true, autoTile: false });
    c.click("Pop out all");
    await c.advance(1800);
    const stream = c.pop(share("11")), cam = c.pop("11");
    cam.getMinimumSize = () => [0, 0];
    stream.setBounds({ x: 240, y: 160, width: 1200, height: 800 });
    cam.setBounds({ x: 1600, y: 400, width: 160, height: 90 });
    await c.advance(2500);
    cam.dragTo(243, 161);
    await c.advance(2000);
    assert.ok(follows(cam, stream));
    assert.deepEqual(cam.getBounds(), { x: 240, y: 160, width: 160, height: 90 });
});

for (const readWhileFullscreen of [false, true]) test("simulated call · keep the same painted rectangle on fullscreen exit, snapshot=" + readWhileFullscreen, async t => {
    const c = await call(t);
    const d = display(70, 0, 0, [2560, 1392], 1);
    c.displays.splice(0, c.displays.length, d);
    c.state.destination = d;
    c.click("Pop out");
    await c.advance(2000);
    const w = c.pop(share("11")), key = w.webContents.mainFrame.name;
    w.getContentBounds = w.getBounds;
    const api = c.desk.helper;
    assert.ok(await api.split(key, w.id, d.id, "left"));
    const cell = { left: 0, top: 0, width: 1280, height: 1392 };
    const current = async () => (await api.snapshot([key])).windows[0].area;
    assert.deepEqual(await current(), cell);
    const original = w.getBounds();
    w.setFullScreen(true);
    w.setBounds({ x: 0, y: 0, width: 2560, height: 1440 });
    if (readWhileFullscreen) await current();
    w.setFullScreen(false);
    w.setBounds(original);
    assert.deepEqual(w.getBounds(), original);
    assert.deepEqual(await current(), cell);
});

function framedInsets(win) {
    win.getContentBounds = () => {
        const { x, y, width, height } = win.getBounds();
        const side = x < 0 ? 7 : 8;
        return { x: x + side, y: y + 32, width: width - 2 * side, height: height - 32 - side };
    };
}

async function framedDisplays(t, scale) {
    const { c, cam } = await cameraPair(t);
    const home = display(70, 0, 0, [2560, 1392], 1);
    const source = display(41, -2560, 0, [2560 * scale, 1392 * scale], scale);
    c.displays.splice(0, c.displays.length, home, source);
    cam.setBounds({ x: -900, y: 80, width: 500, height: 320 });
    framedInsets(cam);
    return { c, cam, api: c.desk.helper, key: windowKey(camera), home, source };
}

// Windows can size the first cross-display write using the previous DPI.
function scaleFirstWrite(win, leftScale) {
    const set = win.setBounds;
    const scale = x => x < 0 ? leftScale : 1;
    win.setBounds = rect => {
        const ratio = scale(win.getBounds().x) / scale(rect.x);
        set({ ...rect, width: Math.round(rect.width * ratio), height: Math.round(rect.height * ratio) });
    };
}

for (const scale of [1.75, 2]) test("simulated call · framed split reads the destination inset after moving from " + scale, async t => {
    const { cam, api, key, home } = await framedDisplays(t, scale);
    assert.ok(await api.split(key, cam.id, home.id, "right"));
    assert.deepEqual(cam.getBounds(), { x: 1273, y: 0, width: 1294, height: 1399 });
    const snap = await api.snapshot([key]);
    assert.deepEqual(snap.windows[0].area, { left: 1280, top: 0, width: 1280, height: 1392 });
});

for (const maximized of [false, true]) test("simulated call · a smaller destination inset restores a rejected tile, maximized=" + maximized, async t => {
    const { cam, api, key, home, source } = await framedDisplays(t, 1.75);
    assert.ok(await api.split(key, cam.id, home.id, "right"));
    cam.getMinimumSize = () => [1293, 100];
    const before = cam.getBounds();
    let full = maximized;
    cam.isMaximized = () => full;
    cam.getNormalBounds = cam.getBounds;
    cam.unmaximize = () => { full = false; };
    cam.maximize = () => { full = true; };
    scaleFirstWrite(cam, 1.75);
    assert.equal(await api.split(key, cam.id, source.id, "left"), false);
    assert.equal(cam.isMaximized(), maximized);
    assert.deepEqual(cam.getNormalBounds(), before);
    const snap = await api.snapshot([key]);
    assert.deepEqual(snap.windows[0].area, { left: 1280, top: 0, width: 1280, height: 1392 });
});

test("simulated call · a rejected split with equal reported scales preserves the restore-down size", async t => {
    const { cam, api, key, home, source } = await framedDisplays(t, 1);
    cam.setBounds({ x: 240, y: 160, width: 1400, height: 800 });
    const normal = cam.getBounds();
    let full = true;
    cam.isMaximized = () => full;
    cam.getNormalBounds = cam.getBounds;
    cam.getBounds = () => full ? home.workArea : cam.getNormalBounds();
    cam.unmaximize = () => { full = false; };
    cam.maximize = () => { full = true; };
    cam.getMinimumSize = () => [1293, 100];
    // Windows doubles the first write despite Electron reporting 1× on both displays.
    scaleFirstWrite(cam, 0.5);
    assert.equal(await api.split(key, cam.id, source.id, "left"), false);
    assert.ok(cam.isMaximized());
    assert.deepEqual(cam.getNormalBounds(), normal);
});

for (const scale of [1.75, 2]) test("simulated call · splitting a share at " + scale + "× and back preserves the camera size and corner", async t => {
    const { c, cam, api, home, source } = await framedDisplays(t, scale);
    const stream = c.pop(screen);
    framedInsets(stream);
    cam.setBounds({ x: 1610, y: 400, width: 320, height: 180 });
    cam.dragTo(1120, 780);
    assert.ok(follows(cam, stream));
    scaleFirstWrite(stream, scale);
    scaleFirstWrite(cam, scale);
    for (const dest of [source, home]) {
        assert.ok(await api.split(windowKey(screen), stream.id, dest.id, "right"));
        const { x, y, width, height } = stream.getBounds();
        assert.deepEqual(cam.getBounds(), { x: x + width - 320, y: y + height - 180, width: 320, height: 180 });
        assert.ok(follows(cam, stream));
    }
});

for (const [video, equalScale] of [[camera], [screen], [camera, true]]) test("simulated call · a rejected split keeps the camera attached when moving "
    + video + (equalScale ? " with equal reported scales" : ""), async t => {
    const { c, cam, api, source } = await framedDisplays(t, 1.75);
    const stream = c.pop(screen), moving = c.pop(video), key = windowKey(video);
    framedInsets(stream);
    c.click("Pin", c.card(screen));
    await c.advance(700);
    Object.assign(source, display(source.id, -640, 0, [1120, 840], 1.75));
    cam.getMinimumSize = () => [350, 100];
    moving.getMinimumSize = () => [333, 100];
    cam.setBounds({ x: 1610, y: 400, width: 380, height: 210 });
    cam.dragTo(240, 160);
    assert.ok(follows(cam, stream) && cam.pinned);
    if (equalScale) {
        source.scaleFactor = 1;
        scaleFirstWrite(moving, 0.5);
    }
    assert.equal(await api.split(key, moving.id, source.id, "left"), false);
    assert.ok(follows(cam, stream) && cam.pinned);
    moving.getMinimumSize = () => [180, 100];
    assert.ok(await api.split(key, moving.id, source.id, "left"));
    assert.ok(!follows(cam, stream) && !cam.pinned);
});

test("simulated call · thin frameless popouts do not reserve a nonexistent painted border", async t => {
    const c = await call(t, { shares: ["11", "12"] });
    const d = display(70, 0, 0, [2560, 1392], 1);
    c.displays.splice(0, c.displays.length, d);
    c.state.destination = d;
    c.click("Pop out all");
    await c.advance(6000);
    const pair = [...c.windows.values()];
    for (const w of pair) {
        w.getContentBounds = w.getBounds;
        const key = w.webContents.mainFrame.name;
        const side = pair.indexOf(w) ? "right" : "left";
        assert.ok(await c.desk.helper.split(key, w.id, d.id, side, false));
    }
    assert.deepEqual(pair.map(w => w.getBounds()), [
        { x: 0, y: 0, width: 1280, height: 1392 }, { x: 1280, y: 0, width: 1280, height: 1392 }
    ]);
});

test("simulated call · closing a snapped share is safe even when close is vetoed or bypassed", async t => {
    const { stream, cam } = await cameraPair(t);
    cam.dragTo(240, 160);
    stream.emit("close", { defaultPrevented: true });
    stream.w.moveTo(300, 240);
    assert.equal(cam.getBounds().x, 300, "The camera still follows after a veto");
    assert.equal(cam.getParentWindow(), null, "An owned window would be destroyed with its owner");
    stream.emit("closed");
    stream.w.moveTo(400, 240);
    assert.equal(cam.getBounds().x, 300);
});

for (const code of ["KeyM", ""]) test("simulated call · Ctrl+Alt+M with " + (code || "no physical code"), async t => {
    const c = await call(t);
    c.close();
    await c.advance(1300);
    const press = (target, extra) => target.dispatchEvent(new c.doc.defaultView.KeyboardEvent("keydown", {
        code, key: "m", ctrlKey: true, altKey: true, bubbles: true, cancelable: true, ...extra
    }));
    const input = c.doc.body.appendChild(c.doc.createElement("input"));
    press(input);
    press(c.doc.body, { isComposing: true });
    press(c.doc.body, { repeat: true });
    press(c.doc.body, { code: "KeyZ" });
    await c.advance(200);
    assert.ok(!manager(c));
    press(c.doc.body);
    await c.advance(200);
    assert.ok(manager(c));
});

test("simulated call · manager rises over pinned popouts and releases its temporary priority", async t => {
    const { c, cam } = await cameraPair(t);
    c.close();
    c.settings({ floating: true });
    await c.advance(500);
    cam.pinned = true;
    const main = c.desk.host;
    main.minimized = true;
    c.key("KeyM");
    await c.advance(600);
    assert.ok(main.focused && !main.minimized && main.pinned);
    assert.ok(cam.pinned);
    main.emit("blur");
    assert.equal(main.pinned, false);
    c.key("KeyM");
    await c.advance(300);
    assert.ok(main.pinned);
    c.close();
    assert.equal(main.pinned, false);
    assert.ok(cam.pinned);
    main.pinned = true;
    c.key("KeyM");
    c.close();
    assert.ok(main.pinned, "The host’s existing pin is not ours");
});

for (const floating of [false, true]) test("simulated call · refocus an open manager above two pins, floating=" + floating, async t => {
    const { c, stream, cam } = await cameraPair(t);
    const host = c.desk.host;
    c.settings({ floating });
    c.click("Pin", c.card(screen));
    c.click("Pin", c.card(camera));
    await c.advance(1800);
    assert.ok(host.pinned);
    for (let i = 0; i < 2; i++) {
        host.focused = false;
        host.emit("blur");
        await c.advance(1200);
        assert.ok(!host.pinned && !host.focused && stream.pinned && cam.pinned);
        host.focused = true;
        host.emit("focus");
        await c.advance(2100);
        assert.ok(host.pinned, "The existing manager should be reachable on refocus");
    }
    c.click(launcher(stream.doc));
    await c.advance();
    assert.ok(host.pinned);
    c.close();
    host.emit("focus");
    await c.advance(1200);
    assert.ok(!host.pinned && stream.pinned && cam.pinned);
    assert.ok(c.pop(screen) === stream && c.pop(camera) === cam && stream.isVisible() && cam.isVisible());
    assert.equal(host.listenerCount("focus"), 0);
});

test("simulated call · a lost explicit pin is recovered after placement, unpin wins", async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.click("Pin", c.card(screen));
    await c.advance(800);
    assert.ok(stream.pinned);
    stream.pinned = false;
    c.click("Tile windows");
    await c.advance(3500);
    assert.ok(stream.pinned && !cam.pinned);
    c.click("Unpin", c.card(screen));
    await c.advance(3500);
    assert.ok(!stream.pinned);
});

for (const stale of [false, true]) test("simulated call · a watched share survives a camera drag and a missing RTC row, stale flag=" + stale, async t => {
    const { c, stream, cam } = await cameraPair(t);
    cam.dragTo(244, 160);
    c.state.missingParticipant = screen;
    c.change();
    await c.advance(1700);
    assert.ok(!stream.isDestroyed() && follows(cam, stream));
    assert.ok(c.card(screen));
    stream.w.closed = true;
    stream.emit("closed");
    c.windows.delete(windowKey(screen));
    if (!stale) c.popped.delete(screen);
    c.change();
    await c.advance(6200);
    assert.ok(!cam.isDestroyed());
    c.click("Pop out", c.card(screen));
    await c.advance(1800);
    assert.ok(c.pop(screen) && c.pop(screen) !== stream);
    assert.equal(c.pop(camera), cam);
    c.states.delete("11");
    c.change();
    await c.advance(2000);
    assert.throws(() => c.card(screen), /Missing card/);
    assert.ok(c.card(camera));
});

for (const delay of [700, 4800, 5200, 9500]) test("simulated call · late external close releases the RTC flag without touching the webcam at " + delay, async t => {
    const { c, stream, cam } = await cameraPair(t);
    cam.dragTo(240, 160);
    c.state.missingParticipant = screen;
    c.windows.delete(windowKey(screen));
    c.change();
    await c.advance(delay);
    assert.ok(c.popped.has(screen), "Do not return a live window");
    stream.w.closed = true;
    stream.emit("closed");
    await c.advance(6200);
    assert.ok(!c.popped.has(screen));
    assert.ok(c.popped.has(camera));
    c.click("Pop out", c.card(screen));
    await c.advance(1800);
    assert.ok(c.pop(screen) && c.pop(screen) !== stream);
    assert.equal(c.pop(camera), cam);
});

for (const gap of ["at close", "while waiting", "between slow scans", "ended"]) test("simulated call · temporary share lookup gap " + gap, async t => {
    const { c, stream, cam } = await cameraPair(t);
    const slow = gap === "between slow scans";
    if (slow) c.settings({ eco: true });
    c.close();
    c.windows.delete(windowKey(screen));
    stream.w.closed = true;
    stream.emit("closed");
    if (gap === "while waiting") {
        c.change();
        await c.advance(2600);
    }
    c.states.delete("11");
    c.change();
    await c.advance(gap === "ended" ? 8000 : slow ? 4950 : 1500);
    assert.ok(c.popped.has(screen), "Never return an unwatched share");
    c.states.set("11", "ACTIVE");
    if (!slow) c.change(); // Otherwise the next poll first sees the row after the deadline.
    await c.advance(6500);
    assert.equal(c.popped.has(screen), gap === "ended");
    assert.equal(c.pop(camera), cam);
    assert.ok(c.popped.has(camera));
});

// A watch can restart before the first scan or between two slow status polls.
// At zero delay, let Electron deliver the old close after the new watch.
async function restartWatch(t, gap, autoOpen) {
    const { c, stream, cam } = await cameraPair(t);
    c.settings({ eco: true, autoOpen });
    c.windows.delete(windowKey(screen));
    c.states.delete("11");
    const close = () => {
        stream.w.closed = true;
        stream.emit("closed");
    };
    if (gap) close();
    c.change();
    await c.advance(gap);
    assert.ok(c.popped.has(screen));
    c.watch("11");
    if (!gap) {
        await c.advance(500);
        assert.equal(c.pop(screen), undefined, "Wait for the original window to close");
        close();
    }
    return { c, stream, cam };
}

for (const gap of [0, 55, 5350, 5700, 6700]) test("simulated call · fresh watch after " + gap + " ms must not receive the old Return", async t => {
    const { c, stream, cam } = await restartWatch(t, gap, false);
    await c.advance(6500);
    assert.ok(c.popped.has(screen), "The old window dispatched Return against the fresh watch");
    assert.equal(c.pop(camera), cam);
    assert.equal(c.report().opening, 0);
    c.click("Pop out", c.card(screen));
    await c.advance(1800);
    assert.ok(c.pop(screen) && c.pop(screen) !== stream);
});

for (const gap of [0, 55, 1000, 5350]) test("simulated call · auto-open a fresh watch after " + gap + " ms with a stale RTC flag", async t => {
    const { c, stream, cam } = await restartWatch(t, gap, true);
    await c.advance(2500);
    const replacement = c.pop(screen);
    assert.ok(replacement && replacement !== stream);
    await c.advance(6500);
    assert.equal(c.pop(screen), replacement);
    assert.ok(c.popped.has(screen));
    assert.equal(c.pop(camera), cam);
});

for (const delay of [60, 360, 6300]) test("simulated call · old popout still in the store for " + delay + " ms after watch", async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.settings({ eco: true });
    c.states.delete("11");
    c.change();
    c.watch("11");
    await c.advance(delay);
    c.windows.delete(windowKey(screen));
    stream.w.closed = true;
    stream.emit("closed");
    c.change();
    await c.advance(7000);
    assert.equal(c.popped.has(screen), delay < 5000, "Only an established window should return its own watch");
    assert.equal(c.pop(camera), cam);
});

for (const delay of [360, 1000, 2500, 6300]) test("simulated call · auto-open waits for a listed popout to close at " + delay + " ms", async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.settings({ eco: true, autoOpen: true });
    c.watch("11");
    await c.advance(delay);
    assert.equal(c.pop(screen), stream);
    c.windows.delete(windowKey(screen));
    stream.w.closed = true;
    stream.emit("closed");
    c.change();
    await c.advance(2400);
    const next = c.pop(screen);
    if (delay < 5000) assert.ok(next && next !== stream);
    else assert.equal(next, undefined, "Closing an established popout must not reopen it");
    await c.advance(6500);
    assert.equal(c.pop(screen), next);
    assert.equal(c.popped.has(screen), !!next);
    assert.equal(c.pop(camera), cam);
});

test("simulated call · Return all during a rewatch cancels retries while the old popout is still listed", async t => {
    const { c } = await cameraPair(t);
    c.settings({ eco: true, autoOpen: true });
    c.watch("11");
    await c.advance(1200);
    c.click("Return all");
    await c.advance(9000);
    assert.equal(c.windows.size, 0);
    assert.equal(c.report().opening, 0);
});

test("simulated call · a replacement popout does not inherit the old watch's protection", async t => {
    const { c, stream } = await cameraPair(t);
    c.watch("11");
    stream.w.closed = true;
    stream.emit("closed");
    const next = c.desk.open(windowKey(screen), c.state.destination);
    c.change();
    await c.advance(800);
    assert.equal(c.pop(screen), next);
    c.windows.delete(windowKey(screen));
    next.w.closed = true;
    next.emit("closed");
    c.change();
    await c.advance(7000);
    assert.equal(c.popped.has(screen), false);
});

test("simulated call · Return all cancels a fresh watch waiting for the old window to close", async t => {
    const { c } = await restartWatch(t, 0, true);
    c.click("Return all");
    await c.advance(9000);
    assert.equal(c.pop(screen), undefined);
    assert.equal(c.report().opening, 0);
});

for (const [gap, closeAt] of [[1490, 0], [7200, 0], [7200, 5900], [7200, 7100], [7200, 7600]]) {
    test("simulated call · stale Opening after a gap of " + gap + " and close at " + closeAt, async t => {
        const { c, stream, cam } = await cameraPair(t);
        c.windows.delete(windowKey(screen));
        c.states.delete("11");
        c.change();
        stream.w.setTimeout(() => {
            stream.w.closed = true;
            stream.emit("closed");
        }, closeAt);
        await c.advance(gap);
        assert.ok(c.popped.has(screen), "Never return a share while its watch is absent");
        c.states.set("11", "ACTIVE");
        c.change();
        await c.advance(12000);
        const row = c.card(screen);
        assert.equal(c.report().opening, 0);
        if (gap > 5000) assert.ok(c.popped.has(screen), "Never return a new connection after a long gap");
        assert.ok(!row.textContent.includes("Opening") && !action(row, "Pop out").disabled);
        c.click("Pop out", row);
        await c.advance(1800);
        assert.ok(c.pop(screen) && c.pop(screen) !== stream);
        assert.equal(c.pop(camera), cam);
    });
}

test("simulated call · Discord pins a camera immediately after snapping it", async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.click("Pin", c.card(screen));
    await c.advance(700);
    cam.dragTo(240, 160);
    assert.ok(stream.pinned && cam.pinned);
    c.discordPin(camera, true);
    await c.advance(400);
    cam.dragTo(1640, 420);
    assert.ok(cam.pinned);
});

for (const outcome of ["close", "replace", "leave"]) test("simulated call · missing share window with the manager closed · " + outcome, async t => {
    const c = await call(t);
    await popAll(c);
    const original = c.pop(screen);
    c.close();
    c.windows.delete(windowKey(screen));
    c.change();
    await c.advance(6500);
    assert.ok(c.popped.has(screen));
    if (outcome === "replace") c.desk.open(windowKey(screen), c.state.destination);
    if (outcome === "leave") c.state.channel = "8";
    c.change();
    await c.advance(800);
    original.w.closed = true;
    original.emit("closed");
    // No more Discord events, camera windows or open manager to drive recovery.
    await c.advance(3500);
    assert.equal(c.popped.has(screen), outcome !== "close");
    if (outcome === "replace") assert.ok(c.pop(screen) && !c.pop(screen).isDestroyed());
});

for (const end of ["snap", "away", "resize", "unpin", "close", "disable", "explicit"])
    test("simulated call · a borrowed pin protects the camera throughout a gesture · " + end, async t => {
        const { c, stream, cam } = await cameraPair(t);
        c.click("Pin", c.card(screen));
        await c.advance(700);
        cam.dragTo(240, 160);
        assert.ok(cam.pinned);
        const changes = [];
        cam.on("always-on-top-changed", record);
        function record(_, value) { changes.push(value); }
        try {
            const resize = end === "resize";
            cam.emit(resize ? "will-resize" : "will-move", {}, cam.getBounds());
            if (resize) cam.setBounds({ ...cam.getBounds(), width: 350 });
            else cam.w.moveTo(520, 410);
            await c.advance(1600);
            assert.ok(cam.pinned, "Camera dropped behind the pinned share during the gesture");
            assert.ok(c.card(camera).querySelector('[aria-label="Pin"]'), "The temporary pin is not a user preference");
            if (end === "close") stream.emit("closed");
            if (end === "disable") c.settings({ snap: false });
            if (end === "unpin") c.click("Unpin", c.card(screen));
            if (end === "explicit") c.click("Pin", c.card(camera));
            await c.advance(500);
            if (["close", "disable", "unpin"].includes(end)) assert.ok(!cam.pinned);
            if (end === "snap") cam.w.moveTo(1120, 160);
            cam.emit(resize ? "resized" : "moved");
            await c.advance(500);
            assert.equal(cam.pinned, end === "snap" || end === "explicit");
            assert.equal(follows(cam, stream), end === "snap");
            if (end === "snap") assert.deepEqual(changes, [], "No temporary demotion on reattachment");
        } finally {
            cam.removeListener("always-on-top-changed", record);
        }
    });

async function pinnedPair(t) {
    const pair = await cameraPair(t);
    const { c, stream, cam } = pair;
    c.click("Pin", c.card(screen));
    await c.advance(700);
    cam.dragTo(240, 160);
    await c.advance(700);
    assert.ok(stream.pinned && cam.pinned);
    return pair;
}

test("simulated call · retry a Discord pin after the camera disappeared during confirmation", async t => {
    const { c, cam } = await pinnedPair(t);
    c.discordPin(camera, true);
    await c.advance(175);
    c.windows.delete(windowKey(camera));
    c.popouts.emit();
    await c.advance(75);
    c.windows.set(windowKey(camera), cam);
    c.popouts.emit();
    await c.advance(700);
    c.discordPin(camera, true);
    await c.advance(800);
    cam.dragTo(1640, 420);
    assert.ok(cam.pinned);
});

for (const explicit of [false, true]) test("simulated call · minimize a pinned share, explicit camera pin=" + explicit, async t => {
    const { c, stream, cam } = await pinnedPair(t);
    if (explicit) c.click("Pin", c.card(camera));
    await c.advance(600);
    stream.minimized = true;
    stream.emit("minimize");
    await c.advance(6000);
    assert.equal(cam.pinned, explicit, "Release only the pin borrowed from a minimized share");
    assert.ok(c.card(camera).querySelector(explicit ? '[aria-label="Unpin"]' : '[aria-label="Pin"]'));
    stream.restore();
    stream.emit("restore");
    await c.advance(1500);
    assert.ok(cam.pinned && follows(cam, stream));
    cam.dragTo(1640, 420);
    await c.advance(1500);
    assert.equal(cam.pinned, explicit);
});

for (const event of ["maximize", "restore", "focus"]) test("simulated call · restore borrowed pin on " + event + " alone", async t => {
    const { c, stream, cam } = await pinnedPair(t);
    stream.isMaximized = () => !stream.minimized;
    stream.emit("maximize");
    stream.minimized = true;
    stream.emit("minimize");
    await c.advance(2000);
    assert.equal(cam.pinned, false);
    stream.minimized = false;
    stream.emit(event);
    stream.setBounds({ ...stream.getBounds(), x: 260 });
    await c.advance(15000);
    assert.equal(cam.getBounds().x, 260, "The camera must remain attached");
    assert.ok(stream.pinned && cam.pinned);
    cam.dragTo(1640, 420);
    assert.equal(cam.pinned, false);
    assert.equal(stream.listenerCount("maximize"), 0);
});

for (const borrowed of [false, true]) test("simulated call · recover a dropped pin request, borrowed=" + borrowed, async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.state.ignorePin = true;
    const win = borrowed ? cam : stream;
    const set = win.setAlwaysOnTop;
    let attempts = 0;
    win.setAlwaysOnTop = value => {
        if (!value || ++attempts > 1) set(value);
    };
    c.click("Pin", c.card(screen));
    await c.advance(410);
    cam.dragTo(240, 160);
    await c.advance(1500);
    assert.ok(stream.pinned && cam.pinned);
    // The requested share settles its level once after Discord. The
    // attached camera only retries its own missed write.
    assert.equal(attempts, borrowed ? 2 : 3);
    cam.dragTo(1640, 420);
    assert.equal(cam.pinned, false);
});

for (const action of ["detach", "minimize", "share unpin"]) test("simulated call · give back a borrowed pin after a dropped unpin on " + action, async t => {
    const { c, cam, stream } = await pinnedPair(t);
    const win = action === "share unpin" ? stream : cam;
    const set = win.setAlwaysOnTop;
    let attempts = 0;
    win.setAlwaysOnTop = value => {
        if (value || ++attempts > 1) set(value);
    };
    if (action === "share unpin") {
        c.state.ignorePin = true;
        c.click("Unpin", c.card(screen));
    } else if (action === "detach") cam.dragTo(1640, 420);
    else {
        stream.minimized = true;
        stream.emit("minimize");
    }
    await c.advance(6000);
    assert.equal(cam.pinned, false);
    assert.equal(stream.pinned, action !== "share unpin");
    assert.equal(attempts, 2);
    assert.ok(c.card(camera).querySelector('[aria-label="Pin"]'));
});

function ignoreUnpins(cam, drops) {
    const set = cam.setAlwaysOnTop;
    let attempts = 0;
    cam.setAlwaysOnTop = value => { if (value || ++attempts > drops) set(value); };
    return () => attempts;
}

test("simulated call · a detached webcam gives back its borrowed pin after two ignored unpins", async t => {
    const { c, cam, stream } = await pinnedPair(t);
    ignoreUnpins(cam, 2);
    cam.dragTo(1640, 420);
    await c.advance(6000);
    assert.equal(cam.pinned, false);
    assert.ok(stream.pinned);
    assert.ok(c.card(camera).querySelector('[aria-label="Pin"]'));
});

for (const action of ["minimize", "share unpin", "stop", "disable", "reattach"]) {
    test("simulated call · two ignored webcam unpins during " + action, async t => {
        const { c, stream, cam } = await pinnedPair(t);
        const attempts = ignoreUnpins(cam, 2);
        if (action === "minimize") {
            stream.minimized = true;
            stream.emit("minimize");
        } else if (action === "share unpin") c.click("Unpin", c.card(screen));
        else if (action === "stop") c.stop();
        else if (action === "disable") c.settings({ snap: false });
        else {
            cam.dragTo(1640, 420);
            cam.dragTo(240, 160);
        }
        await c.advance(6000);
        if (action === "reattach") {
            assert.ok(cam.pinned);
            assert.equal(attempts(), 2, "The camera needs its pin again");
            cam.dragTo(1640, 420);
        }
        assert.equal(cam.pinned, false);
        assert.equal(attempts(), 3);
    });
}

test("simulated call · persistent webcam unpin refusal leaves a working Unpin control", async t => {
    const { c, cam } = await pinnedPair(t);
    const attempts = ignoreUnpins(cam, Infinity);
    cam.dragTo(1640, 420);
    await c.advance(15000);
    assert.equal(attempts(), 3, "Stop after the final check");
    assert.ok(cam.pinned);
    c.click("Unpin", c.card(camera));
    await c.advance(900);
    assert.equal(cam.pinned, false);
});

for (const action of ["card", "card unpin", "external unpin", "external pin", "Discord pin"]) test("simulated call · attached camera pin via " + action, async t => {
    const { c, cam } = await pinnedPair(t);
    if (action.startsWith("card")) {
        c.click("Pin", c.card(camera));
        await c.advance(400);
        if (action === "card unpin") c.click("Unpin", c.card(camera));
    } else {
        cam.setAlwaysOnTop(false);
        await c.advance(400);
        if (action === "external pin") cam.setAlwaysOnTop(true);
        if (action === "Discord pin") c.discordPin(camera, true);
    }
    await c.advance(1500);
    assert.ok(cam.pinned, "Stay above the attached pinned share");
    cam.dragTo(1640, 420);
    await c.advance(1500);
    assert.equal(cam.pinned, !action.endsWith("unpin"), "Keep the last explicit choice on detach");
});

test("simulated call · a borrowed pin is released while the snapped camera is minimized", async t => {
    const { c, stream, cam } = await cameraPair(t);
    cam.dragTo(240, 160);
    c.click("Pin", c.card(screen));
    await c.advance(600);
    assert.ok(stream.pinned && cam.pinned);
    cam.minimized = true;
    c.click("Unpin", c.card(screen));
    await c.advance(600);
    cam.restore();
    cam.emit("restore");
    await c.advance(2600);
    assert.ok(!stream.pinned && !cam.pinned);
});

for (const event of ["restore", "leave-full-screen", "always-on-top-changed"])
    test("simulated call · manager stays above a lifted camera until blur · " + event, async t => {
        const { c, stream, cam } = await cameraPair(t);
        cam.dragTo(240, 160);
        c.click("Pin", c.card(screen));
        await c.advance(800);
        const main = c.desk.host, order = [];
        cam.moveTop = () => order.push("camera");
        main.moveTop = () => order.push("manager");
        const target = event === "always-on-top-changed" ? stream : cam;
        assert.ok(main.focused && main.pinned);
        target.emit(event);
        assert.ok(order.includes("camera"));
        assert.equal(order.at(-1), "manager");
        main.emit("blur");
        assert.ok(!main.pinned);
        target.emit(event);
        assert.equal(order.at(-1), "camera");
    });

for (const unpin of [false, true]) test("simulated call · delayed pin preserves camera and manager order, unpin=" + unpin, async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.state.ignorePin = true;
    cam.dragTo(240, 160);
    const main = c.desk.host, order = [];
    const set = stream.setAlwaysOnTop;
    stream.setAlwaysOnTop = value => {
        if (value) order.push("share");
        if (value !== stream.pinned) set(value);
    };
    cam.moveTop = () => order.push("camera");
    main.moveTop = () => order.push("manager");
    c.click("Pin", c.card(screen));
    await c.advance(300);
    assert.ok(stream.pinned && cam.pinned && main.pinned);
    order.length = 0;
    if (unpin) c.click("Unpin", c.card(screen));
    await c.advance(600);
    if (unpin) {
        assert.ok(!stream.pinned && !cam.pinned);
        assert.ok(!order.includes("share"));
    } else {
        assert.ok(order.includes("share"));
        assert.ok(order.lastIndexOf("camera") > order.lastIndexOf("share"));
        assert.equal(order.at(-1), "manager");
    }
});

for (const discord of [true, false]) test("simulated call · focus after restore keeps both Windows pins, Discord wrote first=" + discord, async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.state.ignorePin = !discord;
    const levels = new Map();
    for (const win of [stream, cam]) {
        const set = win.setAlwaysOnTop;
        win.setAlwaysOnTop = (value, level) => {
            levels.set(win, level);
            set(value);
        };
    }
    cam.dragTo(240, 160);
    c.click("Pin", c.card(screen));
    await c.advance(800);
    assert.ok(stream.pinned && cam.pinned);
    stream.minimized = true;
    stream.emit("minimize");
    stream.minimized = false;
    stream.emit("restore");
    // Electron reapplies the behind-taskbar placement before emitting focus.
    for (const win of [stream, cam]) {
        if (levels.get(win) !== "pop-up-menu") win.pinned = false;
        win.emit("focus");
    }
    assert.ok(stream.pinned && cam.pinned);
    cam.dragTo(1640, 420);
    assert.ok(stream.pinned && !cam.pinned);
});

for (const close of [true, false]) test("simulated call · manager retries a dropped temporary unpin, close=" + close, async t => {
    const { c, cam } = await cameraPair(t);
    const main = c.desk.host;
    const levels = [];
    const set = main.setAlwaysOnTop;
    let releases = 0;
    main.setAlwaysOnTop = (value, level) => {
        if (value) levels.push(level);
        else if (++releases === 1) return;
        set(value);
    };
    cam.pinned = true;
    c.key("KeyM");
    await c.advance(500);
    assert.ok(main.pinned);
    assert.deepEqual(levels, ["pop-up-menu"], "A successful manager pin needs no retry");
    if (close) c.close();
    else cam.pinned = false;
    await c.advance(2000);
    assert.ok(!main.pinned);
    assert.equal(releases, 2);
});

for (const hidden of [true, false]) test("simulated call · a dropped Windows pin needs a verified retry, hidden=" + hidden, async t => {
    const { c, stream, cam } = await cameraPair(t);
    const main = c.desk.host;
    c.state.ignorePin = true;
    stream.visible = cam.visible = !hidden;
    const retries = [];
    for (const win of [stream, cam, main]) {
        const set = win.setAlwaysOnTop.bind(win);
        let drop = true;
        win.setAlwaysOnTop = (value, level) => {
            // Electron 44 can announce a pin that Windows immediately discarded.
            if (value && drop) {
                drop = false;
                return win.emit("always-on-top-changed", {}, true);
            }
            if (value) retries.push(win.id);
            set(value, level);
        };
    }
    cam.dragTo(240, 160);
    c.click("Pin", c.card(screen));
    await c.advance(800);
    assert.ok(stream.pinned && cam.pinned);
    assert.equal(main.pinned, !hidden);
    const expected = [stream, stream, cam];
    if (!hidden) expected.push(main);
    assert.deepEqual(retries.sort(), expected.map(w => w.id).sort());
    assert.equal(stream.isVisible(), !hidden);
    assert.equal(cam.isVisible(), !hidden);
    c.click("Unpin", c.card(screen));
    await c.advance(800);
    assert.ok(!stream.pinned && !cam.pinned && !main.pinned);
});

test("simulated call · hidden popouts stay hidden during snap, pin and restore", async t => {
    const { c, stream, cam } = await cameraPair(t);
    stream.visible = cam.visible = false;
    cam.dragTo(240, 160);
    assert.ok(!cam.isVisible());
    c.click("Pin", c.card(screen));
    await c.advance(800);
    cam.emit("restore");
    assert.ok(stream.pinned && cam.pinned);
    assert.ok(!stream.isVisible() && !cam.isVisible());
    assert.ok(!c.desk.host.pinned);
    stream.visible = cam.visible = true;
    assert.ok(follows(cam, stream), "The camera must still rise when visible");
});

test("simulated call · manager stays above newly pinned attached cameras", async t => {
    const { c, cam } = await cameraPair(t);
    cam.dragTo(240, 160);
    const order = [];
    cam.moveTop = () => order.push("camera");
    c.desk.host.moveTop = () => order.push("manager");
    c.click("Pin", c.card(camera));
    await c.advance(2000);
    assert.ok(order.includes("camera"));
    assert.equal(order.at(-1), "manager");
});

for (const floating of [true, false]) for (const release of ["pointerup", "blur"])
    test("simulated call · the idle grip wakes during a pending drag poll · " + release + ", floating=" + floating, async t => {
        const { c, cam } = await cameraPair(t);
        c.settings({ borderless: true, compactBar: true, floating });
        await c.advance(2000);
        cam.doc.hasFocus = () => true;
        c.pointer(cam.doc.body, "pointermove");
        cam.w.moveTo(80, 150);
        await c.advance(2250);
        const grip = cam.doc.getElementById("vc-stream-windows-grip");
        assert.equal(grip.dataset.swIdle, "true");
        if (release === "pointerup") c.pointer(cam.doc.body, release);
        else cam.w.dispatchEvent(new cam.w.Event("blur"));
        for (let i = 0; i < 5; i++) {
            c.pointer(cam.doc.body, "pointermove");
            await c.advance(0);
            assert.equal(grip.dataset.swIdle, "false");
            await c.advance(400);
        }
        await c.advance(1099);
        assert.equal(grip.dataset.swIdle, "false");
        await c.advance(1);
        assert.equal(grip.dataset.swIdle, "true");
    });

for (const floating of [false, true]) for (const pause of [2200, 11900])
    test("simulated call · drag resume after " + pause + " ms, floating=" + floating, async t => {
        const { c, cam } = await cameraPair(t);
        c.settings({ borderless: true, compactBar: true, floating });
        await c.advance(2000);
        cam.doc.hasFocus = () => true;
        c.pointer(cam.doc.body, "pointermove");
        cam.w.moveTo(80, 150);
        await c.advance(pause);
        const grip = cam.doc.getElementById("vc-stream-windows-grip");
        assert.equal(grip.dataset.swIdle, "true");
        cam.w.moveTo(125, 200);
        await c.advance(450);
        assert.equal(grip.dataset.swIdle, "false");
    });

for (const floating of [false, true]) for (const helper of [false, true])
    test("simulated call · paused grip with a closed manager, helper=" + helper + ", floating=" + floating, async t => {
        const c = await call(t, { cameras: [camera], helper });
        c.settings({ borderless: true, compactBar: true, floating });
        await popAll(c);
        c.close();
        for (const id of [screen, camera]) {
            const win = c.pop(id);
            win.doc.hasFocus = () => true;
            const grip = win.doc.getElementById("vc-stream-windows-grip");
            c.pointer(win.doc.body, "pointermove");
            win.w.moveTo(80, 150);
            await c.advance(11900);
            assert.equal(grip.dataset.swIdle, "true");
            win.w.moveTo(125, 200);
            await c.advance(1000);
            assert.equal(grip.dataset.swIdle, "false");
            await c.advance(11900);
            if (id === camera) win.w.dispatchEvent(new win.w.Event("blur"));
            else c.pointer(win.doc.body, "pointerup");
            win.w.moveTo(80, 150);
            await c.advance(1000);
            assert.equal(grip.dataset.swIdle, "true");
        }
    });

test("simulated call · position checks expire when a native drag never delivers pointerup", async t => {
    const { c, cam } = await cameraPair(t);
    c.settings({ borderless: true, compactBar: true });
    await c.advance(2000);
    cam.doc.hasFocus = () => true;
    let ticks = 0;
    const original = cam.w.setTimeout;
    cam.w.setTimeout = (fn, delay) => {
        if (delay === 200) ticks++;
        return original(fn, delay);
    };
    c.pointer(cam.doc.body, "pointermove");
    cam.w.moveTo(80, 150);
    await c.advance(16000);
    assert.ok(ticks > 0, "The position poll must run before it expires");
    ticks = 0;
    await c.advance(3000);
    assert.equal(ticks, 0);
});

test("simulated call · moving an unfocused camera never wakes an idle handle", async t => {
    const { c, cam } = await cameraPair(t);
    c.settings({ borderless: true, compactBar: true });
    await c.advance(2000);
    c.pointer(cam.doc.body, "pointermove");
    cam.w.moveTo(90, 120);
    await c.advance(2400);
    cam.w.moveTo(130, 170);
    await c.advance(350);
    assert.equal(cam.doc.getElementById("vc-stream-windows-grip").dataset.swIdle, "true");
});

test("simulated call · an external unpin immediately after a successful pin is respected", async t => {
    const { c, stream } = await cameraPair(t);
    c.click("Pin", c.card(screen));
    await c.advance(300);
    assert.ok(stream.pinned);
    stream.setAlwaysOnTop(false);
    await c.advance(3000);
    assert.ok(!stream.pinned);
});

async function interruptShare(c) {
    const stream = c.pop(screen);
    c.states.set("11", "RECONNECTING");
    stream.w.closed = true;
    stream.emit("closed");
    c.windows.delete(windowKey(screen));
    c.popped.delete(screen);
    c.change();
    await c.advance(2200);
}

test("simulated call · recovery keeps the first usable window measurement", async t => {
    const c = await call(t);
    c.settings({ restore: true });
    c.click("Pop out");
    await c.advance(200);
    counts(c, { opening: 0, windows: 1 });
    await interruptShare(c);
    c.states.set("11", "ACTIVE");
    c.change();
    await c.advance(1800);
    counts(c, { opening: 0, windows: 1 });
});

for (const outcome of ["cancel", "timeout"]) test("simulated call · interrupted share stays returned after a late opening and " + outcome, async t => {
    const c = await call(t);
    c.settings({ restore: true });
    await popAll(c);
    await interruptShare(c);
    // Deliver within five seconds of Cancel or of the automatic timeout.
    c.state.openDelay = outcome === "cancel" ? 5000 : 5800;
    c.click("Pop out");
    c.states.set("11", "ACTIVE");
    c.change();
    await c.advance(400);
    if (outcome === "cancel") c.click("Cancel", c.card(screen));
    await c.advance(8200);
    counts(c, { streams: 1, windows: 0, opening: 0 });
    assert.ok(!c.popped.has(screen));
    assert.equal(c.state.notifications.filter(message => message.includes("did not open")).length, outcome === "timeout" ? 1 : 0);
});

for (const delay of [4999, 5000, 5001]) test("simulated call · opening deadline at " + delay + " ms", async t => {
    const c = await call(t);
    c.state.openDelay = delay;
    c.click("Pop out");
    await c.advance(7500);
    const timedOut = delay > 5000;
    assert.equal(c.windows.size, timedOut ? 0 : 1);
    assert.equal(c.popped.has(screen), !timedOut);
    assert.equal(c.state.notifications.some(message => message.includes("did not open")), timedOut);
});

for (const delay of [4900, 4999, 5000, 5001, 5400, 6300]) test("simulated call · Return all during opening at " + delay + " ms", async t => {
    const c = await call(t);
    c.state.openDelay = delay;
    c.click("Pop out");
    await c.advance(0);
    c.click("Return all");
    await c.advance(9100);
    assert.equal(c.windows.size, 0);
});

test("simulated call · a discarded manager releases temporary priority without a close callback", async t => {
    const { c, cam } = await cameraPair(t);
    cam.pinned = true;
    c.key("KeyM");
    await c.advance(500);
    assert.ok(c.desk.host.pinned);
    const modal = manager(c);
    modal.removeAttribute("id");
    await c.advance(3000);
    assert.ok(!c.desk.host.pinned);
    modal.id = "vc-stream-windows-manager";
});

test("simulated call · renderer loss restores the original border after tiling", async t => {
    const { c, stream } = await cameraPair(t);
    let color = "#556677";
    stream.getAccentColor = () => color;
    stream.setAccentColor = value => { color = value; };
    stream.getContentBounds = stream.getBounds;
    assert.ok(await c.desk.helper.split(windowKey(screen), stream.id, c.displays[0].id, "left"));
    assert.equal(color, "#000000");
    c.desk.parent.emit("render-process-gone");
    assert.equal(color, "#556677");
});

test("simulated call · refocusing a share from the raised manager keeps the camera above it", async t => {
    const { c, stream, cam } = await cameraPair(t, ["11", "12"]);
    const host = c.desk.host;
    c.pop(share("12")).setBounds({ x: 10, y: 10, width: 600, height: 300 });
    c.click("Pin", c.card(share("12")));
    await c.advance(800);
    cam.dragTo(240, 160);
    assert.ok(host.pinned && !cam.pinned && !stream.pinned && follows(cam, stream));
    const order = [];
    stream.moveTop = () => order.push("share");
    cam.moveTop = () => order.push("camera");
    host.focused = false;
    stream.focus();
    host.emit("blur");
    stream.emit("focus");
    await c.advance(400);
    assert.ok(!host.pinned);
    assert.deepEqual(order.slice(-2), ["share", "camera"]);
});

for (const activated of [false, true]) test("simulated call · delayed manager activation, focus granted=" + activated, async t => {
    const { c, cam } = await cameraPair(t);
    c.close();
    cam.pinned = true;
    const host = c.desk.host;
    host.focused = false;
    host.focus = () => {};
    c.key("KeyM");
    await c.advance(80);
    assert.ok(host.pinned);
    if (activated) {
        host.focused = true;
        host.emit("focus");
    }
    await c.advance(2100);
    assert.equal(host.pinned, activated);
    host.emit("blur");
    assert.ok(!host.pinned && cam.pinned);
});

for (const attached of [false, true]) test("simulated call · layout movement does not wake a focused idle grip, snapped=" + attached, async t => {
    const { c, stream, cam } = await cameraPair(t);
    c.settings({ borderless: true, compactBar: true });
    if (attached) cam.dragTo(240, 160);
    await c.advance(2200);
    cam.doc.hasFocus = () => true;
    c.pointer(cam.doc.body, "pointermove");
    if (attached) stream.w.moveTo(260, 180);
    else cam.w.moveTo(260, 180);
    await c.advance(2400);
    const grip = cam.doc.getElementById("vc-stream-windows-grip");
    assert.equal(grip.dataset.swIdle, "true");
    const before = cam.getBounds();
    if (attached) stream.w.moveTo(320, 220);
    else c.click("Tile windows");
    await c.advance(550);
    assert.notDeepEqual(cam.getBounds(), before);
    assert.equal(grip.dataset.swIdle, "true");
});

for (const eco of [false, true]) test("simulated call · resume the first held drag away from a snapped camera, eco=" + eco, async t => {
    const { c, cam } = await cameraPair(t);
    c.settings({ borderless: true, compactBar: true, eco });
    cam.dragTo(240, 160);
    await c.advance(3100);
    cam.doc.hasFocus = () => true;
    c.pointer(cam.doc.body, "pointermove");
    cam.emit("will-move", {}, cam.getBounds());
    cam.w.moveTo(520, 410);
    await c.advance(2400);
    const grip = cam.doc.getElementById("vc-stream-windows-grip");
    assert.equal(grip.dataset.swIdle, "true");
    for (let i = 1; i <= 8; i++) {
        cam.w.moveTo(520 + 8 * i, 410);
        await c.advance(50);
    }
    assert.equal(grip.dataset.swIdle, "false");
    cam.emit("moved");
});

test("simulated call · retiling preserves one-DIP resize margins on every Apply", async t => {
    const { c, cam, stream } = await cameraPair(t);
    c.displays[0].workArea.width = 2560;
    const pair = [stream, cam];
    for (const win of pair) {
        const raw = win.getBounds, set = win.setBounds;
        win.getBounds = () => {
            const b = raw();
            return { ...b, x: b.x + 1, width: b.width - 2, height: b.height - 1 };
        };
        win.getContentBounds = win.getBounds;
        win.setBounds = b => set({ ...b, x: b.x - 1, width: b.width + 2, height: b.height + 1 });
    }
    await c.advance(2400);
    for (let i = 0; i < 3; i++) {
        c.click("Tile windows");
        await c.advance(5500);
        const [a, b] = pair.map(w => painted(w.getBounds())).sort((a, b) => a.x - b.x);
        assert.equal(b.x - a.x - a.width, 0, "Seam after Tile " + (i + 1));
    }
});

test("simulated call · a split snapshot reads the Electron window state once", async t => {
    const { c, windows: [win] } = await freshGroup(t, 2);
    c.close();
    const key = windowKey(screen);
    win.getAccentColor = () => "#556677";
    win.setAccentColor = () => {};
    assert.ok(await c.desk.helper.split(key, win.id, c.displays[0].id, "left"));
    const full = t.mock.method(win, "isFullScreen");
    const minimized = t.mock.method(win, "isMinimized");
    const [state] = (await c.desk.helper.snapshot([key])).windows;
    assert.equal(state.splitBorder, 1);
    assert.equal(state.full, false);
    assert.equal(state.minimized, false);
    assert.equal(full.mock.callCount(), 1);
    assert.equal(minimized.mock.callCount(), 1);
});

for (const action of ["arrive", "old DPI", "resize", "wrong size", "refused", "drag", "disconnect", "new layout", "never arrive"]) {
    test("simulated call · maximized Undo waits for the saved display · " + action, async t => {
        const c = await call(t);
        const home = display(70, 0, 0, [2560, 1392], 1);
        const saved = display(71, 2560, 0, [2560, 1350], 1.5);
        c.displays.splice(0, c.displays.length, home, saved);
        c.settings({ autoTile: false, aspect: false, snap: false });
        await popAll(c);
        const win = c.pop(screen), api = c.desk.helper, key = windowKey(screen);
        const set = win.setBounds, normal = { x: 2660, y: 120, width: 650, height: 400 };
        let maximized = true;
        const attempts = [];
        win.isMaximized = () => maximized;
        win.getNormalBounds = () => normal;
        win.unmaximize = () => { maximized = false; set(normal); };
        win.maximize = () => {
            attempts.push(win.getBounds());
            maximized = true;
            set(win.getBounds().x < saved.workArea.x ? home.workArea : saved.workArea);
        };
        set(saved.workArea);
        const snapshot = await api.rememberBounds(key, win.id);
        assert.ok(await api.split(key, win.id, home.id, "left"));
        assert.ok(!maximized);
        const corrections = [];
        win.setBounds = rect => {
            win.setBounds = next => {
                corrections.push(next);
                if (action !== "refused") set(next);
            };
            if (action === "never arrive") return;
            if (["old DPI", "resize", "refused"].includes(action)) rect = { ...rect, width: 975, height: 600 };
            if (action === "wrong size") rect = { ...rect, width: 800, height: 500 };
            win.w.setTimeout(() => set(rect), 60);
        };
        const restoring = api.restoreBounds(key, win.id, saved.id, snapshot.token);
        await c.advance(75);
        if (action === "resize") win.emit("will-resize", {}, win.getBounds());
        if (action === "drag") win.dragTo(300, 200);
        if (action === "disconnect") c.displays.pop();
        if (action === "new layout") await api.split(key, win.id, home.id, "right");
        await c.advance(300);
        const success = action === "arrive" || action === "old DPI";
        if (action !== "new layout" && action !== "drag")
            assert.deepEqual(corrections, action === "old DPI" || action === "refused" ? [normal] : []);
        assert.deepEqual(attempts, success ? [normal] : []);
        assert.equal(await restoring, success);
        if (success) assert.deepEqual(win.getBounds(), saved.workArea);
    });
}

for (const scenario of ["external accent", "rounded Undo", "maximized Undo"]) test("simulated call · split preserves " + scenario, async t => {
    const { c, cam } = await cameraPair(t);
    const api = c.desk.helper, key = windowKey(camera), display = c.displays[0];
    let color = "#556677";
    cam.getAccentColor = () => color;
    cam.setAccentColor = value => { color = value; };
    cam.getContentBounds = cam.getBounds;
    if (scenario === "maximized Undo") {
        const normal = cam.getBounds();
        let maximized = true;
        cam.isMaximized = () => maximized;
        cam.unmaximize = () => { maximized = false; cam.setBounds(normal); };
        cam.maximize = () => { maximized = true; cam.setBounds(display.workArea); };
        cam.getNormalBounds = () => maximized ? normal : cam.getBounds();
        cam.maximize();
        await c.advance(2400);
        c.click("Layouts");
        c.click("Apply side by side");
        await c.advance(4600);
        assert.ok(!maximized);
        c.click("Undo placement");
        await c.advance(4500);
        assert.ok(maximized);
        assert.deepEqual(cam.getBounds(), display.workArea);
        assert.match(manager(c).querySelector("footer").textContent, /Restored/);
        return;
    }
    display.scaleFactor = 1.5;
    const split = () => api.split(key, cam.id, display.id, "right");
    assert.ok(await split());
    assert.equal(color, "#000000");
    const b = cam.getBounds();
    if (scenario === "external accent") {
        cam.setAccentColor("#FF0000");
        assert.ok(await split());
        cam.setBounds({ ...b, width: b.width - 100 });
        await api.snapshot([key]);
        assert.equal(color, "#FF0000");
        return;
    }
    cam.setBounds({ ...b, width: b.width + 1 });
    await api.snapshot([key]);
    assert.equal(color, "#000000");
    const saved = await api.rememberBounds(key, cam.id);
    cam.setBounds({ ...b, width: b.width - 100 });
    await api.snapshot([key]);
    assert.equal(color, "#556677");
    assert.ok(await api.restoreBounds(key, cam.id, display.id, saved.token));
    assert.equal(color, "#000000");
});

for (const source of ["move", "manual", "delayed", "split"]) test("simulated call · fractional Undo rounding never compounds · " + source, async t => {
    const c = await call(t);
    const home = display(70, 0, 0, [2560, 1392], 1);
    const right = display(71, 2560, 0, [2562, 1368], 1.5);
    c.displays.splice(0, c.displays.length, home, right);
    c.state.destination = home;
    await popAll(c);
    const win = c.pop(screen), api = c.desk.helper, key = windowKey(screen);
    const set = win.setBounds;
    set({ x: source === "manual" ? 2774 : 0, y: 0, width: 1280, height: 912 });
    win.setBounds = rect => set(rect.x >= 2560 ? { ...rect, width: rect.width + 1 } : rect);
    if (source === "split") {
        win.getContentBounds = win.getBounds;
        assert.ok(await api.split(key, win.id, right.id, "left"));
    } else if (source !== "manual") {
        const moving = api.move(key, win.id, right.id);
        await c.advance(300);
        assert.ok(await moving);
        assert.equal(win.getBounds().width, 1281);
    }
    const expected = win.getBounds();
    const delays = [60, 190, 400];
    if (source === "delayed") {
        const write = win.setBounds;
        win.setBounds = rect => rect.x >= 2560 ? win.w.setTimeout(() => write(rect), delays.shift()) : write(rect);
    }
    for (let cycle = 0; cycle < 3; cycle++) {
        const saved = await api.rememberBounds(key, win.id);
        assert.equal(saved.display, right.id);
        assert.ok(await api.split(key, win.id, home.id, "left"));
        assert.ok(win.getBounds().x < 2560);
        const restoring = api.restoreBounds(key, win.id, right.id, saved.token);
        await c.advance(650);
        assert.ok(await restoring);
        assert.deepEqual(win.getBounds(), expected);
    }
});

test("simulated call · scaled rounding preserves the opaque edge until a real resize", async t => {
    const { c, stream } = await cameraPair(t);
    let color = "#556677";
    stream.getAccentColor = () => color;
    stream.setAccentColor = value => { color = value; };
    stream.getContentBounds = stream.getBounds;
    const key = windowKey(screen);
    c.displays[0].scaleFactor = 1.75;
    assert.ok(await c.desk.helper.split(key, stream.id, c.displays[0].id, "left"));
    const b = stream.getBounds();
    for (const delta of [-1, 1, 96]) {
        stream.setBounds({ ...b, width: b.width + delta });
        await c.desk.helper.snapshot([key]);
        assert.equal(color, delta === 96 ? "#556677" : "#000000");
    }
});

test("simulated call · tiled playback shares each position read with its size check", async t => {
    const c = await call(t, { cameras: ["11", "12"] });
    await popAll(c);
    c.click("Tile windows");
    c.close();
    await c.advance(6000);
    assert.equal(c.windows.size, 3);
    const scans = t.mock.method(c.rtc, "getStreamParticipants");
    const snapshots = t.mock.method(c.desk.helper, "snapshot");
    const reads = [];
    for (const win of c.windows.values()) {
        const count = { screenX: 0, screenY: 0 };
        for (const key of Object.keys(count)) {
            const value = win.w[key];
            Object.defineProperty(win.w, key, { configurable: true, get() { count[key]++; return value; } });
        }
        reads.push({ count, native: t.mock.method(win, "getBounds"), content: t.mock.method(win, "getContentBounds") });
    }
    await c.advance(3000);
    assert.ok(scans.mock.callCount() >= 3);
    // One sample for status, one for display tracking and one per desktop reply.
    const limit = 2 * scans.mock.callCount() + snapshots.mock.callCount();
    for (const { count, native, content } of reads) {
        // The Electron fixture reads renderer properties to simulate both native rectangles.
        count.screenY -= content.mock.callCount();
        for (const axis of Object.keys(count)) {
            const renderer = count[axis] - native.mock.callCount();
            assert.ok(renderer <= limit, renderer + " " + axis + " reads, expected at most " + limit);
        }
    }
});

// Three frameless popouts on the primary with Discord on a display to the left.
// Each reopened window reuses its previous Chromium origin as its native origin,
// so a missed correction moves it eight DIP left.
async function reopenCall(t, { shares = ["11"], cameras = ["11", "12"], scale = 1, remember = false, opening = "clamped" } = {}) {
    const c = await call(t, { shares, cameras });
    const ids = [...shares.map(share), ...cameras];
    const primary = display(70, 0, 0, scale === 1 ? [2560, 1392] : [3841, 2101], scale);
    const left = display(71, -2560, -123, [2560, 1392], 1);
    c.displays.splice(0, c.displays.length, primary, left);
    c.state.destination = primary;
    Object.assign(c.desk.main, { screenX: -2560, screenY: -123, outerWidth: 2560, outerHeight: 1392 });
    Object.defineProperties(c.desk.main.screen, {
        availLeft: { configurable: true, value: -2560 }, availTop: { configurable: true, value: -123 }
    });
    c.settings({ autoTile: false, remember, aspect: false, snap: false });
    c.click("Find displays");
    await c.advance(950);

    const origins = new Map(), create = c.desk.open, area = primary.workArea;
    c.desk.open = (key, destination) => {
        const win = create(key, destination), set = win.setBounds;
        let rect, size;
        const publish = () => Object.assign(win.w, {
            screenX: rect.x - 8, screenY: rect.y, outerWidth: rect.width + 16, outerHeight: rect.height + 8
        });
        win.getBounds = () => ({ ...rect });
        win.getContentBounds = win.getBounds;
        win.setBounds = next => {
            rect = { ...next };
            set(next);
            publish();
        };
        // A renderer move forwards the invisible margins to Electron.
        win.w.resizeTo = (width, height) => {
            size = { width, height };
            Object.assign(win.w, { outerWidth: width, outerHeight: height });
        };
        win.w.moveTo = (x, y) => {
            const width = Math.min(area.width, size ? size.width + 16 : win.w.outerWidth);
            const height = Math.min(area.height, size ? size.height + 8 : win.w.outerHeight);
            size = undefined;
            Object.assign(win.w, { screenX: x, screenY: y });
            queueMicrotask(() => win.setBounds({ x: Math.min(x, area.width - width), y: Math.min(y, area.height - height), width, height }));
        };
        const prior = origins.get(key);
        if (!prior) win.setBounds({ x: 80, y: 80, width: 680, height: 400 });
        else {
            const centered = opening !== "clamped";
            const { width, height } = centered ? { width: 520, height: 340 } : prior;
            win.setBounds(centered ? { x: (area.width - width) >> 1, y: (area.height - height) >> 1, width, height } : prior);
            // The opener on the left briefly clamps the requested frame against x=0.
            Object.assign(win.w, { screenX: -width, screenY: prior.y, outerWidth: width, outerHeight: height });
            win.w.setTimeout(publish, { clamped: 40, centered: 0, "centered late": 250 }[opening]);
        }
        return win;
    };
    // Compare the painted rectangle of every window, not just the one that moved.
    const frames = () => Object.fromEntries(ids.filter(id => c.pop(id)).map(id => {
        const { x, y, width, height } = painted(c.pop(id).getBounds());
        return [id, { left: x, top: y, right: x + width, bottom: y + height, pinned: c.pop(id).pinned }];
    }));
    async function giveBack(id) {
        const win = c.pop(id);
        origins.set(windowKey(id), { ...win.getBounds(), x: win.w.screenX });
        c.click("Return", c.card(id));
        await c.advance(800);
        assert.ok(win.isDestroyed() && !c.popped.has(id));
        assert.ok(launcher(c.inline(id)), "The returned video stays in the call");
    }
    return { c, ids, frames, giveBack, area };
}

const without = (frames, id) => Object.fromEntries(Object.entries(frames).filter(([key]) => key !== id));
const edges = (left, top, right, bottom, pinned = false) => ({ left, top, right, bottom, pinned });
// Two cells above one full-width cell.
function threeEdges(ids, { width, height }) {
    const middle = Math.round(width / 2), half = Math.round(height / 2);
    return { [ids[0]]: edges(0, 0, middle, half), [ids[1]]: edges(middle, 0, width, half), [ids[2]]: edges(0, half, width, height) };
}

for (const [via, remember, scale, opening] of [
    ["card", false, 1, "clamped"], ["card", false, 1.5, "clamped"],
    ["card", true, 1, "centered late"], ["card", true, 1.5, "clamped"],
    ["shortcut", false, 1.5, "clamped"], ["shortcut", true, 1, "clamped"], ["shortcut", true, 1.5, "centered"]
]) test(`simulated call · one share and two cameras return and reopen one at a time via ${via}, Remember=${remember}, scale=${scale}, ${opening}`, async t => {
    const { c, ids, frames, giveBack, area } = await reopenCall(t, { remember, scale, opening });
    c.click("Pop out all");
    await c.advance(1800);
    c.click("Tile windows");
    await c.advance(6400);
    const expected = threeEdges(ids, area);
    assert.deepEqual(frames(), expected);
    for (const [cycle, order] of [[0, 1, 2], [2, 0, 1], [1, 2, 0]].entries()) for (const index of order) {
        const id = ids[index], step = `${id} in cycle ${cycle + 1}`;
        await giveBack(id);
        assert.deepEqual(frames(), without(expected, id), "Returned " + step);
        if (via === "card") c.click("Pop out", c.card(id));
        else {
            c.close();
            assert.ok(c.key("KeyP"));
        }
        await c.advance(6400);
        assert.deepEqual(frames(), expected, "Reopened " + step);
        if (via === "shortcut") assert.ok(c.key("KeyM"));
    }
});

for (const opening of ["clamped", "centered", "centered late"]) test("simulated call · a moved camera keeps its remembered position when reopened alone, " + opening, async t => {
    const { c, ids, frames, giveBack } = await reopenCall(t, { remember: true, opening });
    c.click("Pop out all");
    await c.advance(1800);
    c.click("Tile windows");
    await c.advance(6400);
    const moved = ids[2];
    c.pop(moved).setBounds({ x: 301, y: 97, width: 640, height: 360 });
    await c.advance(3000);
    const expected = frames();
    assert.deepEqual(expected[moved], edges(300, 97, 942, 458));
    for (const id of [moved, ids[0], moved, ids[1], moved]) {
        await giveBack(id);
        assert.deepEqual(frames(), without(expected, id), "Returned " + id);
        c.click("Pop out", c.card(id));
        await c.advance(6400);
        assert.deepEqual(frames(), expected, "Reopened " + id);
    }
});

for (const count of [2, 3]) test(`simulated call · ${count} cameras without a watched share open, tile and return individually`, async t => {
    const { c, ids, frames, giveBack, area } = await reopenCall(t, { shares: [], cameras: three.slice(0, count) });
    // Somebody is sharing, but the user has not chosen to watch.
    c.states.set("14", null);
    c.change();
    for (const [i, id] of ids.entries()) {
        c.click("Pop out", c.card(id));
        await c.advance(1200);
        assert.equal(c.windows.size, i + 1, "Only the chosen camera opens");
    }
    c.click("Tile windows");
    await c.advance(6400);
    c.click("Pin", c.card(ids[1]));
    await c.advance(700);
    let expected = count === 3 ? threeEdges(ids, area)
        : { [ids[0]]: edges(0, 0, 1280, 1392), [ids[1]]: edges(1280, 0, 2560, 1392) };
    expected[ids[1]].pinned = true;
    assert.deepEqual(frames(), expected);
    for (const id of ids) {
        await giveBack(id);
        expected = without(expected, id);
        await c.advance(3000);
        assert.deepEqual(frames(), expected, "Returned " + id);
        counts(c, { streams: 0, cameras: count, windows: Object.keys(expected).length });
        assert.ok(c.card(id));
    }
    assert.deepEqual(c.engine.writes, []);
});

for (const closes of [true, false]) test("simulated call · a camera turned off and on leaves the other popouts alone, Discord closes it=" + closes, async t => {
    const { c, ids, frames, area } = await reopenCall(t);
    c.click("Pop out all");
    await c.advance(1800);
    c.click("Tile windows");
    await c.advance(6400);
    const [, off, other] = ids;
    c.click("Pin", c.card(other));
    await c.advance(700);
    const expected = threeEdges(ids, area);
    expected[other].pinned = true;
    assert.deepEqual(frames(), expected);
    const windows = new Map(c.windows), win = c.pop(off);
    c.state.cameras = [other];
    if (closes) {
        win.w.closed = true;
        win.emit("closed");
        c.windows.delete(windowKey(off));
        c.popped.delete(off);
    }
    c.change();
    await c.advance(6200);
    assert.throws(() => c.card(off), /Missing card/);
    const remaining = closes ? without(expected, off) : expected;
    assert.deepEqual(frames(), remaining, "Camera off");
    counts(c, { streams: 1, cameras: 1 });
    c.state.cameras = [off, other];
    c.change();
    await c.advance(6200);
    assert.deepEqual(frames(), remaining, "Camera on");
    for (const [key, live] of c.windows) assert.equal(live, windows.get(key), "No replacement window");
    counts(c, { opening: 0, cameras: 2, windows: closes ? 2 : 3, popoutButtons: closes ? 2 : 3 });
    if (closes) {
        assert.ok(launcher(c.inline(off)));
        c.click("Pop out", c.card(off));
        await c.advance(1800);
        assert.equal(c.windows.size, 3);
        assert.deepEqual(without(frames(), off), remaining);
    }
});

for (const pinned of [camera, screen]) for (const first of [camera, screen])
    test(`simulated call · opposite default pins survive individual reopens, ${pinned === camera ? "camera" : "share"} pinned, ${first === camera ? "camera" : "share"} first`, async t => {
        const { c, ids, frames, giveBack } = await reopenCall(t, { cameras: [camera] });
        c.click("Pop out all");
        await c.advance(1800);
        c.pop(screen).setBounds({ x: 201, y: 120, width: 900, height: 600 });
        c.pop(camera).setBounds({ x: 1301, y: 240, width: 640, height: 360 });
        await c.advance(1800);
        c.click("Pin", c.card(pinned));
        await c.advance(700);
        for (const id of ids) c.click("Set default", c.card(id));
        const expected = { [screen]: edges(200, 120, 1102, 721, pinned === screen), [camera]: edges(1300, 240, 1942, 601, pinned === camera) };
        assert.deepEqual(frames(), expected);
        for (const id of [first, first === camera ? screen : camera, first]) {
            await giveBack(id);
            assert.deepEqual(frames(), without(expected, id), "Returned " + id);
            c.click("Pop out", c.card(id));
            await c.advance(6400);
            assert.deepEqual(frames(), expected, "Reopened " + id);
        }
    });

for (const again of ["shortcut", "cancel"]) test("simulated call · a second reopen while the camera is still opening, " + again, async t => {
    const { c, ids, frames, giveBack, area } = await reopenCall(t);
    c.click("Pop out all");
    await c.advance(1800);
    c.click("Tile windows");
    await c.advance(6400);
    const expected = threeEdges(ids, area), id = ids[1];
    for (let cycle = 1; cycle <= 2; cycle++) {
        await giveBack(id);
        const opened = c.desk.opened.length, requests = t.mock.method(c.popped, "add");
        c.state.openDelay = 900;
        c.click("Pop out", c.card(id));
        await c.advance(400);
        counts(c, { opening: 1 });
        if (again === "cancel") {
            c.click("Cancel", c.card(id));
            c.click("Pop out", c.card(id));
        } else {
            c.close();
            assert.ok(c.key("KeyP"));
            assert.ok(c.key("KeyM"));
        }
        counts(c, { opening: 1 });
        await c.advance(7200);
        c.state.openDelay = 0;
        assert.equal(c.desk.opened.length, opened + 1, "One new window");
        assert.equal(requests.mock.callCount(), again === "cancel" ? 2 : 1, "No duplicate request to Discord");
        requests.mock.restore();
        counts(c, { opening: 0, windows: 3 });
        assert.deepEqual(frames(), expected, "Reopened in cycle " + cycle);
    }
});
