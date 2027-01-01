import { assert, choice, host, test } from "@anomaly/tear/mbt";
import { discord } from "./fixture";

type Action = { op: "first" | "second" | "camera" | "stop" };

async function open() {
    const d = discord();
    d.state.cameras = ["11"];
    const { profiles, audio, video } = await d.start();
    profiles.profile.options.audio = true;
    const tiles = video.watched();
    const camera = tiles.find(t => t.camera);
    const shares = tiles.filter(t => !t.camera);
    audio.syncAudio(tiles, true);
    if (!camera || shares.length !== 2 || camera.ownerId !== shares[0].ownerId || audio.mixer.size !== 2)
        throw Error("Need two shares and a camera from the first owner");
    return { audio, engine: d.engine, camera, shares, tiles };
}

type App = Awaited<ReturnType<typeof open>>;
const call = host({
    open,
    act({ audio, engine, camera, shares, tiles }: App, { op }: Action) {
        const count = engine.writes.length;
        const before = audio.temporary?.solo;
        if (op === "camera") {
            audio.mute(camera);
            audio.mixMode(camera);
            audio.changeLevel(camera, 44);
            return count === engine.writes.length && before === audio.temporary?.solo;
        }
        if (op === "stop") {
            audio.clearAudio();
            const clean = !audio.temporary && !audio.mixer.size && shares.every(s => engine.live.get(s.ownerId).raw === 1);
            audio.syncAudio(tiles, true);
            return clean;
        }
        const selected = shares[op === "first" ? 0 : 1];
        audio.mixMode(selected);
        audio.syncAudio(tiles, true);
        return audio.temporary?.solo === (before === selected.key ? undefined : selected.key);
    },
    observe({ audio, engine, camera, shares }: App) {
        return {
            targets: engine.writes.every(w => w.context === "stream" && shares.some(s => s.ownerId === w.owner)
                && w.connection === engine.live.get(w.owner)),
            voice: engine.voice.raw, unrelated: engine.unrelated.raw,
            separate: !audio.mixer.has(camera.key) && shares.every(s => audio.mixer.has(s.key)),
            levels: shares.every(s => engine.live.get(s.ownerId).amplitude === 100 &&
                engine.live.get(s.ownerId).raw === (audio.temporary && audio.temporary.solo !== s.key ? 0 : 1))
        };
    },
    close({ audio }: App) { audio.clearAudio(); }
});
export default test<Action, undefined, { call: typeof call }>({
    id: "stream-only", hosts: { call }, maxSteps: 10,
    choices: () => (["first", "second", "camera", "stop"] as const).map(op => choice<Action>({ op })),
    act(w, a) { w.hosts.call.send(a); },
    reply(_w, sent, ok) { assert(ok === true, "action-preserves-audio-boundaries"); },
    check(w) {
        const s = w.snapshots.call;
        assert(s.targets && s.voice === 73 && s.unrelated === 0.6, "only-watched-stream-writes");
        assert(s.separate, "no-camera-channel");
        assert(s.levels, "temporary-levels-only");
    }
});
