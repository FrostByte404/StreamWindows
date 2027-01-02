import { assert, choice, host, test } from "@anomaly/tear/mbt";
import { splitCall } from "./split-host.mjs";

type Action = { op: "cards" | "group" | "return" | "early" | "late" | "deferred" | "slow" | "drag" | "default" };
type Desktop = {
    app?: Awaited<ReturnType<typeof splitCall>>;
    cleanup?: () => Promise<void>;
    last?: Action["op"];
};

const desktop = host({
    open(): Desktop { return {}; },
    async act(state: Desktop, { op }: Action) {
        state.last = op;
        if (op === "cards" || op === "group") {
            state.app = await splitCall({ after: (fn: () => Promise<void>) => { state.cleanup = fn; } }, op === "group");
        } else if (op === "return") await state.app!.returnWindows();
        else {
            const delay = op === "slow" ? 900 : op === "late" || op === "deferred" ? 250 : 40;
            await state.app!.reopen(delay, op === "drag", op === "deferred" ? 50 : 0, op === "default");
            if (op === "drag" && state.app!.remember) {
                assert(state.app!.frames()[2][0] === 1264, "drag-before-return");
                await state.app!.returnWindows();
                await state.app!.reopen(40);
                assert(state.app!.frames()[2][0] === 1264, "drag-after-reused-origin");
                await state.app!.returnWindows();
                await state.app!.reopen(40, false, 0, "centered");
            }
        }
        return null;
    },
    observe({ app, last }: Desktop) {
        return { last, remember: app?.remember, frames: app?.frames() ?? [] };
    },
    async close({ cleanup }: Desktop) { await cleanup?.(); }
});

export default test<Action, undefined, { desktop: typeof desktop }>({
    id: "split-reopen", maxSteps: 5, hosts: { desktop },
    choices(w) {
        const { last } = w.snapshots.desktop;
        if (last === "drag") return [];
        let ops: Action["op"][] = ["return"];
        if (!last) ops = ["cards", "group"];
        else if (last === "return") ops = ["early", "late", "drag", "deferred", "slow", "default"];
        return ops.map(op => choice<Action>({ op }));
    },
    act(w, action) { w.hosts.desktop.send(action); },
    check(w) {
        const { last, frames, remember } = w.snapshots.desktop;
        if (!last || last === "return") return;
        const right = [1280, 0, 1280, 1392];
        const expected = [[0, 0, 1280, 1392], right];
        if (last === "drag") {
            assert(JSON.stringify(frames.at(-1)) === "[1264,0,1280,1392]", "manual-move-preserved", JSON.stringify(frames));
            return;
        }
        if (remember) expected.push(right);
        assert(JSON.stringify(frames) === JSON.stringify(expected),
            remember ? "extra-camera-no-drift" : "individual-cards-no-drift", JSON.stringify(frames));
    }
});
