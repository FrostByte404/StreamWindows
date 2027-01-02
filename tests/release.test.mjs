// Exercise the actual workflow shells without a network, a real tag or any credentials.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const bash = process.platform === "win32"
    ? resolve(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "../../../bin/bash.exe")
    : "bash";
const workflow = read(".github/workflows/release.yml");
const tag = workflow.match(/^ +tag=(v[\d.]+)$/m)[1];
const exe = "StreamWindows-" + tag.slice(1) + "-Windows.exe";
const sample = "fixture Windows installer";
const checksum = createHash("sha256").update(sample).digest("hex");

// Use the exact literal block, and fail if the expected step is renamed or moved.
function shell(text, first) {
    const blocks = [...text.matchAll(/^        run: \|\r?\n((?:(?: {10}.*)?\r?\n| {10}.+$)+)/gm)]
        .map(m => m[1].replace(/^ {10}/gm, "").replaceAll("\r", ""));
    const found = blocks.filter(b => b.includes(first));
    assert.equal(found.length, 1, first);
    return found[0];
}
const publish = shell(workflow, "gh release create");
const verify = shell(read(".github/workflows/native.yml"), "EXPECTED_SHA256");

test("CI pins actions, accepts read-only pull requests and still tests release pushes", () => {
    for (const name of ["native", "compatibility", "release"]) {
        const text = read(".github/workflows/" + name + ".yml");
        for (const [, action] of text.matchAll(/uses: (\S+)/g))
            assert.match(action, /^actions\/[\w-]+@[0-9a-f]{40}$/);
        if (name === "release") {
            assert.doesNotMatch(text, /pull_request/);
            continue;
        }
        assert.match(text, /\n  pull_request:\n    branches: \[main\]/);
        assert.match(text, /concurrency:/);
        assert.doesNotMatch(text, /pull_request_target|: write|secrets\./);
        assert.match(text, /persist-credentials: false/);
        if (name === "compatibility") {
            assert.match(text, /push:\n    branches: \[main, feature\/standalone-installers,/);
            assert.doesNotMatch(text, /paths-ignore:/);
            assert.match(text, /node scripts\/release.mjs check/);
        }
    }
    assert.match(read(".github/dependabot.yml"), /package-ecosystem: github-actions/);
});

const stubs = String.raw`
git() {
    case "$1" in
        rev-parse) [[ "$2" == HEAD^ ]] && echo "$PARENT" ;;
        diff) [[ "$MODE" != unrelated ]] ;;
        *) exit 96 ;;
    esac
}
run_info() {
    local id=$1 name=$2 path=$3 sha=$PARENT result=success branch=feature/standalone-installers event=push repo=fixture
    if [[ "$MODE" == "$id-sha" ]]; then sha="$GITHUB_SHA"; fi
    if [[ "$MODE" == "$id-path" ]]; then path=other; fi
    if [[ "$MODE" == "$id-repo" ]]; then repo=other; fi
    if [[ "$MODE" == "$id-event" ]]; then event=pull_request; fi
    if [[ "$MODE" == "$id-branch" ]]; then branch=main; fi
    if [[ "$MODE" == "$id-failed" ]]; then result=failure; fi
    if [[ "$query" == *".path"* ]]; then
        echo "$sha|$result|$branch|$name|.github/workflows/$path.yml|$event|$repo"
    else
        echo "$sha|$result|$branch|$name"
    fi
}
gh() {
    local query="$*"
    case "$1 $2" in
        "release view")
            if [[ ! -e simulated ]]; then return 1; fi
            if [[ "$MODE" == extra ]]; then echo "false|false|3"; else echo "false|false|2"; fi ;;
        "run download")
            [[ "$3 $4 $5 $6 $7" == "10 --name StreamWindows-Windows --dir packages" ]] || exit 95
            mkdir packages; cp sample.exe "packages/$EXE" ;;
        "release create")
            [[ "$3" == "$TAG" && "$*" == *"--latest $EXE SHA256SUMS.txt" ]] || exit 94
            touch ../simulated ;;
        "release download")
            mkdir temp/verified; cp packages/* temp/verified
            if [[ "$MODE" == corrupted ]]; then echo corrupt >> "temp/verified/$EXE"; fi ;;
        "api repos/fixture/actions/runs/10") run_info native "Standalone installers" native ;;
        "api repos/fixture/actions/runs/11") run_info native "Client compatibility" compatibility ;;
        "api repos/fixture/actions/runs/20") run_info client "Client compatibility" compatibility ;;
        "api repos/fixture/actions/runs/21") run_info client "Standalone installers" native ;;
        "api repos/fixture/git/matching-refs/tags/$TAG")
            if [[ "$MODE" == lookup-failed ]]; then return 1; fi
            if [[ "$MODE" == conflict || "$MODE" == same-tag ]]; then echo "refs/tags/$TAG"; fi ;;
        "api repos/fixture/commits/$TAG")
            if [[ "$MODE" == conflict ]]; then echo "$PARENT"; else echo "$GITHUB_SHA"; fi ;;
        "api repos/fixture/releases/latest") echo "$TAG" ;;
        *) echo "Unexpected gh operation" >&2; exit 93 ;;
    esac
}
`;

function attempt(t, script, mode) {
    const cwd = mkdtempSync(join(tmpdir(), "sw-gates-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    mkdirSync(join(cwd, "releases"));
    mkdirSync(join(cwd, "temp"));
    writeFileSync(join(cwd, "releases", tag + ".md"), "fixture");
    writeFileSync(join(cwd, "sample.exe"), sample);
    if (script === verify && mode !== "missing")
        writeFileSync(join(cwd, exe), mode === "corrupted" ? "damage" : sample);
    if (mode === "retry") {
        mkdirSync(join(cwd, "packages"));
        writeFileSync(join(cwd, "simulated"), "untouched");
        writeFileSync(join(cwd, "packages", exe), sample);
        writeFileSync(join(cwd, "packages", "SHA256SUMS.txt"), checksum + "  " + exe + "\n");
    }
    const parent = "1".repeat(40), commit = "a".repeat(40);
    const env = {
        PATH: process.env.PATH, SystemRoot: process.env.SystemRoot || "", MODE: mode, TAG: tag, EXE: exe,
        EXPECTED_SHA256: mode === "blank" ? "" : checksum, GITHUB_STEP_SUMMARY: "summary.txt",
        GITHUB_REPOSITORY: "fixture", GITHUB_SHA: commit, TESTED_SHA: mode === "parent" ? commit : parent,
        PARENT: parent, CLIENT_RUN: mode === "unverified" ? "" : mode === "client-id" ? "21" : "20",
        NATIVE_RUN: mode === "native-id" ? "11" : "10", WINDOWS_SHA256: mode === "wrong" ? "2".repeat(64) : checksum,
        RUNNER_TEMP: "temp"
    };
    const result = spawnSync(bash, ["--noprofile", "--norc", "-c", stubs + "\n" + script],
        { cwd, env, encoding: "utf8", timeout: 20000, windowsHide: true });
    if (result.error) throw result.error;
    const pass = ["ok", "same-tag", "retry"].includes(mode);
    assert.equal(result.status, pass ? 0 : 1, mode + " " + result.stdout + result.stderr);
    if (pass) assert.equal(readFileSync(join(cwd, "SHA256SUMS.txt"), "utf8"), checksum + "  " + exe + "\n");
    if (script === publish) {
        const created = join(cwd, "simulated");
        assert.equal(existsSync(created), pass || mode === "corrupted" || mode === "extra", mode);
        if (mode === "retry") assert.equal(readFileSync(created, "utf8"), "untouched");
    }
}

for (const mode of ["ok", "missing", "blank", "corrupted"])
    test("Windows download gate · " + mode, t => attempt(t, verify, mode));
for (const mode of ["ok", "retry", "same-tag", "conflict", "lookup-failed", "unverified", "parent",
    "unrelated", "wrong", "extra", "corrupted", ...["client", "native"].flatMap(id =>
        ["id", "sha", "path", "branch", "event", "repo", "failed"].map(s => id + "-" + s))])
    test("Publication gate · " + mode, t => attempt(t, publish, mode));

test("only the verified release or a manual main run can request immediate sync", () => {
    const [release, sync] = workflow.split(/\r?\n  sync:\r?\n/);
    assert.match(release, /if: .*github.event_name == 'push'/);
    assert.match(sync, /needs: publish/);
    assert.match(sync, /github\.ref == 'refs\/heads\/main'.*needs\.publish\.result == 'success'.*workflow_dispatch/);
    assert.match(sync, /STREAMWINDOWS_SYNC_TOKEN: .*secrets\.STREAMWINDOWS_SYNC \}\}/);
    assert.doesNotMatch(release, /secrets\./);
    assert.doesNotMatch(sync, /contents: write/);
});

test("sync sends credentials only to the companion workflow and fails on a refused dispatch", async () => {
    const { dispatch } = await import("../scripts/sync-release.mjs");
    const source = "a".repeat(40);
    let sent = 0;
    const request = async (url, opts) => {
        assert.equal(url, "https://api.github.com/repos/FrostByte404/StreamWindows-Plugin/actions/workflows/sync.yml/dispatches");
        assert.equal(opts.redirect, "error");
        assert.equal(opts.method, "POST");
        assert.equal(opts.headers.Authorization, "Bearer test");
        assert.deepEqual(JSON.parse(opts.body), { ref: "main", inputs: { tag, commit: source } });
        return new Response(null, { status: [204, 200, 403][sent++] });
    };
    await assert.rejects(dispatch(tag, source, "", request), /token/i);
    await assert.rejects(dispatch("main", source, "test", request), /release/);
    await assert.rejects(dispatch(tag, "HEAD", "test", request), /release/);
    await dispatch(tag, source, "test", request);
    await dispatch(tag, source, "test", request);
    await assert.rejects(dispatch(tag, source, "test", request), /403/);
    assert.equal(sent, 3);
});

test("release check reads each input once and requires exact fixture names", async () => {
    const { check } = await import("../scripts/release.mjs");
    const inputs = [];
    check(file => {
        inputs.push(file);
        return read(file);
    });
    assert.equal(inputs.length, new Set(inputs).size);
    assert.throws(() => check(file => file === "native/test.mjs"
        ? read(file).replace("process.env.STREAMWINDOWS_RELEASE128", "$&_typo")
        : read(file)), /RELEASE128/);
});

test("release check detects drift in the real installer, manager, workflow and download links", async () => {
    const { check } = await import("../scripts/release.mjs");
    check(read);
    for (const [path, value] of [
        ["streamWindows/native.ts", /SW_NATIVE_\d+_RELEASE/],
        ["streamWindows/diagnostics.ts", /SW_RENDERER_\d+_RELEASE/],
        ["native/windows/Installer.cs", /AssemblyVersion\("[0-9.]+"\)/],
        ["native/windows/Installer.cs", /const string RollbackVersion = "[\d.]+"/],
        ["installer.mjs", /export const currentVersion = "[\d.]+"/],
        ["installer.mjs", /export const rollbackVersion = "[\d.]+"/],
        ["native/worker.mjs", /snapshotAction\(plugin\)/],
        [".github/workflows/release.yml", /cp releases\/v[\d.]+\.md/],
        [".github/workflows/native.yml", /StreamWindows-[0-9.]+-Windows.exe/],
        ...(workflow.includes("Release pins pending") ? [] : [["README.md", /releases\/download\/v[0-9.]+\/StreamWindows-/]]),
        ...(workflow.includes("Release pins pending") ? [] : [["README.md", /releases\/tag\/v[\d.]+/]]),
        ["docs/setup.md", /StreamWindows-[0-9.]+-Windows.exe/],
        ["release.json", /"RELEASE111": "[a-f0-9]+"/],
        ["release.json", /"LEGACY": "[a-f0-9]{7}[a-f0-9]{33}"/]
    ]) assert.throws(() => check(file => file === path ? read(path).replace(value, "wrong") : read(file)), Error, path);
    for (const path of ["streamWindows/native.ts", "streamWindows/diagnostics.ts"])
        assert.throws(() => check(file => file === path ? read(path).replace(/_RELEASE(?:_\d+)?(?=")/, "$&0") : read(file)), /missing "SW_/);
    if (!workflow.includes("Release pins pending"))
        assert.throws(() => check(file => file === "docs/compatibility.md" ? read(file).replace(/runs\/\d+/g, "$&0") : read(file)), /compatibility/);
});

test("prepare and pin use a tagged fixture, preserve upgrade hashes and reject unrelated changes", async t => {
    const { cpSync, symlinkSync, unlinkSync } = await import("node:fs");
    const { pathToFileURL } = await import("node:url");
    const dir = mkdtempSync(join(tmpdir(), "sw-release-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    for (const file of ["scripts", ".github/workflows", "release.json", "installer.mjs", "plugin-files.txt",
        "streamWindows", "Setup.cmd", "START-HERE.txt", "README.md", "docs/setup.md", "docs/compatibility.md",
        "docs/development.md", "native/windows", "native/TESTING.md", "native/worker.mjs", "native/test.mjs", "test.mjs"])
        cpSync(new URL("../" + file, import.meta.url), join(dir, file), { recursive: true });
    const git = (...args) => execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=test@example.invalid",
        "-c", "core.autocrlf=false", "-c", "commit.gpgSign=false", "-c", "tag.gpgSign=false", ...args], { cwd: dir, encoding: "utf8" }).trim();
    const run = (...args) => {
        const r = spawnSync(process.execPath, ["scripts/release.mjs", ...args], { cwd: dir, encoding: "utf8" });
        if (r.status !== 0) throw Error(r.stderr || r.error);
    };
    const commit = () => { git("add", "."); git("commit", "-qm", "fixture"); };
    git("init", "-q");
    commit();
    git("tag", tag);
    const alias = join(dir, "linked-tools");
    symlinkSync(join(dir, "scripts"), alias, process.platform === "win32" ? "junction" : "dir");
    writeFileSync(join(dir, "release.json"), "{}");
    const invalid = spawnSync(process.execPath, [join(alias, "release.mjs"), "check"], { cwd: dir, encoding: "utf8" });
    assert.match(invalid.stderr, /Expected a stable release version/);
    assert.equal(invalid.status, 1);
    git("restore", "release.json");
    unlinkSync(alias);
    const v = tag.slice(1), key = v.replaceAll(".", "");
    const next = v.replace(/\d+$/, n => String(Number(n) + 1));
    const nextFile = exe.replace(v, next);
    const hashes = new Map(read("plugin-files.txt").trim().split(/\r?\n/).map(f =>
        [f, createHash("sha256").update(read("streamWindows/" + f)).digest("hex")]));
    assert.throws(() => run("prepare", v, "--write"), /newer/);
    run("prepare", next);
    assert.equal(git("status", "--porcelain"), "");
    for (const future of ["1.10.0", "2.0.0"].filter(ver => ver.localeCompare(v, "en", { numeric: true }) > 0)) {
        run("prepare", future, "--write");
        const cs = readFileSync(join(dir, "native/windows/Installer.cs"), "utf8");
        assert.ok(!cs.includes('ReleaseMessage("v' + future + '").Contains("available")'));
        assert.ok(!readFileSync(join(dir, "test.mjs"), "utf8").includes('tag_name:"v1.12.0"'));
        git("restore", ".");
    }
    run("prepare", next, "--write");
    run("check");
    const at = f => readFileSync(join(dir, f), "utf8");
    assert.equal(JSON.parse(at("release.json")).fixtures["RELEASE" + key], git("rev-parse", "HEAD"));
    const installer = await import(pathToFileURL(join(dir, "installer.mjs")));
    assert.equal(installer.installedVersion(hashes), v + "-stable");
    hashes.set("native.ts", "edited");
    assert.notEqual(installer.installedVersion(hashes), v + "-stable");
    assert.equal(installer.snapshotAction(v + "-stable"), "snapshot" + key);
    assert.equal(installer.snapshotAction("1.3.1-rc1"), "snapshot131rc1");
    assert.equal(installer.snapshotAction("1.3.1-rc2"), "snapshot131rc2");
    assert.equal(installer.snapshotAction("1.3.1-rc3"), "snapshot131rc3");
    assert.equal(installer.snapshotAction("1.3.1-rc4"), "snapshot131rc4");
    assert.equal(installer.snapshotAction("1.3.1-rc5"), "snapshot131rc5");
    assert.equal(installer.snapshotAction("1.3.1-rc6"), "snapshot131rc6");
    assert.equal(installer.snapshotAction("1.3.1-rc7"), "snapshot131rc7");
    assert.equal(installer.snapshotAction("1.3.1-rc8"), "snapshot131rc8");
    assert.equal(installer.snapshotAction("1.3.1-rc9"), "snapshot131rc9");
    assert.equal(installer.snapshotAction("1.3.1-rc10"), "snapshot131rc10");
    assert.equal(installer.snapshotAction("1.3.2-rc1"), "snapshot132rc1");
    assert.equal(installer.snapshotAction("1.3.2-stable"), "snapshot132");
    assert.equal(installer.snapshotAction("1.3.3-rc1"), "snapshot133rc1");
    assert.equal(installer.snapshotAction("1.3.3-rc2"), "snapshot133rc2");
    assert.equal(installer.snapshotAction("1.3.3-rc3"), "snapshot133rc3");
    assert.equal(installer.snapshotAction("1.3.3-rc4"), "snapshot133rc4");
    assert.equal(installer.snapshotAction("1.3.3-rc5"), "snapshot133rc5");
    assert.equal(JSON.parse(at("release.json")).fixtures.RELEASE132, "03ae53715cd2af9accc41d4ae0de8a278da7acee");
    assert.equal(JSON.parse(at("release.json")).fixtures.TEST132, "e19d6e0fbe5b970c23f330083f41bc13099dcc46");
    assert.equal(JSON.parse(at("release.json")).fixtures.TEST133, "329d1685b31179018fd8c3c9fe1b6a41005d9c7e");
    assert.equal(JSON.parse(at("release.json")).fixtures.TEST133B, "b4a6cb5299b07eb3ee5c216edb4bc5f37a9c6a74");
    assert.equal(JSON.parse(at("release.json")).fixtures.TEST133C, "d0c3bd002bea8a911c80c47177eeb38ac9cfc801");
    assert.equal(JSON.parse(at("release.json")).fixtures.TEST133D, "da8deba0fb0ba4cfb4262daad89728bbd18ca772");
    assert.equal(JSON.parse(at("release.json")).fixtures.TEST133E, "4e193f23cd484e94d69d0ab000b409b688f6dfcc");
    const nextMarker = next.replaceAll(".", "") + "_RELEASE";
    assert.ok(at("streamWindows/native.ts").includes('"SW_NATIVE_' + nextMarker + '"'));
    assert.ok(at("streamWindows/diagnostics.ts").includes('"SW_RENDERER_' + nextMarker + '"'));
    // Preparing a later version must preserve all six 1.3.3 desktop builds.
    const dist = join(dir, "dist");
    mkdirSync(dist);
    const controls = "data-sw-idle vc-stream-windows-grip vc-stream-windows-manager alignStreamWindowEdges " +
        "vc-sw-standby data-layout-sheet vc-sw-layouts data-sw-page vc-sw-settings-dialog vc-sw-tile-hint data-sw-preview-fps vc-sw-control-strip";
    for (const [suffix, action] of [["", "snapshot133rc1"], ["_2", "snapshot133rc2"], ["_3", "snapshot133rc3"], ["_4", "snapshot133rc4"], ["_5", "snapshot133rc5"], ["_6", "snapshot133"]]) {
        const marker = "133_RELEASE" + suffix;
        writeFileSync(join(dist, "renderer.js"), "StreamWindows 1.3.3 SW_RENDERER_" + marker + " " + controls);
        writeFileSync(join(dist, "patcher.js"), "SW_NATIVE_" + marker + " alignStreamWindowEdges");
        installer.verifyRenderer("Vencord", dist, action);
        assert.throws(() => installer.verifyRenderer("Vencord", dist), /Unexpected StreamWindows version/);
    }
    assert.equal(installer.snapshotAction(next), "install");
    assert.equal(installer.snapshotAction("unknown"), undefined);
    assert.ok(at("native/test.mjs").includes('"' + v + '-stable": process.env.STREAMWINDOWS_RELEASE' + key + ','));
    assert.doesNotMatch(at("native/TESTING.md"), /In v[\d.]+ the first request can be cancelled silently/);
    assert.ok(!at(".github/workflows/release.yml").includes("WINDOWS_SHA256: '"));
    commit();
    const file = join(dir, nextFile);
    writeFileSync(file, sample);
    assert.throws(() => run("pin", "bad", "102", file, "--write"), /run/i);
    run("pin", "101", "102", file, "--write");
    assert.ok(at(".github/workflows/release.yml").includes(checksum));
    mkdirSync(join(dir, "releases"));
    writeFileSync(join(dir, "releases", "v" + next + ".md"), "Release notes");
    const project = "https://github.com/FrostByte404/StreamWindows/";
    writeFileSync(join(dir, "docs/compatibility.md"), [next, checksum, project + "commit/" + git("rev-parse", "HEAD") + ")",
        project + "actions/runs/101)", project + "actions/runs/102)"].join("\n"));
    writeFileSync(join(dir, ".git/info/exclude"), "*.exe\n");
    commit();
    run("check", "--final");
    writeFileSync(join(dir, "extra.txt"), "oops");
    git("add", "extra.txt");
    git("commit", "--amend", "--no-edit", "-q");
    assert.throws(() => run("check", "--final"), /extra.txt/);
});

test("repository settings protect main and release tags while allowing the normal sync push", () => {
    const { repositories, rulesets, topics } = JSON.parse(read(".github/repository-settings.json"));
    assert.deepEqual(repositories, ["FrostByte404/StreamWindows", "FrostByte404/StreamWindows-Plugin"]);
    assert.equal(rulesets.length, 2);
    for (const [target, ref] of [["branch", "refs/heads/main"], ["tag", "refs/tags/v*"]]) {
        const setting = rulesets.find(r => r.target === target);
        assert.equal(setting.enforcement, "active");
        assert.deepEqual(setting.conditions, { ref_name: { include: [ref], exclude: [] } });
        assert.deepEqual(setting.rules, [{ type: "deletion" }, { type: "non_fast_forward" }]);
        assert.deepEqual(setting.bypass_actors, []);
    }
    for (const topic of ["vencord", "equicord", "windows", "discord-plugin"]) assert.ok(topics.includes(topic));
});

test("the Windows download and checksum precede the AI disclosure and issue forms cover both clients", () => {
    const readme = read("README.md");
    assert.ok(readme.indexOf("SHA256SUMS.txt") > 0 && readme.indexOf("SHA256SUMS.txt") < readme.indexOf("How AI was used"));
    for (const file of ["bug", "feature"]) {
        const form = read(".github/ISSUE_TEMPLATE/" + file + ".yml");
        assert.match(form, /Vencord/);
        assert.match(form, /Equicord/);
        assert.match(form, /private/i);
    }
});

test("docs-only changes still get metadata checks, and every candidate push and release gets client builds", t => {
    const body = shell(read(".github/workflows/compatibility.yml"), "build=false");
    const cwd = mkdtempSync(join(tmpdir(), "sw-paths-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const git = (...args) => execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=test@example.invalid",
        "-c", "commit.gpgSign=false", ...args], { cwd, encoding: "utf8" }).trim();
    git("init", "-q");
    git("commit", "--allow-empty", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    const check = (event, ref, build, before = base) => {
        writeFileSync(join(cwd, "result"), "");
        execFileSync(bash, ["--noprofile", "--norc", "-c", body], { cwd,
            env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot || "", GITHUB_OUTPUT: "result",
                GITHUB_REF: ref, GITHUB_EVENT_NAME: event, BASE: before } });
        assert.equal(readFileSync(join(cwd, "result"), "utf8").trim(), "build=" + build);
    };
    mkdirSync(join(cwd, "docs"));
    writeFileSync(join(cwd, "docs/setup.md"), "docs");
    writeFileSync(join(cwd, "README.md"), "docs");
    git("add", "docs", "README.md");
    git("commit", "-qm", "docs");
    check("push", "refs/heads/main", false);
    check("pull_request", "refs/pull/1/merge", false);
    check("push", "refs/heads/feature/standalone-installers", true);
    check("workflow_dispatch", "refs/heads/main", true);
    check("schedule", "refs/heads/main", true);
    check("push", "refs/heads/main", true, "");
    mkdirSync(join(cwd, "releases"));
    writeFileSync(join(cwd, "releases", tag + ".md"), "release");
    git("add", "releases");
    git("commit", "-qm", "release");
    check("push", "refs/heads/main", true);
});
