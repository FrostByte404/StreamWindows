// Run the same local tests from a full clone or a linked Git worktree.
import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import manifest from "../release.json" with { type: "json" };
import { fileURLToPath } from "node:url";
import { loadFixtures, plan } from "./test-plan.mjs";
import { suiteCount } from "../tests/hosted/contract.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const git = (...args) => execFileSync("git", args, { cwd: root });
const common = resolve(root, git("rev-parse", "--git-common-dir").toString().trim());
const tools = join(common, "streamwindows");
const env = { ...process.env };
const mode = process.argv[2];
const selecting = mode === "--quick" || mode === "--feature";
const strict = mode === "--strict";
if (process.argv.length > (selecting ? 4 : 3) || !selecting && !strict && ![undefined, "--plugin", "--call", "--appearance", "--electron"].includes(mode))
    throw Error("Usage: node scripts/check.mjs [--quick [base] | --feature [base] | --plugin | --call | --appearance | --electron | --strict]");
if (Number(process.versions.node.split(".")[0]) < 24) throw Error("Use Node.js 24 or newer.");

function select() {
    try {
        const base = git("rev-parse", "--verify", "--end-of-options", (process.argv[3] || "HEAD") + "^{commit}").toString().trim();
        const files = [git("diff", "--no-renames", "--name-only", "-z", base, "--"), git("ls-files", "-z", "--others", "--exclude-standard")]
            .flatMap(buffer => buffer.toString().split("\0")).filter(Boolean);
        return plan(files, mode === "--quick");
    } catch {
        return "full";
    }
}
const scope = selecting ? select() : undefined;
const full = !mode || strict || scope === "full";
if (selecting) console.log("Selected " + scope + " checks. Release verification always requires the complete suite.");

const domRoot = env.STREAMWINDOWS_DOM_ROOT || [join(root, "dist", "dom-tools"), root]
    .find(dir => existsSync(join(dir, "node_modules", "jsdom")));
if (domRoot) env.STREAMWINDOWS_DOM_ROOT = domRoot;
else if (selecting || strict || mode === "--call" || mode === "--appearance")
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
const scratch = mkdtempSync(join(tmpdir(), "streamwindows-check-"));
function run(label, files, filter = []) {
    // Keep parallel output readable. Preserve the complete report on failures.
    const path = join(scratch, label + ".log");
    const args = ["--expose-gc", "--test", ...(strict ? ["--test-reporter=tap"] : []), ...filter, ...files];
    const fd = openSync(path, "w");
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, args, { cwd: root, env, stdio: ["ignore", fd, fd] });
        child.on("error", reject);
        child.on("close", code => resolve(code ?? 1));
    }).finally(() => closeSync(fd)).then(code => {
        const log = readFileSync(path, "utf8");
        console.log("\n" + label + " · " + process.version + " · " + process.platform);
        if (strict && !code) {
            try {
                console.log(suiteCount(log) + " tests passed without skips");
                return 0;
            } catch (error) {
                process.stderr.write(log);
                throw error;
            }
        }
        if (code) console.error("Failed running", files.join(", "), ...filter);
        process.stdout.write(code ? log : log.replace(/^(?:Backup: |Incomplete build retained in |Previous client: |Replaced files retained in |Staging update in ).*\r?\n/gm, ""));
        return code;
    });
}

try {
    const files = [mode === "--call" ? "tests/call.test.mjs" : mode === "--appearance" ? "tests/appearance.mjs"
        : mode === "--electron" ? "tests/electron/check.mjs" : "test.mjs"];
    if (full || selecting) files.push("tests/runner.test.mjs");
    const browser = domRoot && (env.STREAMWINDOWS_BROWSER_ROOT || existsSync(join(domRoot, "node_modules", "playwright")));
    if (strict || scope === "feature" || (full && process.platform === "win32" && browser)) files.push("tests/appearance.mjs");
    if (full) loadFixtures(root, scratch, manifest.fixtures, env);
    const filter = scope === "fast" ? ["--test-name-pattern=^(?!simulated call · )"] : [];
    const tasks = [];
    if (full && availableParallelism() >= files.length + 2) {
        // Both workers read the same immutable history but own their Git repositories.
        // Complementary filters on the same file also cover new and renamed tests.
        const history = "^(?:upgrade restores |(?:Vencord|Equicord) (?:updates and restores|upgrades and restores|updates only) )";
        tasks.push(run("Migrations", ["native/test.mjs"], ["--test-name-pattern=" + history]));
        tasks.push(run("Installer", ["native/test.mjs"], ["--test-skip-pattern=" + history]));
    } else if (full) files.push("native/test.mjs");
    tasks.push(run("Checks", files, filter));
    // Do not release the shared fixture directory while another worker is running.
    for (const result of await Promise.allSettled(tasks)) {
        if (result.status === "rejected") throw result.reason;
        if (result.value) process.exitCode = result.value;
    }
} finally {
    rmSync(scratch, { recursive: true, force: true });
}
