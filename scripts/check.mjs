// Run the same local tests from a full clone or a linked Git worktree.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import manifest from "../release.json" with { type: "json" };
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
const { fixtures } = manifest;
const scratch = mkdtempSync(join(tmpdir(), "streamwindows-check-"));
try {
    const files = [mode === "--call" ? "tests/call.test.mjs" : mode === "--appearance" ? "tests/appearance.mjs"
        : mode === "--electron" ? "tests/electron/check.mjs" : "test.mjs"];
    if (!mode) {
        // Include the reviewed Windows frames automatically on a design-ready checkout.
        if (process.platform === "win32" && domRoot &&
            (env.STREAMWINDOWS_BROWSER_ROOT || existsSync(join(domRoot, "node_modules", "playwright"))))
            files.push("tests/appearance.mjs");
        for (const [name, commit] of Object.entries(fixtures)) {
            if (!/^[A-Z][A-Z0-9]*$/.test(name) || !/^[a-f0-9]{40}$/.test(commit)) throw Error("Invalid fixture pin");
            const dir = join(scratch, name);
            mkdirSync(dir);
            const hasManifest = ["TEST112B", "TEST131", "TEST131B", "TEST131C", "TEST131D", "TEST131E"].includes(name) || (/^RELEASE\d+$/.test(name) && name !== "RELEASE111");
            const sources = hasManifest ? git("cat-file", "blob", commit + ":plugin-files.txt").toString().trim().split(/\r?\n/)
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
