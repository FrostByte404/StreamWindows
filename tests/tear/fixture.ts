import { buildSync } from "esbuild";
import { Script } from "node:vm";
import { fileURLToPath } from "node:url";
import { fictionalCall } from "../fictional.mjs";

// Same boundary as tests/call.mjs. A fresh module graph for every simulated
// plugin start. Only the host stores survive a restart.
const bundle = buildSync({
    stdin: {
        contents: ["profiles", "runtime", "audio", "video"].map(key => `export * as ${key} from "./${key}"`).join(";"),
        resolveDir: fileURLToPath(new URL("../../streamWindows/", import.meta.url))
    },
    platform: "node", format: "cjs", bundle: true, write: false, packages: "external", jsx: "automatic", loader: { ".css": "empty" },
});
const script = new Script(bundle.outputFiles[0].text);
type Plugin = {
    profiles: typeof import("../../streamWindows/profiles");
    runtime: typeof import("../../streamWindows/runtime");
    audio: typeof import("../../streamWindows/audio");
    video: typeof import("../../streamWindows/video");
};
export function discord(now = () => 10000) {
    const call = fictionalCall({ shares: ["11", "12"], cameras: [], audio: "discord", windows: new Map() });
    const { engine, db } = call;
    let store: Record<string, boolean> | undefined;
    const api = {
        UserStore: call.user, SelectedChannelStore: call.channel, ChannelRTCStore: call.rtc,
        ApplicationStreamingStore: call.streaming, PopoutWindowStore: call.popouts,
        MediaEngineStore: engine.MediaEngineStore, findByProps: engine.findByProps,
        FluxDispatcher: { dispatch() { throw Error("Unexpected dispatch"); } },
        OptionType: { BOOLEAN: 1 }, Settings: { plugins: { VolumeBooster: { enabled: true, multiplier: 2 } } },
        definePluginSettings(opts: Record<string, {default: boolean}>) {
            store ??= Object.fromEntries(Object.entries(opts).map(([k, v]) => [k, v.default]));
            return { store };
        },
        createStore: () => db,
        get: async (key: string) => structuredClone(db.get(key)),
        update: async (key: string, fn: Function) => { db.set(key, structuredClone(fn(db.get(key)))); },
        showNotification: async ({ body }: { body: string }) => { call.state.notifications.push(body); }
    };
    async function start(id = "self") {
        api.UserStore.getCurrentUser = () => ({ id });
        const module = { exports: {} as Plugin };
        script.runInNewContext({
            module, structuredClone, Date: class extends Date { static now() { return now(); } },
            require(name: string) {
                if (["@webpack/common", "@webpack", "@api/Settings", "@api/DataStore", "@api/Notifications",
                    "@utils/types", "@components/ErrorBoundary", "react/jsx-runtime"].includes(name)) return api;
                throw Error(name);
            }
        });
        const { profiles, runtime } = module.exports;
        runtime.startRuntime({ reconcile() {}, refreshWindows() {}, syncWindows() {}, renderLayers() {}, updatePolling() {} });
        runtime.setManagerKey("manager");
        profiles.loadProfile();
        await new Promise(resolve => setImmediate(resolve));
        if (!profiles.ready || profiles.readOnly) throw Error("Profile not ready");
        return module.exports;
    }
    return { start, api, ...call };
}
