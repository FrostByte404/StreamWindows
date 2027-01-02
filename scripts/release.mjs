// Offline by default. Only "sync" contacts GitHub. No command publishes, commits or tags.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { dispatch } from "./sync-release.mjs";

const read = file => readFileSync(file, "utf8");
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const workflow = ".github/workflows/release.yml";
const pending = "          # Release pins pending";
const pinPattern = /^          TESTED_SHA: '([0-9a-f]{40})'\n          NATIVE_RUN: '([1-9]\d*)'\n          CLIENT_RUN: '([1-9]\d*)'\n          WINDOWS_SHA256: '([0-9a-f]{64})'$/m;
const code = version => version.replaceAll(".", "");
const markerSuffix = { "1.3.1": "_2", "1.3.2": "_2", "1.3.3": "_5" };
const releaseMarker = version => code(version) + "_RELEASE" + (markerSuffix[version] ?? "");
const escaped = version => version.replaceAll(".", "\\.");
const filename = version => "StreamWindows-" + version + "-Windows.exe";
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const stable = /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/;
const files = ["Setup.cmd", "START-HERE.txt", "streamWindows/index.ts", "streamWindows/ui.tsx",
    "streamWindows/diagnostics.ts", "streamWindows/native.ts", "native/windows/Installer.cs",
    "native/windows/package.cmd", ".github/workflows/native.yml", ".github/workflows/compatibility.yml",
    "docs/setup.md", "native/TESTING.md", "installer.mjs", "native/test.mjs", "test.mjs", workflow];

function requireThat(valid, reason) {
    if (!valid) throw Error(reason);
}

export function check(load = read) {
    const inputs = new Map();
    function get(file) {
        if (!inputs.has(file)) inputs.set(file, load(file));
        return inputs.get(file);
    }
    const manifest = JSON.parse(get("release.json"));
    const { version: v, fixtures } = manifest;
    requireThat(stable.test(v), "Expected a stable release version");
    const marker = releaseMarker(v), exe = filename(v);
    const expect = (file, ...items) => {
        const text = get(file);
        for (const item of items) requireThat(text.includes(item), file + " missing " + item);
    };
    for (const file of files) if (file !== "streamWindows/native.ts") expect(file, v);
    expect("streamWindows/diagnostics.ts", 'version = "' + v + '"', '"SW_RENDERER_' + marker + '"');
    expect("streamWindows/native.ts", '"SW_NATIVE_' + marker + '"');
    expect("streamWindows/ui.tsx", "StreamWindows " + v);
    expect("native/windows/Installer.cs", 'AssemblyVersion("' + v + '.0")', 'new Version("' + v + '")', 'const string RollbackVersion = "1.3.0";');
    expect("installer.mjs", 'export const currentVersion = "' + v + '";', 'export const rollbackVersion = "1.3.0";');
    expect("native/worker.mjs", "snapshotAction(plugin)", "after.plugin !== currentVersion");
    expect("native/test.mjs", '"SW_RENDERER_' + marker + '"', '"SW_NATIVE_' + marker + '"');
    expect("native/TESTING.md", "`SW_RENDERER_" + marker + "`");
    expect(workflow, "paths: [releases/v" + v + ".md]", "tag=v" + v + "\n", "concurrency: release-v" + v.replaceAll(".", "-"),
        'cp releases/v' + v + '.md "$RUNNER_TEMP/notes.md"', "':(exclude)releases/v" + v + ".md'");
    expect(".github/workflows/native.yml", "dist/" + exe + " $folder", "path: dist/" + exe, "file=" + exe);
    for (const file of ["START-HERE.txt", "native/windows/package.cmd", "docs/setup.md", workflow, ".github/workflows/native.yml"]) {
        expect(file, exe);
        for (const [name] of get(file).matchAll(/StreamWindows-[\d.]+-Windows\.exe/g))
            requireThat(name === exe, "Wrong filename in " + file);
    }
    const release = get(workflow), pins = release.match(pinPattern);
    const missing = release.includes(pending);
    requireThat(missing !== !!pins && (release.match(/^ +(?:TESTED_SHA|NATIVE_RUN|CLIENT_RUN|WINDOWS_SHA256):/gm) || []).length === (missing ? 0 : 4),
        "Missing or partial release pins");
    if (pins) {
        const project = "https://github.com/FrostByte404/StreamWindows/";
        const base = project + "releases/download/v" + v + "/";
        expect("README.md", base + exe + ")", base + "SHA256SUMS.txt)", project + "releases/tag/v" + v + '"',
            project + "releases/tag/v" + v + ")");
        expect("docs/compatibility.md", v, project + "commit/" + pins[1] + ")",
            ...pins.slice(2, 4).map(run => project + "actions/runs/" + run + ")"), "\n" + pins[4] + "\n");
    }
    const table = [...get("docs/development.md").matchAll(/^\| `STREAMWINDOWS_(\w+)` \| `([0-9a-f]{7})`/gm)];
    requireThat(table.length >= 20 && new Set(table.map(row => row[1])).size === table.length &&
        table.length === Object.keys(fixtures).length, "Missing fixture history");
    const fixtureKeys = new Set(Array.from(get("native/test.mjs").matchAll(/\bprocess\.env\.STREAMWINDOWS_(\w+)/g), match => match[1]));
    for (const [, key, short] of table) {
        requireThat(/^[0-9a-f]{40}$/.test(fixtures[key]) && fixtures[key].startsWith(short), "Wrong fixture " + key);
        requireThat(fixtureKeys.has(key), "native/test.mjs missing STREAMWINDOWS_" + key);
    }
    return manifest;
}

function finalCheck(version) {
    const before = git("show", "-s", "--format=%P", "HEAD");
    requireThat(/^[a-f0-9]{40}$/.test(before), "Expected a single release parent");
    const notes = "releases/v" + version + ".md";
    const allowed = [workflow, "README.md", "docs/compatibility.md", notes];
    const changes = git("diff", "--no-renames", "--name-only", before, "HEAD").split("\n");
    for (const file of changes) requireThat(allowed.includes(file), "Unexpected release change " + file);
    requireThat(changes.includes(notes) && read(notes).trim(), "Missing release notes");
    const text = read(workflow);
    requireThat(text.match(pinPattern)?.[1] === before, "Release parent differs from the tested commit");
    requireThat(text.replace(pinPattern, pending).trimEnd() === git("show", before + ":" + workflow),
        "Only release pins can change in the publication workflow");
}

function replaceOnce(text, from, to) {
    requireThat(text.split(from).length === 2, "Expected exactly one occurrence of " + from);
    return text.replace(from, () => to);
}

function prepare(manifest, next) {
    const { version: old, fixtures } = manifest;
    const previous = code(old), id = code(next || "");
    const delta = next?.split(".").map((n, i) => Number(n) - Number(old.split(".")[i])).find(Boolean);
    requireThat(stable.test(next) && delta > 0, "Choose a newer stable version");
    requireThat(!fixtures["RELEASE" + previous] && !fixtures["RELEASE" + id] && id !== previous, "Ambiguous release marker");
    const sha = git("rev-parse", "refs/tags/v" + old + "^{commit}");
    git("merge-base", "--is-ancestor", sha, "HEAD");
    requireThat(!git("tag", "--list", "v" + next), "A release tag already exists for the requested version");
    const names = git("show", sha + ":plugin-files.txt").split(/\r?\n/);
    requireThat(names.every(name => /^[A-Za-z][\w-]*\.(tsx?|css)$/.test(name)) &&
        names.slice().sort().join("\n") === git("ls-tree", "--name-only", sha + ":streamWindows"), "Tagged manifest mismatch");
    const hashes = names.map(name => [name, digest(execFileSync("git", ["cat-file", "blob", sha + ":streamWindows/" + name]))]);
    const updates = new Map();
    const edit = (file, fn) => updates.set(file, fn(updates.get(file) ?? read(file)));
    // Candidate labels still identify an earlier installer after a version bump.
    const liveVersion = new RegExp(escaped(old) + "(?!-rc\\d)", "g");
    for (const file of files)
        edit(file, text => text.replace(liveVersion, next).replaceAll(escaped(old), escaped(next)).replaceAll(releaseMarker(old), releaseMarker(next)));
    edit(workflow, text => text.replace(pinPattern, pending).replace("release-v" + old.replaceAll(".", "-"), "release-v" + next.replaceAll(".", "-")));
    edit("installer.mjs", text => {
        const anchor = "const preview112b = new Map([";
        const map = "const shipped" + previous + " = new Map([\n" + hashes.map(row => "    " + JSON.stringify(row)).join(",\n") + "\n]);\n";
        text = replaceOnce(text, anchor, map + anchor);
        const releases = "const releases = new Map([\n";
        return replaceOnce(text, releases, releases + '    ["' + old + '-stable", shipped' + previous + '],\n');
    });
    edit("native/test.mjs", text => {
        const anchor = "const releaseFixtures = {\n";
        return replaceOnce(text, anchor, anchor + '    "' + old + '-stable": process.env.STREAMWINDOWS_RELEASE' + previous + ',\n');
    });
    const future = next.replace(/\d+$/, n => String(Number(n) + 1));
    requireThat(stable.test(future), "Choose a version with room for a later patch in the installer smoke test");
    edit("native/windows/Installer.cs", text => text.replace(/ReleaseMessage\("v[\d.]+"\).Contains\("available"\)/,
        'ReleaseMessage("v' + future + '").Contains("available")'));
    edit("native/windows/Preview.cs", text => text.replace(/\d+\.\d+\.\d+-stable/, old + "-stable"));
    edit("docs/setup.md", text => text.replace(/ and (v[\d.]+) in place/, ", $1 and v" + old + " in place"));
    edit("native/TESTING.md", text => replaceOnce(text, "Test upgrades from ", "Test upgrades from v" + old + ", "));
    edit("docs/development.md", text => {
        const anchor = "| `STREAMWINDOWS_PREVIEW`";
        return replaceOnce(text, anchor, "| `STREAMWINDOWS_RELEASE" + previous + "` | `" + sha.slice(0, 7) + "` | v" + old + " Windows upgrade and failed-update recovery |\n" + anchor);
    });
    fixtures["RELEASE" + previous] = sha;
    updates.set("release.json", JSON.stringify({ version: next, fixtures }, null, 2) + "\n");
    check(file => updates.get(file) ?? read(file));
    return updates;
}

function pin(version, windows, clients, exe) {
    requireThat([windows, clients].every(run => /^[1-9]\d*$/.test(run)) && windows !== clients, "Invalid workflow run IDs");
    requireThat(basename(exe) === filename(version) && lstatSync(exe).isFile() && lstatSync(exe).size, "Expected the extracted Windows EXE");
    requireThat(!git("diff", "--name-only", "HEAD", "--", workflow, "README.md"), "Save the workflow and README changes before pinning");
    const values = { TESTED_SHA: git("rev-parse", "HEAD"), NATIVE_RUN: windows, CLIENT_RUN: clients, WINDOWS_SHA256: digest(readFileSync(exe)) };
    const block = Object.entries(values).map(([k, v]) => "          " + k + ": '" + v + "'").join("\n");
    console.log(block);
    const readme = read("README.md");
    const current = readme.match(/releases\/download\/v([\d.]+)\/StreamWindows-/)?.[1];
    requireThat(current, "Missing README download");
    return new Map([[workflow, replaceOnce(read(workflow), pending, block)], ["README.md", readme.replaceAll(current, version)]]);
}

async function run([action, ...args]) {
    const write = args.at(-1) === "--write";
    if (write) args.pop();
    if (action === "sync" && !args.length && !write) {
        const token = process.env.STREAMWINDOWS_SYNC_TOKEN;
        if (!token && process.env.GITHUB_ACTIONS === "true" && process.env.GITHUB_EVENT_NAME === "push")
            return console.log("::warning::No sync token. Run the companion workflow manually or wait for the schedule.");
        const tag = "v" + JSON.parse(read("release.json")).version;
        const sha = git("rev-parse", "refs/tags/" + tag + "^{commit}");
        if (process.env.GITHUB_EVENT_NAME === "push") requireThat(sha === process.env.GITHUB_SHA, "Release tag moved");
        await dispatch(tag, sha, token);
        return console.log("Requested StreamWindows-Plugin sync for " + tag);
    }
    const manifest = check();
    if (action === "check" && !write && (!args.length || (args.length === 1 && args[0] === "--final"))) {
        if (args.length) finalCheck(manifest.version);
        return console.log("Verified release metadata for v" + manifest.version);
    }
    let updates;
    if (action === "prepare" && args.length === 1) {
        requireThat(!git("status", "--porcelain"), "Commit or set aside pending changes before preparing a release");
        updates = prepare(manifest, args[0]);
    } else if (action === "pin" && args.length === 3) {
        updates = pin(manifest.version, ...args);
    } else throw Error("Usage: release.mjs check [--final] | prepare VERSION [--write] | pin WINDOWS_RUN CLIENT_RUN EXE [--write] | sync");
    for (const [file, content] of updates) {
        console.log(write ? "Updating" : "Would update", file);
        if (write) writeFileSync(file, content);
    }
}

// Node 24.0 and 24.1 predate import.meta.main. Resolve links on those versions too.
if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))))
    await run(process.argv.slice(2));
