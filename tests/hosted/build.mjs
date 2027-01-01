import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { clientRevision, files, inspect, rendererPath, verifyRenderer } from "../../installer.mjs";
import { verifyInputs } from "./contract.mjs";

const hash = file => createHash("sha256").update(readFileSync(file)).digest("hex");

export async function buildHarness(name, root, dir) {
    const { target, dist } = inspect(root, name);
    const plugin = dirname(target);
    for (const file of files) {
        if (hash(join(plugin, file)) !== hash(join("streamWindows", file)))
            throw Error("Client has different StreamWindows source: " + file);
    }
    verifyRenderer(name, dist);
    const renderer = rendererPath(name, dist);
    const { build } = createRequire(join(root, "package.json"))("esbuild");
    const src = file => join(root, "src", file + ".ts");
    const bridge = src("VencordNative"), ipc = src("main/ipcPlugins"), types = src("utils/types");
    const native = join(plugin, "native.ts"), host = join(import.meta.dirname, "host.mjs");
    const shared = { "@shared/IpcEvents": src("shared/IpcEvents") };
    const mock = ["@webpack/common", "@webpack", "@api/Settings", "@api/ContextMenu",
        "@api/Notifications", "@api/DataStore", "@components/ErrorBoundary", "@components/Button"];

    // Bundle only the selected checkout's client code. Stub the private Discord
    // services and the generated native plugin registry at their import boundaries.
    async function bundle(out, options, required) {
        const result = await build({
            bundle: true, metafile: true, outfile: join(dir, out), tsconfigRaw: {},
            nodePaths: [resolve(process.env.STREAMWINDOWS_DOM_ROOT || ".", "node_modules")],
            ...options
        });
        verifyInputs(Object.keys(result.metafile.inputs).map(f => resolve(f)), required);
    }
    await bundle("main.cjs", {
        entryPoints: ["tests/hosted/main.cjs"], platform: "node", external: ["electron"],
        alias: { ...shared, clientIPC: ipc, clientNative: native, "~pluginNatives": join(import.meta.dirname, "registry.mjs") }
    }, [ipc, native]);
    await bundle("preload.cjs", {
        entryPoints: ["tests/hosted/preload.mjs"], platform: "node", external: ["electron"],
        alias: { ...shared, clientBridge: bridge, "electron/renderer": "electron" }
    }, [bridge]);
    await bundle("renderer.js", {
        entryPoints: ["tests/hosted/renderer.mjs"], globalName: "fixture", jsx: "automatic",
        define: { IS_DISCORD_DESKTOP: "true", "process.env.NODE_ENV": '"production"' },
        alias: { ...Object.fromEntries(mock.map(k => [k, host])), clientPlugin: target, "@utils/types": types }
    }, [types, target]);
    return {
        revision: clientRevision(root),
        sha256: {
            desktopRenderer: hash(renderer), desktopPatcher: hash(join(dirname(renderer), "patcher.js")),
            simulatedRenderer: hash(join(dir, "renderer.js")), simulatedMain: hash(join(dir, "main.cjs")),
            simulatedPreload: hash(join(dir, "preload.cjs"))
        }
    };
}
