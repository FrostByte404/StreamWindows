import { assert, choice, host, test } from "@anomaly/tear/mbt";
import { discord } from "./fixture";

// The engine applies a slider write before the settings store exposes it.
// Only the external read is delayed. Let the real mixer handle its own writes.
type Action = { op: "adjust-peer" | "solo" | "publish-reading" | "restore" };
async function open() {
    const d = discord();
    const read = d.engine.MediaEngineStore.getLocalVolume;
    const lag = { previous: undefined as number | undefined };
    d.engine.MediaEngineStore.getLocalVolume = (id: string, context: string) =>
        id === "12" && context === "stream" && lag.previous != null ? lag.previous : read(id, context);
    const { profiles, audio, video } = await d.start();
    profiles.profile.options.audio = true;
    audio.syncAudio(video.watched(), true);
    if (audio.mixer.size !== 2) throw Error("Need two independent streams");
    return { lag, peer: d.engine.live.get("12"), audio, video };
}
type App = Awaited<ReturnType<typeof open>>;
const mixer = host({
    open,
    act({ audio, video, lag, peer }: App, { op }: Action) {
        const [first, second] = video.watched();
        if (op === "adjust-peer") {
            lag.previous = peer.amplitude;
            audio.changeLevel(second, 44);
            peer.raw = peer.amplitude / 100;
        }
        if (op === "solo") audio.mixMode(first);
        if (op === "restore") audio.volumeControls.restoreMix();
        if (op === "publish-reading") lag.previous = undefined;
        audio.syncAudio(video.watched(), true);
        return null;
    },
    observe({ lag, audio, peer, video }: App) {
        return { delayed: lag.previous != null, mixing: !!audio.temporary, raw: peer.raw,
            percent: audio.volumeControls.level(video.watched()[1]), saved: peer.amplitude };
    },
    close({ audio }: App) { audio.clearAudio(); }
});

export default test<Action, undefined, { mixer: typeof mixer }>({
    id: "delayed-volume", maxSteps: 10, hosts: { mixer },
    choices(w) {
        const { mixing, delayed, saved } = w.snapshots.mixer;
        const ops: Action["op"][] = [mixing ? "restore" : "solo"];
        if (!mixing && saved === 100) ops.push("adjust-peer");
        if (delayed) ops.push("publish-reading");
        return ops.map(op => choice<Action>({ op }));
    },
    act(w, a) { w.hosts.mixer.send(a); },
    check(w) {
        const s = w.snapshots.mixer;
        assert(s.mixing || s.raw > 0, "no-orphaned-solo-mute", JSON.stringify(s));
    }
});
