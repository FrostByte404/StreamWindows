// Run the same local tests from a full clone or a linked Git worktree.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createInterface } from "node:readline";
import { createRequire } from "node:module";
import { availableParallelism, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import manifest from "../release.json" with { type: "json" };
import { fileURLToPath } from "node:url";
import { domTools, loadFixtures, plan } from "./test-plan.mjs";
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
        if (git("ls-files", "-z", "--others", "--exclude-standard").length) return "full";
        const changes = git("diff", "--no-renames", "--name-status", "-z", base, "--").toString().split("\0");
        const files = [];
        for (let i = 0; i < changes.length - 1; i += 2) {
            if (changes[i] !== "M") return "full";
            files.push(changes[i + 1]);
        }
        return plan(files, mode === "--quick");
    } catch {
        console.warn("Could not determine the changed files. Checking the complete local suite.");
        return "full";
    }
}
const scope = selecting ? select() : undefined;
const full = !mode || strict || scope === "full";
if (selecting) console.log("Selected " + scope + " checks. Release verification always requires the complete suite.");

const domRoot = domTools(root, env);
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
async function run(label, files, filter = []) {
    const args = ["--expose-gc", "--test", ...(strict ? ["--test-reporter=tap"] : []), ...filter, ...files];
    console.log(label + " · " + process.version + " · " + process.platform + " · " + files.join(", "));
    const child = spawn(process.execPath, args, { cwd: root, env, stdio: ["ignore", "pipe", "inherit"] });
    const output = [];
    createInterface({ input: child.stdout, crlfDelay: Infinity }).on("line", line => {
        if (strict) output.push(line);
        // Show progress before worker exit. Avoid printing temporary paths on success.
        if (strict ? line.startsWith("# Subtest: ") : !/^(Backup: |Incomplete build retained in |Previous client: |Replaced files retained in |Staging update in )/.test(line))
            console.log(line);
    });
    const code = await new Promise((resolve, reject) => {
        child.on("error", reject);
        child.on("close", code => resolve(code ?? 1));
    });
    if (code) {
        if (strict) console.error(output.join("\n"));
        throw Error(label + " failed running " + [...files, ...filter].join(" "));
    }
    if (!strict) return 0;
    try {
        const count = suiteCount(output.join("\n"));
        console.log(label + " · " + count + " tests passed without skips");
        return count;
    } catch (error) {
        console.error(output.join("\n"));
        throw error;
    }
}

try {
    const files = [mode === "--call" ? "tests/call.test.mjs" : mode === "--appearance" ? "tests/appearance.mjs"
        : mode === "--electron" ? "tests/electron/check.mjs" : "test.mjs"];
    if (full || selecting) files.push("tests/runner.test.mjs");
    const browser = domRoot && (env.STREAMWINDOWS_BROWSER_ROOT || existsSync(join(domRoot, "node_modules", "playwright")));
    if (strict || scope === "feature" || scope === "full" || (full && process.platform === "win32" && browser)) files.push("tests/appearance.mjs");
    else if (full) console.warn("Appearance checks omitted. Use --strict on Windows with Playwright for complete coverage.");
    if (full) loadFixtures(root, scratch, manifest.fixtures, env);
    const filter = scope === "fast" ? ["--test-skip-pattern=^simulated call · "] : [];
    const tasks = [];
    if (full && availableParallelism() >= files.length + 2) {
        // Both workers read the same immutable history but own their Git repositories.
        // Complementary filters on the same file also cover new and renamed tests.
        const history = "^(?:upgrade restores |(?:Vencord|Equicord) (?:updates and retires|upgrades and (?:checks|retires)|updates only) )";
        tasks.push(run("Migrations", ["native/test.mjs"], ["--test-name-pattern=" + history]));
        tasks.push(run("Installer", ["native/test.mjs"], ["--test-skip-pattern=" + history]));
    } else if (full) files.push("native/test.mjs");
    tasks.push(run("Checks", files, filter));
    // Do not release the shared fixture directory while another worker is running.
    const results = await Promise.allSettled(tasks);
    const counts = results.map(result => {
        if (result.status === "rejected") throw result.reason;
        return result.value;
    });
    // Minimum complete Windows groups in this revision, including the
    // conditional DOM, browser and installer registrations.
    if (strict) {
        const expected = counts.length === 1 ? [1210] : [92, 147, 971];
        if (counts.some((n, i) => n < expected[i]))
            throw Error("Incomplete Windows suite. Expected at least " + expected + ", got " + counts);
    }
} finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
}
