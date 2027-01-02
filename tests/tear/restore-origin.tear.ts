import { assert, choice, host, test } from "@anomaly/tear/mbt";
import { call, share } from "../call.mjs";
import { display } from "../desktop.mjs";

// Exercise the real shortcuts and desktop helper. This host reuses the prior
// Chromium origin with the native size, as in the Electron 44 frame probe.
const capture = process.env.SW_CAPTURE === "1";
const remember = process.env.SW_REMEMBER_REPRO === "1";
type Action = { op: "open" | "early" | "late" | "return" | "tile" };
const ids = ["11", "12"];
async function open() {
    let cleanup: () => Promise<void>;
    const c = await call({ after: fn => { cleanup = fn; } }, { shares: ids });
    const primary = display(70, 0, 0, [2560, 1392], 1);
    c.displays.splice(0, c.displays.length, primary,
        display(41, -2560, 0, [2560, 1392], 1), display(93, 2560, 0, [2560, 1392], 1));
    Object.assign(c.desk.main, capture || remember
        ? { screenX: -2560, screenY: 0, outerWidth: 2560, outerHeight: 1392 }
        : { screenX: -2300, screenY: 100, outerWidth: 1900, outerHeight: 1100 });
    Object.defineProperty(c.desk.main.screen, "availLeft", { configurable: true, value: -2560 });
    c.state.destination = primary;
    c.settings({ floating: false, autoTile: false, remember, aspect: false, snap: false });
    c.close();
    await c.advance(200);

    const origins = new Map<string, number>();
    const publication = { delay: 0 };
    const create = c.desk.open;
    c.desk.open = (key, destination) => {
        const win = create(key, destination);
        const set = win.setBounds;
        let rect = win.getBounds();
        win.getBounds = () => ({ ...rect });
        win.getContentBounds = win.getBounds;
        win.setBounds = next => {
            rect = { ...next };
            set(next);
            // Chromium includes the invisible resize frame on three sides.
            win.w.screenX -= 8;
            win.w.outerWidth += 16;
            win.w.outerHeight += 8;
        };
        const index = Number(key.endsWith(share("12")));
        const x = origins.get(ids[index]) ?? index * 1280 + 1;
        win.setBounds({ x, y: 0, width: 1278, height: 1391 });
        if (publication.delay) {
            // The left-hand opener initially clamps both windows against x=0.
            // Vary which renderer bounds the first native scan observes.
            Object.assign(win.w, capture
                ? { screenX: -1278, screenY: 0, outerWidth: 1278, outerHeight: 1391 }
                : { screenX: 0, screenY: 0, outerWidth: 520, outerHeight: 340 });
            win.w.setTimeout(() => win.setBounds(rect), publication.delay);
        }
        return win;
    };
    return { c, publication, origins, cleanup: cleanup! };
}
type App = Awaited<ReturnType<typeof open>>;
const desktop = host({
    open,
    async act({ c, publication, origins }: App, { op }: Action) {
        publication.delay = op === "early" ? 40 : op === "late" ? 250 : 0;
        if (op === "return") for (const id of ids) origins.set(id, c.pop(share(id))!.w.screenX);
        const code = op === "tile" ? "KeyG" : op === "return" ? "KeyR" : "KeyP";
        if (!c.key(code)) throw Error("Shortcut ignored: " + code);
        await c.advance(6400);
        if (remember && op === "open") {
            assert(c.key("KeyG"), "initial-split");
            await c.advance(6400);
        }
        assert(c.windows.size === (op === "return" ? 0 : 2), "both-popouts-follow-shortcut");
        return null;
    },
    observe({ c, origins }: App) {
        const painted = ids.flatMap(id => {
            const win = c.pop(share(id));
            if (!win) return [];
            const { x, y, width, height } = win.getBounds();
            return [[x - 1, y, width + 2, height + 1]];
        });
        return { painted, reopening: origins.size > 0 };
    },
    async close({ cleanup }: App) { await cleanup(); }
});

export default test<Action, undefined, { desktop: typeof desktop }>({
    id: remember ? "remember-origin" : capture ? "clamped-reopen" : "restore-origin",
    maxSteps: remember ? 5 : 4, hosts: { desktop },
    choices(w) {
        const { painted, reopening } = w.snapshots.desktop;
        const ops: Action["op"][] = painted.length ? (remember ? ["return"] : ["tile", "return"]) :
            reopening ? [capture || remember ? "early" : "open", "late"] : ["open"];
        return ops.map(op => choice<Action>({ op }));
    },
    act(w, action) { w.hosts.desktop.send(action); },
    check(w) {
        const { painted } = w.snapshots.desktop;
        if (!painted.length) return;
        assert(JSON.stringify(painted) === "[[0,0,1280,1392],[1280,0,1280,1392]]",
            "reopened-pair-flush", JSON.stringify(painted));
    }
});
