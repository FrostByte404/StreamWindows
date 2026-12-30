// Local verification only. Supply two already-built, isolated checkouts.
// CI still has to build the pinned and latest clients and verify the download.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { clientRevision, inspect, verifyRenderer } from "../installer.mjs";
import manifest from "../release.json" with { type: "json" };
import { verifyRuns } from "../tests/hosted/contract.mjs";
import { domTools, typeTest, verifyTypeTest } from "./test-plan.mjs";

const qualify = process.argv[2] === "--qualify";
if (process.platform !== "win32" || process.argv.length !== (qualify ? 3 : 2))
    throw Error("On Windows run node scripts/verify-windows.mjs [--qualify] from a clean project root.");
const env = { ...process.env };
env.STREAMWINDOWS_DOM_ROOT = domTools(process.cwd(), env);
if (!env.STREAMWINDOWS_DOM_ROOT) throw Error("Install the DOM test tools before Windows verification.");
delete env.STREAMWINDOWS_TEST_UI;
delete env.STREAMWINDOWS_SCREENSHOTS;
const source = clientRevision(".");
function checkSource() {
    if (source !== clientRevision(".") || execFileSync("git", ["status", "--porcelain"]).length)
        throw Error("Local qualification requires one clean StreamWindows revision.");
}
function node(...args) {
    execFileSync(process.execPath, args, { env, stdio: "inherit" });
}

checkSource();
const targets = ["Vencord", "Equicord"].map(name => {
    const key = "STREAMWINDOWS_" + name.toUpperCase() + "_ROOT";
    const path = env[key];
    if (!path || !isAbsolute(path)) throw Error("Set " + key + " to a separate built client checkout.");
    verifyRenderer(name, inspect(path, name).dist);
    return { name, path, revision: clientRevision(path) };
});

env.STREAMWINDOWS_TEST_ROOT = targets[0].path;
node("scripts/release.mjs", "check");
node("scripts/check.mjs", "--strict");
node("--test", "tests/cleanup.test.mjs");
if (qualify) node("--expose-gc", "tests/performance.mjs");
for (const { name, path, revision } of targets) {
    checkSource();
    env.STREAMWINDOWS_TEST_ROOT = path;
    env.STREAMWINDOWS_CHECK_TYPES = "1";
    const tap = execFileSync(process.execPath, ["--expose-gc", "--test", "--test-reporter=tap",
        "--test-name-pattern=^" + typeTest + "$", "test.mjs"], { env, encoding: "utf8" });
    verifyTypeTest(tap);
    console.log(name + " passed TypeScript validation");
    node("tests/hosted/run.mjs", name, "--existing", "--desktop");
    const report = JSON.parse(readFileSync(join("dist", "simulator", name + ".json"), "utf8"));
    if (report.status !== "passed" || report.client !== name || report.pluginCommit !== source ||
        report.revision !== revision || clientRevision(path) !== revision || report.scratchCleanup !== "passed")
        throw Error("Check " + name + " simulator revision, results and cleanup.");
    verifyRuns(report.runs);
}
checkSource();
if (qualify) {
    execFileSync("cmd.exe", ["/d", "/c", "native\\windows\\package.cmd"], { stdio: "inherit" });
    const file = "StreamWindows-" + manifest.version + "-Windows.exe";
    const dir = mkdtempSync(join(tmpdir(), "sw-standalone-"));
    try {
        const original = join("dist", file), copy = join(dir, file);
        copyFileSync(original, copy);
        execFileSync(copy, ["--smoke-test"], { cwd: dir, windowsHide: true, timeout: 60000 });
        const hash = path => createHash("sha256").update(readFileSync(path)).digest("hex");
        const digest = hash(original);
        if (hash(copy) !== digest) throw Error("The standalone installer copy differs from its build.");
        console.log(digest + "  " + file);
    } finally {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
    checkSource();
}
