import { assert, choice, host, test } from "@anomaly/tear/mbt";
import { discord } from "./fixture";

// Opposite delivery order to delayed.tear.ts. Discord accepts a slider
// change in its settings store before applying it to the connection.
// Keep the original two-adjustment replay selectable alongside the general model.
const liveSequence = process.env.SOLO_CONTROL === "live";
const capture = process.env.SW_CAPTURE === "1";
// Milliseconds since the first adjustment. The settled control waits until
// after the repeated store and connection update before selecting Solo.
const finalWrite = 483;
const echoAt = finalWrite + 2285;
const firstAmplitude = 36.83617368585223;
const finalAmplitude = 10.038469277027746;
type Action = { op: "adjust" | "solo" | "deliver" | "poll" | "echo" };
async function open() {
    const clock = { elapsed: 0 };
    const d = discord(() => 10000 + clock.elapsed);
    const first = d.engine.live.get("11"), peer = d.engine.live.get("12");
    first.amplitude = capture ? Math.fround(100 * 10 ** 0.3) : 200;
    first.raw = first.amplitude / 100;
    peer.amplitude = 10 ** (2 + 0.3 * 0.48);
    if (capture) peer.amplitude = Math.fround(peer.amplitude);
    peer.raw = peer.amplitude / 100;
    const { profiles, audio, video } = await d.start();
    profiles.profile.options.audio = true;
    audio.syncAudio(video.watched(), true);
    if (audio.mixer.size !== 2 || !video.watched().every(t => audio.volumeControls.discordVolume(t)))
        throw Error("Expected two independent Discord stream controls");
    return { clock, peer, audio, video, requested: false, pending: false, level: 148 };
}
type App = Awaited<ReturnType<typeof open>>;
const mixer = host({
    open,
    act(app: App, { op }: Action) {
        const { peer, audio, video } = app;
        const [first, second] = video.watched();
        if (op === "adjust") {
            app.level = app.level === 148 ? 70 : 44;
            if (capture && app.level === 44) app.clock.elapsed = finalWrite;
            audio.changeLevel(second, app.level);
            app.pending = true;
        }
        if (op === "deliver") {
            if (capture) app.clock.elapsed += app.level === 70 ? 123 : 136;
            peer.raw = peer.amplitude / 100;
            app.pending = false;
        }
        // Both writes have already reached the store and connection. Discord
        // reports the final amplitude again at float precision, restoring gain.
        if (op === "echo") {
            app.clock.elapsed = echoAt;
            peer.amplitude = Math.fround(finalAmplitude);
            peer.raw = peer.amplitude / 100;
        }
        if (op === "solo") {
            if (capture) app.clock.elapsed = finalWrite + (app.clock.elapsed >= echoAt ? 4106 : 599);
            audio.mixMode(first);
            app.requested = true;
        }
        audio.syncAudio(video.watched(), true);
        return null;
    },
    observe({ clock, audio, video, peer, requested, pending, level }: App) {
        return { requested, pending, level, raw: peer.raw, amplitude: peer.amplitude,
            echoed: clock.elapsed >= echoAt,
            solo: audio.temporary?.solo === video.watched()[0].key,
            cards: video.watched().map(t => audio.volumeControls.level(t)) };
    },
    close({ audio }: App) { audio.clearAudio(); }
});
export default test<Action, undefined, { mixer: typeof mixer }>({
    id: capture ? "solo-after-confirmation" : "solo-after-slider", hosts: { mixer }, maxSteps: 8,
    choices(w) {
        const { requested, pending, level } = w.snapshots.mixer;
        if (capture) {
            const ops: Action["op"][] = [];
            if (pending) ops.push("deliver");
            else if (level !== 44) ops.push("adjust");
            else {
                if (!requested) ops.push("solo");
                if (!w.snapshots.mixer.echoed) ops.push("echo");
            }
            return ops.map(op => choice<Action>({ op }));
        }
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
        if (capture && s.level !== 148) {
            const expected = s.level === 70 ? firstAmplitude : finalAmplitude;
            assert(Math.abs(s.amplitude - expected) < 1e-6, "slider-setting-preserved", JSON.stringify(s));
        }
        assert(!s.requested || s.solo, "solo-persists-after-own-slider", JSON.stringify(s));
        assert(!s.requested || s.raw === 0, "solo-keeps-peer-silent");
    }
});
