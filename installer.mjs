// SPDX-License-Identifier: GPL-3.0-or-later
// StreamWindows 1.1.1 - run Setup.cmd on Windows or Setup.command on macOS.
import { rmdirSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, unlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "streamWindows", "index.ts");
const relative = join("src", "userplugins", "streamWindows", "index.ts");
const sha = path => createHash("sha256").update(readFileSync(path)).digest("hex");
const stableHash = "0e36c04bf64a747bd14db2f1e592ea5130d6a5ea1c1392aa9868f1471494c3fb";
const files = ["index.ts", "layout.ts", "ui.tsx", "style.css"];
// Exact 0.5.0 files shipped with the 0.6.x graphical installers.
const shipped05 = new Map([
    ["index.ts", "98733ba01c3ea1a64c7150fbcba125c6443cb25200b60f7db562da4c2089de4d"],
    ["ui.tsx", "663b9999af4e33499eefb54725bc229a5383dda155b6b109464ca2b603f35afe"],
    ["layout.ts", "10e63d7ff397e0c3d82c9df6c23bb97d7aa5f786d1df4a553536702bf8734227"],
    ["style.css", "188e3814aba75409ae54852580f793e8259add24361fc164e746651d52eea1a6"]
]);
// Verified 0.7.0 sources at 2a10208. Only accept complete, unmixed sets.
const shipped07 = new Map([
    ...shipped05,
    ["index.ts", "06b5f875f046db9e742f543a1cbcb05a2554bfcdaea9b06d634006c4a0c50dec"],
    ["ui.tsx", "751a5bd587cf5e02d3e2954607c30ff690a15f46e9e781b96135476c9866af9f"]
]);
// Complete v0.8.0 set from ef936c1.
const shipped08 = new Map([
    ["index.ts", "fe3bd64f3e1629e36a33004f54f6aedfb81b160bc85ec7e0034a0fa92aa9a5e7"],
    ["ui.tsx", "235e2c140971d28ff1211a680dbabe176db41cbe33528b498ad97b1f43d3e887"],
    ["layout.ts", "04659e36a05f184b3294cb08aecd01874afd4aac7c4617d9baa8c47e64f79a5c"],
    ["style.css", "3b7b0d352f02a0756eb47f1060b245461c90f88d3415e05a32c034812a7d2e15"]
]);
// Complete v0.9.0 set from 27d8d27.
const shipped09 = new Map([
    ["index.ts", "e7e449d3131c7fdf92a73c406bc9db8f8f3a332569fe4b9c53786f4cd9778d5f"],
    ["ui.tsx", "2a6676b406f2d2fba2f121de63425df85efce9b4a92d51e81fc7daa9ad76d6f8"],
    ["layout.ts", "de280459c18160e7c6fd8ae5b27ec7e8ec7bba020398d02d9cc6e632e47b8693"],
    ["style.css", "4dfd7df5f7350d0faf55b80f3a6453be42c28b60e496213eb0b525a55cfd26e0"]
]);
// v1.0.0, released from 4be2ea7. The layout module was unchanged.
const shipped10 = new Map([
    ...shipped09,
    ["index.ts", "232edac99871c34aecc8a1b1eb41ec590827b259e2496ee2934c199f8d1a2961"],
    ["ui.tsx", "0e25a2193f86125cd73e241cfa551d084809be1b893ecd81c51e0cc9c489d498"],
    ["style.css", "5a1bd0fd37d487202f630cf8e71a004eaaddb3798126cd72f84ca0357439fc18"]
]);
// v1.1.0, released from 34048ff.
const shipped11 = new Map([
    ...shipped10,
    ["index.ts", "3766dff0d143117850faefb2f08a57902a7c8f9b8e5eba2cb61c4e3da5897a6a"],
    ["ui.tsx", "68bd9e1d6d3eb3c0984c3d4157dea1e72121691c87cca48518ce2db0a563deb8"],
    ["layout.ts", "de280459c18160e7c6fd8ae5b27ec7e8ec7bba020398d02d9cc6e632e47b8693"]
]);
export function installedVersion(current) {
    if (!current.size) return "None";
    const matches = ref => current.size === files.length && files.every(f => current.get(f) === ref.get(f));
    if (matches(shipped11)) return "1.1.0";
    if (matches(shipped10)) return "1.0.0";
    if (matches(shipped09)) return "0.9.0";
    if (matches(shipped08)) return "0.8.0";
    if (matches(shipped07)) return "0.7.0";
    if (matches(shipped05)) return "0.5.0";
    if (matches(inventory(dirname(source)))) return "1.1.1";
    if (current.size === 1 && current.get("index.ts") === stableHash) return "0.3.0";
    return "Older or incomplete";
}
const previous = new Set([
    "f3ba23c19df66d6318124e2fcb8745a5b05936c7c006ba707783257fb3b67d89",
    stableHash,
    "f604d4868c5b12768254a9f557903e07d435b2e4ea00b6ff2936058644fb76f4",
    "e05689826f91929406747a390364401bbdae3ab0eb8e21b27023526eda6255bd",
    "6f0613038185fce4a835a8b1dcd43e3e80c3a6d8f3fd3a0fb826570e5f3e40ee",
    "dbf2e7c478bf20980590d0ab53c91251794127189927cfb1dcdc9407429d7d9c",
    "97af0cef5ecbbce9616dc185b78de4c44f3809f9d4d8841fe1bc81991c010767"
]);
export const clients = {
    Vencord: { repo: "Vendicated/Vencord", tested: "a27255465f7c22389c6347a666dce4d70153e520", fallback: "12.15.0" },
    Equicord: { repo: "Equicord/Equicord", tested: "3237f6c6ee13ee1bd836b38a003d9d58a26276f3", fallback: "12.28.0" }
};
const windows = process.platform === "win32";
const launcher = windows ? "Setup.cmd" : "Setup.command";
const git = windows ? "git.exe" : "git";
export function dataFolder(platform, home, local) {
    if (platform === "darwin") return join(home, "Library", "Application Support", "StreamWindows");
    return join(local || home, "StreamWindows");
}
export const base = dataFolder(process.platform, homedir(), process.env.LOCALAPPDATA);
export const managed = name => join(base, "clients", name);
const official = name => "https://github.com/" + clients[name].repo + ".git";
const json = path => JSON.parse(readFileSync(path, "utf8"));
// Use argv on Unix, including for source paths with spaces. Windows needs cmd
// for npm.cmd and pnpm.cmd. The arguments are fixed verbs and validated versions.
export function toolArgs(tool, args, win = windows) {
    if (!win) return [tool, args];
    return [process.env.ComSpec || "cmd.exe", ["/d", "/c", tool === "npm" ? "npm.cmd" : tool, ...args]];
}
function packageTool(tool, args, cwd, env) {
    const [file, argv] = toolArgs(tool, args);
    run(file, argv, cwd, env);
}

function run(file, args, cwd, env = process.env) {
    const result = spawnSync(file, args, { cwd, env, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error(file + " " + args.join(" ") + " failed. See the output above.");
}
function output(file, args, cwd, env = process.env) {
    const r = spawnSync(file, args, { cwd, env, encoding: "utf8", timeout: 20000 });
    return r.status === 0 ? r.stdout.trim() : "";
}
export function pin(value) {
    const match = /^pnpm@(\d+\.\d+\.\d+)(?:\+sha(?:224|256|384|512)\.[a-f\d]+)?$/i.exec(value);
    if (!match) throw Error("The project's pnpm version is missing or unsupported. No package manager was guessed.");
    return match[1];
}
function inventory(dir) {
    const entries = new Map();
    for (const file of files) {
        const target = join(dir, file);
        const item = lstatSync(target, { throwIfNoEntry: false });
        if (!item) continue;
        if (!item.isFile() || item.nlink > 1) throw Error("Refusing a linked or non-file plugin path: " + target);
        entries.set(file, sha(target));
    }
    return entries;
}
function checkSource(dir) {
    const current = inventory(dir);
    const packaged = inventory(dirname(source));
    if (packaged.size !== files.length) throw Error("Extract the complete StreamWindows archive.");
    if (["0.5.0", "0.7.0", "0.8.0", "0.9.0", "1.0.0", "1.1.0"].includes(installedVersion(current))) return current;
    for (const [file, hash] of current) {
        if (file === "index.ts" && previous.has(hash)) continue;
        if (packaged.get(file) !== hash) throw Error("Unrecognized edits in " + file + ". Choose a separate build.");
    }
    return current;
}
export function inspect(root, name) {
    if (!Object.hasOwn(clients, name)) throw Error("Unknown client");
    const manifest = json(join(root, "package.json"));
    const remote = output(git, ["-C", root, "config", "--get", "remote.origin.url"], here);
    const clean = url => url.replace(/^git@github\.com:/i, "https://github.com/")
        .replace(/\/$/, "").replace(/\.git$/i, "").toLowerCase();
    if (manifest.name !== name.toLowerCase() || clean(remote) !== clean(official(name)) ||
        ![".git", "src/plugins", "scripts/build/build.mjs", "pnpm-lock.yaml"].every(p => existsSync(join(root, p))))
        throw Error("This folder is not a verified " + name + " source checkout. Select the correct folder or create a separate build.");
    for (const p of ["src", "src/userplugins", "src/userplugins/streamWindows", relative, "dist"]) {
        const path = join(root, p);
        if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error("Refusing to write through a linked path: " + path);
    }
    const target = join(root, relative);
    const installed = checkSource(dirname(target));
    const oldHash = installed.get("index.ts") ?? null;
    const plugins = join(root, "src", "userplugins");
    if (["streamWindows.ts", "streamWindows.tsx", "streamWindows/index.tsx"].some(p => existsSync(join(plugins, p))))
        throw Error("Another StreamWindows entry was found. Choose a separate build to avoid a duplicate plugin.");
    return { name, root, version: pin(manifest.packageManager), target, oldHash, installed, dist: join(root, "dist"), script: manifest.scripts?.build };
}

export function discover(name, home = homedir(), folder = here) {
    const roots = [managed(name), join(folder, name), join(home, name), join(home, "Documents", name),
        join(home, "Documents", "GitHub", name), join(home, "Downloads", name)];
    const parent = dirname(managed(name));
    if (existsSync(parent)) {
        for (const child of readdirSync(parent)) {
            if (child.startsWith(name + "-")) roots.push(join(parent, child));
        }
    }
    for (const dir of [dirname(folder), join(home, "Downloads"), join(home, "Documents"), join(home, "Desktop")]) {
        for (const old of ["StreamWindows-0.2.0-Setup", "StreamWindows-0.2.1", "StreamWindows-0.2.2", "StreamWindows"])
            roots.push(join(dir, old, name));
    }
    const found = new Set();
    for (const path of roots) {
        try {
            if (json(join(path, "package.json")).name === name.toLowerCase() && existsSync(join(path, ".git")))
                found.add(realpathSync(path));
        } catch { /* Not a local checkout. */ }
    }
    return [...found];
}

export function clientRevision(root) {
    const revision = output(git, ["-C", root, "rev-parse", "--verify", "HEAD"], here);
    if (!/^[a-f0-9]{40}$/.test(revision)) throw Error("Cannot verify the current client revision.");
    return revision;
}
export function latestClient(name) {
    const ref = output(git, ["ls-remote", "--exit-code", official(name), "refs/heads/main"], here,
        { ...process.env, GIT_TERMINAL_PROMPT: "0" });
    const match = /^([a-f0-9]{40})\s+refs\/heads\/main$/.exec(ref);
    if (!match) throw Error("Could not check the latest client. Check GitHub access and try again.");
    return match[1];
}
export function checkoutClient(name, root, revision) {
    if (!/^[a-f0-9]{40}$/.test(revision) || existsSync(root)) throw Error("A new checkout and an exact revision are required.");
    console.log("Downloading " + name + " " + revision.slice(0, 10) + "…");
    run(git, ["clone", "--depth", "1", "--branch", "main", "--no-checkout", official(name), root], here);
    if (clientRevision(root) !== revision)
        run(git, ["fetch", "--depth", "1", "origin", revision], root);
    // Only the new, empty checkout is changed. Leave the active branch alone.
    run(git, ["checkout", "-B", "main", revision], root);
    if (clientRevision(root) !== revision) throw Error("Client revision changed. Review the update again.");
}
export function clone(name) {
    const preferred = managed(name);
    const root = existsSync(preferred) ? preferred + "-" + Date.now() : preferred;
    mkdirSync(dirname(root), { recursive: true });
    checkoutClient(name, root, clients[name].tested);
    return root;
}

export function ensurePnpm(version, check = false) {
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error("Invalid pnpm version.");
    const prefix = join(base, "tools", "pnpm-" + version + "-" + process.arch);
    const bin = windows ? prefix : join(prefix, "bin");
    const env = { ...process.env, PATH: bin + delimiter + process.env.PATH };
    // Use a single spelling of PATH on Windows, where environment keys are case-insensitive.
    for (const key of Object.keys(env)) if (key !== "PATH" && key.toUpperCase() === "PATH") delete env[key];
    const [file, argv] = toolArgs("pnpm", ["--version"]);
    const installed = () => output(file, argv, here, { ...env, COREPACK_ENABLE_NETWORK: "0" });
    if (installed() !== version) {
        if (check) throw Error("Missing pnpm " + version + ". Run " + launcher + " to install it.");
        console.log("Installing pnpm " + version + " privately under " + prefix);
        mkdirSync(prefix, { recursive: true });
        packageTool("npm", ["install", "--global", "--no-audit", "--no-fund",
            "--registry=https://registry.npmjs.org/", "pnpm@" + version], here, { ...env, npm_config_prefix: prefix });
        if (installed() !== version) throw Error("Could not verify pnpm " + version + ". Check npm output and retry.");
    }
    console.log("Ready: pnpm " + version);
    return env;
}

export function rendererPath(name, dist) {
    return name === "Equicord" ? join(dist, "desktop", "renderer.js") : join(dist, "renderer.js");
}

export function verifyRenderer(name, dist, action = "install") {
    const renderer = rendererPath(name, dist);
    if (!existsSync(renderer)) throw Error("Missing desktop build at " + renderer);
    const bundle = readFileSync(renderer, "utf8");
    const grip = bundle.includes("vc-stream-windows-grip");
    const manager = bundle.includes("vc-stream-windows-manager");
    if (!bundle.length || (action === "remove" ? (grip || manager) :
        !grip || (action === "rollback" ? manager : !manager || !bundle.includes("StreamWindows 1.1.1"))))
        throw Error("Unexpected StreamWindows version in " + renderer);
}

export function buildDesktop(project, action) {
    const env = ensurePnpm(project.version);
    const pnpm = (...args) => packageTool("pnpm", args, project.root, env);
    console.log("Installing dependencies from the lockfile…");
    pnpm("install", "--frozen-lockfile");
    replaceAndBuild(project, () => {
        console.log("Building " + project.name + "…");
        pnpm("build");
    }, undefined, action === "rollback", action === "remove");
}

// Restore only the exact previous release. Never run files from a backup.
export function stableSource(name, dir = join(base, "backups")) {
    if (!existsSync(dir)) return;
    for (const child of readdirSync(dir).sort().reverse()) {
        if (!child.startsWith(name + "-")) continue;
        const path = join(dir, child, "index.ts");
        if (existsSync(path) && sha(path) === stableHash) return path;
    }
}
export function replaceAndBuild(project, build, backupDir = join(base, "backups"), rollback = false, remove = false) {
    const input = rollback ? stableSource(project.name, backupDir) : source;
    if (!input || (rollback && project.oldHash !== sha(source)))
        throw Error("Rollback requires this 1.1.1 build and an intact 0.3.0 source backup for this client.");
    const { name, target, dist } = project;
    const dir = dirname(target);
    const hadBuild = existsSync(dist);
    const before = checkSource(dir);
    if (JSON.stringify([...before]) !== JSON.stringify([...project.installed]))
        throw Error("The plugin changed during setup. Please retry.");

    if (remove && (!before.size || readdirSync(dir).some(file => !before.has(file))))
        throw Error("Removal requires a recognized StreamWindows folder with no extra files.");
    const backup = join(backupDir, name + "-" + Date.now());
    if (before.size || hadBuild) {
        mkdirSync(backupDir, { recursive: true });
        mkdirSync(backup);
        for (const file of before.keys()) copyFileSync(join(dir, file), join(backup, file));
        if (hadBuild) cpSync(dist, join(backup, "dist"), { recursive: true });
        console.log("Backup: " + backup);
    }
    mkdirSync(dir, { recursive: true });
    const desired = remove ? new Map() : rollback ? new Map([["index.ts", stableHash]]) : inventory(dirname(source));
    const touched = [];
    let moved = false;
    try {
        for (const file of files) {
            const dest = join(dir, file);
            if (desired.get(file) === before.get(file)) continue;
            touched.push(file);
            if (desired.has(file)) copyFileSync(join(dirname(input), file), dest);
            else if (before.has(file)) unlinkSync(dest);
        }
        if (JSON.stringify([...inventory(dir)]) !== JSON.stringify([...desired]))
            throw Error("StreamWindows file verification failed.");
        // Empty userplugin directories are imported by both clients. Remove only
        // a verified empty directory and recreate it if the build fails.
        if (remove) {
            rmdirSync(dir);
            moved = true;
        }
        build();
        verifyRenderer(name, dist, remove ? "remove" : rollback ? "rollback" : "install");
    } catch (error) {
        if (moved) mkdirSync(dir);
        for (const file of touched.reverse()) {
            const dest = join(dir, file);
            if (before.has(file)) copyFileSync(join(backup, file), dest);
            else if (existsSync(dest) && sha(dest) === desired.get(file)) unlinkSync(dest);
        }
        if (hadBuild) {
            if (existsSync(dist)) renameSync(dist, join(backup, "failed-dist"));
            cpSync(join(backup, "dist"), dist, { recursive: true });
        }
        throw Error("No new build applied. Previous plugin and build files restored where present. " + error.message);
    }
}

export async function main(name, mode = "setup") {
    if (!Object.hasOwn(clients, name) || !["setup", "tools", "check"].includes(mode)) throw Error("Start " + launcher + ".");
    const roots = discover(name);
    if (mode !== "setup") {
        const version = roots.length ? pin(json(join(roots[0], "package.json")).packageManager) : clients[name].fallback;
        ensurePnpm(version, mode === "check");
        console.log("Tools checked. Builds use the exact version pinned by the selected checkout.");
        return;
    }
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const ask = async text => (await rl.question(text)).trim();
    const yes = async text => /^y(es)?$/i.test(await ask(text + " [y/N] "));
    let project, env, rollback = false;
    try {
        console.log("\n" + name + " source builds");
        roots.forEach((path, i) => console.log("  " + (i + 1) + ". " + path));
        console.log("  N. Download a fresh, separate " + name + " build");
        console.log("  P. Paste a source folder path\n  Q. Quit");
        const choice = (await ask("Choose a number or a letter: ")).toUpperCase();
        if (!choice || choice === "Q") return;
        let root;
        if (choice === "N") root = clone(name);
        else if (choice === "P") {
            let path = (await ask("Existing " + name + " source folder: ")).replace(/^"|"$/g, "");
            if (!windows && path.startsWith("~/")) path = join(homedir(), path.slice(2));
            if (!path) return;
            root = realpathSync(resolve(path));
        } else if (/^[1-9]\d*$/.test(choice)) root = roots[Number(choice) - 1];
        if (!root) throw Error("Invalid selection.");
        project = inspect(root, name);
        if (project.oldHash === sha(source) && stableSource(name)) {
            console.log("This folder already has StreamWindows 1.1.1.");
            const task = (await ask("Enter R to restore 0.3.0, Q to quit, or press Enter to rebuild 1.1.1: ")).toUpperCase();
            if (task === "Q") return;
            if (task && task !== "R") throw Error("Invalid choice.");
            rollback = task === "R";
        }
        const version = rollback ? "0.3.0" : "1.1.1";
        const fresh = !existsSync(join(root, "node_modules", "esbuild", "package.json")) || !existsSync(rendererPath(name, project.dist));
        console.log("\nSelected: " + root + "\nPackage manager: pnpm " + project.version);
        console.log("Setup backs up the existing plugin and dist folder before rebuilding. Other plugins stay in place.");
        console.log("Only continue if you trust this checkout and its build scripts.");
        if (!await yes("Install the required tools and build StreamWindows " + version + " for " + name + "?")) return;
        env = ensurePnpm(project.version);
        const pnpm = (...args) => packageTool("pnpm", args, root, env);
        const install = fresh || await yes("Dependencies already exist. Refresh them from the lockfile?");
        if (install) pnpm("install", "--frozen-lockfile");
        replaceAndBuild(project, () => {
            // An existing build can use the official build entry directly without
            // prompting pnpm to resolve the entire dependency tree again.
            if (!install && project.script === "node --require=./scripts/suppressExperimentalWarnings.js scripts/build/build.mjs")
                run(process.execPath, ["--require=./scripts/suppressExperimentalWarnings.js", "scripts/build/build.mjs"], root, env);
            else pnpm("build");
        }, undefined, rollback);
        console.log("\nBuilt StreamWindows " + version + " for " + name + ".");
        console.log("If Discord already uses this checkout, choose N and fully restart Discord.");
        console.log(windows ? "Otherwise, quit Discord from the system tray first." : "Otherwise, fully quit Discord with Command+Q first.");
        console.log("Use only one mod per Discord installation. Remove any other active mod with its own installer first.");
        if (!await yes("Open the " + name + " installer to apply this build now?")) {
            console.log("No installer launched. To apply later, run " + launcher + " again and choose this checkout.");
            return;
        }
    } finally {
        rl.close();
    }
    packageTool("pnpm", ["inject"], project.root, env);
    console.log("After installation, reopen Discord and enable StreamWindows in " + name + " > Plugins.");
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    main(process.argv[2], process.argv[3]).catch(error => {
        console.error("\nSetup error: " + error.message);
        process.exitCode = 1;
    });
}
