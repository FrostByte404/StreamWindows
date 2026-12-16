// SPDX-License-Identifier: GPL-3.0-or-later
// Native launchers supply paths in the environment, never as shell fragments.
import { accessSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync, unlinkSync } from "node:fs";
import { basename, join, resolve, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { base, managed, clients, clone, inspect, buildDesktop, verifyRenderer } from "../installer.mjs";

const win = process.platform === "win32";
const denied = e => ["EPERM", "EACCES"].includes(e.code);
const permissionHint = win
    ? "Exit Discord from the system tray. Check folder permissions and retry."
    : "Check System Settings → Privacy & Security → App Management for the installer. For a blocked folder, review Files & Folders. Quit and reopen after any change.";
const expected = p => p.name === "Equicord" ? join(p.dist, "desktop") : join(p.dist, "patcher.js");
const same = (a, b, windows = win) => windows ? a.toLowerCase() === b.toLowerCase() : a === b;
function regular(file) {
    const st = lstatSync(file);
    if (!st.isFile() || st.nlink !== 1) throw Error("Expected an unlinked file at " + file);
    return st;
}
export function targetAt(path, client, windows = win) {
    if (!path || !isAbsolute(path)) throw Error("Locate the Discord application first or choose Build only.");
    const location = realpathSync(path);
    let resources;
    if (windows) {
        const versions = readdirSync(location, { withFileTypes: true })
            .filter(d => d.isDirectory() && /^app-\d+(\.\d+)+$/.test(d.name) && existsSync(join(location, d.name, "resources")))
            .map(d => d.name).sort();
        // Match the upstream CLI's version selection.
        const numeric = versions.slice().sort((a,b) => a.localeCompare(b,"en",{ numeric:true }));
        if (client === "Vencord" && numeric.at(-1) !== versions.at(-1))
            throw Error("Vencord would select an older Discord folder. Run the Discord updater and rescan, or choose Build only.");
        if (!versions.length) throw Error("Choose the Discord folder containing app-<version> subfolders.");
        resources = join(location, numeric.at(-1), "resources");
    } else {
        if (!/^Discord( PTB| Canary| Development)?\.app$/i.test(basename(location)))
            throw Error("Choose a Discord.app bundle.");
        resources = join(location, "Contents", "Resources");
    }
    const asar = join(resources, "app.asar");
    const original = join(resources, "_app.asar");
    if (!same(realpathSync(resources), resources, windows)) throw Error("Linked Discord resources are unsupported.");
    let size;
    try { size = regular(asar).size; }
    catch (e) {
        if (e.code !== "ENOENT") throw e;
        throw Error("Missing app.asar. Open Discord once and rescan for the versioned app. If a previous patch failed, repair Discord first.");
    }
    if (size === 0 || existsSync(asar + ".tmp")) throw Error("Incomplete Discord files. Check Discord before applying a build.");
    const patched = lstatSync(original, { throwIfNoEntry: false });
    let loader;
    if (patched) {
        if (!regular(original).size) throw Error("Discord backup is empty. Repair Discord first.");
        // Upstream writes a tiny Electron archive whose entry requires the local build.
        // Parse the literal path only. Never evaluate a loader.
        const match = size < 65536 && readFileSync(asar, "utf8").match(/require\(("(?:[^"\\]|\\.)*")\)/);
        if (!match) throw Error("Unrecognized Discord modification. Remove it with its own installer first.");
        loader = JSON.parse(match[1]);
        const kind = /[\\/]patcher\.js$/i.test(loader) ? "Vencord" :
            /[\\/](desktop|equicord\.asar)$/i.test(loader) ? "Equicord" : null;
        if (kind !== client) throw Error("A different modification is active. Remove it with its own installer first.");
    }
    return { location, resources, loader };
}

export function apply(project, target, run = spawnSync, windows = win) {
    const { root, name, dist } = project;
    verifyRenderer(name, dist);
    regular(join(dist, ...(name === "Equicord" ? ["desktop"] : []), "patcher.js"));
    const current = targetAt(target.location, name, windows);
    if (current.resources !== target.resources || current.loader !== target.loader)
        throw Error("Discord changed during the build. Rescan and choose Repair connection.");
    if (current.loader && same(current.loader, expected(project), windows)) {
        console.log("The selected build is already connected. No changes to Discord.");
        return;
    }
    accessSync(current.resources, constants.W_OK);
    console.log("Applying the verified build with " + name + "…");
    // Using node directly preserves spaces and avoids cmd.exe argument expansion.
    const result = run(process.execPath, ["scripts/runInstaller.mjs", "--", "--install", "--location", current.location], {
        cwd: root, env: process.env, stdio: ["ignore", "inherit", "inherit"]
    });
    if (result.error) throw result.error;
    // Both upstream wrappers can catch a failed patch and still exit zero.
    const after = targetAt(current.location, name, windows);
    if (result.status !== 0 || after.resources !== current.resources || !after.loader || !same(after.loader, expected(project), windows))
        throw Error("The selected build could not be verified in Discord. " + permissionHint);
}

export function main(config = process.env) {
    const { SW_CLIENT: name, SW_ACTION: action, SW_SOURCE: requested, SW_DISCORD: path } = config;
    if (!Object.hasOwn(clients, name) || !["install","link","build","remove","rollback"].includes(action))
        throw Error("Choose a client and a task in StreamWindows Installer.");
    if (!["darwin", "win32"].includes(process.platform)) throw Error("Use Windows or macOS.");
    console.log("Checking the selected installation…");
    const connect = action === "install" || action === "link";
    const target = connect ? targetAt(path, name) : null;
    const folder = requested || managed(name);
    if (!isAbsolute(folder)) throw Error("Choose an absolute source path.");
    const fresh = !existsSync(folder);
    if (fresh && (requested || !["build","install"].includes(action)))
        throw Error("Existing source required. Choose the source folder or install first.");
    if (!fresh && lstatSync(folder).isSymbolicLink()) throw Error("Select the actual source directory.");
    if (target && (!target.loader || !same(target.loader, expected({name,dist:join(folder,"dist")})))) {
        // This is an advisory check only. The OS may still defer its privacy
        // decision until the client installer attempts an actual change.
        accessSync(target.resources, constants.W_OK);
    }
    const root = fresh ? clone(name) : realpathSync(folder);
    console.log("Selected source: " + root);
    const project = inspect(root, name);
    if (action !== "link") {
        console.log("Checking the package manager…");
        buildDesktop(project, action);
    }
    if (connect) {
        try { apply(project, target); }
        catch (e) { throw Error("Connection failed. " + e.message + (denied(e) ? " " + permissionHint : "") +
            " Check the log, then use Repair connection with this source to retry without rebuilding."); }
    }
    const done = {
        install: "Connected. Reopen Discord and enable StreamWindows in Plugins.",
        link: "Connection verified. Reopen Discord and enable StreamWindows in Plugins.",
        build: "Build verified. Discord was left unchanged.",
        remove: "Plugin removed from this build. The client mod is still installed.",
        rollback: "Version 0.3.0 restored in this build. Restart Discord."
    };
    console.log(done[action]);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    let lock;
    try {
        mkdirSync(base, { recursive: true });
        const file = join(base, "desktop.lock");
        try { writeFileSync(file, String(process.pid), { flag: "wx", mode: 0o600 }); lock = file; }
        catch (e) {
            if (e.code === "EEXIST") throw Error("Another setup is running. If it crashed, remove only the stale lock after checking: " + file);
            throw e;
        }
        main();
    } catch (e) {
        console.error("Setup stopped. " + e.message + (denied(e) ? " " + permissionHint : ""));
        process.exitCode = 1;
    } finally {
        if (lock) unlinkSync(lock);
    }
}
