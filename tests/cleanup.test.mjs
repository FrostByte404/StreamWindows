import assert from "node:assert/strict";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

const output = ".100x/live-Win-125/tested/";
const map = "dist/desktop/renderer.js.map";
const empty = ".100x/smoke-data-aB09Zx";
function fixture(t) {
    const cwd = mkdtempSync(join(tmpdir(), "StreamWindows cleanup & tests "));
    t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }));
    const path = name => join(cwd, name);
    const put = (name, content, old = true) => {
        mkdirSync(dirname(path(name)), { recursive: true });
        writeFileSync(path(name), content);
        if (old) utimesSync(path(name), 1, 1);
    };
    const git = (...args) => execFileSync("git", args, { cwd, windowsHide: true });
    git("init", "--quiet");
    put(".gitignore", "/.100x/\n/dist/\n");
    mkdirSync(path("scripts"));
    cpSync(new URL("../scripts/cleanup.ps1", import.meta.url), path("scripts/cleanup.ps1"));
    const run = (...args) => {
        const result = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-File", "scripts/cleanup.ps1", ...args],
            { cwd, windowsHide: true, encoding: "utf8" });
        if (result.error) throw result.error;
        return { status: result.status, text: result.stdout + result.stderr };
    };
    function clean(...args) {
        const result = run(...args);
        assert.equal(result.status, 0, result.text);
        return result.text;
    }
    return { put, clean, run, path, git, exists: name => existsSync(path(name)), read: name => readFileSync(path(name), "utf8") };
}

if (process.platform === "win32") {
    test("simulator startup outside a Git checkout leaves no abandoned profile", t => {
        const dir = mkdtempSync(join(tmpdir(), "sw startup "));
        t.after(() => rmSync(dir, { recursive: true, force: true }));
        const result = spawnSync(process.execPath, [join(process.cwd(), "tests/hosted/run.mjs"), "Vencord", "--existing"], {
            cwd: dir, env: { ...process.env, TMP: dir, TEMP: dir, STREAMWINDOWS_TEST_ROOT: dir },
            encoding: "utf8", windowsHide: true
        });
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /git|revision/i);
        assert.deepEqual(readdirSync(dir).filter(name => name.startsWith("sw-sim-")), []);
    });

    test("empty smoke profiles use the manifest, preserve active data and reject corrupted restore entries", t => {
        const f = fixture(t);
        const recent = ".100x/smoke-data-bC23TT";
        const busy = ".100x/smoke-data-R451ab";
        mkdirSync(f.path(empty), { recursive: true });
        utimesSync(f.path(empty), 1, 1);
        mkdirSync(f.path(recent));
        const annotated = ".100x/smoke-data-M9ck6L";
        mkdirSync(f.path(annotated));
        writeFileSync(f.path(annotated) + ":notes", "keep these notes");
        utimesSync(f.path(annotated), 1, 1);
        f.put(busy + "/work", "untouched");
        utimesSync(f.path(busy), 1, 1);
        assert.notEqual(f.run("-Restore", "", "-Apply").status, 0);
        assert.ok(f.exists(empty));
        f.clean("-Scope", "Temp", "-Apply");
        assert.ok(!f.exists(empty) && f.exists(recent) && f.exists(busy));
        assert.equal(f.read(annotated + ":notes"), "keep these notes");
        const [id] = readdirSync(f.path(".100x/quarantine"));
        const file = ".100x/quarantine/" + id + "/manifest.json";
        const original = f.read(file);
        f.put(file, original.replace(empty, "../no-access"));
        assert.notEqual(f.run("-Restore", id, "-Apply").status, 0);
        f.put(file, original);
        f.clean("-Restore", id, "-Apply");
        assert.ok(f.exists(empty));
    });

    test("cleanup previews duplicate parked maps, preserves edits and restores without overwriting", t => {
        const f = fixture(t);
        const replica = output + "1.2.0/" + map;
        f.put(output + "retry/" + map, "known");
        f.put(replica, "known");
        f.put(output + "1.2.1/" + map, "edited");
        f.put(output + "1.2.2/" + map, "known", false);
        f.put(output + "1.2.0/plugin/index.ts", "original");
        f.put(".100x/live-Win-125/backup-124/" + map, "known");
        assert.ok(f.clean("-Scope", "Build").includes(replica));
        assert.ok(f.exists(replica));
        assert.ok(!f.exists(".100x/quarantine"));
        f.clean("-Scope", "Build", "-Apply");
        assert.ok(!f.exists(replica));
        assert.equal(f.read(output + "retry/" + map), "known");
        assert.equal(f.read(output + "1.2.1/" + map), "edited");
        assert.equal(f.read(output + "1.2.2/" + map), "known");
        assert.equal(f.read(output + "1.2.0/plugin/index.ts"), "original");
        assert.equal(f.read(".100x/live-Win-125/backup-124/" + map), "known");
        f.clean("-Scope", "Build", "-Apply");
        const ids = readdirSync(f.path(".100x/quarantine"));
        assert.equal(ids.length, 1);
        const id = ids[0];
        const data = JSON.parse(f.read(".100x/quarantine/" + id + "/manifest.json"));
        assert.equal(data.entries[0].path, replica);
        assert.equal(data.entries[0].size, 5);
        f.clean("-Restore", id);
        assert.ok(!f.exists(replica));
        f.clean("-Restore", id, "-Apply");
        assert.equal(f.read(replica), "known");
        f.put(replica, "new work");
        assert.notEqual(f.run("-Restore", id, "-Apply").status, 0);
        assert.equal(f.read(replica), "new work");
    });

    test("a conflicting recovery target does not block other missing files", t => {
        const f = fixture(t);
        for (const dir of ["retry", "1.2.0", "1.2.1", "1.2.2"]) f.put(output + dir + "/" + map, "payload");
        f.clean("-Scope", "Build", "-Apply");
        const [id] = readdirSync(f.path(".100x/quarantine"));
        const { entries } = JSON.parse(f.read(".100x/quarantine/" + id + "/manifest.json"));
        assert.equal(entries.length, 3);
        f.put(entries[0].path, "new work");
        const blocked = dirname(entries[1].path);
        rmSync(f.path(blocked), { recursive: true });
        f.put(blocked, "occupied");
        assert.notEqual(f.run("-Restore", id, "-Apply").status, 0);
        assert.equal(f.read(entries[0].path), "new work");
        assert.equal(f.read(blocked), "occupied");
        assert.equal(f.read(entries[2].path), "payload");
    });

    test("cleanup never follows junctions or hard links or accepts traversal", t => {
        const f = fixture(t);
        f.put("protected/" + map, "protected");
        f.put(output + "retry/" + map, "protected");
        symlinkSync(f.path("protected"), f.path(output + "1.2.0"), "junction");
        mkdirSync(dirname(f.path(output + "1.2.1/" + map)), { recursive: true });
        linkSync(f.path("protected/" + map), f.path(output + "1.2.1/" + map));
        f.clean("-Scope", "Full", "-Apply");
        assert.equal(f.read("protected/" + map), "protected");
        assert.ok(f.exists(output + "1.2.1/" + map));
        assert.notEqual(f.run("-Restore", "../protected", "-Apply").status, 0);
        assert.ok(!f.exists(".100x/quarantine"));
    });

    test("cleanup protects an active run and refuses a damaged recovery archive", async t => {
        const f = fixture(t);
        const replica = output + "1.2.0/" + map;
        f.put(output + "retry/" + map, "known");
        f.put(replica, "known");
        const child = spawn(process.execPath, ["-e", "process.stdin.resume()", f.path(".100x/live-Win-125")], { windowsHide: true });
        try {
            await once(child, "spawn");
            assert.match(f.run("-Scope", "Build", "-Apply").text, /Active process references/);
            assert.ok(f.exists(replica));
        } finally {
            const exited = once(child, "exit");
            child.stdin.end();
            await exited;
        }
        f.clean("-Scope", "Build", "-Apply");
        const [id] = readdirSync(f.path(".100x/quarantine"));
        f.put(".100x/quarantine/" + id + "/data.zip", "corrupted");
        assert.notEqual(f.run("-Restore", id, "-Apply").status, 0);
        assert.ok(!f.exists(replica));
        assert.equal(f.read(output + "retry/" + map), "known");
    });

    test("only a complete and unchanged historical mutation copy can be quarantined", t => {
        const f = fixture(t);
        const tree = "fea8178979208fee1cc0729df69c0eeca9e194d7";
        const source = (...args) => execFileSync("git", args, { windowsHide: true });
        const valid = ".100x/call-mutations-abc123/streamWindows/";
        const edited = ".100x/call-mutations-def456/streamWindows/";
        const linked = ".100x/call-mutations-xyz321/streamWindows/";
        const files = source("ls-tree", "--name-only", tree).toString().trim().split("\n");
        for (const name of files) {
            const data = source("cat-file", "blob", tree + ":" + name);
            for (const prefix of ["seed/", valid, edited, linked]) f.put(prefix + name, data);
        }
        symlinkSync(f.path("seed"), f.path(linked + "user-work"), "junction");
        f.git("-c", "core.autocrlf=false", "add", "seed");
        f.git("write-tree");
        f.put(edited + "windows.ts", "unique edit");
        f.clean("-Scope", "Tests", "-Apply");
        assert.ok(!f.exists(valid + "index.ts"));
        assert.equal(readdirSync(f.path(edited)).length, files.length);
        assert.equal(f.read(edited + "windows.ts"), "unique edit");
        assert.equal(readdirSync(f.path(linked)).length, files.length + 1);
        const [id] = readdirSync(f.path(".100x/quarantine"));
        f.clean("-Restore", id, "-Apply");
        for (const name of files) assert.equal(f.read(valid + name), f.read("seed/" + name));
    });

    test("cleanup requires a tracked visual baseline and preserves actual, difference and unrelated files", t => {
        const f = fixture(t);
        const expected = "dist/design-diffs/streams-expected.png";
        f.put("tests/design/streams.png", "pixels");
        f.put(expected, "pixels");
        f.put("dist/design-diffs/streams-actual.png", "evidence");
        f.put("dist/design-diffs/streams-diff.png", "evidence");
        f.put("dist/StreamWindows-1.3.1-Windows.exe", "installer");
        f.put("dist/design-diffs/custom-expected.png", "unknown");
        f.clean("-Scope", "Browser", "-Apply");
        assert.ok(f.exists(expected));
        f.git("add", "tests/design/streams.png");
        f.clean("-Scope", "Browser", "-Apply");
        assert.ok(!f.exists(expected));
        for (const suffix of ["actual", "diff"]) assert.equal(f.read("dist/design-diffs/streams-" + suffix + ".png"), "evidence");
        assert.equal(f.read("dist/design-diffs/custom-expected.png"), "unknown");
        assert.equal(f.read("dist/StreamWindows-1.3.1-Windows.exe"), "installer");
    });

    test("cleanup protects tracked, nonempty and recent scratch entries and refuses a redirected quarantine", t => {
        const f = fixture(t);
        f.put(empty + "/notes.md", "untracked");
        f.put(output + "retry/" + map, "known");
        f.put(output + "1.2.0/" + map, "known");
        f.git("add", "-f", output + "1.2.0/" + map);
        f.clean("-Scope", "Build", "-Apply");
        assert.ok(f.exists(output + "1.2.0/" + map));
        assert.ok(!f.exists(".100x/quarantine"));
        f.put(".gitignore", "/dist/\n");
        f.put(output + "1.2.1/" + map, "known");
        f.clean("-Scope", "Build", "-Apply");
        assert.ok(f.exists(output + "1.2.1/" + map));
        assert.ok(!f.exists(".100x/quarantine"));
        const stale = ".100x/smoke-data-X01234";
        mkdirSync(f.path(stale));
        utimesSync(f.path(stale), 1, 1);
        mkdirSync(f.path("protected"));
        symlinkSync(f.path("protected"), f.path(".100x/quarantine"), "junction");
        assert.notEqual(f.run("-Scope", "Full", "-Apply").status, 0);
        assert.ok(f.exists(stale));
        assert.equal(f.read(empty + "/notes.md"), "untracked");
        assert.ok(f.exists(output + "1.2.0/" + map));
        assert.deepEqual(readdirSync(f.path("protected")), []);
    });
}
