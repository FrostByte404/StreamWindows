// Optional real layout checks. The simulated call drives React and the popout;
// Chromium measures the resulting DOM, native keyboard controls and hit targets.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { call, share } from "./call.mjs";

const { chromium } = createRequire(resolve(process.env.STREAMWINDOWS_BROWSER_ROOT || process.env.STREAMWINDOWS_DOM_ROOT || ".", "package.json"))("playwright");
const css = readFileSync(new URL("../streamWindows/style.css", import.meta.url), "utf8");
const source = fileURLToPath(new URL("../streamWindows/", import.meta.url));
const base = "<!doctype html><meta charset=utf-8><style>*{box-sizing:border-box}body,h2,h3,p{margin:0}body{font:14px system-ui}</style>";

// Layout effects need a mounted tree. Copying HTML into Chromium never runs
// React cleanup, and scrollIntoView can return a Promise in a real browser.
test("layout editor survives native scrolling, slot changes and unmount", async t => {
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
                        export const Modal = ({ children }) => children;
                        export default Modal;
                    `
                }));
            }
        }],
        stdin: { loader: "jsx", resolveDir: source, contents: `
            import { createRoot } from "react-dom/client";
            import { Manager } from "./ui";
            import * as layout from "./layout";
            const model = {
                ...layout, ready: true, health: [], config: {}, visibleTiles: [], getWindow: () => null,
                windowActions: () => ({ windows: [], count: 0, canReturn: false }),
                subscribe: () => () => {}, revision: () => 0, profile: { presets: [], friends: [] },
                monitors: () => [{ left: 0, top: 0, width: 2560, height: 1392 }]
            };
            createRoot(document.querySelector("main")).render(<Manager model={model} dialog={{}} />);
        ` }
    });
    const browser = await chromium.launch({ args: ["--mute-audio"] });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.route("**/*", route => route.abort());
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.setContent(base + "<style>" + css + "</style><main></main>");
    await page.addScriptTag({ content: outputFiles[0].text });
    const click = name => page.getByRole("button", { name, exact: true }).click({ timeout: 3000 });
    const selected = page.getByLabel("Selected slot");
    await click("Design a layout");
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

test("manager fits the panel and floating controls leave unused video clickable", async t => {
    const browser = await chromium.launch({ args: ["--mute-audio"] });
    t.after(() => browser.close());
    const page = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
    await page.route("**/*", route => route.abort());
    const c = await call(t, { shares: ["11", "12"], cameras: ["11"], audio: "discord" });
    c.settings({ audio: true, floating: true, borderless: false });
    c.click("Pop out all");
    await c.advance(1800);
    const manager = async width => {
        const html = snapshot(c.doc.querySelector("#vc-stream-windows-manager"));
        await page.setContent(base + "<style>" + css + "</style><main style='width:" + width + "px;padding:20px'>" + html + "</main>");
    };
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
    await page.locator("summary").first().press("Enter");
    assert.ok(await page.getByText("Set default").first().isVisible());

    for (const width of [760, 768, 1280]) {
        await page.setViewportSize({ width, height: 768 });
        await manager(544);
        assert.equal(await page.locator("nav button:visible").count(), 3);
        assert.ok(await page.locator("nav").evaluate(n => n.scrollWidth === n.clientWidth));
        const menu = page.getByLabel("Settings");
        await menu.press("End");
        assert.equal(await menu.inputValue(), "Advanced");
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    c.click("Audio");
    await manager(830);
    assert.equal(await page.locator("nav button:visible").count(), 9);
    assert.equal(await fullyVisible(".vc-sw-level input"), 2);
    assert.equal(await fullyVisible(".vc-sw-level span"), 2);

    c.click("Layouts");
    c.click("Design layout");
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

    c.click("Appearance");
    await manager(544);
    assert.equal(await page.getByLabel("Settings").inputValue(), "Appearance");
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
    await page.keyboard.press("Tab");
    assert.deepEqual(await state(), ["1", true], "Keyboard focus reveals the controls");
});

test("an idle borderless drag handle leaves the video clickable and releases its native drag region", async t => {
    const browser = await chromium.launch({ args: ["--mute-audio"] });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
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

// Opt in when updating the guide. This uses only the disconnected call fixture.
if (process.env.STREAMWINDOWS_SCREENSHOTS === "1") test("refresh the manager screenshots", async t => {
    const browser = await chromium.launch({ args: ["--mute-audio"] });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1050, height: 1250 }, reducedMotion: "reduce" });
    await page.route("**/*", route => route.abort());
    const c = await call(t, { shares: ["11", "12"], cameras: ["11"], audio: "discord" });
    c.settings({ audio: true, borderless: false });
    const capture = async name => {
        const html = snapshot(c.doc.querySelector("#vc-stream-windows-manager"))
            .replaceAll("Stream 11", "Alex").replaceAll("Camera 11", name === "layouts" ? "Alex’s camera" : "Alex")
            .replaceAll("Stream 12", "Sam");
        await page.setContent(base + "<style>" + css + `
            body { background:#202127; color:#f2f3f5; color-scheme:dark; --text-muted:#babcca; }
            main { width:960px; padding:24px; }
        </style><main>${html}</main>`);
        const clipped = await page.locator("section").evaluate(n => n.scrollWidth > n.clientWidth || n.scrollHeight > n.clientHeight);
        assert.equal(clipped, false, name);
        const path = fileURLToPath(new URL("../docs/" + name + ".png", import.meta.url));
        await page.locator("main").screenshot({ path, animations: "disabled" });
    };
    for (const id of ["11", "12"]) {
        c.click("Pop out", c.card(share(id)));
        await c.advance(1200);
    }
    await capture("streams");
    c.click("Audio");
    for (const [i, node] of [...c.doc.querySelectorAll(".vc-sw-level input")].entries())
        c.input(node, String(i ? 85 : 45));
    await c.advance(400);
    await capture("audio");
    c.click("Layouts");
    c.click("Design layout");
    const find = label => c.doc.querySelector('[aria-label="' + label + '"]');
    c.input(find("Design name"), "Game night");
    const menus = [...c.doc.querySelectorAll(".vc-sw-displays select")];
    c.input(menus[0], "Single");
    c.input(menus[1], "Vertical stack");
    for (const [i, owner] of ["11", "12", "camera:11"].entries()) {
        c.input(find("Selected slot"), String(i));
        c.input(find("Assign stream"), owner);
    }
    await capture("layouts");
});
