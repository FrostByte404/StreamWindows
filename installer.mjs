// SPDX-License-Identifier: GPL-3.0-or-later
// StreamWindows 0.4.0 - run Setup.cmd to bootstrap Git and Node.js.
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, unlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "streamWindows", "index.ts");
const relative = join("src", "userplugins", "streamWindows", "index.ts");
const sha = path => createHash("sha256").update(readFileSync(path)).digest("hex");
const stableHash = "0e36c04bf64a747bd14db2f1e592ea5130d6a5ea1c1392aa9868f1471494c3fb";
const previous = new Set([
    stableHash,
    "e05689826f91929406747a390364401bbdae3ab0eb8e21b27023526eda6255bd",
    "6f0613038185fce4a835a8b1dcd43e3e80c3a6d8f3fd3a0fb826570e5f3e40ee",
    "dbf2e7c478bf20980590d0ab53c91251794127189927cfb1dcdc9407429d7d9c",
    "97af0cef5ecbbce9616dc185b78de4c44f3809f9d4d8841fe1bc81991c010767"
]);
export const clients = {
    Vencord: { repo: "Vendicated/Vencord", fallback: "12.15.0" },
    Equicord: { repo: "Equicord/Equicord", fallback: "12.28.0" }
};
const base = join(process.env.LOCALAPPDATA || homedir(), "StreamWindows");
const managed = name => join(base, "clients", name);
const official = name => "https://github.com/" + clients[name].repo + ".git";
const json = path => JSON.parse(readFileSync(path, "utf8"));
const cmd = process.env.ComSpec || "cmd.exe";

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
export function inspect(root, name) {
    if (!Object.hasOwn(clients, name)) throw Error("Unknown client");
    const manifest = json(join(root, "package.json"));
    const remote = output(process.platform === "win32" ? "git.exe" : "git", ["-C", root, "config", "--get", "remote.origin.url"], here);
    const clean = url => url.replace(/^git@github\.com:/i, "https://github.com/")
        .replace(/\/$/, "").replace(/\.git$/i, "").toLowerCase();
    if (manifest.name !== name.toLowerCase() || clean(remote) !== clean(official(name)) ||
        ![".git", "src/plugins", "scripts/build/build.mjs", "pnpm-lock.yaml"].every(p => existsSync(join(root, p))))
        throw Error("This folder is not a verified " + name + " source checkout. Select the correct folder or create a separate build.");
    for (const p of ["src", "src/userplugins", "src/userplugins/streamWindows", relative, "dist"]) {
        const path = join(root, p);
        if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw Error("Refusing to write through a linked path: " + path);
    }
    const target = join(root, relative);
    const oldHash = existsSync(target) ? sha(target) : null;
    if (oldHash && oldHash !== sha(source) && !previous.has(oldHash))
        throw Error("This StreamWindows source contains unrecognized edits. It was left untouched. Choose a separate build.");
    const plugins = join(root, "src", "userplugins");
    if (["streamWindows.ts", "streamWindows.tsx", "streamWindows/index.tsx"].some(p => existsSync(join(plugins, p))))
        throw Error("Another StreamWindows entry was found. Choose a separate build to avoid a duplicate plugin.");
    return { name, root, version: pin(manifest.packageManager), target, oldHash, dist: join(root, "dist"), script: manifest.scripts?.build };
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

function clone(name) {
    const preferred = managed(name);
    const root = existsSync(preferred) ? preferred + "-" + Date.now() : preferred;
    mkdirSync(dirname(root), { recursive: true });
    console.log("Downloading " + official(name) + " into " + root);
    run("git.exe", ["clone", "--depth", "1", official(name), root], here);
    return root;
}

export function ensurePnpm(version, check = false) {
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error("Invalid pnpm version.");
    const prefix = join(base, "tools", "pnpm-" + version + "-" + process.arch);
    const env = { ...process.env, PATH: prefix + ";" + process.env.PATH };
    // Use a single spelling of PATH on Windows, where environment keys are case-insensitive.
    for (const key of Object.keys(env)) if (key !== "PATH" && key.toUpperCase() === "PATH") delete env[key];
    const installed = () => output(cmd, ["/d", "/c", "pnpm", "--version"], here, { ...env, COREPACK_ENABLE_NETWORK: "0" });
    if (installed() !== version) {
        if (check) throw Error("Missing pnpm " + version + ". Run Setup.cmd to install it.");
        console.log("Installing pnpm " + version + " privately under " + prefix);
        mkdirSync(prefix, { recursive: true });
        run(cmd, ["/d", "/c", "npm.cmd", "install", "--global", "--no-audit", "--no-fund",
            "--registry=https://registry.npmjs.org/", "pnpm@" + version], here, { ...env, npm_config_prefix: prefix });
        if (installed() !== version) throw Error("Could not verify pnpm " + version + ". Check npm output and retry.");
    }
    console.log("Ready: pnpm " + version);
    return env;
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
export function replaceAndBuild(project, build, backupDir = join(base, "backups"), rollback = false) {
    const input = rollback ? stableSource(project.name, backupDir) : source;
    if (!input || (rollback && project.oldHash !== sha(source)))
        throw Error("Rollback requires this 0.4.0 build and an intact 0.3.0 source backup for this client.");
    const { name, target, oldHash, dist } = project;
    const hadBuild = existsSync(dist);
    if ((existsSync(target) ? sha(target) : null) !== oldHash) throw Error("Plugin changed during setup. Please retry.");
    const backup = join(backupDir, name + "-" + Date.now());
    if (oldHash || hadBuild) {
        mkdirSync(backupDir, { recursive: true });
        mkdirSync(backup);
        if (oldHash) copyFileSync(target, join(backup, "index.ts"));
        if (hadBuild) cpSync(dist, join(backup, "dist"), { recursive: true });
        console.log("Backup: " + backup);
    }
    mkdirSync(dirname(target), { recursive: true });
    try {
        copyFileSync(input, target);
        if (rollback && sha(target) !== stableHash) throw Error("The backup changed during restore.");
        build();
        const renderer = join(dist, "renderer.js");
        const bundle = existsSync(renderer) ? readFileSync(renderer, "utf8") : "";
        if (!bundle.includes("vc-stream-windows-grip") || bundle.includes("vc-stream-windows-manager") === rollback)
            throw Error("The renderer does not contain StreamWindows.");
    } catch (error) {
        if (oldHash) copyFileSync(join(backup, "index.ts"), target);
        else if (existsSync(target) && sha(target) === sha(input)) unlinkSync(target);
        if (hadBuild) {
            if (existsSync(dist)) renameSync(dist, join(backup, "failed-dist"));
            cpSync(join(backup, "dist"), dist, { recursive: true });
        }
        throw Error("No new build applied. Previous plugin and build files restored where present. " + error.message);
    }
}

export async function main(name, mode = "setup") {
    if (!Object.hasOwn(clients, name) || !["setup", "tools", "check"].includes(mode)) throw Error("Start Setup.cmd.");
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
            const path = (await ask("Existing " + name + " source folder: ")).replace(/^"|"$/g, "");
            if (!path) return;
            root = realpathSync(resolve(path));
        } else if (/^[1-9]\d*$/.test(choice)) root = roots[Number(choice) - 1];
        if (!root) throw Error("Invalid selection.");
        project = inspect(root, name);
        if (project.oldHash === sha(source) && stableSource(name)) {
            console.log("This folder already has StreamWindows 0.4.0.");
            const task = (await ask("Enter R to restore 0.3.0, Q to quit, or press Enter to rebuild 0.4.0: ")).toUpperCase();
            if (task === "Q") return;
            if (task && task !== "R") throw Error("Invalid choice.");
            rollback = task === "R";
        }
        const version = rollback ? "0.3.0" : "0.4.0";
        const fresh = !existsSync(join(root, "node_modules", "esbuild", "package.json")) || !existsSync(join(project.dist, "renderer.js"));
        console.log("\nSelected: " + root + "\nPackage manager: pnpm " + project.version);
        console.log("Setup backs up the existing plugin and dist folder before rebuilding. Other plugins stay in place.");
        console.log("Only continue if you trust this checkout and its build scripts.");
        if (!await yes("Install the required tools and build StreamWindows " + version + " for " + name + "?")) return;
        env = ensurePnpm(project.version);
        const pnpm = (...args) => run(cmd, ["/d", "/c", "pnpm", ...args], root, env);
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
        console.log("Otherwise, quit Discord from the system tray first. Switching mods can replace the current patch.");
        console.log("Use only one mod per Discord installation. Remove any other active mod with its own installer first.");
        if (!await yes("Open the " + name + " installer to apply this build now?")) {
            console.log("No installer launched. To apply later, run Setup.cmd again and choose this checkout.");
            return;
        }
    } finally {
        rl.close();
    }
    run(cmd, ["/d", "/c", "pnpm", "inject"], project.root, env);
    console.log("After installation, reopen Discord and enable StreamWindows in " + name + " > Plugins.");
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    main(process.argv[2], process.argv[3]).catch(error => {
        console.error("\nSetup error: " + error.message);
        process.exitCode = 1;
    });
}
