// SPDX-License-Identifier: GPL-3.0-or-later
// Native launchers supply paths in the environment, never as shell fragments.
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, renameSync, accessSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync, unlinkSync } from "node:fs";
import { basename, dirname, join, resolve, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { checkoutClient, clientRevision, latestClient, rendererPath, base, managed, clients, clone, inspect, buildDesktop, verifyRenderer, installedVersion } from "../installer.mjs";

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
        throw Error("Missing app.asar. StreamWindows needs Electron Discord. Phoenix is unsupported. Open Discord once and rescan for the versioned app. If a previous patch failed, repair Discord first.");
    }
    if (size === 0 || existsSync(asar + ".tmp")) throw Error("Incomplete Discord files. Check Discord before applying a build.");
    const patched = lstatSync(original, { throwIfNoEntry: false });
    let loader, kind;
    if (patched) {
        if (!regular(original).size) throw Error("Discord backup is empty. Repair Discord first.");
        // Upstream writes a tiny Electron archive whose entry requires the local build.
        // Parse the literal path only. Never evaluate a loader.
        const match = size < 65536 && readFileSync(asar, "utf8").match(/require\(("(?:[^"\\]|\\.)*")\)/);
        if (!match) throw Error("Unrecognized Discord modification. Remove it with its own installer first.");
        loader = JSON.parse(match[1]);
        kind = /[\\/]patcher\.js$/i.test(loader) ? "Vencord" :
            /[\\/](desktop|equicord\.asar)$/i.test(loader) ? "Equicord" : null;
        if (client && kind !== client) throw Error("A different modification is active. Remove it with its own installer first.");
    }
    return { location, resources, loader, kind };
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

// Only suggest managed directories. A loader path is never authority to run a checkout.
function candidates(parent) {
    if (!existsSync(parent)) return [];
    return readdirSync(parent, { withFileTypes: true }).flatMap(d => {
        if (!d.isDirectory()) return [];
        const name = Object.keys(clients).find(n => d.name === n || d.name.startsWith(n + "-"));
        const root = join(parent, d.name);
        return name && existsSync(join(root, "package.json")) ? [{ name, root }] : [];
    });
}
function readyBuild(project) {
    if (installedVersion(project.installed) !== "1.1.1") return false;
    try {
        verifyRenderer(project.name, project.dist);
        regular(join(project.dist, ...(project.name === "Equicord" ? ["desktop"] : []), "patcher.js"));
        return true;
    } catch { return false; }
}
function checkWrite(target) {
    // macOS may still request App Management permission during an actual rename.
    try { accessSync(target.resources, constants.W_OK); }
    catch { throw Error(permissionHint); }
}
export function plan(config, parent = dirname(managed("Vencord")), windows = win) {
    let name = config.SW_CLIENT;
    if (!Object.hasOwn(clients, name)) throw Error("Choose Vencord or Equicord.");
    const path = config.SW_DISCORD;
    const copies = candidates(parent);
    if (config.SW_DETECT === "1") {
        const detected = targetAt(path, undefined, windows);
        name = detected.kind || (copies.length === 1 ? copies[0].name : name);
    }
    const target = targetAt(path, name, windows);
    const matching = copies.filter(c => c.name === name);
    const current = matching.find(c => target.loader && same(target.loader,
        expected({ name, dist:join(c.root, "dist") }), windows));
    if (target.loader && !current)
        throw Error(name + " uses a different folder. In Advanced, choose your trusted source and check the paths.");
    if (!current && matching.length > 1)
        throw Error("Multiple " + name + " builds found. Select the intended source in Advanced.");
    const root = (current || matching[0])?.root || join(parent, name);
    if (/[\u0000-\u001f|]/.test(basename(root))) throw Error("Choose a valid source folder in Advanced.");
    const found = existsSync(root);
    if (found && (!matching.length || !same(realpathSync(root), root, windows)))
        throw Error("The managed folder is incomplete or linked. Check it in Advanced.");
    if (!current) checkWrite(target);
    const project = found ? inspect(root, name) : null;
    const version = project ? installedVersion(project.installed) : "None";
    const result = (action, message) => ({ action, name, source: found ? basename(root) : "", version, message });
    if (project && readyBuild(project)) {
        if (current) return result("ready", "Your build is connected. Enable StreamWindows in Plugins.");
        return result("link", "The build is ready. Reconnect it to Discord without rebuilding.");
    }
    if (project) accessSync(project.root, constants.W_OK);
    if (version === "1.1.1") return result("rebuild", "The build is missing or incomplete. Rebuild it, then reconnect.");
    if (version !== "None") return result("update", "Back up and update the existing plugin. Your settings stay in place.");
    return result("install", found ? "Add StreamWindows to the selected build." : "Set up a new managed copy of " + name + " and connect it to Discord.");
}
function probe(config) {
    try {
        if (config.SW_REVIEW === "1") {
            const review = reviewClient(config.SW_SOURCE, config.SW_CLIENT);
            console.log(["SWCLIENT", review.current, review.revision, review.tested ? "tested" : "unverified"].join("|"));
            return;
        }
        const { action, name, source, version, message } = plan(config);
        console.log(["SWPLAN", action, name, source, version, message].join("|"));
    } catch (error) {
        const message = denied(error) ? permissionHint : error.message;
        console.log("SWPLAN|blocked|" + config.SW_CLIENT + "||Unknown|" + message.replace(/[\r\n|]/g, " "));
    }
}

// Client updates never run git pull in a user's checkout. The loader continues
// to reference the same path across the final two directory renames.
function managedRoot(folder, name, parent) {
    const dir = resolve(folder || "");
    if (!folder || !Object.hasOwn(clients, name) || !isAbsolute(folder)
        || !same(dirname(dir), resolve(parent)) || !new RegExp("^" + name + "(?:-[0-9]+)?$").test(basename(dir))
        || !same(realpathSync(dir), dir) || !lstatSync(join(dir, ".git")).isDirectory())
        throw Error("Client updates and restore require an existing StreamWindows-managed folder. Update custom checkouts separately.");
    return dir;
}

function digestTree(root) {
    const hash = createHash("sha256");
    function visit(path, key) {
        const stat = lstatSync(path);
        if (stat.isDirectory()) {
            for (const item of readdirSync(path).sort()) visit(join(path, item), key + "/" + item);
        } else {
            if (!stat.isFile() || stat.nlink !== 1) throw Error("Linked or special files are unsupported in managed builds.");
            hash.update(JSON.stringify([key, stat.size])).update(readFileSync(path));
        }
    }
    visit(root, "");
    return hash.digest("hex");
}

function snapshotClient(root, name) {
    if (!lstatSync(join(root, ".git")).isDirectory()) throw Error("Linked Git folders are unsupported.");
    const project = inspect(root, name);
    const plugin = installedVersion(project.installed);
    if (!["0.5.0", "0.7.0", "0.8.0", "0.9.0", "1.0.0", "1.1.0", "1.1.1"].includes(plugin))
        throw Error("Install a complete StreamWindows build before updating the client.");
    const pluginDir = join(root, "src", "userplugins", "streamWindows");
    if (readdirSync(pluginDir).some(file => !project.installed.has(file)))
        throw Error("Unexpected files in the StreamWindows plugin folder. Save local edits separately first.");
    const renderer = rendererPath(name, project.dist);
    const dist = digestTree(project.dist);
    if (!regular(join(dirname(renderer), "patcher.js")).size || !regular(renderer).size
        || !readFileSync(renderer, "utf8").includes("StreamWindows " + plugin))
        throw Error("The existing build is incomplete. Rebuild it before updating the client.");
    return { name, revision: clientRevision(root), plugin, dist, userplugins: digestTree(join(root, "src", "userplugins")) };
}

export function reviewClient(folder, name, parent = join(base, "clients"), latest = latestClient) {
    const root = managedRoot(folder, name, parent);
    const current = snapshotClient(root, name);
    const revision = latest(name);
    return { current: current.revision, revision, tested: clients[name].tested === revision };
}

function checkUnchanged(root, name, before) {
    if (JSON.stringify(snapshotClient(root, name)) !== JSON.stringify(before))
        throw Error("The client changed during setup. Review the selected build again.");
}

function swapClient(root, replacement, saved, verify, move = renameSync) {
    move(root, saved);
    let active = false;
    try {
        move(replacement, root);
        active = true;
        verify();
    } catch (error) {
        try {
            if (active) move(root, replacement);
            move(saved, root);
        } catch {
            throw Error("Could not move the previous build back. Quit Discord. Your preserved folder is " + saved);
        }
        throw Error("Previous client restored. " + error.message);
    }
}

export function updateClient(folder, name, from, revision, options = {}) {
    const parent = options.parent ?? join(base, "clients");
    const root = managedRoot(folder, name, parent);
    const before = snapshotClient(root, name);
    if (before.revision !== from || !/^[0-9a-f]{40}$/.test(revision))
        throw Error("The client changed. Review the update again.");
    if (before.revision === revision && before.plugin === "1.1.1") {
        console.log(name + " already uses this revision. No changes made.");
        return;
    }
    const storage = mkdtempSync(join(parent, ".sw-" + basename(root) + "-" + Date.now() + "-"));
    const next = join(storage, "candidate"), saved = join(storage, "previous");
    console.log("Staging update in " + storage);
    (options.checkout ?? checkoutClient)(name, next, revision);
    const project = inspect(next, name);
    if (clientRevision(next) !== revision) throw Error("Downloaded revision does not match the approved update.");
    const extras = join(root, "src", "userplugins");
    for (const item of readdirSync(extras)) {
        if (item === "streamWindows") continue;
        cpSync(join(extras, item), join(next, "src", "userplugins", item),
            { recursive: true, force: false, errorOnExist: true });
    }
    (options.build ?? buildDesktop)(project, "build");
    verifyRenderer(name, project.dist);
    const after = snapshotClient(next, name);
    if (after.revision !== revision || after.plugin !== "1.1.1") throw Error("Staged build verification failed.");
    checkUnchanged(root, name, before);
    writeFileSync(join(storage, "snapshot.json"), JSON.stringify(before), { flag: "wx", mode: 0o600 });
    console.log("Verifying the new client and retaining the previous build…");
    swapClient(root, next, saved, () => checkUnchanged(root, name, after), options.move);
    console.log("Previous client: " + saved);
    console.log(name + " updated to " + revision.slice(0, 10) + ". Restart Discord to try it.");
}

export function restoreClient(folder, name, parent = join(base, "clients")) {
    const root = managedRoot(folder, name, parent);
    const prefix = ".sw-" + basename(root) + "-";
    const storage = readdirSync(parent).filter(item => item.startsWith(prefix)
        && /^[0-9]{13}-[a-zA-Z0-9]{6}$/.test(item.slice(prefix.length)))
        .sort().reverse().map(item => join(parent, item))
        .find(dir => lstatSync(dir).isDirectory() && lstatSync(join(dir, "previous"), { throwIfNoEntry: false })?.isDirectory());
    if (!storage) throw Error("No previous managed client build is available for this folder.");
    const saved = join(storage, "previous"), manifest = join(storage, "snapshot.json");
    regular(manifest);
    const before = JSON.parse(readFileSync(manifest, "utf8"));
    console.log("Verifying the saved client and plugin…");
    checkUnchanged(saved, name, before);
    // Retain the replaced tree too, including any edits made after updating.
    swapClient(root, saved, join(storage, "replaced"), () => checkUnchanged(root, name, before));
    console.log("Replaced files retained in " + storage);
    console.log("Restored " + name + " " + before.revision.slice(0, 10) + " with StreamWindows " + before.plugin + ". Restart Discord.");
}


export function recoveryHint(error) {
    const reason = error.message || "";
    if (denied(error) || /permission denied|operation not permitted|EACCES|EPERM/i.test(reason)) return permissionHint;
    if (error.code === "ENOSPC" || /no space left|ENOSPC/i.test(reason)) return "Free disk space on the build drive, then rescan.";
    if (/unrecognized edits|duplicate plugin/i.test(reason)) return "Keep the edited files. Choose a separate source folder under Advanced.";
    if (/clone|download|ETIMEDOUT|ENOTFOUND|ECONNRESET/i.test(reason)) return "Check your connection and GitHub access. Rescan before retrying.";
    if (/previous plugin and build files restored/i.test(reason)) return "The previous build was restored. Check the first build error above before retrying.";
    if (/installation changed/i.test(reason)) return "Click Rescan and confirm the new Discord and source selections.";
    return "Review the first error in the log, correct it and rescan.";
}

export function main(config = process.env) {
    let action = config.SW_ACTION;
    const { SW_CLIENT: name, SW_SOURCE: requested, SW_DISCORD: path } = config;
    if (!Object.hasOwn(clients, name) || !["auto","install","link","build","remove","rollback","client","restore"].includes(action))
        throw Error("Choose a client and a task in StreamWindows Installer.");
    if (!["darwin", "win32"].includes(process.platform)) throw Error("Use Windows or macOS.");
    console.log("Checking the selected installation…");
    if (action === "restore") return restoreClient(requested, name);
    if (action === "client") return updateClient(requested, name, config.SW_FROM, config.SW_REVISION);
    if (action === "auto") {
        // Recheck after confirmation. Never silently turn repair into a rebuild.
        const next = plan({ ...config, SW_DETECT:"0" });
        const selected = next.source ? join(base, "clients", next.source) : managed(name);
        if (!same(selected, requested || managed(name)) ||
            (config.SW_PLAN && config.SW_PLAN !== "prepare" && next.action !== config.SW_PLAN))
            throw Error("The installation changed. Rescan and review the new recommendation.");
        if (next.action === "ready") { console.log(next.message); return; }
        action = next.action === "link" ? "link" : "install";
    }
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
        checkWrite(target);
    }
    const root = fresh ? clone(name) : realpathSync(folder);
    console.log("Selected source: " + root);
    const project = inspect(root, name);
    if (action !== "link") {
        console.log("Checking the package manager…");
        buildDesktop(project, action);
    }
    if (connect) {
        console.log("Verifying the Discord connection…");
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
    if (process.env.SW_ACTION === "probe") {
        probe(process.env);
    } else {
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
            console.error("Next step: " + recoveryHint(e));
            console.error("Setup stopped. " + e.message + (denied(e) ? " " + permissionHint : ""));
            process.exitCode = 1;
        } finally {
            if (lock) unlinkSync(lock);
        }
    }
}
