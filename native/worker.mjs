// SPDX-License-Identifier: GPL-3.0-or-later
// Native launchers supply paths in the environment, never as shell fragments.
import { createHash } from "node:crypto";
import { openSync, readSync, closeSync, cpSync, mkdtempSync, accessSync, constants, existsSync, lstatSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import {
    acquireLock, base, buildDesktop, canRestore, ChangedBuild, checkoutClient, clientRevision, clients, clone, currentVersion,
    inspect, latestClient, managed, moveFolder, rendererPath, rollbackVersion, snapshotAction, unfinishedClone, verifyRenderer
} from "../installer.mjs";

const denied = e => ["EPERM", "EACCES"].includes(e.code);
const busyHint = "Another program is using the client folder. Close editors, let antivirus scans finish and retry.";
const permissionHint = "Exit Discord from the system tray. Check folder permissions and retry.";
const expected = p => p.name === "Equicord" ? join(p.dist, "desktop") : join(p.dist, "patcher.js");
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
function regular(file, st = lstatSync(file)) {
    if (!st.isFile() || st.nlink !== 1) throw Error("Expected an unlinked file at " + file);
    return st;
}

const unknownLoader = () => Error("Unrecognized Discord modification. Remove it with its own installer first.");
function loaderText(file) {
    if (regular(file).size >= 65536) throw unknownLoader();
    return readFileSync(file, "utf8");
}
function loaderJSON(text) {
    // JSON parser errors can include fragments of an unknown loader in the log.
    try { return JSON.parse(text); }
    catch { throw unknownLoader(); }
}
function readLoader(asar, directory) {
    // A packaged loader embeds its entry in a small archive. An unpacked
    // loader must contain only the known manifest and a single literal require.
    if (directory) {
        const files = readdirSync(asar);
        if (files.length !== 2 || !files.includes("package.json") || !files.includes("index.js")) throw unknownLoader();
        const manifest = loaderJSON(loaderText(join(asar, "package.json")));
        if (manifest?.main !== "index.js" || (manifest.type !== undefined && manifest.type !== "commonjs"))
            throw unknownLoader();
    }
    const text = loaderText(directory ? join(asar, "index.js") : asar);
    const match = text.match(/require\(\s*("(?:[^"\\]|\\.)*")\s*\)/);
    if (!match || (directory && text.trim().replace(/;$/, "").trimEnd() !== match[0])) throw unknownLoader();
    const path = loaderJSON(match[1]);
    if (!isAbsolute(path) || /[\x00-\x1f]/.test(path)) throw unknownLoader();
    // Equicord may require the desktop package or its entry file. Use the
    // same package path for detection, connection checks and running builds.
    const loader = resolve(path);
    return /[\\/]desktop[\\/]patcher\.js$/i.test(loader) ? dirname(loader) : loader;
}

// The launcher routes recoverable setup problems by code, never by prose.
function problem(recovery, message) {
    return Object.assign(Error(message), { recovery });
}
export function targetAt(path, client, { runningVersion = false } = {}) {
    if (!path || !isAbsolute(path)) throw problem("discord", "Locate the Discord application first or choose Build only.");
    const location = realpathSync(path);
    let resources;
    if (runningVersion && /^app-\d+(\.\d+)+$/.test(basename(location))) {
        resources = join(location, "resources");
    } else {
        const versions = readdirSync(location, { withFileTypes: true })
            .filter(d => d.isDirectory() && /^app-\d+(\.\d+)+$/.test(d.name) && existsSync(join(location, d.name, "resources")))
            .map(d => d.name).sort();
        // Match the upstream CLI's version selection.
        const numeric = versions.slice().sort((a,b) => a.localeCompare(b,"en",{ numeric:true }));
        if (client === "Vencord" && numeric.at(-1) !== versions.at(-1))
            throw Error("Vencord would select an older Discord folder. Run the Discord updater and rescan, or choose Build only.");
        if (!versions.length) throw problem("discord", "Choose the Discord folder containing app-<version> subfolders.");
        resources = join(location, numeric.at(-1), "resources");
    }
    const asar = join(resources, "app.asar");
    const original = join(resources, "_app.asar");
    if (!same(realpathSync(resources), resources)) throw Error("Linked Discord resources are unsupported.");
    const entry = lstatSync(asar, { throwIfNoEntry: false });
    if (!entry)
        throw Error("Missing app.asar. StreamWindows needs Electron Discord. Phoenix is unsupported. Open Discord once and rescan for the versioned app. If a previous patch failed, repair Discord first.");
    const directory = entry.isDirectory();
    const patched = lstatSync(original, { throwIfNoEntry: false });
    if (directory && !patched) throw unknownLoader();
    // An in-progress update may leave a temporary file next to a perfectly
    // readable active loader. Only the running-build check may inspect it.
    if ((!directory && !regular(asar, entry).size) || (existsSync(asar + ".tmp") && (!runningVersion || !patched)))
        throw Error("Incomplete Discord files. Check Discord before applying a build.");
    let loader, kind;
    if (patched) {
        if (!regular(original).size) throw Error("Discord backup is empty. Repair Discord first.");
        loader = readLoader(asar, directory);
        kind = /[\\/]patcher\.js$/i.test(loader) ? "Vencord" :
            /[\\/](desktop|equicord\.asar)$/i.test(loader) ? "Equicord" : null;
        if (!kind) throw unknownLoader();
        if (client && kind !== client) throw Error("A different modification is active. Remove it with its own installer first.");
    }
    return { location, resources, loader, kind };
}

// The launcher uses these exit codes, independent of the log text.
class SetupFailure extends Error {
    constructor(exitCode, message, cause) {
        super(message, { cause });
        this.exitCode = exitCode;
    }
}
export function apply(project, target, run = spawnSync, progress = () => {}) {
    progress("verify");
    try { verifyRenderer(project.name, project.dist); }
    catch (e) {
        throw new SetupFailure(20, "Rebuild required. " + e.message + ". Choose Install or update to rebuild and reconnect.", e);
    }
    progress("connect");
    try { connectVerified(project, target, run); }
    catch (e) {
        throw new SetupFailure(21, "Connection failed. " + e.message + (denied(e) ? " " + permissionHint : "") +
            " Check the log, then use Repair connection with this source to retry without rebuilding.", e);
    }
}

function connectVerified(project, target, run) {
    const { root, name } = project;
    const current = targetAt(target.location, name);
    if (current.resources !== target.resources || current.loader !== target.loader)
        throw Error("Discord changed during the build. Rescan and choose Repair connection.");
    if (current.loader && same(current.loader, expected(project))) {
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
    const after = targetAt(current.location, name);
    if (result.status !== 0 || after.resources !== current.resources || !after.loader || !same(after.loader, expected(project)))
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
    if (project.plugin !== currentVersion) return false;
    try {
        verifyRenderer(project.name, project.dist);
        return true;
    } catch { return false; }
}
export function plan(config, parent = dirname(managed("Vencord"))) {
    let name = config.SW_CLIENT;
    if (!Object.hasOwn(clients, name)) throw Error("Choose Vencord or Equicord.");
    const path = config.SW_DISCORD;
    if (!path || !isAbsolute(path) || !existsSync(path))
        throw problem("discord", "Choose the folder containing your Discord installation.");
    const copies = candidates(parent);
    if (config.SW_DETECT === "1") {
        const detected = targetAt(path, undefined);
        name = detected.kind || (copies.length === 1 ? copies[0].name : name);
    }
    const target = targetAt(path, name);
    // Automatic detection can disagree with the client initially selected
    // in the launcher. A source picker must stay with the detected loader.
    const sourceProblem = message => Object.assign(problem("source", message), { client: name });
    const matching = copies.filter(c => c.name === name);
    const current = matching.find(c => target.loader && same(target.loader,
        expected({ name, dist:join(c.root, "dist") })));
    if (target.loader && !current)
        throw sourceProblem(name + " uses a different folder. Choose the trusted source for that build.");
    if (!current && matching.length > 1)
        throw sourceProblem("Multiple " + name + " builds found. Choose the source you want to update.");
    const root = (current || matching[0])?.root || join(parent, name);
    if (/[\u0000-\u001f|]/.test(basename(root))) throw sourceProblem("Choose a valid source folder.");
    const found = existsSync(root) && !unfinishedClone(root);
    if (found && (!matching.length || !same(realpathSync(root), root)))
        throw sourceProblem("The managed folder is incomplete or linked. Choose a trusted source.");
    if (!current) accessSync(target.resources, constants.W_OK);
    let project = null;
    if (found) {
        try { project = inspect(root, name); }
        catch (error) {
            // Source validation needs a different checkout. System errors (including
            // permission failures) still need a retry with the same detected client.
            if (!error.code) throw sourceProblem(error.message);
            throw Object.assign(error, { client: name });
        }
    }
    const version = project?.plugin ?? "None";
    const result = (action, message) => ({
        action, name, source: found ? basename(root) : "", version, message,
        detected: config.SW_DETECT === "1" && target.kind === name
    });
    if (project && readyBuild(project)) {
        if (current) return result("ready", "Open Discord and enable StreamWindows in Plugins.");
        return result("link", "The build is ready. Reconnect it to Discord without rebuilding.");
    }
    if (project) accessSync(project.root, constants.W_OK);
    if (version === currentVersion) return result("rebuild", "The build is missing or incomplete. Rebuild it, then reconnect.");
    if (version !== "None") return result("update", "Back up and update the existing plugin. Your settings stay in place.");
    return result("install", found ? "Add StreamWindows to the selected build." : "Setup downloads, builds and links " + name + " to Discord.");
}
function probe(config) {
    try {
        if (config.SW_REVIEW === "1") {
            const review = reviewClient(config.SW_SOURCE, config.SW_CLIENT);
            console.log(["SWCLIENT", review.current, review.revision, review.tested ? "tested" : "unverified"].join("|"));
            return;
        }
        const { action, name, source, version, message, detected } = plan(config);
        const fields = ["SWPLAN", action, name, source, version, message];
        if (detected) fields.push("detected");
        console.log(fields.join("|"));
    } catch (error) {
        if (denied(error)) console.error("SWHELP|permission");
        const message = denied(error) ? permissionHint : error.message;
        const recovery = ["source", "discord"].includes(error.recovery) ? error.recovery : "rescan";
        console.log(["SWPLAN", "blocked", error.client ?? config.SW_CLIENT, "", "Unknown", message.replace(/[\r\n|]/g, " "), recovery].join("|"));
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
    const chunk = Buffer.allocUnsafe(256 * 1024);
    const hash = createHash("sha256");
    function visit(path, key) {
        const stat = lstatSync(path);
        if (stat.isDirectory()) {
            for (const item of readdirSync(path).sort()) visit(join(path, item), key + "/" + item);
        } else {
            if (!stat.isFile() || stat.nlink !== 1) throw Error("Linked or special files are unsupported in managed builds.");
            hash.update(JSON.stringify([key, stat.size]));
            const fd = openSync(path, "r");
            try {
                let bytes;
                while ((bytes = readSync(fd, chunk, 0, chunk.length, null))) hash.update(chunk.subarray(0, bytes));
            } finally { closeSync(fd); }
        }
    }
    visit(root, "");
    return hash.digest("hex");
}

function snapshotClient(root, name) {
    if (!lstatSync(join(root, ".git")).isDirectory()) throw Error("Linked Git folders are unsupported.");
    const project = inspect(root, name);
    const { plugin } = project;
    const action = snapshotAction(plugin);
    if (!action && !["0.5.0", "0.7.0", "0.8.0", "0.9.0", "1.0.0", "1.1.0", "1.1.1-test"].includes(plugin))
        throw Error("Install a complete StreamWindows build before updating the client.");
    const dist = digestTree(project.dist);
    if (action) {
        verifyRenderer(name, project.dist, action);
    } else {
        // These builds predate the paired renderer and native markers.
        const renderer = rendererPath(name, project.dist);
        if (!regular(join(dirname(renderer), "patcher.js")).size || !regular(renderer).size
            || !readFileSync(renderer, "utf8").includes("StreamWindows " + plugin.split("-")[0]))
            throw Error("The existing build is incomplete. Rebuild it before updating the client.");
    }
    return { name, revision: clientRevision(root), plugin, dist, userplugins: digestTree(join(root, "src", "userplugins")) };
}

export function reviewClient(folder, name, parent = join(base, "clients"), latest = latestClient) {
    const root = managedRoot(folder, name, parent);
    const current = snapshotClient(root, name);
    const revision = latest(name);
    return { current: current.revision, revision, tested: clients[name].tested === revision };
}

function checkUnchanged(root, name, before) {
    const current = snapshotClient(root, name);
    const detected = current.plugin;
    // New installers relabel older test builds. Their exact plugin and
    // distribution hashes must still match the original manifest.
    if (current.plugin.split("-")[0] === before.plugin) current.plugin = before.plugin;
    if (JSON.stringify(current) !== JSON.stringify(before))
        throw new ChangedBuild("The client changed during setup. Review the selected build again.");
    return detected;
}

function swapClient(root, replacement, saved, verify, move = moveFolder) {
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
    const { progress = () => {} } = options;
    const root = managedRoot(folder, name, parent);
    const before = snapshotClient(root, name);
    if (before.revision !== from || !/^[0-9a-f]{40}$/.test(revision))
        throw Error("The client changed. Review the update again.");
    if (before.revision === revision && before.plugin === currentVersion) {
        console.log(name + " already uses this revision. No changes made.");
        return;
    }
    const storage = mkdtempSync(join(parent, ".sw-" + basename(root) + "-" + Date.now() + "-"));
    const eligible = canRestore(before.plugin);
    const next = join(storage, "candidate"), saved = join(storage, eligible ? "previous" : "retired");
    progress("download");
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
    (options.build ?? buildDesktop)(project, "build", progress);
    const after = snapshotClient(next, name);
    if (after.revision !== revision || after.plugin !== currentVersion) throw Error("Staged build verification failed.");
    options.ready?.({ name, root });
    checkUnchanged(root, name, before);
    writeFileSync(join(storage, "snapshot.json"), JSON.stringify(before), { flag: "wx", mode: 0o600 });
    progress("switch");
    console.log("Verifying the new client and retaining the previous build…");
    swapClient(root, next, saved, () => {
        // The move can wait for a program that then saves an edit.
        checkUnchanged(saved, name, before);
        checkUnchanged(root, name, after);
    }, options.move);
    console.log((eligible ? "Previous client: " : "Retired client files: ") + saved);
    console.log(name + " updated to " + revision.slice(0, 10) + ". Restart Discord to try it.");
}

export function restoreClient(folder, name, parent = join(base, "clients"), progress = () => {}) {
    progress("restore");
    const root = managedRoot(folder, name, parent);
    const prefix = ".sw-" + basename(root) + "-";
    const snapshots = readdirSync(parent).filter(item => item.startsWith(prefix)
        && /^[0-9]{13}-[a-zA-Z0-9]{6}$/.test(item.slice(prefix.length)))
        .sort().reverse();
    console.log("Verifying the saved client and plugin…");
    let skipped = 0;
    for (const item of snapshots) {
        const storage = join(parent, item), saved = join(storage, "previous"), manifest = join(storage, "snapshot.json");
        let before;
        try {
            if (!lstatSync(storage).isDirectory() || !lstatSync(saved, { throwIfNoEntry: false })?.isDirectory()) continue;
            const info = lstatSync(manifest);
            if (!info.isFile() || info.nlink !== 1 || info.size > 65536) throw new ChangedBuild("Invalid snapshot manifest.");
            before = JSON.parse(readFileSync(manifest, "utf8"));
            if (typeof before?.plugin !== "string") throw new ChangedBuild("Missing plugin version.");
            // Older installers wrote bare versions even for previews. Verify the real
            // files before switching and again inside the reversible swap.
            if (![rollbackVersion, rollbackVersion + "-stable", currentVersion].includes(before.plugin)) continue;
            if (!canRestore(checkUnchanged(saved, name, before))) continue;
        } catch (error) {
            // An access, I/O or Git failure must not silently select an older revision.
            if (!(error instanceof ChangedBuild || error instanceof SyntaxError || error.code === "ENOENT")) throw error;
            skipped++;
            console.warn("Skipping an incomplete or changed client backup: " + item);
            continue;
        }
        // Once a switch starts, any failure must stop the operation.
        swapClient(root, saved, join(storage, "replaced"), () => {
            if (!canRestore(checkUnchanged(root, name, before))) throw Error("Unsupported plugin rollback.");
        });
        console.log("Replaced files retained in " + storage);
        if (skipped) console.log("Skipped " + skipped + " incomplete or changed client backups.");
        console.log("Restored " + name + " " + before.revision.slice(0, 10) + " with StreamWindows " + before.plugin + ". Restart Discord.");
        return;
    }
    throw Error("No previous managed client build with StreamWindows " + rollbackVersion + " or " + currentVersion + " is available."
        + (skipped ? " Some backups were incomplete or changed." : ""));
}


export function recoveryHint(error) {
    if (error instanceof SetupFailure) {
        if (error.exitCode === 20) return "Rebuild the selected source with Install or update, then reconnect.";
        if (denied(error.cause)) return permissionHint;
        return "The build passed verification. Check the log and retry Repair connection.";
    }
    const reason = error.message || "";
    // These errors can name a folder such as Downloads. Check them before the general patterns.
    if (/^Previous client restored/.test(reason) && /EACCES|EPERM|EBUSY/.test(reason)) return busyHint;
    if (/previous plugin and build files restored/i.test(reason) && !/EACCES|EPERM|ENOSPC/.test(reason))
        return "The previous build was restored. Check the first build error above before retrying.";
    if (/^Another setup is running/.test(reason)) return "Wait for the other setup to finish. If none is open, delete the lock file named in the log and rescan.";
    if (/^Tools are ready/.test(reason)) return "Click Rescan to continue with the client Discord is using.";
    if (/^Dependencies could not be installed/.test(reason) && !/EACCES|EPERM|ENOSPC/.test(reason))
        return "Check your connection and the first error above, then retry. Your existing build was not changed.";
    if (denied(error) || /permission denied|operation not permitted|EACCES|EPERM/i.test(reason)) return permissionHint;
    if (error.code === "ENOSPC" || /no space left|ENOSPC/i.test(reason)) return "Free disk space on the build drive, then rescan.";
    if (/unrecognized edits|duplicate plugin/i.test(reason)) return "Keep the edited files. Choose a separate source folder under Advanced.";
    if (/clone|download|ETIMEDOUT|ENOTFOUND|ECONNRESET/i.test(reason)) return "Check your connection and GitHub access. Rescan before retrying.";
    if (/installation changed/i.test(reason)) return "Click Rescan and confirm the new Discord and source selections.";
    return "Review the first error in the log, correct it and rescan.";
}

// A build may have no output yet. Resolve junctions in the existing parent
// directories even when the loader or its dist directory is missing.
function canonicalBuild(path) {
    try { return realpathSync.native(path); }
    catch (error) {
        const parent = dirname(path);
        if (error.code !== "ENOENT" || parent === path) throw error;
        return join(canonicalBuild(parent), basename(path));
    }
}

export function checkRunning(config) {
    const unknown = () => Error("Quit Discord before continuing. Its running build could not be identified safely.");
    const source = config.SW_SOURCE || managed(config.SW_CLIENT);
    const loader = expected({ name: config.SW_CLIENT, dist: resolve(source, "dist") });
    for (const path of JSON.parse(config.SW_RUNNING || "[]")) {
        let candidates = [path];
        // If the process image was inaccessible the launcher supplies the
        // parent. Check every installed version, including a pending update.
        if (!/^app-\d+(\.\d+)+$/.test(basename(path))) {
            try {
                candidates = readdirSync(path).filter(name => /^app-\d+(\.\d+)+$/.test(name)).map(name => join(path, name));
            } catch { throw unknown(); }
            if (!candidates.length) throw unknown();
        }
        for (const candidate of candidates) {
            let current;
            try { current = targetAt(candidate, undefined, { runningVersion: true }); }
            catch { throw unknown(); }
            if (current.loader && (!current.kind || !isAbsolute(current.loader))) throw unknown();
            if (!current.loader) continue;
            // The loader can name a UNC share or device. Do not follow it during a local probe.
            if (process.platform === "win32" && !/^[A-Z]:[\\/]/i.test(current.loader)) throw unknown();
            let active = same(current.loader, loader);
            if (!active) {
                try { active = same(canonicalBuild(current.loader), canonicalBuild(loader)); }
                catch { throw unknown(); }
            }
            if (active) throw Error("Quit Discord before changing the build it is using.");
        }
    }
}

// The interactive client installer chooses a Discord folder only after it
// launches. Serialize that step with desktop connections from other checkouts.
export function withConnectionLock(connect, dir = base) {
    const release = acquireLock(join(dir, "discord-connection"), dir);
    try { return connect(); }
    finally { release(); }
}

// Setup.cmd has no graphical launcher to supply the running app directories.
export function checkInteractive(project, connecting, run = spawnSync) {
    const script = `
        $ErrorActionPreference = "Stop"
        [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
        $folders = foreach ($name in "Discord","DiscordCanary","DiscordPTB","DiscordDevelopment") {
            foreach ($p in [Diagnostics.Process]::GetProcessesByName($name)) {
                $path = $p.MainModule.FileName
                if (!$path) { throw "Unable to identify Discord" }
                [IO.Path]::GetDirectoryName($path)
            }
        }
        ConvertTo-Json -InputObject @($folders | Sort-Object -Unique) -Compress`;
    const shell = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const result = run(shell, ["-NoProfile", "-NonInteractive", "-Command", script],
        { windowsHide: true, encoding: "utf8", timeout: 15000 });
    let folders;
    try { if (result.status === 0) folders = JSON.parse(result.stdout); }
    catch { /* Incomplete output cannot establish that Discord quit. */ }
    if (!Array.isArray(folders) || !folders.every(folder => typeof folder === "string" && isAbsolute(folder)))
        throw Error("Quit Discord before continuing. Its running build could not be identified safely.");
    if (connecting && folders.length) throw Error("Quit Discord before opening the client installer.");
    checkRunning({ SW_CLIENT: project.name, SW_SOURCE: project.root, SW_RUNNING: result.stdout });
}

export function main(config = process.env) {
    let action = config.SW_ACTION;
    const { SW_CLIENT: name, SW_SOURCE: requested, SW_DISCORD: path } = config;
    if (!Object.hasOwn(clients, name) || !["auto","install","link","build","remove","rollback","client","restore"].includes(action))
        throw Error("Choose a client and a task in StreamWindows Installer.");
    if (process.platform !== "win32") throw Error("StreamWindows setup requires Windows.");
    // Phase markers describe work in progress. Only the worker exit code confirms a result.
    const progress = phase => console.log("SWPHASE|" + phase);
    progress("checks");
    console.log("Checking the selected installation…");
    checkRunning(config);
    // The launcher only saw which Discord was running before a long download.
    const ready = project => checkInteractive(project, false);
    if (action === "restore") return restoreClient(requested, name, undefined, progress);
    if (action === "client") return updateClient(requested, name, config.SW_FROM, config.SW_REVISION, { progress, ready });
    if (action === "auto") {
        if (config.SW_PLAN === "prepare") {
            // Detection needs Node.js, so the first scan could only assume a client.
            const { kind } = targetAt(path, undefined);
            if (kind && kind !== name) throw Error("Tools are ready. Discord is using " + kind + ". Rescan to continue with it.");
        }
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
    const fresh = !existsSync(folder) || (!requested && unfinishedClone(folder));
    if (fresh && (requested || !["build","install"].includes(action)))
        throw Error("Existing source required. Choose the source folder or install first.");
    if (!fresh && lstatSync(folder).isSymbolicLink()) throw Error("Select the actual source directory.");
    if (target && (!target.loader || !same(target.loader, expected({name,dist:join(folder,"dist")})))) {
        // Permissions can still change after this preliminary check. On Windows
        // accessSync ignores folder permissions, so create and remove a file.
        const probe = join(target.resources, ".sw-write-test");
        if (lstatSync(probe, { throwIfNoEntry: false })?.isFile()) unlinkSync(probe);
        writeFileSync(probe, "", { flag: "wx" });
        unlinkSync(probe);
    }
    if (fresh) progress("download");
    const root = fresh ? clone(name) : realpathSync(folder);
    console.log("Selected source: " + root);
    const project = inspect(root, name);
    if (action !== "link") {
        console.log("Checking the package manager…");
        buildDesktop(project, action, progress, () => ready(project));
    }
    if (connect) {
        console.log("Verifying the Discord connection…");
        withConnectionLock(() => apply(project, target, undefined, progress));
    }
    const done = {
        install: "Connected. Reopen Discord and enable StreamWindows in Plugins.",
        link: "Connection verified. Reopen Discord and enable StreamWindows in Plugins.",
        build: "Build verified. Discord was left unchanged.",
        remove: "Plugin removed from this build. The client mod is still installed.",
        rollback: "Version " + rollbackVersion + " restored in this build. Restart Discord."
    };
    console.log(done[action]);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    if (process.env.SW_ACTION === "probe") {
        probe(process.env);
    } else {
        let unlock, disconnect;
        try {
            const { SW_SOURCE, SW_CLIENT, SW_DISCORD, SW_ACTION } = process.env;
            if (!Object.hasOwn(clients, SW_CLIENT)) throw Error("Unknown client.");
            unlock = acquireLock(SW_SOURCE || managed(SW_CLIENT));
            if (SW_DISCORD && ["auto", "link", "install"].includes(SW_ACTION)) disconnect = acquireLock(SW_DISCORD);
            main();
        } catch (e) {
            if (denied(e) || (e.cause && denied(e.cause))) console.error("SWHELP|permission");
            console.error("Next step: " + recoveryHint(e));
            console.error("Setup stopped. " + e.message + (denied(e) ? " " + permissionHint : ""));
            process.exitCode = e instanceof SetupFailure ? e.exitCode : 1;
        } finally {
            disconnect?.();
            unlock?.();
        }
    }
}
