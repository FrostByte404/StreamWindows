import { assert, choice, host, test } from "@anomaly/tear/mbt";
import { discord } from "./fixture";

type Action = { op: "enable" | "enable-offline-marker" | "restart-A" | "restart-B" };
async function open() {
    const d = discord();
    return { ...d, plugin: await d.start("A") };
}
type App = Awaited<ReturnType<typeof open>>;

// Restarts are sequential. A fresh plugin instance reads the same host
// settings and local database, as on a cold start with a different login.
const accounts = host({
    open,
    async act(app: App, { op }: Action) {
        const p = app.plugin.profiles;
        if (op === "enable" || op === "enable-offline-marker") {
            const write = app.api.update;
            if (op === "enable-offline-marker") {
                app.api.update = async (key, fn) => {
                    if (key === "StreamWindows:accountOptions") throw Error("Marker write failed");
                    await write(key, fn);
                };
            }
            p.applyBehavior({ ...p.behavior(), autoOpen: true });
            try { p.persist(); } finally { app.api.update = write; }
        } else {
            p.closeProfile();
            app.plugin.runtime.disableRuntime();
            app.plugin = await app.start(op === "restart-A" ? "A" : "B");
        }
        return null;
    },
    observe({ plugin: { profiles: p }, db }: App) {
        return { account: p.account, autoOpen: p.behavior().autoOpen,
            savedForB: db.get("StreamWindows:manager:B")?.behavior.autoOpen === true };
    }
});
export default test<Action, undefined, { accounts: typeof accounts }>({
    id: "cold-login", hosts: { accounts }, maxSteps: 8,
    choices(w) {
        const ops: Action["op"][] = ["restart-A", "restart-B"];
        if (w.snapshots.accounts.account === "A") ops.push("enable", "enable-offline-marker");
        return ops.map(op => choice<Action>({ op }));
    },
    act(w, a) { w.hosts.accounts.send(a); },
    check(w) {
        const { account, autoOpen, savedForB } = w.snapshots.accounts;
        assert(!savedForB && !(account === "B" && autoOpen), "new-account-stays-manual", JSON.stringify(w.snapshots.accounts));
    }
});
