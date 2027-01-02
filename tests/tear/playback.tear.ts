import { assert, choice, host, test } from "@anomaly/tear/mbt";
import { call, share } from "../call.mjs";

type Action = { op: "tile" | "split" | "settings" | "refresh" };

// The fixture supplies new frames. Check only the plugin's work. A preview
// draw is not evidence that a real Discord window presented the same frame.
async function open() {
    let cleanup: () => Promise<void>;
    const c = await call({ after: fn => { cleanup = fn; } }, { cameras: ["11", "12"] });
    c.settings({ autoTile: false, remember: false });
    c.click("Pop out all");
    await c.advance(3000);
    const videos = [share("11"), "11", "12"].map(id => c.pop(id)!.doc.querySelector("video")!);
    const draws = [0, 0, 0];
    c.doc.defaultView.HTMLCanvasElement.prototype.getContext = () => ({
        fillRect() {}, drawImage(v: HTMLVideoElement) { draws[videos.indexOf(v)]++; }
    });
    const changes = { writes: 0 };
    for (const [i, v] of videos.entries()) {
        Object.defineProperties(v, { readyState: { value: 4 }, paused: { value: false } });
        v.getVideoPlaybackQuality = () => ({
            totalVideoFrames: 1 + Math.floor(c.clock.now() * (i ? 15 : 30) / 1000), droppedVideoFrames: 0
        });
    }
    for (const win of c.windows.values()) {
        const set = win.setBounds;
        win.setBounds = rect => { changes.writes++; set(rect); };
    }
    return { c, videos, draws, changes, cleanup: cleanup! };
}
type App = Awaited<ReturnType<typeof open>>;
const desktop = host({
    open,
    async act({ c, videos, draws, changes }: App, { op }: Action) {
        if (op === "tile") c.click("Tile windows");
        if (op === "split") {
            c.click("Layouts");
            c.click("Apply side by side");
            await c.advance(1500);
            c.click("Streams");
        }
        if (op === "settings") c.click("Settings");
        if (op === "refresh") c.rtc.emit();
        await c.advance(3000);
        draws.fill(0);
        changes.writes = 0;
        await c.advance(1000);
        assert(changes.writes === 0, "settled-layout-no-writes");
        assert(videos.every(v => v.isConnected && !v.paused), "preserve-host-video");
        if (op === "settings") {
            assert(draws.every(n => n === 0), "covered-previews-idle");
            c.click("Close Settings");
        } else {
            assert(draws.every((n, i) => n > 0 && n <= (i ? 16 : 31)), "bounded-live-previews", JSON.stringify(draws));
        }
        return null;
    },
    observe({ c }: App) { return c.windows.size; },
    async close({ cleanup }: App) { await cleanup(); }
});
export default test<Action, undefined, { desktop: typeof desktop }>({
    id: "layout-playback", maxSteps: 4, hosts: { desktop },
    choices() { return (["tile", "split", "settings", "refresh"] as const).map(op => choice<Action>({ op })); },
    act(w, action) { w.hosts.desktop.send(action); },
    check(w) { assert(w.snapshots.desktop === 3, "keep-three-popouts"); }
});