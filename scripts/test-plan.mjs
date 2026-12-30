import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// The renderer imports the window, layout, voice and preference modules.
// Keep that shared graph together. Unclassified inputs can affect packaging,
// generated files or the test host, so use the broader local check.
export function plan(files, quick) {
    if (!files.length || files.some(file => !/^(streamWindows\/[\w-]+\.(tsx?|css)|test\.mjs|tests\/(call\.test|appearance)\.mjs)$/.test(file)))
        return "full";
    // Never filter out the file that was edited, including large call matrices.
    if (files.includes("tests/appearance.mjs")) return "feature";
    if (quick && !files.includes("tests/call.test.mjs")) return "fast";
    return files.some(f => f.startsWith("streamWindows/")) ? "feature" : "plugin";
}

// Git reports a byte length, not a line count. A missing object, tree, extra
// response or truncated payload must fail before any fixture is used.
export function parseBatch(bytes, names) {
    let start = 0;
    const blobs = new Map();
    for (const name of names) {
        const end = bytes.indexOf(10, start);
        const header = end < 0 ? "" : bytes.toString("ascii", start, end);
        const match = /^[a-f0-9]{40} blob (\d+)$/.exec(header);
        const next = end + 1 + Number(match?.[1]);
        if (!match || !Number.isSafeInteger(next) || bytes[next] !== 10)
            throw Error("Incomplete Git fixture " + name + " (" + header + ")");
        blobs.set(name, bytes.subarray(end + 1, next));
        start = next + 1;
    }
    if (start !== bytes.length) throw Error("Unexpected extra Git fixture data");
    return blobs;
}

export function loadFixtures(root, scratch, fixtures, env) {
    function read(names) {
        const ids = [...new Set(names)];
        if (!ids.length) return new Map();
        const bytes = execFileSync("git", ["cat-file", "--batch"], {
            cwd: root, input: ids.join("\n") + "\n", maxBuffer: 64 * 1024 * 1024
        });
        return parseBatch(bytes, ids);
    }
    const versions = Object.entries(fixtures).map(([name, sha]) => {
        if (!/^[A-Z][A-Z0-9]*$/.test(name) || !/^[a-f0-9]{40}$/.test(sha)) throw Error("Invalid fixture pin");
        const manifest = name === "TEST112B" || /^TEST131[A-Z]?$/.test(name) || (/^RELEASE\d+$/.test(name) && name !== "RELEASE111");
        return { name, sha, manifest: manifest && sha + ":plugin-files.txt" };
    });
    const manifests = read(versions.map(v => v.manifest).filter(Boolean));
    const sources = [];
    for (const { name, sha, manifest } of versions) {
        const dir = join(scratch, name);
        const files = manifest ? manifests.get(manifest).toString().trim().split(/\r?\n/)
            : ["index.ts", "layout.ts", "style.css", "ui.tsx", ...(name === "RELEASE111" ? ["native.ts"] : [])];
        mkdirSync(dir);
        for (const file of files) {
            if (!/^[A-Za-z][\w-]*\.(tsx?|css)$/.test(file)) throw Error("Invalid fixture filename");
            sources.push({ path: join(dir, file), object: sha + ":streamWindows/" + file });
        }
        env["STREAMWINDOWS_" + name] = dir;
    }
    const contents = read(sources.map(s => s.object));
    for (const { path, object } of sources) writeFileSync(path, contents.get(object), { flag: "wx" });
}
