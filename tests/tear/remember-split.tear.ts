import { assert, choice, host, test } from "@anomaly/tear/mbt";
import { call, share, windowKey } from "../call.mjs";
import { display } from "../desktop.mjs";

type Action = { op: "split" | "return" | "opener" | "center" | "published" };
const delayed = process.env.SW_REMEMBER_REPRO === "1";
const ids = [share("11"), "11"];

async function open() {
    let cleanup: () => Promise<void>;
    const c = await call({ after: fn => { cleanup = fn; } }, { shares: ["11"], cameras: ["11"] });
    const primary = display(70, 0, 0, [1024, 720], 1);
    c.displays.splice(0, c.displays.length, primary);
    c.state.destination = primary;
    // The hosted priority check moves the opener off center before reopening.
    Object.assign(c.desk.main, { screenX: 96, screenY: 72, outerWidth: 728, outerHeight: 468 });
    Object.defineProperties(c.desk.main.screen, {
        availWidth: { configurable: true, value: 1024 }, availHeight: { configurable: true, value: 720 }
    });
    c.settings({ autoTile: false, remember: false, floating: false, snap: true, borderless: true });
    c.click("Find displays");
    await c.advance(950);

    const publication: { last?: Action["op"] } = {};
    // Let history resolve first. The renderer can publish the centered frame
    // either before or after Electron returns its first measurement.
    if (delayed) {
        const snapshot = c.desk.helper.snapshot;
        c.desk.helper.snapshot = async (...args) => {
            const result = await snapshot(...args);
            await new Promise(resolve => c.desk.main.setTimeout(resolve, publication.last === "published" ? 350 : 1));
            return result;
        };
    }

    const create = c.desk.open;
    c.desk.open = (key, destination) => {
        const win = create(key, destination);
        const set = win.setBounds;
        let rect = win.getBounds();
        win.getBounds = () => ({ ...rect });
        win.getContentBounds = win.getBounds;
        // Chromium includes Windows resize margins around the native client.
        win.setBounds = next => {
            rect = { ...next };
            set(next);
            win.w.screenX -= 8;
            win.w.outerWidth += 16;
            win.w.outerHeight += 8;
        };
        win.setBounds({ x: 252, y: 190, width: 520, height: 340 });
        if (publication.last === "opener" || publication.last === "published" || publication.last === "center") {
            // Both report the requested size at the origin first. In the failing
            // schedule the share exposes the opener between that and its centered frame.
            Object.assign(win.w, { screenX: 0, screenY: 0, outerWidth: 520, outerHeight: 340 });
            if (publication.last !== "center" && key === windowKey(ids[0])) {
                const { screenX, screenY, outerWidth, outerHeight } = c.desk.main;
                win.w.setTimeout(() => Object.assign(win.w, { screenX, screenY, outerWidth, outerHeight }), 40);
            }
            // Publish the current frame, including any intervening placement.
            win.w.setTimeout(() => win.setBounds(rect), 250);
        }
        return win;
    };
    return { c, publication, cleanup: cleanup! };
}
type App = Awaited<ReturnType<typeof open>>;
const desktop = host({
    open,
    async act({ c, publication }: App, { op }: Action) {
        publication.last = op;
        if (op === "split") {
            c.settings({ remember: true });
            c.click("Layouts");
            c.click("Apply side by side");
            await c.advance(1500);
            c.click("Streams");
        } else if (op === "return") {
            c.click("Return all");
            await c.advance(800);
            assert(!c.windows.size && !c.popped.size, "pair-returned");
        } else {
            c.click("Pop out all");
            await c.advance(6000);
        }
        return null;
    },
    observe({ c, publication }: App) {
        const painted = ids.flatMap(id => {
            const win = c.pop(id);
            if (!win) return [];
            const { x, y, width, height } = win.getBounds();
            // The painted border extends one DIP on each side and below.
            return [[x - 1, y, width + 2, height + 1]];
        });
        return { painted, last: publication.last };
    },
    async close({ cleanup }: App) { await cleanup(); }
});

export default test<Action, undefined, { desktop: typeof desktop }>({
    id: delayed ? "remember-split" : "remember-split-immediate", maxSteps: 3, hosts: { desktop },
    choices(w) {
        const { last } = w.snapshots.desktop;
        if (!last) return [choice<Action>({ op: "split" })];
        if (last === "split") return [choice<Action>({ op: "return" })];
        if (last === "return") {
            const options = [choice<Action>({ op: "opener" }), choice<Action>({ op: "center" })];
            if (delayed) options.push(choice<Action>({ op: "published" }));
            return options;
        }
        return [];
    },
    act(w, action) { w.hosts.desktop.send(action); },
    check(w) {
        const { painted, last } = w.snapshots.desktop;
        if (!last || last === "return") return;
        assert(JSON.stringify(painted) === "[[0,0,512,720],[512,0,512,720]]",
            "remembered-pair-flush", JSON.stringify(painted));
    }
});
