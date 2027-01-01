import { assert, choice, host, test } from "@anomaly/tear/mbt";
import { discord } from "./fixture";

type Action = { op: "solo" | "restore" | "refresh" | "switch" };
async function open() {
    const d = discord();
    const { profiles, audio, video } = await d.start();
    profiles.profile.options.audio = true;
    audio.syncAudio(video.watched(), true);
    if (audio.mixer.size !== 2) throw Error("Need two independent streams");
    return { ...d, audio, video };
}
type App = Awaited<ReturnType<typeof open>>;
const mixer = host({
    open,
    act({ audio, video }: App, a: Action) {
        const [first, second] = video.watched();
        const before = audio.temporary?.solo;
        if (a.op === "solo") audio.mixMode(first);
        if (a.op === "switch") audio.mixMode(second);
        if (a.op === "restore") audio.volumeControls.restoreMix();
        if (a.op === "refresh") audio.volumeControls.refreshAudio();
        audio.syncAudio(video.watched(), true);
        const selected = a.op === "solo" ? first.key : second.key;
        if (a.op === "refresh") return before === audio.temporary?.solo;
        if (a.op === "restore") return !audio.temporary;
        return audio.temporary?.solo === (before === selected ? undefined : selected);
    },
    observe({ engine, audio, video }: App) {
        const [one, two] = video.watched();
        return { solo: audio.temporary?.solo, keys: [one.key, two.key],
            raw: [engine.live.get("11").raw, engine.live.get("12").raw],
            saved: [engine.live.get("11").amplitude, engine.live.get("12").amplitude] };
    },
    close({ audio }: App) { audio.clearAudio(); }
});
export default test<Action, undefined, { mixer: typeof mixer }>({
    id: "temporary-mix", hosts: { mixer }, maxSteps: 10,
    choices: () => (["solo", "switch", "restore", "refresh"] as const).map(op => choice<Action>({ op })),
    act(w, a) { w.hosts.mixer.send(a); },
    reply(_w, _sent, ok) { assert(ok === true, "solo-selection"); },
    check(w) {
        const { solo, keys, saved, raw } = w.snapshots.mixer;
        assert(saved.every(n => n === 100), "solo-leaves-discord-levels");
        assert(keys.every((key, i) => raw[i] === (!solo || key === solo ? 1 : 0)), "only-solo-mutes-peer");
    }
});
