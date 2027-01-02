import { assert, choice, host, test } from "@anomaly/tear/mbt";
import { discord } from "./fixture";

// Opposite delivery order to delayed.tear.ts. Discord accepts a slider
// change in its settings store before applying it to the connection.
// Keep the original two-adjustment replay selectable alongside the general model.
const liveSequence = process.env.SOLO_CONTROL === "live";
type Action = { op: "adjust" | "solo" | "deliver" | "poll" };
async function open() {
    const d = discord();
    const first = d.engine.live.get("11"), peer = d.engine.live.get("12");
    first.amplitude = 200;
    first.raw = 2;
    peer.amplitude = 10 ** (2 + 0.3 * 0.48);
    peer.raw = peer.amplitude / 100;
    const { profiles, audio, video } = await d.start();
    profiles.profile.options.audio = true;
    audio.syncAudio(video.watched(), true);
    if (audio.mixer.size !== 2 || !video.watched().every(t => audio.volumeControls.discordVolume(t)))
        throw Error("Expected two independent Discord stream controls");
    return { peer, audio, video, requested: false, pending: false, level: 148 };
}
type App = Awaited<ReturnType<typeof open>>;
const mixer = host({
    open,
    act(app: App, { op }: Action) {
        const { peer, audio, video } = app;
        const [first, second] = video.watched();
        if (op === "adjust") {
            app.level = app.level === 148 ? 70 : 44;
            audio.changeLevel(second, app.level);
            app.pending = true;
        }
        if (op === "deliver") {
            peer.raw = peer.amplitude / 100;
            app.pending = false;
        }
        if (op === "solo") {
            audio.mixMode(first);
            app.requested = true;
        }
        audio.syncAudio(video.watched(), true);
        return null;
    },
    observe({ audio, video, peer, requested, pending, level }: App) {
        return { requested, pending, level, raw: peer.raw,
            solo: audio.temporary?.solo === video.watched()[0].key,
            cards: video.watched().map(t => audio.volumeControls.level(t)) };
    },
    close({ audio }: App) { audio.clearAudio(); }
});
export default test<Action, undefined, { mixer: typeof mixer }>({
    id: "solo-after-slider", hosts: { mixer }, maxSteps: 8,
    choices(w) {
        const { requested, pending, level } = w.snapshots.mixer;
        const ops: Action["op"][] = ["poll"];
        if (pending && (!liveSequence || requested)) ops.push("deliver");
        if (!requested && level !== 44) ops.push("adjust");
        if (!requested && (!liveSequence || level === 44)) ops.push("solo");
        return ops.map(op => choice<Action>({ op }));
    },
    act(w, a) { w.hosts.mixer.send(a); },
    check(w) {
        const s = w.snapshots.mixer;
        assert(s.cards[0] === 200, "first-share-unchanged");
        assert(!s.requested || s.solo, "solo-persists-after-own-slider", JSON.stringify(s));
        assert(!s.requested || s.raw === 0, "solo-keeps-peer-silent");
    }
});
