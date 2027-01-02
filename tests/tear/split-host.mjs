import assert from "node:assert/strict";
import { call, share, windowKey } from "../call.mjs";
import { display } from "../desktop.mjs";

const screen = share("11"), camera = "11", extra = "12";

// Exercise the plugin's real manager actions and desktop helper. The Windows
// host reuses Chromium's outer x and Electron's native size on each reopen.
export async function splitCall(t, remember) {
    const c = await call(t, { cameras: [camera] });
    const primary = display(70, 0, 0, [2560, 1392], 1);
    c.displays.splice(0, c.displays.length, primary, display(71, -2560, 0, [2560, 1392], 1));
    c.state.destination = primary;
    Object.assign(c.desk.main, { screenX: -2560, screenY: 0, outerWidth: 2560, outerHeight: 1392 });
    Object.defineProperty(c.desk.main.screen, "availLeft", { configurable: true, value: -2560 });
    c.settings({ autoTile: false, remember, aspect: false, snap: false });
    c.click("Find displays");
    await c.advance(950);

    const origins = new Map(), create = c.desk.open;
    let delay = 0, defaultSize = false;
    c.desk.open = (key, destination) => {
        const win = create(key, destination);
        const set = win.setBounds;
        let rect;
        win.getBounds = () => ({ ...rect });
        win.getContentBounds = win.getBounds;
        win.setBounds = next => {
            rect = { ...next };
            set(next);
            // The renderer includes the invisible resize margins.
            win.w.screenX -= 8;
            win.w.outerWidth += 16;
            win.w.outerHeight += 8;
        };
        // Electron 44 can forward the invisible margins through a renderer
        // resizeTo/moveTo pair and clamp the result against the work area.
        let size;
        win.w.resizeTo = (width, height) => {
            size = { width, height };
            Object.assign(win.w, { outerWidth: width, outerHeight: height });
        };
        win.w.moveTo = (x, y) => {
            const width = Math.min(2560, size ? size.width + 16 : win.w.outerWidth);
            const height = Math.min(1392, size ? size.height + 8 : win.w.outerHeight);
            size = undefined;
            Object.assign(win.w, { screenX: x, screenY: y });
            queueMicrotask(() => win.setBounds({ x: Math.min(x, 2560 - width), y: Math.min(y, 1392 - height), width, height }));
        };
        const prior = origins.get(key);
        if (prior) {
            const centered = defaultSize === "centered";
            win.setBounds(centered ? { x: 1020, y: 526, width: 520, height: 340 } : prior);
            // The opener on the left briefly clamps Chromium against x=0.
            const { width, height } = defaultSize ? { width: 520, height: 340 } : prior;
            Object.assign(win.w, { screenX: -width, screenY: prior.y, outerWidth: width, outerHeight: height });
            // Publishing Chromium's measurements doesn't move the native window.
            const publish = () => Object.assign(win.w, {
                screenX: rect.x - 8, screenY: rect.y, outerWidth: rect.width + 16, outerHeight: rect.height + 8
            });
            if (centered) queueMicrotask(publish);
            else win.w.setTimeout(publish, delay);
        } else win.setBounds({ x: 80, y: 80, width: 680, height: 400 });
        return win;
    };

    c.click("Layouts");
    c.click("Apply side by side");
    await c.advance(6400);
    c.click("Streams");
    const ids = [screen, camera];
    if (remember) {
        // The extra camera overlaps the right half without a slot in the split.
        c.state.cameras = [camera, extra];
        c.change();
        await c.advance(300);
        ids.push(extra);
        c.click("Pop out", c.card(extra));
        await c.advance(1200);
        c.pop(extra).setBounds(c.pop(camera).getBounds());
        await c.advance(3000);
        c.close();
    }

    function frames() {
        return ids.flatMap(id => {
            const win = c.pop(id);
            if (!win) return [];
            const { x, y, width, height } = win.getBounds();
            // DWM paints a one-pixel border on three sides.
            return [[x - 1, y, width + 2, height + 1]];
        });
    }
    async function returnWindows() {
        for (const id of ids) {
            const win = c.pop(id);
            origins.set(windowKey(id), { ...win.getBounds(), x: win.w.screenX });
        }
        if (remember) assert.ok(c.key("KeyR"));
        else {
            for (const id of ids) {
                c.click("Return", c.card(id));
                await c.advance(400);
            }
        }
        await c.advance(800);
        assert.equal(c.windows.size, 0);
    }
    async function reopen(publishAfter, drag = false, openDelay = 0, placeholder = false) {
        defaultSize = placeholder;
        c.state.openDelay = openDelay;
        delay = publishAfter;
        if (remember) assert.ok(c.key("KeyP"));
        else {
            c.click("Pop out", c.card(screen));
            await c.advance(900);
            c.click("Pop out", c.card(camera));
        }
        if (drag) {
            // Move by precisely one margin after publication. This must still count as a drag.
            await c.advance(200);
            c.pop(ids.at(-1)).dragTo(1265, 0);
        }
        await c.advance(6400);
        assert.equal(c.windows.size, ids.length);
    }
    return { c, frames, returnWindows, reopen, remember };
}
