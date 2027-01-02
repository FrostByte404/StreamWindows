// Optional real layout checks. The simulated call drives React and the popout;
// Chromium measures the resulting DOM, native keyboard controls and hit targets.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { call, share } from "./call.mjs";
import { display } from "./desktop.mjs";

const { chromium } = createRequire(resolve(process.env.STREAMWINDOWS_BROWSER_ROOT || process.env.STREAMWINDOWS_DOM_ROOT || ".", "package.json"))("playwright");
const css = readFileSync(new URL("../streamWindows/style.css", import.meta.url), "utf8");
const source = fileURLToPath(new URL("../streamWindows/", import.meta.url));
const base = "<!doctype html><meta charset=utf-8><style>*{box-sizing:border-box}body,h2,h3,p{margin:0}body{font:14px system-ui}</style>";

// Share only browser processes. Each page owns an isolated, disposable context.
const browsers = new Map();
test.after(async () => {
    for (const browser of browsers.values()) await browser.close();
});
async function freshPage(t, options = {}, launch = {}) {
    const id = JSON.stringify(launch);
    let browser = browsers.get(id);
    if (!browser?.isConnected()) {
        browser = await chromium.launch({ args: ["--mute-audio"], ...launch });
        browsers.set(id, browser);
    }
    const page = await browser.newPage({ deviceScaleFactor: 1, ...options });
    t.after(() => page.close());
    return page;
}

let managerScript;
async function compileManager() {
    const tools = createRequire(resolve(process.env.STREAMWINDOWS_TEST_ROOT || ".", "package.json"));
    const dom = resolve(process.env.STREAMWINDOWS_DOM_ROOT || ".", "node_modules");
    const { outputFiles } = await tools("esbuild").build({
        bundle: true, write: false, jsx: "automatic", loader: { ".css": "empty" },
        nodePaths: [dom],
        plugins: [{
            name: "discord-host",
            setup(build) {
                build.onResolve({ filter: /^@(webpack\/common|components\/ErrorBoundary)$/ },
                    ({ path }) => ({ path, namespace: "discord" }));
                build.onLoad({ filter: /.*/, namespace: "discord" }, () => ({
                    resolveDir: source,
                    contents: `
                        export { default as React, useState } from "react";
                        export { default as ReactDOM } from "react-dom";
                        export default function Boundary({ children }) { return children; }
                    `
                }));
            }
        }],
        stdin: { loader: "jsx", resolveDir: source, contents: `
            import { createRoot } from "react-dom/client";
            import { Manager } from "./ui";
            import * as layout from "./layout";
            const model = {
                ...layout, ready: true, health: [], config: {}, setting: () => false, visibleTiles: [], getWindow: () => null, clearStatus() {},
                windowActions: () => ({ windows: [], count: 0, canReturn: false }),
                subscribe: () => () => {}, revision: () => 0, profile: { presets: [], friends: [], volumes: [] }, defaults: {}, options: {},
                monitors: () => [{ left: 0, top: 0, width: 2560, height: 1392 }], currentDisplay: area => area,
                activeDisplayList: () => true
            };
            const root = createRoot(document.querySelector("main"));
            const onClose = () => root.unmount();
            const render = () => root.render(<Manager model={model} dialog={{}} modalProps={{ onClose }} />);
            render();
            window.failStartup = () => {
                model.ready = false;
                model.health = ["getWindow"];
                model.recheck = () => { model.ready = true; model.health = []; render(); };
                render();
            };
            model.diagnosticReport = () => "Fixture report";
            model.labels = { manager: "Stream Manager", open: "Pop out all", grid: "Tile windows",
                return: "Return all", home: "Bring here", fullscreen: "Fullscreen in popout" };
            model.defaults = model.profile.keys = { manager: "Ctrl+Alt+M", open: "Ctrl+Alt+P", grid: "Ctrl+Alt+G",
                return: "Ctrl+Alt+R", home: "Ctrl+Alt+H", fullscreen: "F11" };
            model.keyLabel = key => key;
            model.setting = key => !!model.options[key];
            model.changeSetting = (key, value) => { model.options[key] = value; render(); };
            window.addDefault = () => {
                model.profile.friends = [{ owner: "11", area: { width: 640, height: 360 } }];
                model.titleFor = () => "Alex";
                model.forget = () => { model.profile.friends = []; render(); };
                render();
            };
            window.addPreset = () => {
                const screen = model.monitors()[0];
                model.profile.presets = [{ name: "Full display", slots: [{ area: screen, screen, owner: "", pin: false }] }];
                render();
            };
            window.offerUndo = () => {
                Object.assign(model, {
                    canUndoLayout: true, act: fn => fn(),
                    undoLayout() { model.canUndoLayout = false; render(); }
                });
                render();
            };
            window.testMap = () => {
                const tile = { key: "fixture", camera: true, ownerId: "1" };
                let opening = false;
                window.opens = 0;
                Object.assign(model, {
                    options: {}, visibleTiles: [tile], titleFor: () => "Camera", slotOwner: t => t.key, labels: {}, act: fn => fn(),
                    opening: () => opening, level: () => null,
                    windowActions: () => ({ windows: [], count: 0, outside: new Set(opening ? [tile] : []) }),
                    sendToDisplay: () => { opening = true; window.opens++; render(); }
                });
                render();
            };
            window.testSources = (names, audio = true, max = 200, level = 100) => {
                const tiles = names.map((name, key) => ({ name, key: String(key), ownerId: String(key) }));
                const windows = tiles.map(() => ({ focus() {} }));
                const area = model.monitors()[0];
                Object.assign(model, {
                    visibleTiles: tiles, options: { audio }, titleFor: id => names[id], slotOwner: t => t.key,
                    windowActions: () => ({ windows, count: tiles.length, canReturn: true, canTile: tiles.length > 1,
                        outside: new Set(tiles), focusable: new Set(windows) }),
                    monitors: () => [area], windowArea: () => area, bounds: () => area, displayFor: () => area,
                    fullScreen: () => false, expanded: () => false, minimized: () => false, movable: () => true,
                    captureLayout: () => ({ slots: [], skipped: 0 }),
                    isPinned: () => false, liveDocument: () => null, channelCount: tiles.length, level: () => level, volumeMax: () => max,
                    volumeUnits: () => "auto", discordVolume: () => true,
                    mixMode: tile => { model.solo = tile?.key; model.mixing = true; render(); },
                    act: fn => fn(), saveDefault: tile => { window.chosen = tile.name; },
                    resetKeys: () => { window.resets = (window.resets ?? 0) + 1; }
                });
                render();
            };
        ` }
    });
    return outputFiles[0].text;
}

// A mounted tree exercises React cleanup and the browser's layout effects.
async function mountManager(t, browserOptions) {
    const page = await freshPage(t, {}, browserOptions);
    await page.route("**/*", route => route.abort());
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.setContent(base + "<style>" + css + "</style><main style='pointer-events:none'></main>");
    await page.addScriptTag({ content: await (managerScript ??= compileManager()) });
    await page.getByRole("dialog").waitFor();
    return { page, errors };
}

async function settle(panel) {
    await panel.evaluate(async el => {
        // A replaced theme transition can go idle without resolving its finished promise.
        const deadline = performance.now() + 3000;
        while (el.getAnimations({ subtree: true }).some(a => a.pending || a.playState === "running")) {
            if (performance.now() > deadline) throw Error("Manager animation did not settle");
            await new Promise(requestAnimationFrame);
        }
    });
}

test("More actions stay anchored, preserve the target and dismiss before the manager", async t => {
    const { page, errors } = await mountManager(t);
    page.setDefaultTimeout(1800);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => window.testSources(["Alex", "Sam"]));
    const more = page.locator('[aria-label^="More actions for "]');
    const set = page.getByRole("button", { name: "Set default" });
    for (const [width, height] of [[1050, 800], [544, 530], [360, 410]]) {
        await page.setViewportSize({ width, height });
        await more.last().scrollIntoViewIfNeeded();
        const start = await more.last().boundingBox();
        await more.last().click();
        assert.ok(await set.isVisible());
        assert.deepEqual(await more.last().boundingBox(), start, "Opening More moved the trigger");
        const menu = await page.locator("[popover]:popover-open").boundingBox();
        assert.ok(Math.abs(menu.x + menu.width - start.x - start.width) < 1, "Menu lost its anchor");
        assert.ok(menu.y >= 0 && menu.y + menu.height <= height, "Menu clipped by the viewport");
        assert.ok(await set.evaluate(n => {
            const r = n.getBoundingClientRect();
            return n.contains(document.elementFromPoint(r.left + 8, r.top + 10));
        }), "Menu must not be clipped by the scrolling manager");
        await page.keyboard.press("Escape");
        assert.ok(!await set.isVisible());
        assert.ok(await more.last().evaluate(n => n === document.activeElement));
        await more.last().press("ArrowUp");
        await page.keyboard.press("ArrowUp");
        assert.ok(await set.evaluate(n => document.activeElement === n));
        await page.keyboard.press("Enter");
        assert.equal(await page.evaluate(() => window.chosen), "Sam");
        assert.ok(!await set.isVisible());
        await more.first().click();
        await page.locator("h1").click({ position: { x: 8, y: 12 } });
        assert.ok(!await set.isVisible());
    }
    assert.deepEqual(errors, []);
});

test("a partially visible More button reveals the row and keeps its menu usable", async t => {
    const { page, errors } = await mountManager(t);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => window.testSources(["Alex", "Sam", "Lou", "Taylor", "Ken", "Ari"]));
    const trigger = page.locator("[popovertarget]").nth(1);
    for (const width of [402, 930]) {
        await page.setViewportSize({ width, height: 415 });
        const { x, y, hit } = await trigger.evaluate(b => {
            const pane = b.closest("section"), top = pane.getBoundingClientRect().top;
            const rect = b.getBoundingClientRect();
            pane.scrollTop += rect.top - top + .75 * rect.height;
            const visible = b.getBoundingClientRect();
            const x = visible.left + visible.width / 2, y = (top + visible.bottom) / 2;
            return { x, y, hit: visible.top < top && b.contains(document.elementFromPoint(x, y)) };
        });
        assert.ok(hit);
        // locator.click() would scroll the button into view on the test's behalf.
        await page.mouse.click(x, y);
        await page.waitForTimeout(290);
        assert.equal(await page.locator(":popover-open").count(), 1, "Menu dismissed at " + width);
        assert.ok(await trigger.evaluate(b => {
            const card = b.closest(".vc-sw-card"), pane = b.closest("section").getBoundingClientRect();
            return [b, card.querySelector("strong")].every(item => {
                const r = item.getBoundingClientRect();
                return r.top >= pane.top - 1 && r.bottom <= pane.bottom + 1;
            });
        }), "The open menu should identify the video it belongs to");
        await page.keyboard.press("Escape");
    }
    assert.deepEqual(errors, []);
});

test("a menu that loses its anchor on scroll or resize cannot apply a hidden action", async t => {
    const { page, errors } = await mountManager(t);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => window.testSources(["Alex", "Sam"]));
    const more = page.locator("[popovertarget]");
    for (const resize of [false, true]) {
        await page.setViewportSize(resize ? { width: 780, height: 432 } : { width: 402, height: 415 });
        const trigger = resize ? more.last() : more.first();
        await trigger.evaluate(n => n.scrollIntoView({ block: "center" }));
        await trigger.press("ArrowUp");
        await page.keyboard.press("ArrowUp");
        assert.equal(await page.evaluate(() => document.activeElement.textContent), "Set default");
        if (resize) await page.setViewportSize({ width: 470, height: 352 });
        else await page.locator("section").evaluate(n => { n.scrollTop = n.scrollHeight; });
        await page.waitForFunction(() => !document.querySelector(":popover-open"), null, { timeout: 1200 });
        await page.keyboard.press("Enter");
        assert.equal(await page.evaluate(() => window.chosen), undefined);
        assert.equal(await page.locator(":popover-open").count(), 0);
    }
    assert.deepEqual(errors, []);
});

test("Audio settings opens directly from a share and preserves focus without enabling the mixer", async t => {
    const { page, errors } = await mountManager(t);
    page.setDefaultTimeout(1600);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => window.testSources(["Alex"], false));
    const audio = page.getByRole("button", { name: "Audio settings" });
    await audio.press("Enter");
    assert.ok(await page.getByRole("tab", { name: "Audio" }).evaluate(n => document.activeElement === n));
    assert.ok(!await page.getByRole("switch", { name: "Enable stream volume" }).isChecked());
    await page.keyboard.press("Escape");
    assert.ok(await audio.evaluate(n => document.activeElement === n));
    await audio.press("Enter");
    await page.getByRole("switch", { name: "Enable stream volume" }).click();
    await page.keyboard.press("Escape");
    assert.ok(await page.getByRole("button", { name: "Mute all streams" }).isVisible());
    assert.ok(await page.getByRole("button", { name: "Settings", exact: true }).evaluate(n => document.activeElement === n),
        "A disappearing Audio shortcut must not give keyboard focus to Mute all");
    assert.deepEqual(errors, []);
});

test("Discord theme tokens reach the manager and reduced motion removes button transitions", async t => {
    const { page } = await mountManager(t);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addStyleTag({ content: `body {
        --background-base-lowest: #13202e; --background-base-low: #1f3040; --background-base-lower: #102c3833;
        --text-default: #f2faf9; --font-primary: Arial; --focus-primary: #9ffff0;
    }` });
    const panel = page.locator("#vc-stream-windows-manager");
    assert.deepEqual(await panel.evaluate(n => {
        const s = getComputedStyle(n);
        return [s.backgroundImage.includes("rgb(19, 32, 46)"), s.color, s.fontFamily.startsWith("Arial")];
    }), [true, "rgb(242, 250, 249)", true]);
    await page.evaluate(() => window.testSources(["Alex"]));
    const pin = page.getByRole("button", { name: "Pin", exact: true });
    await pin.focus();
    assert.deepEqual(await pin.evaluate(n => {
        const s = getComputedStyle(n);
        return [s.transitionDuration, s.outlineColor, getComputedStyle(n.closest(".vc-sw-sources")).backgroundColor];
    }), ["0s", "rgb(159, 255, 240)", "rgb(31, 48, 64)"]);
    await page.getByRole("button", { name: "More actions for Alex" }).click();
    const opaque = node => {
        const context = document.createElement("canvas").getContext("2d");
        context.fillStyle = getComputedStyle(node).backgroundColor;
        context.fillRect(0, 0, 1, 1);
        return context.getImageData(0, 0, 1, 1).data[3] === 255;
    };
    assert.ok(await page.locator(":popover-open").evaluate(opaque), "Underlying actions show through More");
    await page.keyboard.press("Escape");
    await page.addStyleTag({ content: "body { --background-base-lowest: transparent }" });
    for (const light of [true, false]) {
        await page.evaluate(on => document.body.classList.toggle("theme-light", on), light);
        assert.ok(await panel.evaluate(opaque), "Call content shows through the manager");
    }
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    assert.ok(await page.locator(".vc-sw-settings").evaluate(opaque), "Settings requires a readable backdrop");
});

test("boosted slider shows the whole percentage and marks 100% on compact and wide cards", async t => {
    const { page, errors } = await mountManager(t);
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [width, max, level] of [[385, 400, 201], [931, 1000, 1000], [385, 1000, 1000]]) {
        await page.setViewportSize({ width, height: 830 });
        await page.evaluate(([limit, value]) => window.testSources(["Alex", "Sam"], true, limit, value), [max, level]);
        const card = page.locator(".vc-sw-level").first();
        const slider = card.getByRole("slider");
        await card.getByRole("button", { name: level + "% · Reset volume to 100%" }).waitFor({ timeout: 2500 });
        assert.equal(await slider.getAttribute("max"), String(max));
        assert.equal(await slider.getAttribute("aria-valuetext"), level + "%");
        // The 2px marker follows the center of the 13px thumb at 100%.
        const marker = await slider.evaluate(n => getComputedStyle(n).backgroundPositionX.split(",")[0]);
        assert.equal(marker, max === 400 ? "calc(25% + 2.75px)" : "calc(10% + 4.4px)");
        assert.ok(await slider.evaluate(n => {
            const height = getComputedStyle(n).backgroundSize.split(",")[0].split(" ")[1];
            return parseFloat(height) > 13;
        }), "The 100% mark should be visible behind the thumb at high multipliers");
        assert.ok(await card.evaluate(row => {
            const label = row.querySelector(".vc-sw-percent");
            return label.scrollWidth <= label.clientWidth + 1 && row.scrollWidth <= row.clientWidth + 1;
        }), "Percentage and controls should fit at " + width);
    }
    assert.deepEqual(errors, []);
});

test("compact actions explain the icon, mixer range and destructive shortcut reset", async t => {
    const { page, errors } = await mountManager(t);
    page.setDefaultTimeout(1700);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => window.testSources(["Alex", "Sam"]));
    await page.setViewportSize({ width: 385, height: 830 });
    const displays = page.getByRole("button", { name: "Find displays", exact: true });
    assert.equal(await displays.innerText(), "Find displays");
    const card = page.locator(".vc-sw-video").first();
    const solo = card.getByRole("button", { name: "Solo" });
    const back = card.getByRole("button", { name: "Return" });
    assert.equal(await solo.evaluate(n => getComputedStyle(n).color), await back.evaluate(n => getComputedStyle(n).color));
    const slider = card.getByRole("slider");
    assert.equal(await slider.getAttribute("max"), "200");
    assert.equal(await slider.getAttribute("aria-valuetext"), "100%");
    assert.match(await slider.evaluate(n => getComputedStyle(n).backgroundPosition), /50% 50%/);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Shortcuts" }).click();
    await page.setViewportSize({ width: 375, height: 442 });
    const reset = page.getByRole("button", { name: "Reset shortcuts" });
    await reset.press("Enter");
    const confirm = page.getByRole("button", { name: "Reset all shortcuts" });
    assert.ok(await confirm.evaluate(button => {
        const b = button.getBoundingClientRect();
        const pane = button.closest('[role="tabpanel"]').getBoundingClientRect();
        return b.top >= pane.top - 1 && b.bottom <= pane.bottom + 1;
    }), "The second step should be visible without searching for it");
    await page.keyboard.press("Enter");
    assert.ok(await reset.isVisible(), "A repeated press must cancel");
    assert.equal(await page.evaluate(() => window.resets), undefined);
    await reset.click();
    await confirm.click();
    assert.equal(await page.evaluate(() => window.resets), 1);
    assert.deepEqual(errors, []);
});

test("compact rows keep all window actions together with long names and no avatars", async t => {
    const { page, errors } = await mountManager(t);
    await page.evaluate(() => window.testSources(["AVeryLongName".repeat(6), "Sam"]));
    for (const width of [320, 360, 404, 480, 544, 735, 767, 800, 931, 1340]) {
        await page.setViewportSize({ width, height: 850 });
        const row = page.locator(".vc-sw-video").first();
        const result = await row.evaluate(n => {
            const rect = n.getBoundingClientRect();
            const buttons = [...n.querySelectorAll('select, .vc-sw-row > button:not(.vc-sw-source), .vc-sw-more > :first-child')];
            const centers = buttons.map(b => b.getBoundingClientRect()).map(r => r.y + r.height / 2);
            return [n.scrollWidth <= rect.width + 1, Math.max(...centers) - Math.min(...centers) <= 1,
                n.querySelector(".vc-sw-stats").clientWidth >= 128];
        });
        assert.deepEqual(result, [true, true, true], "Card at " + width);
    }
    await page.getByRole("button", { name: "Solo", exact: true }).first().click();
    for (const width of [768, 772, 810, 828, 890, 932, 963]) {
        await page.setViewportSize({ width, height: 800 });
        const slider = await page.getByRole("slider").first().boundingBox();
        assert.ok(slider.width >= 52, "Solo left " + slider.width + "px for the slider at " + width);
    }
    assert.deepEqual(errors, []);
});

test("tab motion follows selection, reverses on rapid clicks and respects reduced motion", async t => {
    const { page, errors } = await mountManager(t, { ignoreDefaultArgs: ["--hide-scrollbars"] });
    await page.setViewportSize({ width: 1280, height: 960 });
    // Discord can still be scaling its own modal when the first tab is clicked.
    await page.locator("main").evaluate(n => n.style.transform = "scale(.85)");
    const panel = page.getByRole("dialog");
    await settle(panel);
    const start = await panel.boundingBox();
    const mid = await panel.evaluate(async el => {
        const nav = el.querySelector("nav");
        const [streams, layouts] = nav.querySelectorAll("button");
        layouts.click();
        await Promise.resolve();
        const section = el.querySelector("section");
        const animations = el.getAnimations({ subtree: true });
        for (const a of animations) {
            a.pause();
            a.currentTime = a.effect.getTiming().duration / 2;
        }
        const rect = el.getBoundingClientRect();
        return {
            label: section.getAttribute("aria-label"), count: el.querySelectorAll("section").length,
            travel: layouts.offsetLeft - streams.offsetLeft,
            x: new DOMMatrix(getComputedStyle(nav, "::before").transform).m41,
            opacity: Number(getComputedStyle(section).opacity), height: rect.height, width: section.clientWidth
        };
    });
    assert.equal(mid.label, "Layouts");
    assert.equal(mid.count, 1);
    assert.ok(mid.x > 0 && mid.x < mid.travel, "The active highlight should glide between buttons");
    assert.ok(mid.opacity > 0 && mid.opacity < 1, "The new page fades in");
    const lastHeight = await panel.evaluate(el => {
        const animations = el.getAnimations({ subtree: true });
        for (const a of animations) a.currentTime = a.effect.getTiming().duration - 1;
        const height = el.getBoundingClientRect().height;
        for (const a of animations) a.finish();
        return height;
    });
    const end = await panel.boundingBox();
    assert.equal(mid.width, await panel.locator("section").evaluate(n => n.clientWidth),
        "A transient scrollbar shifted the layout during expansion");
    assert.ok((mid.height - start.height) * (mid.height - end.height) < 0, "The panel height should ease between sizes");
    assert.ok(Math.abs(lastHeight - end.height) < 1, "The panel jumped as the tab animation ended");
    await page.locator("main").evaluate(n => n.style.transform = "");
    for (const width of [1280, 836, 800, 784, 768, 767, 696, 480, 340]) {
        await page.setViewportSize({ width, height: 960 });
        const clearance = await panel.locator("h1").evaluate(title => {
            const text = document.createRange();
            text.selectNodeContents(title.lastChild);
            const box = text.getBoundingClientRect();
            const nav = title.nextElementSibling.getBoundingClientRect();
            return nav.top >= box.bottom || nav.left - box.right >= 8;
        });
        assert.ok(clearance, "The tabs crowd the manager title at " + width);
        assert.ok(await panel.locator("nav").evaluate(nav => {
            const [left, right] = [...nav.querySelectorAll("button")].map(b => b.getBoundingClientRect());
            const highlight = getComputedStyle(nav, "::before");
            return Math.abs(new DOMMatrix(highlight.transform).m41 - (right.left - left.left)) < 1
                && Math.abs(parseFloat(highlight.width) - right.width) < 1
                && Math.abs(parseFloat(highlight.height) - right.height) < 1;
        }), "Active highlight fits the Layouts tab at " + width);
    }
    await page.setViewportSize({ width: 1280, height: 960 });
    await panel.evaluate(async el => {
        const [streams, layouts] = el.querySelectorAll("nav button");
        for (const tab of [streams, layouts, streams]) {
            tab.click();
            await new Promise(requestAnimationFrame);
        }
    });
    await settle(panel);
    assert.equal(await panel.locator("nav [aria-pressed=true]").innerText(), "Streams");
    assert.ok(Math.abs((await panel.boundingBox()).height * .85 - start.height) < 1);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByRole("button", { name: "Layouts", exact: true }).press("Enter");
    assert.equal(await panel.locator("section").getAttribute("aria-label"), "Layouts");
    assert.equal(await panel.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
    await page.setViewportSize({ width: 340, height: 480 });
    await page.locator("summary").first().click();
    assert.ok(await panel.locator("section").evaluate(n => n.scrollHeight > n.clientHeight && n.scrollTop > 0));
    assert.deepEqual(errors, []);
});

test("Settings opens smoothly with the manager and can close before the first transition ends", async t => {
    const { page, errors } = await mountManager(t);
    const manager = page.getByRole("dialog", { name: "Stream Manager" });
    const gear = page.getByRole("button", { name: "Settings", exact: true });
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await settle(manager);
    const start = await manager.boundingBox();
    const mid = await gear.evaluate(async button => {
        button.click();
        await Promise.resolve();
        const root = button.closest('[role="dialog"]');
        const dialog = root.querySelector('[role="dialog"]');
        const animations = root.getAnimations({ subtree: true });
        for (const a of animations) {
            a.pause();
            a.currentTime = 40;
        }
        const shade = getComputedStyle(dialog.parentElement);
        return {
            height: root.offsetHeight, opacity: Number(getComputedStyle(dialog).opacity),
            blur: parseFloat(shade.backdropFilter.match(/[\d.]+/)?.[0]), shade: Number(shade.opacity),
            overflow: getComputedStyle(root).overflow, scroll: root.scrollTop,
            offset: new DOMMatrix(getComputedStyle(dialog).transform).m42,
            focus: document.activeElement.textContent, inert: button.closest("header").inert
        };
    });
    assert.ok(mid.blur >= 4 && mid.shade === 1, "Blur the manager before the new labels become legible");
    assert.ok(mid.opacity > 0 && mid.opacity < 1, "Fade in the dialog independently of the backdrop");
    assert.ok(mid.offset > 0 && mid.offset <= 10, "The dialog settles into position");
    assert.ok(["hidden", "clip"].includes(mid.overflow) && mid.scroll === 0, "The backdrop stays inside the growing manager");
    assert.equal(mid.focus, "General");
    assert.ok(mid.inert);
    await page.keyboard.press("Escape");
    assert.equal(await settings.count(), 0);
    assert.ok(await gear.evaluate(n => n === document.activeElement));
    await gear.press("Enter");
    await settle(manager);
    const end = await manager.boundingBox();
    assert.ok(start.height < mid.height && mid.height < end.height, "The shell grows without jumping");
    assert.equal(await settings.count(), 1);
    await page.keyboard.press("Escape");
    await settle(manager);
    assert.deepEqual(await manager.boundingBox(), start);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await gear.press("ArrowUp");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Advanced");
    assert.equal(await manager.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
    assert.deepEqual(errors, []);
});

test("Settings categories keep their targets steady while content changes height", async t => {
    const { page, errors } = await mountManager(t, { ignoreDefaultArgs: ["--hide-scrollbars"] });
    const manager = page.getByRole("dialog", { name: "Stream Manager" });
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await settle(manager);
    const start = await settings.boundingBox();
    const general = settings.getByRole("tab", { name: "General" });
    const top = (await general.boundingBox()).y;
    const mid = await settings.getByRole("tab", { name: "Shortcuts" }).evaluate(async tab => {
        tab.click();
        await Promise.resolve();
        const dialog = tab.closest('[role="dialog"]');
        for (const a of dialog.getAnimations({ subtree: true })) {
            a.pause();
            a.currentTime = a.effect.getTiming().duration / 4;
        }
        const pane = dialog.querySelector('[role="tabpanel"]');
        return {
            height: dialog.getBoundingClientRect().height, width: pane.clientWidth,
            top: dialog.querySelector('[role="tab"]').getBoundingClientRect().top,
            opacity: Number(getComputedStyle(pane).opacity)
        };
    });
    await settings.evaluate(el => el.getAnimations({ subtree: true }).forEach(a => a.finish()));
    const end = await settings.boundingBox();
    assert.ok(start.height < mid.height && mid.height < end.height, "Ease between category heights");
    assert.ok(mid.opacity > 0 && mid.opacity < 1);
    assert.ok(Math.abs(mid.top - top) < 1);
    assert.equal(mid.width, await settings.getByRole("tabpanel").evaluate(n => n.clientWidth));
    await general.focus();
    for (const key of ["Home", "End", "ArrowUp", "Home"]) await page.keyboard.press(key);
    await settle(manager);
    assert.equal(await settings.getByRole("tabpanel", { name: "General" }).count(), 1);
    assert.ok(await general.evaluate(el => el === document.activeElement));
    assert.deepEqual(await settings.boundingBox(), start);
    assert.deepEqual(errors, []);
});

test("Settings keeps its controls aligned during entry and compact category changes", async t => {
    const { page, errors } = await mountManager(t, { ignoreDefaultArgs: ["--hide-scrollbars"] });
    const manager = page.getByRole("dialog", { name: "Stream Manager" });
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await settle(manager);
    const first = await manager.evaluate(async root => {
        root.querySelector('[aria-label="Settings"]').click();
        await Promise.resolve();
        const animations = root.getAnimations({ subtree: true });
        for (const a of animations) { a.pause(); a.currentTime = 0; }
        const width = root.querySelector('[role="tabpanel"]').clientWidth;
        for (const a of animations) a.finish();
        return width;
    });
    assert.equal(first, await settings.getByRole("tabpanel").evaluate(n => n.clientWidth),
        "No flash of scrollbars when the manager starts smaller than Settings");
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const width of [352, 372, 402, 418, 482, 563, 645, 768]) {
        await page.setViewportSize({ width, height: 630 });
        const shifted = await settings.getByRole("tab").evaluateAll(async tabs => {
            const positions = () => tabs.map(tab => {
                const { x, y, width } = tab.getBoundingClientRect();
                return [x, y, width].join();
            }).join();
            const before = positions();
            for (const tab of tabs) {
                tab.click();
                await Promise.resolve();
                if (positions() !== before) return tab.textContent;
            }
        });
        assert.equal(shifted, undefined, "Settings moved its targets at " + width);
    }
    assert.deepEqual(errors, []);
});

test("Settings remains usable when the compact header and categories take most of the height", async t => {
    const { page, errors } = await mountManager(t, { ignoreDefaultArgs: ["--hide-scrollbars"] });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const gear = page.getByRole("button", { name: "Settings", exact: true });
    for (const [width, height] of [[345, 250], [352, 300], [600, 215], [418, 375], [418, 630]]) {
        await page.setViewportSize({ width, height });
        await gear.press("ArrowUp");
        const pane = page.getByRole("tabpanel", { name: "Advanced" });
        assert.ok(await pane.evaluate(n => {
            const heading = n.querySelector("h3").getBoundingClientRect();
            const version = n.querySelector("strong").getBoundingClientRect();
            const bounds = n.getBoundingClientRect();
            return heading.top >= bounds.top && version.bottom <= bounds.bottom;
        }), "Read the heading and version without scrolling at " + width + " × " + height);
        if (width === 345) {
            for (const tab of await page.getByRole("tab").all()) {
                await tab.click({ timeout: 1500 });
                assert.equal(await tab.getAttribute("aria-selected"), "true");
            }
        }
        const report = page.getByRole("button", { name: "Preview report" });
        await report.scrollIntoViewIfNeeded({ timeout: 1500 });
        assert.ok(await report.evaluate(n => {
            const r = n.getBoundingClientRect();
            return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === n;
        }), "Report button reachable at " + width + " × " + height);
        await page.keyboard.press("Escape");
        assert.ok(await gear.evaluate(n => n === document.activeElement));
    }
    assert.deepEqual(errors, []);
});

test("Settings switches apply immediately and ease to the latest selection", async t => {
    const { page, errors } = await mountManager(t);
    const manager = page.getByRole("dialog", { name: "Stream Manager" });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await settle(manager);
    const pin = page.getByRole("switch", { name: "Pin new popouts" });
    const thumb = () => pin.evaluate(input => new DOMMatrix(getComputedStyle(input, "::before").transform).m41);
    assert.equal(await thumb(), 0);
    const mid = await pin.evaluate(input => {
        input.click();
        for (const a of input.getAnimations({ subtree: true })) {
            a.pause();
            a.currentTime = a.effect.getTiming().duration / 4;
        }
        return new DOMMatrix(getComputedStyle(input, "::before").transform).m41;
    });
    assert.ok(await pin.isChecked());
    assert.ok(mid > 0 && mid < 15, "Switch thumb travels with the track");
    await pin.press("Space");
    await settle(manager);
    assert.equal(await thumb(), 0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pin.press("Space");
    assert.equal(await thumb(), 15);
    assert.equal(await manager.evaluate(n => n.getAnimations({ subtree: true }).length), 0);
    assert.deepEqual(errors, []);
});

test("layout editor survives native scrolling, slot changes and unmount", async t => {
    const { page, errors } = await mountManager(t);
    const click = name => page.getByRole("button", { name, exact: true }).click({ timeout: 3000 });
    const selected = page.getByLabel("Selected slot");
    assert.ok(await page.getByRole("dialog").evaluate(n => n === document.activeElement));
    await page.keyboard.press("Shift+Tab");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Find displays");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Streams");
    const gear = page.getByRole("button", { name: "Settings", exact: true });
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    const tabs = settings.getByRole("tablist");
    const panel = settings.getByRole("tabpanel");
    const close = settings.getByRole("button", { name: "Close Settings" });
    await gear.press("ArrowDown");
    await settings.waitFor({ timeout: 1500 });
    await settle(page.locator("#vc-stream-windows-manager"));
    assert.equal(await settings.getByRole("switch").count(), 3);
    const box = await settings.boundingBox(), left = await tabs.boundingBox(), right = await panel.boundingBox();
    const parent = await page.locator("#vc-stream-windows-manager").boundingBox();
    assert.equal(box.width, 760);
    assert.ok(Math.abs(box.height - 445.75) < 1, "Original desktop Settings proportions");
    assert.equal(left.width, 166);
    assert.equal(right.x - left.x, 190);
    assert.equal(right.width, 522);
    const switches = await panel.getByRole("switch").evaluateAll(nodes => nodes.map(n => {
        const r = n.getBoundingClientRect(), parent = n.closest('[role="dialog"]').getBoundingClientRect();
        return [r.x - parent.x, Math.round(r.y - parent.y), r.width, r.height];
    }));
    assert.deepEqual(switches, [[692, 134, 36, 21], [692, 203, 36, 21], [692, 271, 36, 21]]);
    assert.ok(Math.abs(box.x + box.width / 2 - parent.x - parent.width / 2) < 1);
    assert.ok(Math.abs(box.y + box.height / 2 - parent.y - parent.height / 2) < 1);
    assert.ok(left.x + left.width < right.x && Math.abs(left.y - right.y) < 1, "Sidebar beside settings");
    assert.ok(await page.locator("header").evaluate(n => n.inert));
    await page.keyboard.press("End");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Advanced");
    assert.ok(Math.abs((await tabs.getByRole("tab").first().boundingBox()).y - left.y) < 1, "Category targets stay put");
    await page.evaluate(() => document.activeElement.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    assert.ok(await settings.isVisible());
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Advanced");
    await page.keyboard.press("Escape");
    assert.equal(await settings.count(), 0);
    assert.ok(await gear.evaluate(el => el === document.activeElement));
    await gear.click();
    for (const [name, height] of [["Appearance", 446], ["Windows", 450], ["Automation", 450], ["Advanced", 446]]) {
        await tabs.getByRole("tab", { name }).click();
        await settle(settings);
        assert.ok(Math.abs((await settings.boundingBox()).height - height) < 1, name + " matches the preview at desktop width");
        if (name === "Windows") assert.match(await panel.innerText(), /1 connected · 2560 × 1392/);
    }
    await click("Preview report");
    const report = settings.getByLabel("Diagnostics report");
    await report.waitFor({ timeout: 1500 });
    assert.ok(await report.evaluate(n => n.getBoundingClientRect().bottom <= n.closest('[role="tabpanel"]').getBoundingClientRect().bottom + 1),
        "Preview report reveals the text without manual scrolling");
    for (const content of [report, settings.getByRole("heading", { name: "Settings" })]) {
        const text = await content.boundingBox();
        await page.mouse.move(text.x + 5, text.y + 10);
        await page.mouse.down();
        await page.mouse.move(parent.x + 4, text.y + 10, { steps: 8 });
        await page.mouse.up();
        assert.ok(await report.isVisible(), "Releasing a selection outside Settings keeps the report open");
    }
    await page.locator(".vc-sw-shade").click({ position: { x: 16, y: 16 }, timeout: 1500 });
    assert.equal(await settings.count(), 0, "Backdrop closes only Settings");
    await page.evaluate(() => window.failStartup());
    await gear.click();
    assert.match(await panel.innerText(), /Stream controls paused[\s\S]*getWindow/);
    assert.doesNotMatch(await panel.innerText(), /Loading settings/);
    await click("Check again");
    assert.equal(await settings.getByRole("switch").count(), 3);
    await close.click();
    await gear.press("Enter");
    await page.keyboard.press("Tab");
    assert.ok(await settings.getByRole("switch").first().evaluate(n => n === document.activeElement));
    await settings.getByRole("switch").last().press("Tab");
    assert.ok(await close.evaluate(el => el === document.activeElement));
    await page.keyboard.press("Shift+Tab");
    assert.ok(await settings.getByRole("switch").last().evaluate(n => n === document.activeElement));
    await page.setViewportSize({ width: 850, height: 250 });
    assert.ok(await tabs.evaluate(n => n.scrollHeight > n.clientHeight));
    await tabs.getByRole("tab", { name: "General" }).press("ArrowUp");
    assert.ok(await tabs.evaluate(n => n.scrollTop > 0));
    await close.click();
    for (const width of [740, 420, 352]) {
        await page.setViewportSize({ width, height: 550 });
        await gear.click();
        for (const tab of await tabs.getByRole("tab").all()) {
            await tab.click({ timeout: 1500 });
            assert.ok(await panel.getByRole("heading").first().isVisible());
            assert.ok(await settings.evaluate(n => [n, ...n.querySelectorAll("[role=tabpanel], [role=tablist]")].every(
                x => x.scrollWidth <= x.clientWidth + 1)), "No horizontal overflow at " + width + " in " + await tab.innerText());
        }
        await close.click({ timeout: 1500 });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await click("Layouts");
    assert.equal(await page.getByRole("dialog", { name: "Stream Manager" }).count(), 1);
    const focusText = () => page.evaluate(() => document.activeElement.textContent);
    const inside = () => page.getByRole("dialog").evaluate(root => root.contains(document.activeElement));
    const streams = page.getByRole("button", { name: "Streams", exact: true });
    const layouts = page.getByRole("button", { name: "Layouts", exact: true });
    const custom = page.locator(".vc-sw-custom");
    const header = page.locator("header");
    assert.ok(await header.evaluate(h => !h.inert && getComputedStyle(h).filter === "none"), "Layouts uses the active header");
    assert.equal(await layouts.getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator(".vc-sw-underlay, [aria-label='Back to streams']").count(), 0);
    await streams.focus();
    await page.keyboard.press("Shift+Tab");
    assert.equal(await focusText(), "Custom layouts");
    await page.keyboard.press("Tab");
    assert.ok(await streams.evaluate(n => n === document.activeElement));
    await page.setViewportSize({ width: 1240, height: 688 });
    await page.getByText("Custom layouts", { exact: true }).click();
    await page.waitForFunction(() => {
        const section = document.querySelector("section");
        const custom = section.querySelector(".vc-sw-custom");
        const pane = section.getBoundingClientRect();
        const save = custom.querySelector(".vc-sw-actions").getBoundingClientRect();
        return custom.open && custom.getBoundingClientRect().top >= pane.top && save.bottom <= pane.bottom;
    }, null, { timeout: 1500 }).catch(() => assert.fail("Expanding Custom layouts left its controls below the fold"));
    await click("Import");
    assert.ok(await inside(), "Import left the dialog");
    await click("Back");
    assert.ok(await inside(), "Back from import left the dialog");
    assert.ok(await page.getByRole("button", { name: "Save current" }).isVisible(), "Import collapsed Custom layouts");
    await page.getByLabel("Layout display").focus();
    await page.keyboard.press("Escape");
    assert.ok(await page.getByRole("button", { name: "Design a layout" }).isVisible());
    assert.ok(await inside(), "Escape from Layouts left the dialog");
    await page.evaluate(() => window.addDefault());
    await click("Layouts");
    assert.equal(await custom.evaluate(n => n.open), false, "Defaults must not auto-expand the section");
    await custom.locator("summary").click();
    await page.getByLabel("Layout name").fill("Game night");
    await page.getByRole("button", { name: "Forget", exact: true }).press("Enter");
    await page.keyboard.press("Escape");
    assert.ok(await page.getByRole("button", { name: "Forget", exact: true }).evaluate(n => document.activeElement === n));
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Remove default", exact: true }).click({ timeout: 1000 });
    assert.ok(await inside(), "Forgetting the last default lost focus");
    assert.ok(await page.getByLabel("Layout name").isVisible(), "Deleting the last default hid the draft");
    assert.equal(await page.getByLabel("Layout name").inputValue(), "Game night");
    await page.evaluate(() => window.addPreset());
    for (const action of ["Delete", "Update"]) {
        await page.getByRole("button", { name: action, exact: true }).press("Enter", { timeout: 2000 });
        assert.equal(await focusText(), "Cancel", action + " must keep focus on the safe action");
        await page.keyboard.press("Enter");
        assert.equal(await focusText(), action, "Cancel must return focus to " + action);
    }
    await streams.click();
    await layouts.click();
    assert.equal(await custom.evaluate(n => n.open), false, "A saved layout must not auto-expand the section");
    await page.locator("section").evaluate(async n => { await Promise.all(n.getAnimations().map(a => a.finished)); });
    for (const open of [false, true]) {
        if (open) await custom.locator("summary").click();
        for (const width of [1280, 720, 622, 380]) {
            await page.setViewportSize({ width, height: 750 });
            const gaps = await page.locator("section").evaluate(section => {
                const first = section.querySelector(".vc-sw-builtins").getBoundingClientRect();
                const last = section.querySelector(".vc-sw-custom").getBoundingClientRect();
                const root = section.parentElement.getBoundingClientRect();
                const top = section.parentElement.querySelector("header").getBoundingClientRect().bottom;
                const bottom = section.getBoundingClientRect().top + section.scrollHeight;
                return [first.top + section.scrollTop - top, first.left - root.left,
                    root.right - last.right, bottom - last.bottom - section.scrollTop].map(Math.round);
            });
            assert.ok(Math.min(...gaps) >= 12 && Math.max(...gaps) - Math.min(...gaps) <= 1,
                "Even Layouts margins at " + width + " (open " + open + "): " + gaps);
        }
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await gear.click();
    await close.click();
    assert.ok(await custom.evaluate(n => n.open), "Closing Settings preserves the expanded tab");
    await page.keyboard.press("Escape");
    await click("Design a layout");
    assert.ok(await inside(), "Opening the editor lost focus");
    await click("Add custom slot");
    await click("Add custom slot");
    assert.deepEqual(errors, []);
    assert.equal(await selected.inputValue(), "1");
    const slots = page.locator(".vc-sw-preview button");
    async function checkCenters() {
        await slots.first().scrollIntoViewIfNeeded();
        const targets = await slots.evaluateAll(nodes => nodes.map(node => {
            const { x, y, width, height } = node.getBoundingClientRect();
            return nodes.indexOf(document.elementFromPoint(x + width / 2, y + height / 2)?.closest("button"));
        }));
        assert.deepEqual(targets, [0, 1], "Both slot centers must hit their own button");
    }
    await checkCenters();
    await slots.first().click({ timeout: 3000 });
    assert.equal(await selected.inputValue(), "0");
    await checkCenters();
    await slots.last().click({ timeout: 3000 });
    assert.equal(await selected.inputValue(), "1");
    await selected.selectOption("0");
    await click("Remove slot");
    assert.equal(await selected.locator("option").count(), 1);
    await click("Cancel");
    await click("Design layout");
    await page.getByLabel("Template for display 1").selectOption("Side by side");
    await checkCenters();
    await selected.selectOption("1");
    await click("Cancel");
    assert.ok(await page.getByText("Design layout", { exact: true }).isVisible());
    for (const corner of ["Top left", "Top right", "Bottom right", "Bottom left"]) {
        const target = page.getByRole("button", { name: "Pin camera at " + corner, exact: true });
        if (corner.startsWith("Top")) await target.press("Enter");
        else await target.click();
        assert.equal(await target.getAttribute("aria-pressed"), "true");
        assert.equal(await page.getByLabel("Camera corner").inputValue(), corner);
        const preview = page.locator("[data-corner]");
        const art = await preview.boundingBox();
        const webcam = await preview.locator(".vc-sw-webcam").boundingBox();
        assert.ok(webcam.width > 0 && webcam.height > 0);
        assert.equal(webcam.x > art.x + art.width / 2, corner.endsWith("right"));
        assert.equal(webcam.y > art.y + art.height / 2, corner.startsWith("Bottom"));
    }
    await page.evaluate(() => window.offerUndo());
    const undo = page.getByRole("button", { name: "Undo placement" });
    await undo.focus({ timeout: 2000 });
    await page.keyboard.press("Enter");
    await undo.waitFor({ state: "detached", timeout: 2000 });
    assert.ok(await layouts.evaluate(n => n === document.activeElement));
    await click("Streams");
    for (const selector of [".vc-sw-monitor", ".vc-sw-display"]) {
        await page.evaluate(() => window.testMap());
        await page.getByText("Pop out", { exact: true }).waitFor({ timeout: 2000 });
        const control = page.locator(selector);
        await control.focus({ timeout: 2000 });
        if (selector === ".vc-sw-monitor") await page.keyboard.press("Enter");
        else await control.selectOption("0");
        await page.getByText("Cancel", { exact: true }).waitFor({ timeout: 2000 });
        assert.ok(await control.evaluate(el => el === document.activeElement), selector + " retained focus");
        if (selector === ".vc-sw-monitor") await page.keyboard.press("Space");
        else {
            assert.equal(await control.evaluate(n => n.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }))), false);
            await page.keyboard.press("Enter");
            await page.keyboard.press("Tab");
            assert.ok(await page.getByText("Cancel", { exact: true }).evaluate(n => n === document.activeElement));
        }
        assert.equal(await page.evaluate(() => window.opens), 1);
    }
    await click("Layouts");
    assert.equal(await page.getByRole("group", { name: "Monitor map" }).count(), 0);
    await page.getByRole("dialog").focus();
    await page.keyboard.press("Tab");
    assert.ok(await streams.evaluate(el => el === document.activeElement));
    await page.setViewportSize({ width: 1240, height: 688 });
    await page.evaluate(() => window.offerUndo());
    await custom.locator("summary").click();
    await click("Edit / rename");
    await page.getByRole("button", { name: "Save changes" }).waitFor({ timeout: 1500 });
    assert.equal(await page.locator("section").evaluate(s => s.scrollTop), 0,
        "Edit / rename should open at the name, save and cancel controls");
    await undo.click();
    await click("Percentages");
    const editorClose = page.getByRole("button", { name: "Close layout editor" });
    assert.ok(await header.evaluate(h => h.inert && getComputedStyle(h).filter !== "none"));
    const buttons = await header.locator("button").all();
    assert.equal(buttons.length, 4);
    for (const button of buttons) {
        const { x, y, width, height } = await button.boundingBox();
        await page.mouse.click(x + width / 2, y + height / 2);
        assert.ok(await editorClose.isVisible() && !await settings.isVisible());
        assert.ok(!await button.evaluate(b => b.matches(":hover")), "Header revealed on hover");
    }
    assert.ok(await page.locator(".vc-sw-underlay button:enabled").first().evaluate(el => {
        el.focus();
        return el !== document.activeElement;
    }), "The editor background took focus");
    await editorClose.focus();
    await page.keyboard.press("Shift+Tab");
    assert.equal(await focusText(), "Save changes");
    await page.keyboard.press("Tab");
    assert.ok(await editorClose.evaluate(el => el === document.activeElement));
    await page.getByLabel("Design name").fill("Temporary edit");
    await editorClose.click();
    await click("Discard and close");
    assert.ok(await custom.evaluate(n => n.open), "Discard left the saved list collapsed");
    await click("Streams");
    assert.ok(await inside(), "Switching to Streams left the dialog");
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.deepEqual(errors, []);
});

function snapshot(element) {
    const clone = element.cloneNode(true);
    const values = element.querySelectorAll("input,select");
    clone.querySelectorAll("input,select").forEach((node, i) => {
        if (node.tagName === "SELECT")
            [...node.options].forEach((o, j) => o.toggleAttribute("selected", values[i].selectedIndex === j));
        else if (node.type === "checkbox") node.toggleAttribute("checked", values[i].checked);
        else node.setAttribute("value", values[i].value);
    });
    return clone.outerHTML;
}

test("idle monitor map fits the panel and leaves the layout actions reachable", async t => {
    const c = await call(t, { shares: [] });
    const page = await freshPage(t);
    const html = snapshot(c.doc.querySelector("#vc-stream-windows-manager"));
    await page.setContent(base + "<style>" + css + "</style><main>" + html + "</main>");
    const map = page.getByRole("group", { name: "Monitor map" });
    assert.equal(await map.getByRole("button").count(), 0);
    for (const [width, light] of [[931, false], [600, true], [380, false], [320, true], [300, false]]) {
        await page.locator("main").evaluate((node, [w, light]) => {
            node.style.width = w + "px";
            document.body.classList.toggle("theme-light", light);
        }, [width, light]);
        const visible = await map.locator(".vc-sw-monitor").evaluateAll(nodes => nodes.map(node => {
            const label = node.querySelector(".vc-sw-caption").getBoundingClientRect();
            const screen = node.querySelector(".vc-sw-screen").getBoundingClientRect();
            const size = node.querySelector("small").getBoundingClientRect();
            return label.bottom < screen.top && screen.bottom < size.top && screen.width >= 84 &&
                Math.abs(screen.width / screen.height - 16 / 9) < .02;
        }));
        assert.deepEqual(visible, [true, true, true], "Idle displays at " + width);
        const rows = await map.locator(".vc-sw-screen").evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
        assert.equal(new Set(rows).size, 1, "Keep three displays in physical order across one row at " + width);
        assert.ok(await page.locator("section").evaluate(n => n.scrollWidth <= n.clientWidth + 1));
        for (const name of ["Design a layout", "Find displays"])
            await page.getByRole("button", { name, exact: true }).click({ trial: true, timeout: 1500 });
    }
});

test("layout cards show centered three-quarter previews and full saved positions before a call", async t => {
    const c = await call(t, { shares: [] });
    c.click("Design a layout");
    c.input(c.doc.querySelector('[aria-label="Design name"]'), "Even split");
    c.input(c.doc.querySelector('[aria-label="Template for display 1"]'), "Side by side");
    c.click("Save layout");
    const page = await freshPage(t, { viewport: { width: 1280, height: 999 } });
    const html = snapshot(c.doc.querySelector("#vc-stream-windows-manager"));
    await page.setContent(base + "<style>" + css + "</style><main>" + html + "</main>");
    const sizes = await page.locator(".vc-sw-pair-art").evaluateAll(nodes => nodes.map(n => [n.offsetWidth, n.offsetHeight]));
    assert.deepEqual(sizes, [[309, 174], [309, 174]]);
    const saved = page.getByRole("group", { name: "Even split" });
    assert.equal(await saved.count(), 1);
    const frames = await saved.locator(".vc-sw-saved-map span").evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().toJSON()));
    assert.equal(frames.length, 2);
    assert.ok(frames[0].width >= 50 && Math.abs(frames[0].width - frames[1].width) <= 1);
    assert.ok(Math.abs(frames[0].right - frames[1].left) <= 1 && frames[0].top === frames[1].top);
    for (const width of [1280, 696, 480, 340]) {
        await page.setViewportSize({ width, height: 720 });
        for (const art of await page.locator(".vc-sw-pair-art").all()) {
            assert.ok(await art.evaluate(n => {
                const box = n.getBoundingClientRect(), card = n.closest(".vc-sw-card");
                const bounds = card.getBoundingClientRect();
                const inner = card.clientWidth - parseFloat(getComputedStyle(card).paddingInlineStart) * 2;
                return Math.abs(box.left + box.right - bounds.left - bounds.right) < 1
                    && Math.abs(box.width - inner * .75) < 1 && Math.abs(box.height - box.width * 9 / 16) < 1;
            }), "Centered 16:9 layout preview at " + width);
        }
        assert.ok(await page.locator("section").evaluate(el => el.scrollWidth <= el.clientWidth + 1), "Layout overflow at " + width);
        for (const name of ["Apply", "Edit / rename", "Duplicate", "Export", "Update", "Delete"])
            await saved.getByRole("button", { name, exact: true }).click({ trial: true, timeout: 1500 });
    }
});

for (const pixels of [false, true]) test("layout fields pass focus to the next field after a change, pixels=" + pixels, async t => {
    const { page, errors } = await mountManager(t);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByRole("button", { name: "Layouts", exact: true }).click();
    await page.getByRole("button", { name: "Design layout", exact: true }).click();
    await page.getByLabel("Template for display 1").selectOption("Side by side");
    if (pixels) await page.getByLabel("Selected slot").selectOption("1");
    await (pixels ? page.getByText("Position and size") : page.getByRole("button", { name: "Percentages" })).click();
    const fields = pixels ? page.locator(".vc-sw-dimensions input") : page.getByLabel(/^Slot 2 \w+ percent$/);
    const focused = () => fields.evaluateAll(nodes => nodes.indexOf(document.activeElement));
    await fields.nth(2).click();
    await fields.nth(2).fill(pixels ? "1400" : "40");
    await page.keyboard.press("Tab");
    assert.equal(await focused(), 3, "Tab lost the next field");
    await page.keyboard.type("70");
    assert.equal(await fields.nth(3).inputValue(), "70");
    // Widening the right slot also moves its left edge. That field must survive the click.
    await fields.nth(2).fill(pixels ? "1500" : "60");
    await fields.nth(0).click();
    assert.equal(await focused(), 0, "Clicking another field lost it");
    await fields.nth(0).fill("10");
    await page.keyboard.press("Shift+Tab");
    assert.ok(await page.evaluate(() => document.activeElement.matches("summary, select")), "Shift+Tab lost the previous control");
    await fields.nth(3).focus();
    await fields.nth(3).evaluate(n => n.blur());
    await page.getByLabel("Design name").fill("Desk");
    assert.ok(await page.getByLabel("Design name").evaluate(n => n === document.activeElement));
    // Removing the focused control still returns focus to the manager.
    await page.getByRole("button", { name: "Cancel", exact: true }).press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement.id), "vc-stream-windows-manager");
    assert.deepEqual(errors, []);
});

test("layout editor wraps the longest names in narrow windows", async t => {
    const { page, errors } = await mountManager(t);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => window.testSources(["W".repeat(32), "M".repeat(32)]));
    await page.getByRole("button", { name: "Layouts", exact: true }).click();
    await page.getByRole("button", { name: "Design layout", exact: true }).click();
    await page.getByLabel("Template for display 1").selectOption("Side by side");
    await page.getByText("Position and size").click();
    for (const width of [931, 600, 420, 360]) {
        await page.setViewportSize({ width, height: 720 });
        const overflow = await page.locator("section").evaluate(n => n.scrollWidth - n.clientWidth);
        assert.ok(overflow <= 0, "The editor scrolls sideways by " + overflow + " px at " + width);
    }
    assert.deepEqual(errors, []);
});

test("saved overlay shows the camera even when only its full-size share is pinned", async t => {
    const c = await call(t, { cameras: ["11"] });
    c.click("Pop out all");
    await c.advance(2200);
    c.click("Pin", c.card(share("11")));
    const screen = c.displays[0].workArea;
    c.pop(share("11")).setBounds(screen);
    c.pop("11").setBounds({ x: screen.x + screen.width - 480, y: screen.y, width: 480, height: 270 });
    await c.advance(1600);
    c.click("Layouts");
    c.click(c.doc.querySelector(".vc-sw-custom summary"));
    c.input(c.doc.querySelector('[aria-label="Layout name"]'), "Corner");
    c.click("Save current");
    const page = await freshPage(t);
    const html = snapshot(c.doc.querySelector("#vc-stream-windows-manager"));
    await page.setContent(base + "<style>" + css + "</style><main>" + html + "</main>");
    const map = page.getByRole("group", { name: "Corner", exact: true }).locator(".vc-sw-saved-map");
    assert.equal(await map.locator("[data-pinned] .vc-sw-landscape").count(), 1);
    const camera = map.locator(".vc-sw-webcam");
    await camera.scrollIntoViewIfNeeded({ timeout: 1500 });
    assert.ok(await camera.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), "The full-size window covered the saved camera preview");
});

for (const state of ["camera only", "volume disabled", "connection unavailable"]) {
    test("wide video rows keep display and window controls together without sliders · " + state, async t => {
        const camera = state === "camera only";
        const c = await call(t, { shares: camera ? [] : ["11"], cameras: camera ? ["11"] : [] });
        if (state === "connection unavailable") c.engine.live.delete("11");
        c.settings({ audio: state !== "volume disabled" });
        await c.advance(1000);
        const page = await freshPage(t);
        const check = async action => {
            const html = snapshot(c.doc.querySelector("#vc-stream-windows-manager"));
            await page.setContent(base + "<style>" + css + "</style><main>" + html + "</main>");
            const row = page.locator(".vc-sw-video");
            assert.equal(await row.locator("input[type=range]").count(), 0);
            if (camera) assert.ok(await row.getByText("Uses voice chat").isVisible());
            if (state === "connection unavailable") assert.match(await row.innerText(), /Independent audio unavailable/);
            assert.ok(await row.getByRole("button", { name: action, exact: true }).isVisible());
            for (const width of [931, 856, 736, 544]) {
                await page.locator("main").evaluate((n, w) => n.style.width = w + "px", width);
                const { height, fits, centers } = await row.evaluate(card => {
                    const rect = card.getBoundingClientRect();
                    const controls = [...card.querySelectorAll("button, select, summary")].filter(n => n.checkVisibility()).map(n => n.getBoundingClientRect());
                    return {
                        height: rect.height,
                        fits: controls.every(r => r.left >= rect.left && r.right <= rect.right),
                        centers: controls.map(r => r.y + r.height / 2)
                    };
                });
                assert.ok(fits, action + " controls overflow at " + width);
                if (width >= 736) assert.ok(height <= 80 && Math.max(...centers) - Math.min(...centers) <= 1,
                    action + " at " + width + "px has a " + height + "px card with centers " + centers);
            }
        };
        await check("Pop out");
        c.click("Pop out");
        await c.advance(1000);
        await check("Return");
    });
}

test("manager owns its desktop width, header and active video background", async t => {
    const page = await freshPage(t, { reducedMotion: "reduce", viewport: { width: 1366, height: 768 } });
    await page.route("**/*", route => route.abort());
    const c = await call(t, { cameras: ["11"], audio: "discord" });
    c.settings({ audio: true });
    c.click("Pop out all");
    await c.advance(2500);
    for (const tab of ["Streams", "Layouts"]) {
        c.click(tab);
        if (tab === "Layouts") {
            c.click("Apply side by side");
            await c.advance(4500);
            c.click(c.doc.querySelector(".vc-sw-custom summary"));
            c.input(c.doc.querySelector('[aria-label="Layout name"]'), "Saved");
            c.click("Save current");
            await c.advance();
            assert.ok(c.doc.querySelector(".vc-sw-custom").open);
        }
        const html = snapshot(c.doc.querySelector("#vc-stream-windows-manager"));
        await page.setContent(base + "<style>" + css + "</style><main>" + html + "</main>");
        const panel = page.locator("#vc-stream-windows-manager");
        const previews = panel.locator("canvas");
        assert.ok(await previews.count() >= 2);
        await previews.evaluateAll(nodes => nodes.forEach(n => { n.hidden = false; }));
        assert.equal(await panel.locator(".vc-sw-scene:has(+ canvas):visible").count(), 0, "Live frames cover fallback artwork");
        if (tab === "Layouts") {
            assert.equal(await panel.locator(".vc-sw-saved-map canvas").count(), 0);
            assert.equal(await panel.locator(".vc-sw-saved-map .vc-sw-scene:visible").count(), 2);
        }
        await previews.evaluateAll(nodes => nodes.forEach(n => { n.hidden = true; }));
        assert.ok(await panel.locator(".vc-sw-scene:visible").count() >= 2);
        await page.setViewportSize({ width: 1366, height: 768 });
        assert.equal(await panel.getAttribute("role"), "dialog");
        assert.equal(await panel.locator("header h1").textContent({ timeout: 1000 }), "Stream Manager");
        assert.equal(await panel.locator("header .vc-sw-brand:visible").count(), 1);
        assert.equal(await panel.locator("header").evaluate(el => el.inert), false);
        if (tab === "Streams") {
            assert.equal((await panel.boundingBox()).width, 931);
            const rows = await panel.locator(".vc-sw-tools button").evaluateAll(nodes =>
                nodes.map(n => Math.round(n.getBoundingClientRect().top + n.offsetHeight / 2)));
            assert.ok(Math.max(...rows) - Math.min(...rows) <= 1);
        }
        for (const [width, height] of [[1366, 768], [960, 520], [680, 520], [390, 520]]) {
            await page.setViewportSize({ width, height });
            assert.ok(await panel.evaluate(n => n.offsetWidth <= innerWidth && n.offsetHeight <= innerHeight
                && n.scrollWidth <= n.clientWidth && n.querySelector("section").scrollWidth <= n.querySelector("section").clientWidth));
            if (tab === "Layouts") {
                assert.ok(await panel.getByRole("button", { name: "Undo placement" }).isVisible());
                assert.ok(await panel.evaluate(n => {
                    const rect = selector => n.querySelector(selector).getBoundingClientRect();
                    return rect("header").bottom <= rect("section").top && rect("section").bottom <= rect("footer").top;
                }), "Layouts covers controls at " + width + " × " + height);
            }
        }
    }
});

test("launcher and settings icons stay legible in light and dark forced colors", async t => {
    const c = await call(t);
    const capture = doc => snapshot(doc.querySelector(".vc-sw-launch").closest(".vc-sw-layer"));
    const layers = [capture(c.doc)];
    c.click("Pop out");
    await c.advance(2000);
    layers.push(capture(c.pop(share("11")).doc));
    c.click("Settings");
    const manager = snapshot(c.doc.querySelector("#vc-stream-windows-manager"));
    c.click("Close Settings");
    const closed = snapshot(c.doc.querySelector("#vc-stream-windows-manager"));
    for (const colorScheme of ["light", "dark"]) {
        const page = await freshPage(t, { colorScheme, forcedColors: "active" });
        for (const layer of layers) {
            await page.setContent(base + "<style>" + css + "</style>" + layer);
            assert.ok(await page.locator(".vc-sw-launch").evaluate(node => {
                const button = getComputedStyle(node);
                return [...node.querySelectorAll("path,rect")].every(shape =>
                    getComputedStyle(shape).fill === button.color && button.backgroundColor !== button.color);
            }), colorScheme + " launcher inherits system foreground");
        }
        await page.setContent(base + "<style>" + css + "</style>" + closed);
        const settings = page.getByRole("button", { name: "Settings", exact: true });
        await settings.focus();
        assert.ok(await settings.evaluate(node => {
            const gear = getComputedStyle(node);
            const icon = getComputedStyle(node.querySelector("svg"));
            return icon.fill === "none" && icon.stroke !== gear.backgroundColor && gear.outlineStyle !== "none";
        }), colorScheme + " Settings gear and focus ring stay visible");
        await page.setContent(base + "<style>" + css + "</style>" + manager);
        assert.ok(await page.getByRole("tablist").evaluate(list => {
            const bg = getComputedStyle(list.closest('[role="dialog"]')).backgroundColor;
            return [...list.children].every(tab => getComputedStyle(tab).color !== bg)
                && getComputedStyle(list.querySelector('[aria-selected="true"]')).textDecorationLine.includes("underline");
        }), colorScheme + " Selected category is clear in high contrast");
        await page.close();
    }
});

test("manager fits the panel and floating controls leave unused video clickable", async t => {
    const page = await freshPage(t, { reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
    await page.route("**/*", route => route.abort());
    const c = await call(t, { shares: ["11", "12"], cameras: ["11"], audio: "discord" });
    c.settings({ audio: true, floating: true, borderless: false });
    c.click("Pop out all");
    await c.advance(1800);
    const manager = async width => {
        const html = snapshot(c.doc.querySelector("#vc-stream-windows-manager"));
        await page.setContent(base + "<style>" + css + "</style><main style='width:" + width + "px;padding:20px'>" + html + "</main>");
    };
    await manager(979);
    const dimensions = await page.locator("#vc-stream-windows-manager").evaluate(root =>
        ["header", ".vc-sw-map", ".vc-sw-sources", ".vc-sw-tools"].map(selector => {
            const box = root.querySelector(selector).getBoundingClientRect();
            return [Math.round(box.width), Math.round(box.height)];
        }));
    assert.deepEqual(dimensions, [[931, 68], [931, 230], [907, 203], [931, 78]], "Studio desktop geometry");
    const display = page.locator(".vc-sw-display").first();
    assert.equal((await display.boundingBox()).width, 163);
    assert.equal(await display.evaluate(n => n.selectedOptions[0].textContent), "Display 1");
    c.click("Layouts");
    // Match the preview's empty destination, without the extra covered-window warning.
    c.input(c.doc.querySelector('[aria-label="Layout display"]'), "1");
    await manager(979);
    const layout = await page.locator("section").evaluate(sheet => {
        const box = sheet.getBoundingClientRect(), root = sheet.parentElement.getBoundingClientRect();
        const cards = sheet.querySelector(".vc-sw-pairs").getBoundingClientRect();
        return [box.width, box.height, box.y - root.y, cards.width, cards.height, cards.y - box.y].map(Math.round);
    });
    assert.deepEqual(layout, [931, 514, 68, 891, 355, 73], "Full-width Layouts tab with 16:9 previews");
    c.click("Streams");
    const fullyVisible = selector => page.locator(selector).evaluateAll(nodes => {
        const { top, bottom } = document.querySelector("section").getBoundingClientRect();
        return nodes.filter(n => {
            const r = n.getBoundingClientRect();
            return r.height && r.top >= top && r.bottom <= bottom;
        }).length;
    });
    await manager(900);
    assert.equal(await fullyVisible(".vc-sw-video strong"), 3);
    assert.equal(await fullyVisible(".vc-sw-video .vc-sw-row > button:last-of-type"), 3);
    assert.equal(await fullyVisible(".vc-sw-monitor"), 3);
    const map = page.getByRole("group", { name: "Monitor map" });
    const checkLabels = async () => {
        const aligned = await map.locator(".vc-sw-monitor").evaluateAll(buttons => buttons.map(button => {
            const label = button.querySelector(".vc-sw-caption").getBoundingClientRect();
            const screen = button.querySelector(".vc-sw-screen").getBoundingClientRect();
            const size = button.querySelector("small").getBoundingClientRect();
            return label.bottom < screen.top && size.top > screen.bottom &&
                Math.abs(label.left + label.width / 2 - screen.left - screen.width / 2) < 1;
        }));
        assert.deepEqual(aligned, [true, true, true], "Display names above the screens, resolutions below");
    };
    await checkLabels();
    assert.deepEqual(await map.locator(".vc-sw-caption").allTextContents(),
        ["Display 2", "Display 1", "Display 3"], "Physical order keeps stable display numbers");
    const current = map.locator("[aria-current=true]");
    assert.ok(await current.isDisabled());
    const target = map.locator('[aria-disabled="false"]').first();
    await target.hover();
    for (const [light, accent] of [[false, "rgb(183, 179, 255)"], [true, "rgb(77, 64, 183)"]]) {
        await page.evaluate(on => document.body.classList.toggle("theme-light", on), light);
        for (const button of [current, target]) {
            const border = await button.locator(".vc-sw-screen").evaluate(n => getComputedStyle(n).borderTopColor);
            assert.equal(border, accent, "Selection and hover use the same purple as the active tab");
        }
    }
    await page.evaluate(() => document.body.classList.remove("theme-light"));
    const selection = page.getByRole("button", { name: "Select Stream 11" });
    assert.match(await selection.ariaSnapshot(), /Select Stream 11/);
    assert.match(await selection.evaluate(el => el.getAttribute("aria-describedby")?.split(" ")
        .map(id => document.getElementById(id).textContent).join(" ") ?? ""), /Screen share.*×.*Video stats unavailable/);
    const tabs = await page.locator("nav button:visible").evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect()));
    const nav = await page.locator("nav").boundingBox();
    assert.equal(tabs.length, 2);
    assert.equal(tabs[0].y, tabs[1].y);
    assert.equal(tabs[0].width, tabs[1].width);
    assert.ok(tabs[0].height >= 40 && tabs[0].width >= 128);
    assert.ok(Math.abs(tabs[0].left + tabs[1].right - nav.x * 2 - nav.width) <= 1);
    assert.ok(await page.locator(".vc-sw-video").evaluateAll(nodes => nodes.every(n => n.offsetHeight <= 80)));
    await page.getByRole("button", { name: /^More actions for / }).first().press("Enter");
    assert.ok(await page.getByText("Set default").first().isVisible());

    for (const width of [760, 768, 1280]) {
        await page.setViewportSize({ width, height: 768 });
        await manager(544);
        assert.deepEqual(await page.locator("nav button:visible").allTextContents(), ["Streams", "Layouts"]);
        assert.ok(await page.getByRole("button", { name: "Settings" }).locator("svg").isVisible());
        assert.ok(await page.locator("nav").evaluate(n => n.scrollWidth === n.clientWidth));
        assert.ok(await page.locator("section").evaluate(n => n.scrollWidth <= n.clientWidth));
        assert.equal(await fullyVisible(".vc-sw-monitor"), 3);
        assert.ok(await page.locator(".vc-sw-monitor").evaluateAll(nodes => nodes.every(node => {
            const section = node.closest("section").getBoundingClientRect();
            const tile = node.getBoundingClientRect();
            return tile.left >= section.left + 3 && tile.right <= section.right - 3;
        })), "Compact monitors leave room for keyboard focus rings");
        await checkLabels();
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    const checkAlignment = async width => {
        await manager(width);
        const centers = await page.locator(".vc-sw-level input, .vc-sw-voice").evaluateAll(nodes => nodes.map(n => {
            const range = document.createRange();
            range.selectNodeContents(n);
            const rect = n.matches("input") ? n.getBoundingClientRect() : range.getBoundingClientRect();
            return rect.x + rect.width / 2;
        }));
        assert.equal(centers.length, 3);
        assert.ok(await page.locator(".vc-sw-level button").evaluateAll(nodes =>
            nodes.every(n => n.scrollWidth <= n.clientWidth + 1)), "Audio controls fit at " + width + "px");
        assert.ok(Math.max(...centers) - Math.min(...centers) <= 1, "Camera label and volume tracks at " + width + "px: " + centers);
    };
    for (const width of [900, 830, 760, 544]) for (const solo of [true, false]) {
        c.click(solo ? "Solo" : "End solo");
        await checkAlignment(width);
    }
    c.click("Return", c.card("11"));
    await c.advance(900);
    await checkAlignment(900);
    c.click("Pop out", c.card("11"));
    await c.advance(900);
    await manager(830);
    assert.equal(await fullyVisible(".vc-sw-level input"), 2);
    assert.equal(await fullyVisible(".vc-sw-level span"), 2);
    c.settingsPage("Audio");
    await manager(830);
    assert.equal(await page.locator("nav button:visible").count(), 2);
    assert.ok(await page.getByRole("heading", { name: "Audio", exact: true }).isVisible());
    assert.equal(await fullyVisible('[aria-label^="Volume units for "]'), 2);
    assert.equal(await page.locator("[role=tabpanel] input[type=range]").count(), 0);
    c.click("Close Settings");

    c.click("Layouts");
    for (const width of [900, 544, 360]) {
        await manager(width);
        const clipped = await page.locator("section, .vc-sw-pairs, .vc-sw-pairs button, .vc-sw-pairs label")
            .evaluateAll(nodes => nodes.filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className));
        assert.deepEqual(clipped, [], "Built-in layouts fit " + width);
    }
    c.click("Design layout");
    c.click("Templates and slots");
    for (const [i, select] of [...c.doc.querySelectorAll(".vc-sw-displays select")].entries())
        c.input(select, i === 0 ? "Four-grid" : "Single");
    c.click([...c.doc.querySelectorAll(".vc-sw-preview button")].at(-1));
    for (const [width, height] of [[900, 900], [830, 768], [650, 720]]) {
        await page.setViewportSize({ width: 1366, height });
        await manager(width);
        await page.locator(".vc-sw-assignment").evaluate(n => n.scrollIntoView({ block: "nearest" }));
        assert.equal(await fullyVisible(".vc-sw-save input, .vc-sw-save button, .vc-sw-design-hint"), 5, "Name, actions and help at " + width);
        assert.equal(await fullyVisible(".vc-sw-assignment strong, [aria-label='Assign stream'], [aria-label='Slot display']"), 3);
    }

    for (const [category, action] of [["Shortcuts", "Reset shortcuts"], ["Advanced", "Preview report"]]) {
        c.settingsPage(category);
        await manager(979);
        const pane = page.getByRole("tabpanel");
        assert.ok(await pane.getByRole("button", { name: action }).isVisible());
        assert.ok(await pane.evaluate(n => n.scrollHeight <= n.clientHeight + 1), category + " actions fit a desktop panel");
    }
    c.settingsPage("Appearance");
    await manager(544);
    assert.ok(await page.getByRole("heading", { name: "Appearance", exact: true }).isVisible());
    const toggle = page.getByLabel("Borderless fullscreen");
    await page.getByText("Borderless fullscreen", { exact: true }).click();
    assert.ok(await toggle.isChecked());
    await toggle.press("Space");
    assert.ok(!await toggle.isChecked());
    await page.emulateMedia({ forcedColors: "active" });
    assert.equal(await toggle.evaluate(n => getComputedStyle(n).appearance), "auto");
    await page.emulateMedia({ forcedColors: "none" });

    const win = c.pop(share("11"));
    for (const opacity of [40, 100]) {
        c.input(c.doc.querySelector('[aria-label="Control opacity"]'), opacity);
        await c.advance(300);
        c.pointer(win.doc.body, "pointermove", { clientX: win.w.innerWidth / 2, clientY: win.w.innerHeight - 5 });
        const surface = snapshot(win.doc.querySelector(".vc-sw-layer"));
        for (const width of [360, 420, 640]) {
            await page.setViewportSize({ width, height: Math.round(width * 9 / 16) });
            for (const background of ["white", "black"]) {
                await page.setContent(base + "<article style='height:100vh;background:" + background + "'></article>" + surface);
                const bar = page.locator(".vc-sw-controls");
                assert.ok(await bar.getByText("100%").isVisible());
                assert.equal(await bar.locator("button[title][aria-label]").count(), 3);
                const box = await bar.boundingBox();
                assert.ok(box.height <= 46 && box.width <= width);
                assert.ok(await bar.evaluate(n => {
                    const row = n.firstElementChild;
                    const hit = (x, y) => document.elementFromPoint(x, y);
                    const track = row.querySelector("input").getBoundingClientRect();
                    return getComputedStyle(row).opacity === "1"
                        && getComputedStyle(n).getPropertyValue("-webkit-app-region") === "no-drag"
                        && hit(innerWidth / 2, innerHeight - 6).tagName === "ARTICLE"
                        && hit(innerWidth / 2, row.getBoundingClientRect().top + 2).tagName === "ARTICLE"
                        && hit(track.x + track.width / 2, track.y + 12).tagName === "INPUT";
                }));
                // Sample the actual composited color in the gap above the slider.
                const pixel = await page.screenshot({ clip: { x: Math.floor(width / 2), y: Math.floor(box.y + 2), width: 1, height: 1 } });
                const contrast = await page.evaluate(async data => {
                    const img = new Image();
                    img.src = "data:image/png;base64," + data;
                    await img.decode();
                    const ctx = document.createElement("canvas").getContext("2d");
                    ctx.drawImage(img, 0, 0);
                    const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map(x => x / 255)
                        .map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
                    return 1.05 / (.05 + .2126 * r + .7152 * g + .0722 * b);
                }, pixel.toString("base64"));
                assert.ok(contrast >= 4.5, "White label contrast " + contrast);
            }
        }
    }

    // Retain Chromium's actual button focus while applying the simulated popout's pointer exit.
    const bar = page.locator(".vc-sw-controls");
    const pin = bar.getByRole("button", { name: "Pin", exact: true });
    await pin.click();
    await page.mouse.move(4, 4);
    c.pointer(win.doc.body, "pointermove");
    const visible = win.doc.querySelector(".vc-sw-controls").dataset.visible;
    assert.equal(visible, "false");
    await bar.evaluate((n, value) => n.dataset.visible = value, visible);
    assert.ok(await pin.evaluate(n => document.activeElement === n));
    const state = () => bar.evaluate(n => {
        const r = n.querySelector("button").getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return [getComputedStyle(n.firstElementChild).opacity, n.contains(hit)];
    });
    assert.deepEqual(await state(), ["0", false], "Mouse focus must let the video receive clicks");
    assert.notEqual(await bar.evaluate(n => getComputedStyle(n).getPropertyValue("-webkit-app-region")), "no-drag");
    await page.keyboard.press("Tab");
    assert.deepEqual(await state(), ["1", true], "Keyboard focus reveals the controls");
});

test("an idle borderless drag handle leaves the video clickable and releases its native drag region", async t => {
    const page = await freshPage(t, { viewport: { width: 640, height: 360 } });
    const c = await call(t);
    c.settings({ borderless: true, compactBar: true, floating: false });
    c.click("Pop out");
    await c.advance(3000);
    const win = c.pop(share("11"));
    const hit = async () => {
        const layer = snapshot(win.doc.querySelector(".vc-sw-layer"));
        await page.setContent(base + "<article style='height:100vh'></article>" + layer);
        return page.evaluate(() => {
            const grip = document.getElementById("vc-stream-windows-grip");
            const style = getComputedStyle(grip);
            const target = document.elementFromPoint(innerWidth / 2, 22);
            return [style.opacity, style.getPropertyValue("-webkit-app-region"), target.tagName];
        });
    };
    c.pointer(win.doc.body, "pointermove", { clientX: win.w.innerWidth / 2, clientY: 22 });
    assert.deepEqual(await hit(), ["1", "drag", "DIV"]);
    await c.advance(1500);
    assert.deepEqual(await hit(), ["0", "no-drag", "ARTICLE"]);
    c.pointer(win.doc.body, "pointermove");
    assert.deepEqual(await hit(), ["1", "drag", "DIV"]);
});

// Compare decoded pixels, not PNG compression. Never update a reference during a check.
async function pixelDiff(page, expected, actual, tolerance = 0) {
    return page.evaluate(async ({ sources, tolerance }) => {
        const [a, b] = await Promise.all(sources.map(async source => {
            const image = new Image();
            image.src = "data:image/png;base64," + source;
            await image.decode();
            return image;
        }));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(a.width, b.width);
        canvas.height = Math.max(a.height, b.height);
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        const pixels = image => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(image, 0, 0);
            return ctx.getImageData(0, 0, canvas.width, canvas.height);
        };
        const before = pixels(a).data, after = pixels(b);
        let changed = 0;
        for (let i = 0; i < before.length; i += 4) {
            if (Math.abs(before[i] - after.data[i]) <= tolerance &&
                Math.abs(before[i + 1] - after.data[i + 1]) <= tolerance &&
                Math.abs(before[i + 2] - after.data[i + 2]) <= tolerance && before[i + 3] === after.data[i + 3]) continue;
            after.data.set([255, 0, 112, 255], i);
            changed++;
        }
        if (!changed && a.width === b.width && a.height === b.height) return null;
        ctx.putImageData(after, 0, 0);
        return { changed, sizes: [a.width, a.height, b.width, b.height], diff: canvas.toDataURL().split(",")[1] };
    }, { sources: [expected.toString("base64"), actual.toString("base64")], tolerance });
}

test("visual comparison rejects one changed pixel and a resized frame", async t => {
    const page = await freshPage(t, { viewport: { width: 3, height: 2 } });
    const reference = await page.screenshot();
    assert.equal(await pixelDiff(page, reference, reference), null);
    await page.setContent('<div style="position:absolute;inset:0;width:1px;height:1px;background:black"></div>');
    assert.equal((await pixelDiff(page, reference, await page.screenshot())).changed, 1);
    await page.setViewportSize({ width: 4, height: 2 });
    assert.deepEqual((await pixelDiff(page, reference, await page.screenshot())).sizes, [3, 2, 4, 2]);
});

test("Studio and Cinema design references · disconnected manager and fictional call", async t => {
    const page = await freshPage(t, { viewport: { width: 1050, height: 1250 }, reducedMotion: "reduce" });
    await page.route("**/*", route => route.abort());
    const changes = [], checked = [];
    const review = new Set((process.env.STREAMWINDOWS_REVIEW_SCREENS || "").split(",").map(s => s.trim()).filter(Boolean));
    let captures;
    if (review.size) {
        const dist = fileURLToPath(new URL("../dist/", import.meta.url));
        mkdirSync(dist, { recursive: true });
        captures = mkdtempSync(resolve(dist, "design-review-"));
        t.diagnostic("Fictional review captures in dist/" + basename(captures));
    }
    const c = await call(t, { shares: [], audio: "discord" });
    // Match the original offline preview. Keep the shared mixed-DPI fixture intact.
    for (const [i, x] of [0, -1920, 1920].entries())
        Object.assign(c.displays[i], display(c.displays[i].id, x, 0, [1920, 1080], 1));
    c.click("Find displays");
    await c.advance();
    c.settings({ audio: true, borderless: false });
    c.click("Layouts");
    c.click("Streams");
    async function compare(name, actual, tolerance = 0) {
        checked.push(name + ".png");
        if (review.delete(name)) writeFileSync(resolve(captures, name + ".png"), actual, { flag: "wx" });
        const reference = new URL("./design/" + name + ".png", import.meta.url);
        const expected = existsSync(reference) && readFileSync(reference);
        if (expected && expected.equals(actual)) return;
        const delta = expected && await pixelDiff(page, expected, actual, tolerance);
        if (expected && !delta) return;
        const results = new URL("../dist/design-diffs/", import.meta.url);
        mkdirSync(results, { recursive: true });
        if (expected) writeFileSync(new URL(name + "-expected.png", results), expected);
        writeFileSync(new URL(name + "-actual.png", results), actual);
        if (delta) writeFileSync(new URL(name + "-diff.png", results), Buffer.from(delta.diff, "base64"));
        changes.push(name + (delta ? " · " + delta.changed + " pixels, dimensions " + delta.sizes : " · missing reference"));
    }
    const capture = async (name, { light = false, width = 931 } = {}) => {
        const html = snapshot(c.doc.querySelector("#vc-stream-windows-manager"))
            .replaceAll("Stream 11", "Alex").replaceAll("Camera 11", name === "layouts" ? "Alex’s camera" : name === "editor" ? "Camera" : "Alex")
            .replaceAll("Stream 12", "Sam").replace(/StreamWindows \d+\.\d+\.\d+/, "StreamWindows 1.3.1");
        await page.setContent(base + "<style>" + css + `
            body { background:#202127; color:#f2f3f5; color-scheme:dark; --text-muted:#babcca; }
            main { width:${width + 48}px; padding:24px; }
        </style><main class="${light ? "theme-light" : ""}">${html}</main>`);
        const manager = page.locator("#vc-stream-windows-manager");
        const visiblePane = manager.locator(".vc-sw-preferences, section:not([inert])").first();
        await page.evaluate(() => document.fonts.ready);
        const clipped = await visiblePane.evaluate(n => n.scrollWidth > n.clientWidth || n.scrollHeight > n.clientHeight);
        assert.equal(clipped, false, name);
        if (name === "streams") {
            const sizes = await page.locator(".vc-sw-monitor small").allTextContents();
            assert.deepEqual(sizes, Array(3).fill("1920 × 1080"));
            const stats = await page.locator(".vc-sw-stats").allTextContents();
            assert.ok(stats.length === 3 && stats.every(value => value.endsWith(" FPS")));
        }
        // Measurements taken from Studio + Cinema at 1 CSS pixel per pixel, before its gallery zoom.
        const sheet = name.startsWith("settings-") ? ".vc-sw-settings" : "section";
        const size = {
            streams: [931, 596], builtins: [931, 514], editor: [680, 490],
            "settings-general": [760, 446], "settings-appearance": [760, 446],
            "settings-windows": [760, 450], "settings-automation": [760, 450],
            "settings-audio": [760, 446], "settings-shortcuts": [760, 515], "settings-advanced": [760, 446]
        }[name];
        if (size) {
            const box = await (name === "streams" ? manager : manager.locator(sheet)).boundingBox();
            assert.deepEqual([box.width, Math.round(box.height)], size, name + " original preview size");
        }
        if (name === "settings-general") {
            // Independent crop from the original design. Exclude the demo-only footer and live call backdrop.
            // The native checkbox and SVG edges can differ by up to five RGB levels from the prototype.
            const clip = { x: 24 + 100, y: 24 + 92, width: 730, height: 380 };
            await compare("preview-general", await page.screenshot({ clip }), 5);
        }
        await compare(name, await manager.screenshot({ animations: "disabled", scale: "css" }));
        if (process.env.STREAMWINDOWS_SCREENSHOTS === "1" && ["audio", "streams", "builtins", "layouts"].includes(name)) {
            const path = fileURLToPath(new URL("../docs/" + name + ".png", import.meta.url));
            await page.locator("main").screenshot({ path, animations: "disabled" });
        }
    };
    await capture("idle");
    await capture("idle-light", { light: true });
    await capture("idle-compact", { width: 380 });
    c.click("Design a layout");
    c.input(c.doc.querySelector('[aria-label="Design name"]'), "Even split");
    c.input(c.doc.querySelector('[aria-label="Template for display 1"]'), "Side by side");
    c.click("Save layout");
    c.click("Streams");
    c.click("Layouts");
    c.click(c.doc.querySelector(".vc-sw-custom summary"));
    await c.advance();
    await capture("saved");
    c.click("Delete");
    c.click("Delete layout");
    c.click("Streams");
    c.state.cameras = ["11"];
    c.change();
    await c.advance(1200);
    await capture("camera");
    c.watch("11");
    c.watch("12");
    await c.advance(1200);
    for (const id of ["11", "12"]) {
        c.click("Pop out", c.card(share(id)));
        await c.advance(1200);
    }
    c.click("Pin", c.card(share("11")));
    c.input(c.card(share("12")).querySelector("select"), "1");
    c.input(c.card(share("12")).querySelector("input[type=range]"), "70");
    c.input(c.card("11").querySelector("select"), "2");
    await c.advance(1400);
    for (const [i, id] of [share("11"), share("12"), "11"].entries())
        c.pop(id).setBounds(c.displays[i].workArea);
    await c.advance(1400);
    // Feed the same playback counters as a real call, with no recorded media.
    for (const [id, fps] of [[share("11"), 60], [share("12"), 30], ["11", 24]]) {
        const original = c.pop(id).w.document.querySelector("video");
        const video = original.cloneNode(false);
        original.replaceWith(video);
        Object.defineProperties(video, {
            paused: { value: false }, readyState: { value: 4 },
            videoWidth: { value: id === "11" ? 1280 : 1920 }, videoHeight: { value: id === "11" ? 720 : 1080 }
        });
        video.getVideoPlaybackQuality = () => ({
            totalVideoFrames: Math.floor(c.doc.defaultView.performance.now() * fps / 1000), droppedVideoFrames: 0
        });
    }
    for (const canvas of c.doc.querySelectorAll(".vc-sw-feed canvas")) canvas.getContext = () => null;
    await c.advance(6000);
    for (const [i, node] of [...c.doc.querySelectorAll(".vc-sw-level input")].entries())
        c.input(node, String(i ? 70 : 100));
    await c.advance(400);
    c.doc.defaultView.HTMLCanvasElement.prototype.getContext = () => null;
    c.click("Layouts");
    await capture("builtins");
    c.click("Streams");
    await c.advance(2400);
    await capture("streams");
    await capture("streams-light", { light: true });
    await capture("streams-compact", { width: 544 });
    c.settings({ button: true, pinNew: false, profiles: true, borderless: true, compactBar: true, floating: true });
    for (const tab of ["General", "Appearance", "Windows", "Automation", "Audio", "Shortcuts", "Advanced"]) {
        c.settingsPage(tab);
        await capture("settings-" + tab.toLowerCase());
        if (tab === "General") {
            await capture("settings-light", { light: true });
            await capture("settings-compact", { width: 340 });
        }
    }
    c.click("Close Settings");
    c.input(c.card(share("11")).querySelector("input[type=range]"), "45");
    await c.advance(400);
    c.click("Save level", c.card(share("11")));
    c.settingsPage("Audio");
    await capture("audio");
    c.click("Close Settings");
    c.click("Layouts");
    c.click("Design layout");
    const find = label => c.doc.querySelector('[aria-label="' + label + '"]');
    await capture("editor");
    for (const width of [740, 640, 360, 320]) {
        await page.locator("main").evaluate((main, width) => main.style.width = width + "px", width + 48);
        assert.ok(await page.locator(".vc-sw-percentages, .vc-sw-slot-row, section").evaluateAll(nodes =>
            nodes.every(n => n.scrollWidth <= n.clientWidth + 1)), "Editor width at " + width);
    }
    c.click("Templates and slots");
    c.input(find("Template for display 3"), "Clear display");
    c.input(find("Design name"), "Game night");
    c.input(find("Template for display 1"), "Single");
    c.input(find("Template for display 2"), "Vertical stack");
    for (const [i, owner] of ["11", "12", "camera:11"].entries()) {
        c.input(find("Selected slot"), String(i));
        c.input(find("Assign stream"), owner);
    }
    await capture("layouts");
    assert.deepEqual([...review], [], "Unknown STREAMWINDOWS_REVIEW_SCREENS names");
    assert.deepEqual(changes, [], "Manager design changed. Review the rendered images in dist/design-diffs.");
    assert.deepEqual(checked.sort(), readdirSync(new URL("./design/", import.meta.url)).filter(n => n.endsWith(".png")).sort(),
        "Every approved PNG must have a corresponding check");
});
