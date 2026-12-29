// Run from the repository root. --existing uses an already built, isolated
// client without installing anything. Only --desktop opens visible windows.
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { release, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildDesktop, checkoutClient, clients, clientRevision, inspect, latestClient } from "../../installer.mjs";
import { compileProbe } from "../electron/probe.mjs";
import { buildHarness } from "./build.mjs";
import { suiteCount, verifyRuns } from "./contract.mjs";

const [name, mode, ...extra] = process.argv.slice(2);
const desktop = mode === "--desktop";
if (!Object.hasOwn(clients, name) || (!desktop && mode !== "--existing") || extra.length || process.platform !== "win32")
    throw Error("On Windows use node tests/hosted/run.mjs Vencord|Equicord --desktop|--existing");
if (!desktop && !process.env.STREAMWINDOWS_TEST_ROOT)
    throw Error("Set STREAMWINDOWS_TEST_ROOT to a separate built client checkout for --existing.");
const work = realpathSync.native(mkdtempSync(join(tmpdir(), "sw-sim-")));
const report = {
    client: name, pluginCommit: clientRevision(process.cwd()), node: process.version, windows: release(),
    integration: "Source simulation with client plugin IPC. Desktop bundles built and verified separately.",
    mocked: ["Discord stores and events", "notifications, settings, menus and modals", "media and connections"],
    status: "failed", runs: []
};
const output = resolve("dist", "simulator", name + ".json");
mkdirSync("dist/simulator", { recursive: true });
function save() {
    writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
}
function suite(file) {
    const result = spawnSync(process.execPath, ["--test", "--test-reporter=tap", file],
        { encoding: "utf8", timeout: 300000, maxBuffer: 4 * 1024 * 1024 });
    if (result.status !== 0) {
        console.error(result.stdout, result.stderr);
        const failures = result.stdout?.match(/^not ok .+$/gm) ?? [];
        throw Error(file + " failed: " + (failures.join(", ") || result.error?.code || "test process exited"));
    }
    return suiteCount(result.stdout);
}
async function run() {
    const root = desktop ? join(work, name) : resolve(process.env.STREAMWINDOWS_TEST_ROOT);
    save();
    if (desktop) {
        report.upstream = latestClient(name);
        checkoutClient(name, root, report.upstream);
        if (clientRevision(root) !== report.upstream) throw Error("Checkout revision mismatch");
        buildDesktop(inspect(root, name), "build");
        execFileSync("git", ["diff", "--exit-code", "HEAD", "--", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"], { cwd: root });
    }
    compileProbe(work);
    process.env.STREAMWINDOWS_TEST_ROOT = root;
    process.env.STREAMWINDOWS_DOM_ROOT ||= process.cwd();
    process.env.STREAMWINDOWS_ELECTRON_VISIBLE = desktop ? "1" : "0";
    const electron = process.env.STREAMWINDOWS_ELECTRON ||= createRequire(import.meta.url)("electron");
    Object.assign(report, await buildHarness(name, root, work));
    console.log(name, report.revision, report.sha256);
    for (let attempt = 1; attempt <= 2; attempt++) {
        const profile = mkdtempSync(join(work, "profile-"));
        const result = { attempt, desktop: desktop ? "unavailable" : "hidden" };
        report.runs.push(result);
        save();
        try {
            result.calls = suite("tests/call.test.mjs");
            const child = spawnSync(electron, [join(work, "main.cjs"), profile, ...(desktop ? ["--visible-fixture"] : [])],
                { cwd: work, stdio: "inherit", timeout: 90000, windowsHide: !desktop });
            if (child.error) throw child.error;
            Object.assign(result, JSON.parse(readFileSync(join(profile, "result.json"), "utf8")));
            if (child.status !== 0 || result.error || !result.checks?.length) throw Error(result.error || "Electron call failed");
            if (desktop) {
                if (result.desktop !== "passed") throw Error("Window checks unavailable");
                result.desktop = "failed";
                result.windows = suite("tests/electron/check.mjs");
                result.desktop = "passed";
            }
        } catch (error) {
            console.error(error);
            result.error = error.message.replaceAll(work, "<scratch>");
        }
        save();
        console.log(name, result);
    }
    if (report.runs.some(run => run.error)) throw Error("One or more scenarios failed");
    if (desktop) verifyRuns(report.runs);
    report.status = desktop ? "passed" : "hidden checks only";
}
try {
    await run();
} catch (error) {
    console.error(error);
    report.error = report.runs.length ? error.message : "Setup or client build failed. See job log.";
    process.exitCode = 1;
} finally {
    save();
    if (process.env.GITHUB_STEP_SUMMARY) {
        const summary = ["## " + name + " · " + report.status, report.integration, report.revision || "Setup incomplete"];
        for (const r of report.runs)
            summary.push("- Run " + r.attempt + " · " + (r.calls || 0) + " call tests · " + (r.windows || 0) +
                " frame styles · desktop " + r.desktop + (r.error ? " · failed" : ""));
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join("\n") + "\n");
    }
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
