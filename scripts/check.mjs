// Run the same local tests from a full clone or a linked Git worktree.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const git = (...args) => execFileSync("git", args, { cwd: root });
const common = resolve(root, git("rev-parse", "--git-common-dir").toString().trim());
const tools = join(common, "streamwindows");
const env = { ...process.env };
const mode = process.argv[2];
if (process.argv.length > 3 || ![undefined, "--plugin", "--call", "--appearance", "--electron"].includes(mode))
    throw Error("Usage: node scripts/check.mjs [--plugin | --call | --appearance | --electron]");
if (Number(process.versions.node.split(".")[0]) < 24) throw Error("Use Node.js 24 or newer.");

const domRoot = env.STREAMWINDOWS_DOM_ROOT || [join(root, "dist", "dom-tools"), root]
    .find(dir => existsSync(join(dir, "node_modules", "jsdom")));
if (domRoot) env.STREAMWINDOWS_DOM_ROOT = domRoot;
else if (mode === "--call" || mode === "--appearance")
    throw Error("Install the React DOM test dependencies in dist/dom-tools or set STREAMWINDOWS_DOM_ROOT. See docs/development.md.");

// An explicit client checkout takes precedence over the local tooling cache.
const roots = env.STREAMWINDOWS_TEST_ROOT ? [resolve(env.STREAMWINDOWS_TEST_ROOT)]
    : [root, tools, domRoot].filter(Boolean);
env.STREAMWINDOWS_TEST_ROOT = roots.find(dir => {
    try { createRequire(resolve(dir, "package.json")).resolve("esbuild"); return true; }
    catch { return false; }
});
if (!env.STREAMWINDOWS_TEST_ROOT)
    throw Error("Install esbuild or set STREAMWINDOWS_TEST_ROOT to a client checkout. See docs/development.md.");
delete env.STREAMWINDOWS_TEST_UI; // Compile this checkout's UI, including uncommitted edits.

const pathKey = Object.keys(env).find(name => name.toUpperCase() === "PATH") ?? "PATH";
const portable = join(tools, "node-v24.24.0-win-x64");
const dirs = [dirname(process.execPath), env[pathKey]];
if (process.platform === "win32" && existsSync(join(portable, "npm.cmd"))) dirs.unshift(portable);
env[pathKey] = dirs.join(delimiter);

// Match .github/workflows/native.yml. Read only source blobs, never check
// out a different branch or execute setup scripts from historical commits.
const fixtures = {
    LEGACY: "2a1020849545288a0d902350cad0752c8a0140c3",
    PREVIOUS: "ef936c15c95debb784d204570eb6c0805b5fe75c",
    RECENT: "27d8d27bfc8d7848edea8518982002b7beeb8ff1",
    STABLE: "4be2ea76feb1756194790ad02c5df8edde32b3f0",
    CURRENT: "34048ff40f30eb0fe051f039ff1fa3bbe1c1f071",
    RELEASE127: "28fbc10c2c0095ddcf21a9cb9cc03c77cacd3182",
    RELEASE126: "d8c59a5391364983ebc5d5f9d5bc3e24ca4fc610",
    RELEASE125: "d67682799364a67d6e0dc7960eef24704c11be23",
    RELEASE124: "cc42d74b3921ab9c48bf7ac2592ab3ddc983ddfd",
    RELEASE123: "ef493a71523fe76cb9952f18fac4230db348430d",
    RELEASE122: "2596aebeca3ebba53f628655f3b7fe532e7d42c8",
    RELEASE121: "615732c5894d6dedba997c2275133f49de813a1f",
    RELEASE120: "3a6c88a2cd70327ee770f09bc4504ea8cfe78d28",
    RELEASE115: "4ee74815016c792125d2a04dbbb70276b5169b2c",
    RELEASE114: "99a1d1ec93c76107371d6f825a485783cf65e39b",
    RELEASE113: "cdab809b05fb6e612dcdcc291e24a8a0320bf798",
    RELEASE112: "a2119b8b138be176a9eb60d8409c220af3a3923c",
    TEST112B: "e39f9bce01e9a18a94406df0f4499f53e9ec4c1d",
    RELEASE111: "1efce7a66d0e072366764bc0190f66adfc847943",
    PREVIEW: "eb6b2df13e30bdeaffaa8771fdedc6ebc79dae7b"
};
const scratch = mkdtempSync(join(tmpdir(), "streamwindows-check-"));
try {
    const files = [mode === "--call" ? "tests/call.test.mjs" : mode === "--appearance" ? "tests/appearance.mjs"
        : mode === "--electron" ? "tests/electron/check.mjs" : "test.mjs"];
    if (!mode) {
        for (const [name, commit] of Object.entries(fixtures)) {
            const dir = join(scratch, name);
            mkdirSync(dir);
            const sources = ["TEST112B", "RELEASE112", "RELEASE113", "RELEASE114", "RELEASE115", "RELEASE120", "RELEASE121", "RELEASE122", "RELEASE123", "RELEASE124", "RELEASE125", "RELEASE126", "RELEASE127"].includes(name) ? git("cat-file", "blob", commit + ":plugin-files.txt").toString().trim().split(/\r?\n/)
                : ["index.ts", "layout.ts", "style.css", "ui.tsx", ...(name === "RELEASE111" ? ["native.ts"] : [])];
            for (const file of sources) {
                if (!/^[A-Za-z][\w-]*\.(tsx?|css)$/.test(file)) throw Error("Invalid fixture filename");
                const blob = git("cat-file", "blob", commit + ":streamWindows/" + file);
                writeFileSync(join(dir, file), blob);
            }
            env["STREAMWINDOWS_" + name] = dir;
        }
        files.push("native/test.mjs");
    }
    const result = spawnSync(process.execPath, ["--expose-gc", "--test", ...files], { cwd: root, env, stdio: "inherit" });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} finally {
    rmSync(scratch, { recursive: true, force: true });
}
