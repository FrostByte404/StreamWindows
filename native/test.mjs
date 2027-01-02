import test from "node:test";
import "../tests/release.test.mjs";
import assert from "node:assert/strict";
import fs, { cpSync, renameSync, readdirSync, realpathSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, copyFileSync, linkSync, symlinkSync } from "node:fs";
import { join, dirname, delimiter } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { checkRunning, reviewClient, updateClient, restoreClient, apply, targetAt, plan, recoveryHint } from "./worker.mjs";
import { files as pluginFiles, acquireLock, clone, newCheckout, moveFolder, unfinishedClone, clients, dataFolder, clientRevision, installedVersion, replaceAndBuild, verifyRenderer, inspect, rendererPath, buildDesktop, toolArgs, stableSource } from "../installer.mjs";
import childProcess, { execFileSync } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

// The shared runner extracts the v0.7.0 tree from Git. In a source ZIP
// without that fixture we can still run all current-version checks.
const legacy = process.env.STREAMWINDOWS_LEGACY;
const previous = process.env.STREAMWINDOWS_PREVIOUS;
const recent = process.env.STREAMWINDOWS_RECENT;
const stable = process.env.STREAMWINDOWS_STABLE;
const currentRelease = process.env.STREAMWINDOWS_CURRENT;
const preview = process.env.STREAMWINDOWS_PREVIEW;
const releaseFixtures = {
    "1.3.3-stable": process.env.STREAMWINDOWS_RELEASE133,
    "1.3.2-stable": process.env.STREAMWINDOWS_RELEASE132,
    "1.3.1-stable": process.env.STREAMWINDOWS_RELEASE131,
    "1.3.0-stable": process.env.STREAMWINDOWS_RELEASE130,
    "1.2.12-stable": process.env.STREAMWINDOWS_RELEASE1212,
    "1.2.11-stable": process.env.STREAMWINDOWS_RELEASE1211,
    "1.2.10-stable": process.env.STREAMWINDOWS_RELEASE1210,
    "1.2.9-stable": process.env.STREAMWINDOWS_RELEASE129,
    "1.2.8-stable": process.env.STREAMWINDOWS_RELEASE128,
    "1.2.7-stable": process.env.STREAMWINDOWS_RELEASE127,
    "1.2.6-stable": process.env.STREAMWINDOWS_RELEASE126,
    "1.2.5-stable": process.env.STREAMWINDOWS_RELEASE125,
    "1.2.4-stable": process.env.STREAMWINDOWS_RELEASE124,
    "1.2.3-stable": process.env.STREAMWINDOWS_RELEASE123,
    "1.2.2-stable": process.env.STREAMWINDOWS_RELEASE122,
    "1.2.1-stable": process.env.STREAMWINDOWS_RELEASE121,
    "1.2.0-stable": process.env.STREAMWINDOWS_RELEASE120,
    "1.1.5": process.env.STREAMWINDOWS_RELEASE115,
    "1.1.4-stable": process.env.STREAMWINDOWS_RELEASE114,
    "1.1.3": process.env.STREAMWINDOWS_RELEASE113,
    "1.1.2-stable": process.env.STREAMWINDOWS_RELEASE112
};
const firstCandidate = "1.3.1-rc1";
const menuCandidate = "1.3.1-rc2";
const studioCandidate = "1.3.1-rc3";
const layoutsCandidate = "1.3.1-rc4";
const tabsCandidate = "1.3.1-rc5";
const motionCandidate = "1.3.1-rc6";
const settingsCandidate = "1.3.1-rc7";
const controlsCandidate = "1.3.1-rc8";
const previewsCandidate = "1.3.1-rc9";
const stripCandidate = "1.3.1-rc10";
const undoCandidate = "1.3.2-rc1";
const tearCandidate = "1.3.3-rc1";
const soloCandidate = "1.3.3-rc2";
const driftCandidate = "1.3.3-rc3";
const splitCandidate = "1.3.3-rc4";
const reopenCandidate = "1.3.3-rc5";
const candidates133 = [
    [tearCandidate, "snapshot133rc1", ""],
    [soloCandidate, "snapshot133rc2", "_2"],
    [driftCandidate, "snapshot133rc3", "_3"],
    [splitCandidate, "snapshot133rc4", "_4"],
    [reopenCandidate, "snapshot133rc5", "_5"]
];
const upgrades = {
    "0.5.0": legacy, "0.7.0": legacy, "0.8.0": previous, "0.9.0": recent,
    "1.0.0": stable, "1.1.0": currentRelease, "1.1.1-test": preview, "1.1.1": process.env.STREAMWINDOWS_RELEASE111,
    "1.1.2-test2": process.env.STREAMWINDOWS_TEST112B,
    [firstCandidate]: process.env.STREAMWINDOWS_TEST131,
    [menuCandidate]: process.env.STREAMWINDOWS_TEST131B,
    [studioCandidate]: process.env.STREAMWINDOWS_TEST131C,
    [layoutsCandidate]: process.env.STREAMWINDOWS_TEST131D,
    [tabsCandidate]: process.env.STREAMWINDOWS_TEST131E,
    [motionCandidate]: process.env.STREAMWINDOWS_TEST131F,
    [controlsCandidate]: process.env.STREAMWINDOWS_TEST131H,
    [previewsCandidate]: process.env.STREAMWINDOWS_TEST131I,
    [stripCandidate]: process.env.STREAMWINDOWS_TEST131J,
    [settingsCandidate]: process.env.STREAMWINDOWS_TEST131G,
    [undoCandidate]: process.env.STREAMWINDOWS_TEST132,
    [tearCandidate]: process.env.STREAMWINDOWS_TEST133,
    [soloCandidate]: process.env.STREAMWINDOWS_TEST133B,
    [driftCandidate]: process.env.STREAMWINDOWS_TEST133C,
    [splitCandidate]: process.env.STREAMWINDOWS_TEST133D,
    [reopenCandidate]: process.env.STREAMWINDOWS_TEST133E,
    ...releaseFixtures
};
const fixtureFor = version => upgrades[version];
const rendererMarker = "SW_RENDERER_134_RELEASE";
const nativeMarker = "SW_NATIVE_134_RELEASE";
const baseBundle = "data-sw-idle vc-stream-windows-grip vc-stream-windows-manager StreamWindows 1.3.4 " + rendererMarker;
const stripFeatures = " alignStreamWindowEdges vc-sw-standby data-layout-sheet vc-sw-layouts data-sw-page vc-sw-settings-dialog vc-sw-tile-hint data-sw-preview-fps vc-sw-control-strip";
const bundle = baseBundle + stripFeatures;
const patcher = nativeMarker + " alignStreamWindowEdges";
function releasedBundle(version) {
    const marker = version.replaceAll(".", "") + "_RELEASE";
    return baseBundle.replace("1.3.4", version).replace(rendererMarker, "SW_RENDERER_" + marker);
}
const bundle127 = releasedBundle("1.2.7");
const dev127 = bundle127.replace("127_RELEASE", "127_DEV");
const bundle126 = releasedBundle("1.2.6");
const bundle112 = releasedBundle("1.1.2");
function fixture(t, name="Vencord") {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "SW test & paths ")));
    t.after(() => rmSync(root, {recursive:true,force:true}));
    const location = join(root, "Discord");
    const resources = join(location, "app-1.0.1/resources");
    const dist = join(root, "dist"), desktop = name === "Equicord" ? join(dist,"desktop") : dist;
    const file = join(resources,"app.asar"), backup = join(resources,"_app.asar");
    for (const d of [resources, desktop, join(root,"src/plugins"),join(root,"scripts/build")]) mkdirSync(d,{recursive:true});
    writeFileSync(file,"original"); writeFileSync(join(desktop,"renderer.js"),bundle);
    writeFileSync(join(desktop,"patcher.js"),patcher);
    const point = (target=name==="Equicord"?desktop:join(dist,"patcher.js")) => {
        writeFileSync(backup,"original");
        writeFileSync(file, "header" + "require("+ JSON.stringify(target) +")"+ "package");
    };
    return {root,location,resources,file,backup,point,project:{name,root,dist}};
}
for (const name of ["Vencord","Equicord"]) {
    const label = name + " Windows";
    test(label + " verifies application and skips a second apply", t => {
        const f=fixture(t,name);
        const target=()=>targetAt(f.location,name);
        apply(f.project,target(),(exe,args,options)=>{
            assert.deepEqual(args.slice(-2),["--location",target().location]);
            assert.equal(options.cwd,f.root);
            assert.equal(exe,process.execPath);
            f.point(); return {status:0};
        });
        apply(f.project,target(),()=>assert.fail("unnecessary patch"));
    });
    test(label+" rejects swallowed upstream errors and other clients", t=>{
        const f=fixture(t,name);
        const target=()=>targetAt(f.location,name);
        assert.throws(()=>apply(f.project,target(),()=>({status:0})), /could not be verified/);
        f.point(name==="Vencord"?join(f.root,"equicord.asar"):join(f.root,"patcher.js"));
        assert.throws(target,/different modification/);
    });
}
test("launcher stubs, incomplete updates and unknown patches are rejected", t=>{
    const f=fixture(t);
    const check=()=>targetAt(f.location,"Vencord");
    rmSync(f.file); assert.throws(check,/app.asar/);
    writeFileSync(f.file,"x"); writeFileSync(f.backup,"original");
    assert.throws(check,/Unrecognized/);
    writeFileSync(f.file+".tmp","x"); assert.throws(check,/Incomplete/);
});
test("Equicord ignores stale top-level renderer", t=>{
    const {project:{dist}}=fixture(t,"Equicord");
    writeFileSync(join(dist,"renderer.js"),bundle);
    writeFileSync(join(dist,"desktop","renderer.js"),"wrong");
    assert.throws(()=>verifyRenderer("Equicord",dist), /Unexpected/);
});
test("removal restores the previous plugin and dist on failure, preserves neighbors",t=>{
    const f=fixture(t), root=f.root, name="Vencord";
    execFileSync("git",["init","-q"],{cwd:root});
    execFileSync("git",["remote","add","origin","https://github.com/Vendicated/Vencord.git"],{cwd:root});
    writeFileSync(join(root,"pnpm-lock.yaml"),"");
    writeFileSync(join(root,"scripts/build/build.mjs"),"");
    writeFileSync(join(root,"package.json"),JSON.stringify({name:"vencord",packageManager:"pnpm@12.15.0"}));
    const dir=join(root,"src/userplugins/streamWindows"), out=rendererPath(name,f.project.dist);
    mkdirSync(dir,{recursive:true});
    const other=join(root,"src/userplugins/other.ts");writeFileSync(other,"untouched");
    for(const file of pluginFiles)
        copyFileSync(new URL("../streamWindows/"+file,import.meta.url),join(dir,file));
    const remove=fn=>replaceAndBuild(inspect(root,name),fn,join(root,"backups"),false,true);
    assert.throws(()=>remove(()=>writeFileSync(out,bundle)), /restored/);
    assert.ok(existsSync(join(dir,"index.ts")));
    assert.equal(readFileSync(out,"utf8"),bundle);
    remove(()=>{
        writeFileSync(out,"client without plugin");
        writeFileSync(join(dirname(out),"patcher.js"),"plain patcher");
    });
    assert.ok(!existsSync(dir));
    assert.equal(readFileSync(other,"utf8"),"untouched");
});
test("abort if Discord moves during a build",t=>{
    const f=fixture(t);
    const target=targetAt(f.location,"Vencord");
    f.point();
    assert.throws(()=>apply(f.project,target,()=>assert.fail("unexpected write")),/Discord changed/);
});
test("denied installer write cannot report success, repair can retry",t=>{
    const f=fixture(t);
    const target=targetAt(f.location,"Vencord");
    assert.throws(()=>apply(f.project,target,()=>({error:Object.assign(new Error("operation not permitted"),{code:"EPERM"})})),/operation not permitted/);
    assert.equal(readFileSync(f.file,"utf8"),"original");
    apply(f.project,target,()=>{f.point();return {status:0};});
});
test("only the selected version of the Windows client is verified",t=>{
    const f=fixture(t,"Equicord");
    for(const version of ["1.0.9","1.0.10"]) {
        const folder=join(f.location,"app-"+version,"resources");
        mkdirSync(folder,{recursive:true});
        writeFileSync(join(folder,"app.asar"),"original");
    }
    assert.equal(basenameForTest(targetAt(f.location,"Equicord").resources),"app-1.0.10");
    assert.throws(()=>targetAt(f.location,"Vencord"),/older Discord folder/);
    function basenameForTest(path) { return path.split(/[\\/]/).at(-2); }
});


// Share only the read-only starting trees. Each checkout, including .git,
// is an independent copy so repair, rollback and failed updates cannot leak.
const clientSeeds = new Map();
test.after(() => {
    for (const { dir } of clientSeeds.values()) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

function clientSeed(name) {
    if (clientSeeds.has(name)) return clientSeeds.get(name);
    const dir = mkdtempSync(join(tmpdir(), "sw-seed-"));
    const seed = { dir, blank: join(dir, "blank"), before: join(dir, "before"), fresh: join(dir, "after") };
    clientSeeds.set(name, seed);
    const root = seed.blank;
    mkdirSync(root);
    execFileSync("git",["init","-q"],{cwd:root});
    const org=name==="Equicord"?"Equicord":"Vendicated";
    execFileSync("git",["remote","add","origin","https://github.com/"+org+"/"+name+".git"],{cwd:root});
    writeFileSync(join(root,"package.json"),JSON.stringify({name:name.toLowerCase(),packageManager:"pnpm@12.15.0"}));
    mkdirSync(join(root,"src/plugins"),{recursive:true});
    mkdirSync(join(root,"scripts/build"),{recursive:true});
    writeFileSync(join(root,"scripts/build/build.mjs"),"");
    writeFileSync(join(root,"pnpm-lock.yaml"),"");
    function commit(repo, title) {
        execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org",
            "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-qm", title], { cwd: repo });
        return clientRevision(repo);
    }
    cpSync(root, seed.before, { recursive: true });
    seed.from = commit(seed.before, "before");
    cpSync(seed.before, seed.fresh, { recursive: true });
    seed.revision = commit(seed.fresh, "after");
    return seed;
}

function managedFixture(t, name, source = clientSeed(name).blank) {
    const f=fixture(t,name);
    const parent=join(f.root,"clients"),root=join(parent,name);
    const config={SW_DISCORD:f.location,SW_CLIENT:"Vencord",SW_DETECT:"1"};
    const check=()=>plan(config,parent);
    assert.equal(check().action,"install");
    assert.ok(!existsSync(parent));
    cpSync(source, root, { recursive: true });
    const plugin=join(root,"src/userplugins/streamWindows");
    const renderer=rendererPath(name,join(root,"dist"));
    const loader=join(root,"dist",name==="Vencord"?"patcher.js":"desktop");
    const copy = version => {
        mkdirSync(plugin, { recursive: true });
        // The runner extracts exactly the files shipped by each historical build.
        const source = version ? fixtureFor(version) : fileURLToPath(new URL("../streamWindows/", import.meta.url));
        const files = new Set(version ? readdirSync(source) : pluginFiles);
        for (const file of pluginFiles) {
            const target = join(plugin, file);
            if (!files.has(file)) {
                rmSync(target, { force: true });
                continue;
            }
            const data = readFileSync(join(source, file), "utf8");
            writeFileSync(target, version === "0.5.0" ? data.replace("StreamWindows 0.7.0", "StreamWindows 0.5.0") : data);
        }
    };
    const build=()=>{
        mkdirSync(dirname(renderer),{recursive:true});
        writeFileSync(join(dirname(renderer),"patcher.js"),patcher);
        writeFileSync(renderer,bundle);
    };
    return {...f,root,config,check,plugin,renderer,loader,copy,build};
}

for (const outcome of ["success", "failure", "upgrade"]) test("preserve source edited during a client build · " + outcome, {
    skip: outcome === "upgrade" && !fixtureFor(previewsCandidate)
}, t => {
    const f = managedFixture(t, "Vencord");
    f.copy(outcome === "upgrade" ? previewsCandidate : undefined);
    f.build();
    const project = inspect(f.root, "Vencord");
    const file = join(f.plugin, "ui.tsx");
    const oldBundle = readFileSync(f.renderer);
    assert.throws(() => replaceAndBuild(project, () => {
        f.build();
        writeFileSync(file, "local work");
        if (outcome !== "success") throw Error("interrupted");
    }, join(f.root, "backups")), /No new build applied/);
    assert.equal(readFileSync(file, "utf8"), "local work");
    assert.deepEqual(readFileSync(f.renderer), oldBundle);
});

const recoveryFaults = [
    "locked copy", "partial copy", "local edit during staging", "edited destination",
    "edit before rename", "failed source restore during build recovery"
];
for (const fault of recoveryFaults) test("upgrade recovery with " + fault, { skip: !fixtureFor("1.3.2-stable") }, t => {
    const f = managedFixture(t, "Vencord");
    f.copy("1.3.2-stable");
    f.build();
    const project = inspect(f.root, "Vencord");
    const backups = join(f.root, "backups");
    const first = join(f.plugin, "index.ts");
    const blocked = join(f.plugin, "layout.ts");
    const afterBuild = fault === "failed source restore during build recovery";
    const edited = fault === "local edit during staging";
    const changed = fault === "edited destination" || fault === "edit before rename";
    const build = () => {
        assert.ok(afterBuild);
        writeFileSync(f.renderer, "incomplete");
        throw Error("build failed");
    };
    const copy = fs.copyFileSync;
    const stub = t.mock.method(fs, "copyFileSync", (from, to) => {
        if (!from.endsWith("layout.ts") || to.startsWith(backups)) return copy(from, to);
        if (from.startsWith(backups)) throw Error("restore denied");
        if (afterBuild) return copy(from, to);
        if (edited) writeFileSync(first, "local work");
        if (changed) writeFileSync(blocked, "local work");
        if (fault === "edit before rename") return copy(from, to);
        if (fault === "partial copy") writeFileSync(to, "partial");
        throw Error("copy denied");
    });
    syncBuiltinESMExports();
    try {
        assert.throws(() => replaceAndBuild(project, build, backups), error => {
            if (fault === "edit before rename") assert.match(error.message, /source changed during setup/);
            else assert.match(error.message, afterBuild ? /build failed/ : /copy denied/);
            if (afterBuild) {
                assert.match(error.message, /restore denied/);
                assert.ok(error.message.includes(backups));
            } else assert.match(error.message, edited || changed ? /Local edits were preserved/ : /restored/);
            return true;
        });
    } finally {
        stub.mock.restore();
        syncBuiltinESMExports();
    }
    if (edited) assert.equal(readFileSync(first, "utf8"), "local work");
    else assert.deepEqual(readFileSync(first), readFileSync(join(fixtureFor("1.3.2-stable"), "index.ts")));
    assert.equal(readFileSync(f.renderer, "utf8"), bundle);
    if (changed) assert.equal(readFileSync(blocked, "utf8"), "local work");
    if (!afterBuild && !edited && !changed) assert.deepEqual(inspect(f.root, "Vencord").installed, project.installed);
});

for (const fault of ["junction", "mkdirSync", "rmdirSync"]) test("restore dist despite plugin recovery failure · " + fault, t => {
    const f = managedFixture(t, "Vencord");
    const remove = fault === "mkdirSync";
    if (remove) f.copy();
    f.build();
    const project = inspect(f.root, "Vencord");
    const outside = join(f.root, "outside");
    const backup = join(f.root, "backups");
    let stub;
    try {
        assert.throws(() => replaceAndBuild(project, () => {
            writeFileSync(f.renderer, "incomplete");
            if (fault === "junction") {
                renameSync(f.plugin, outside);
                symlinkSync(outside, f.plugin, "junction");
            } else {
                const original = fs[fault];
                stub = t.mock.method(fs, fault, (path, ...args) => {
                    if (path === f.plugin) throw Error("folder locked");
                    return original(path, ...args);
                });
                syncBuiltinESMExports();
            }
            throw Error("interrupted");
        }, backup, false, remove), error => error.message.includes("interrupted") && error.message.includes(backup)
            && error.message.includes(fault === "junction" ? "linked path" : "folder locked"));
        assert.equal(readFileSync(f.renderer, "utf8"), bundle);
        if (fault === "junction") assert.deepEqual(readdirSync(outside).sort(), [...pluginFiles].sort());
    } finally {
        stub?.mock.restore();
        syncBuiltinESMExports();
        if (fs.lstatSync(f.plugin, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(f.plugin);
    }
});

test("a redirected build output cannot prevent safe source recovery", t => {
    const f = managedFixture(t, "Vencord");
    f.build();
    const project = inspect(f.root, "Vencord");
    const backup = join(f.root, "backups"), outside = join(f.root, "unrelated");
    mkdirSync(outside);
    writeFileSync(join(outside, "original"), "unchanged");
    try {
        assert.throws(() => replaceAndBuild(project, () => {
            renameSync(project.dist, join(f.root, "displaced"));
            symlinkSync(outside, project.dist, "junction");
            throw Error("interrupted");
        }, backup), error => error.message.includes("interrupted") && error.message.includes(backup)
            && error.message.includes("linked path"));
        assert.ok(!existsSync(f.plugin));
        assert.deepEqual(readdirSync(outside), ["original"]);
        assert.equal(readFileSync(join(outside, "original"), "utf8"), "unchanged");
    } finally {
        if (fs.lstatSync(project.dist, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(project.dist);
    }
});

test("setup inspects each bundled file once per probe and sees later edits", t => {
    const f = managedFixture(t, "Vencord");
    f.copy();
    f.build();
    const dir = fileURLToPath(new URL("../streamWindows/", import.meta.url));
    const reads = [];
    const entry = join(f.plugin, "index.ts");
    let denied = false;
    const original = fs.readFileSync;
    const stub = t.mock.method(fs, "readFileSync", (path, ...args) => {
        if (denied && path === entry) throw Object.assign(Error("Access denied"), { code: "EACCES" });
        if (typeof path === "string" && path.startsWith(dir)) reads.push(path.slice(dir.length));
        return original(path, ...args);
    });
    syncBuiltinESMExports();
    try {
        for (let i = 0; i < 2; i++) {
            reads.length = 0;
            assert.equal(f.check().action, "link");
            assert.equal(reads.length, pluginFiles.length);
            assert.deepEqual(reads.sort(), pluginFiles.toSorted());
        }
        // A temporary read failure can be retried on this client. A modified
        // checkout requires explicit source selection instead.
        denied = true;
        assert.throws(f.check, error => error.code === "EACCES" && error.client === "Vencord" && !error.recovery);
        denied = false;
        writeFileSync(entry, "local edits");
        assert.throws(f.check, { message: /Unrecognized edits/, client: "Vencord", recovery: "source" });
    } finally {
        stub.mock.restore();
        syncBuiltinESMExports();
    }
});

function pnpmFixture(t, name, locked, failInstall = false) {
    const f = managedFixture(t, name);
    const manifest = join(f.root, "package.json"), lock = join(f.root, "pnpm-lock.yaml");
    const pkg = JSON.stringify({ name: name.toLowerCase(), packageManager: "pnpm@12.29.0" });
    const yaml = `---
lockfileVersion: '9.0'
importers:
  .:
    configDependencies: {}
    packageManagerDependencies:
      pnpm:
        specifier: ${locked}
        version: ${locked}
---
lockfileVersion: '9.0'
importers:
  .: {}
`;
    writeFileSync(manifest, pkg);
    writeFileSync(lock, yaml);
    const project = inspect(f.root, name);
    assert.equal(project.version, "12.29.0");
    const calls = [];
    // Windows reads process.env without regard to case, but the copied child
    // environment can have separate uppercase and lowercase entries.
    const policy = env => Object.fromEntries(Object.entries(env).filter(([key]) => key.toLowerCase() === "pnpm_config_pm_on_fail"));
    const original = policy(process.env);
    const unchanged = () => {
        assert.equal(readFileSync(manifest, "utf8"), pkg);
        assert.equal(readFileSync(lock, "utf8"), yaml);
    };
    const stub = t.mock.method(childProcess, "spawnSync", (file, args, { cwd, env }) => {
        const argv = process.platform === "win32" ? args.slice(3) : args;
        assert.deepEqual([file, args], toolArgs("pnpm", argv));
        calls.push(argv);
        if (argv[0] === "--version") {
            assert.deepEqual(policy(env), original);
            return { status: 0, stdout: "12.29.0" };
        }
        assert.equal(cwd, f.root);
        unchanged();
        assert.deepEqual(policy(env), name === "Equicord" ? { pnpm_config_pm_on_fail: "ignore" } : original);
        if (argv[0] === "install") result.duringInstall?.();
        if (argv[0] === "install" && failInstall) return { status: 1 };
        if (argv[0] === "build") f.build();
        return { status: 0 };
    });
    function run(progress, ready) {
        syncBuiltinESMExports();
        try { buildDesktop(project, "build", progress, ready); }
        finally {
            stub.mock.restore();
            syncBuiltinESMExports();
            unchanged();
            assert.deepEqual(policy(process.env), original);
        }
    }
    const result = { ...f, calls, run };
    return result;
}

test("dependencies finish before the connected build is touched", t => {
    for (const fail of [false, true]) {
        const f = pnpmFixture(t, "Vencord", "12.29.0", fail);
        f.build();
        f.duringInstall = () => {
            assert.equal(readFileSync(f.renderer, "utf8"), bundle);
            assert.equal(readFileSync(f.loader, "utf8"), patcher);
            assert.ok(!existsSync(f.plugin));
        };
        if (!fail) {
            // Discord can be reopened while dependencies download.
            assert.throws(() => f.run(undefined, () => {
                assert.equal(f.calls.at(-1)[0], "install");
                throw Error("Quit Discord");
            }), /^Error: Quit Discord$/);
            f.duringInstall();
            assert.ok(!f.calls.some(([command]) => command === "build"));
            continue;
        }
        assert.throws(f.run, /were not changed/);
        f.duringInstall();
    }
});

test("installer phases describe the build and stop before verification on failure", t => {
    for (const fail of [false, true]) {
        const f = pnpmFixture(t, "Equicord", "12.28.0", fail);
        const phases = [];
        const run = () => f.run(phase => phases.push(phase));
        if (fail) assert.throws(run, /install --frozen-lockfile failed/);
        else run();
        assert.deepEqual(phases, fail ? ["dependencies"] : ["dependencies", "build", "verify"]);
    }
});

test("pnpm uses Equicord's verified pin when the lockfile still records the previous pnpm", t => {
    const f = pnpmFixture(t, "Equicord", "12.28.0");
    f.run();
    assert.deepEqual(f.calls, [["--version"], ["install", "--frozen-lockfile"], ["build"]]);
});
test("pnpm keeps Vencord's package manager policy and frozen install", t => {
    const f = pnpmFixture(t, "Vencord", "12.29.0");
    f.run();
    assert.deepEqual(f.calls, [["--version"], ["install", "--frozen-lockfile"], ["build"]]);
});
test("pnpm install failure rolls back Equicord without retrying with an unfrozen lockfile", t => {
    const f = pnpmFixture(t, "Equicord", "12.28.0", true);
    assert.throws(f.run, /existing plugin and build were not changed.*install --frozen-lockfile failed/);
    assert.deepEqual(f.calls, [["--version"], ["install", "--frozen-lockfile"]]);
    assert.ok(!existsSync(f.plugin));
});

for(const name of ["Vencord","Equicord"]) {
    test(name+" Windows recommends install, upgrade, rebuild, repair and launch",t=>{
        const f=managedFixture(t,name);
        const initial = f.check();
        assert.equal(initial.name,name);
        assert.equal(initial.action,"install");
        for (const version of Object.keys(upgrades)) {
            if (!fixtureFor(version)) continue;
            f.copy(version);
            const upgrade = f.check();
            assert.equal(upgrade.version,version);
            assert.equal(upgrade.action,"update");
        }
        f.copy(); assert.equal(f.check().action,"rebuild");
        f.build(); assert.equal(f.check().action,"link");
        assert.equal(readFileSync(f.file,"utf8"),"original");
        f.point(f.loader);
        const ready = f.check();
        assert.equal(ready.action,"ready");
        assert.equal(ready.version,"1.3.4");
        assert.equal(ready.detected, true);
        assert.equal(plan({ ...f.config, SW_CLIENT:name, SW_DETECT:"0" }, dirname(f.root)).detected, false);
        rmSync(f.renderer); assert.equal(f.check().action,"rebuild");
        if (name==="Equicord") {
            f.config.SW_DETECT="0";
            assert.throws(f.check,/different modification/);
        }
    });
}
for (const version of Object.keys(upgrades)) test("upgrade restores "+version+" on failure", {skip:!fixtureFor(version)}, t=>{
    const f=managedFixture(t,"Vencord");
    f.copy(version); f.build();
    const backups=join(f.root,"backups");
    const run=fn=>replaceAndBuild(inspect(f.root,"Vencord"),fn,backups);
    assert.throws(()=>run(()=>{throw Error("broken build");}),/restored/);
    assert.equal(f.check().version,version);
    run(f.build);
    assert.equal(installedVersion(inspect(f.root,"Vencord").installed),"1.3.4");
    assert.equal(f.check().action,"link");
    if (version === floor) assert.ok(stableSource("Vencord", backups));
    else {
        assert.ok(readdirSync(backups).some(folder => folder.startsWith("retired-Vencord-")));
        assert.equal(stableSource("Vencord", backups), undefined);
    }
});
test("the second Windows preview is upgradeable only as a complete set",()=>{
    const files=new Map([
        ["index.ts","0f5293193cd2a5f00b9c8fbed4c20c7f97610bd9cc248b8a7960954b3ad3cad9"],
        ["ui.tsx","c5f24460958cbff5dba6ddbe84686e70610a12b4e271c146a5cc5d32143fb291"],
        ["layout.ts","5597fbeefaae5a5cd6a2f7ada8fc770acb72c6edd5a2584b4d3c9464c803cd1f"],
        ["style.css","5a1bd0fd37d487202f630cf8e71a004eaaddb3798126cd72f84ca0357439fc18"]
    ]);
    assert.equal(installedVersion(files),"1.1.1-test");
    files.set("index.ts","e62aae3357d4192bd8e9ad18a21e8063277d54352563ae829efa2f959129f4f9");
    assert.equal(installedVersion(files),"Older or incomplete");
});
test("only the exact Windows test build is eligible for a same-version upgrade", {skip:!preview}, t=>{
    const f=managedFixture(t,"Equicord");
    f.copy("1.1.1-test");f.build();f.point(f.loader);
    assert.equal(f.check().action,"update");
    copyFileSync(new URL("../streamWindows/ui.tsx", import.meta.url),join(f.plugin,"ui.tsx"));
    assert.throws(f.check,/Unrecognized edits/);
});
test("modified plugin, ambiguous copies and external loaders require explicit review",t=>{
    const f=managedFixture(t,"Vencord");
    f.copy(currentRelease ? "1.1.0" : stable ? "1.0.0" : "");
    writeFileSync(join(f.plugin,"ui.tsx"),"custom work");
    assert.throws(f.check,/Unrecognized edits/);
    const other=f.root+"-2";
    mkdirSync(other);writeFileSync(join(other,"package.json"),"{}");
    assert.throws(f.check, { message: /Multiple/, recovery: "source" });
    f.point(join(f.root,"other","patcher.js"));
    assert.throws(f.check, { message: /different folder/, recovery: "source" });
    assert.equal(readFileSync(join(f.plugin,"ui.tsx"),"utf8"),"custom work");
});

for (const name of ["Vencord", "Equicord"]) test("source recovery keeps the detected " + name + " on failed inspection", t => {
    const f = managedFixture(t, name);
    f.copy();
    f.build();
    const home = join(dirname(dirname(f.root)), "Test User");
    const root = join(dataFolder(home, home), "clients", name);
    cpSync(f.root, root, { recursive: true });
    f.point(join(root, "dist", name === "Vencord" ? "patcher.js" : "desktop"));
    const loader = readFileSync(f.file, "utf8");
    const env = { ...process.env, HOME: home, LOCALAPPDATA: home, SW_ACTION: "probe", SW_REVIEW: "0",
        SW_DETECT: "1", SW_DISCORD: f.location, SW_SOURCE: "", SW_CLIENT: name === "Equicord" ? "Vencord" : "Equicord" };
    const probe = () => execFileSync(process.execPath, [fileURLToPath(new URL("./worker.mjs", import.meta.url))],
        { env, encoding: "utf8", timeout: 30000 }).trim().split("|");
    assert.deepEqual(probe().slice(0, 3), ["SWPLAN", "ready", name]);
    assert.equal(probe()[6], "detected");
    const blocked = reason => {
        const fields = probe();
        assert.match(fields[5], reason);
        assert.deepEqual([...fields.slice(0, 5), fields[6]], ["SWPLAN", "blocked", name, "", "Unknown", "source"]);
    };
    const plugins = join(root, "src/userplugins"), edit = join(plugins, "streamWindows/ui.tsx");
    writeFileSync(edit, "local work");
    blocked(/Unrecognized edits/);
    mkdirSync(join(plugins, "StreamWindows-Plugin"));
    blocked(/duplicate plugin/);
    writeFileSync(join(root, "package.json"), "{}");
    blocked(/source checkout/);
    assert.equal(readFileSync(edit, "utf8"), "local work");
    assert.equal(readFileSync(f.file, "utf8"), loader);
});

test("a denied write offers permission help without changing the Discord files", t => {
    const f = fixture(t, "Vencord");
    const home = join(f.root, "Test User");
    mkdirSync(home);
    // Simulate the permission check on an otherwise valid fake Discord app.
    const denied = join(home, "deny.cjs");
    writeFileSync(denied, `const fs = require("node:fs"), access = fs.accessSync;
        fs.accessSync = (path, mode) => {
            if (path === ${JSON.stringify(f.resources)} && mode === fs.constants.W_OK)
                throw Object.assign(Error("Access denied"), { code:"EACCES" });
            return access(path, mode);
        };
        require("node:module").syncBuiltinESMExports();`);
    const result = childProcess.spawnSync(process.execPath, ["--require", denied, fileURLToPath(new URL("./worker.mjs", import.meta.url))], {
        env:{ ...process.env, HOME:home, LOCALAPPDATA:home, SW_ACTION:"probe", SW_REVIEW:"0",
            SW_CLIENT:"Vencord", SW_DETECT:"0", SW_DISCORD:f.location },
        encoding:"utf8", timeout:30000
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr.trim(), "SWHELP|permission");
    assert.match(result.stdout, /SWPLAN\|blocked\|Vencord\|\|Unknown\|.*\|rescan/);
    assert.equal(readFileSync(f.file, "utf8"), "original");
});

test("a missing Discord installation offers location recovery", t => {
    const f = fixture(t);
    assert.throws(() => plan({ SW_CLIENT: "Vencord", SW_DISCORD: join(f.root, "missing") }, f.root),
        { recovery: "discord" });
});

// Probes and connection repairs only need npm's version. Use the running Node
// and a local version check so a Node-only test host never downloads a runtime.
function desktopEnv(f, action) {
    const home = join(dirname(f.location), "Test User");
    mkdirSync(home);
    writeFileSync(join(home, "npm.cmd"), '@if not "%~1"=="--version" exit /b 1\r\n@echo 11.0.0\r\n@exit /b 0\r\n');
    return { ...process.env, PATH:[home, dirname(process.execPath), process.env.PATH].join(delimiter),
        HOME:home, LOCALAPPDATA:home, SW_CLIENT:"Vencord", SW_RUNNING:"[]", SW_REVIEW:"0",
        SW_ACTION:action, SW_DETECT:"1", SW_DISCORD:f.location, SW_SOURCE:action === "probe" ? "" : f.root };
}

// Exercise the Windows batch entry point on the native build host. Use
// isolated data directories and a fake, unmodified Discord installation.
if (process.platform === "win32") {
    test("desktop launcher returns a read-only setup recommendation", t => {
        const f=fixture(t,"Vencord");
        const env = desktopEnv(f, "probe"), home = env.HOME;
        const cmd=process.env.ComSpec;
        const args=["/d","/c",".\\Setup.cmd","--desktop"];
        const probe=()=>execFileSync(cmd,args,{cwd:fileURLToPath(new URL("../",import.meta.url)),env,encoding:"utf8",timeout:30000});
        assert.match(probe(),/SWPLAN\|install\|Vencord\|\|None\|/);
        assert.equal(readFileSync(f.file,"utf8"),"original");
        assert.ok(!existsSync(join(home,"StreamWindows","clients")));
        env.SW_DISCORD = join(home, "Missing");
        assert.match(probe(), /SWPLAN\|blocked\|.*\|discord\s*$/m);
        env.SW_DISCORD = f.location;
        f.point(join(f.root, "other", "desktop"));
        assert.match(probe(), /SWPLAN\|blocked\|Equicord\|\|Unknown\|[^|]*\|source\s*$/m,
            "Source recovery preserves the client detected from the loader");
        writeFileSync(f.file+".tmp","incomplete");
        assert.match(probe(),/SWPLAN\|blocked\|Vencord\|\|Unknown\|Incomplete Discord files.*\|rescan\s*$/m);
    });
}

test("setup errors give targeted next steps without disclosing paths",()=>{
    for(const [message,hint] of [
        ["ENOSPC","disk space"],["unrecognized edits in ui.tsx","separate source"],
        ["ENOTFOUND","connection"],["installation changed","Rescan"],
        ["Previous plugin and build files restored","previous build"],["EPERM","permissions"],
        ["No new build applied. Previous plugin and build files restored where present. Missing build at C:\\Downloads\\Vencord", "previous build"],
        ["Previous client restored. EPERM: operation not permitted, rename", "antivirus"],
        ["Another setup is running. C:\\Downloads\\setup.lock", "delete the lock file"],
        ["Dependencies could not be installed.", "connection"],
        ["Tools are ready. Discord is using Equicord.", "Rescan"]
    ]) {
        const result=recoveryHint(Error(message+" /Users/test/private"));
        assert.match(result,new RegExp(hint,"i"));
        assert.doesNotMatch(result,/private/);
    }
});

function updateFixture(t, name) {
    const { before, from, fresh, revision } = clientSeed(name);
    const f = managedFixture(t, name, before);
    const parent = dirname(f.root);
    f.copy();
    f.build();
    const other = join(dirname(f.plugin), "extra.ts");
    writeFileSync(other, "custom");
    const options = {
        parent,
        checkout(client, next, sha) {
            assert.equal(client,name);
            assert.equal(sha,revision);
            cpSync(fresh,next,{recursive:true});
        },
        build(p) {
            assert.equal(readFileSync(join(p.root,"src/userplugins/extra.ts"),"utf8"), "custom");
            replaceAndBuild(p, () => {
                const file = rendererPath(name,p.dist);
                mkdirSync(dirname(file),{recursive:true});
                writeFileSync(join(dirname(file),"patcher.js"),"new " + patcher);
                writeFileSync(file,bundle);
            },join(parent,"backups"));
        }
    };
    const update = overrides => updateClient(f.root,name,from,revision,{...options,...overrides});
    return {...f,update,parent,from,revision,options,other};
}

const floor = "1.3.0-stable";
function withReadDenied(t, file, run) {
    const read = fs.readFileSync;
    const stub = t.mock.method(fs, "readFileSync", (path, ...args) => {
        if (path === file) throw Object.assign(Error("Access denied"), { code: "EACCES" });
        return read(path, ...args);
    });
    try {
        syncBuiltinESMExports();
        run();
    } finally {
        stub.mock.restore();
        syncBuiltinESMExports();
    }
}

function storedClient(f) {
    return join(f.parent, readdirSync(f.parent).find(dir => dir.startsWith(".sw-")));
}

function verifyRetired(f, name) {
    const storage = storedClient(f);
    assert.ok(!existsSync(join(storage, "previous")));
    assert.throws(() => restoreClient(f.root, name, f.parent), /No previous.*1\.3\.0/);
    assert.equal(clientRevision(f.root), f.revision);
    assert.equal(inspect(f.root, name).plugin, "1.3.4");
    verifyRenderer(name, join(f.root, "dist"));
    const retired = join(storage, "retired");
    assert.equal(clientRevision(retired), f.from);
    assert.equal(readFileSync(join(retired, "src/userplugins/extra.ts"), "utf8"), "custom");
    return inspect(retired, name);
}

for (const name of ["Vencord", "Equicord"]) {
    test(name + " rollback policy restores all 17 verified v1.3.0 files and rejects mixed builds", { skip: !fixtureFor(floor) }, t => {
        const f = managedFixture(t, name);
        f.copy();
        f.build();
        const dir = join(f.root, "backups");
        const saved = join(dir, name + "-1760000000000-aBC123");
        const other = name === "Vencord" ? "Equicord" : "Vencord";
        const rollback = fn => replaceAndBuild(inspect(f.root, name), fn, dir, true);
        cpSync(fixtureFor(floor), join(dir, other + "-1760000000000-aBC123"), { recursive: true });
        assert.throws(() => rollback(assert.fail), /1\.3\.0/);
        cpSync(fixtureFor(floor), saved, { recursive: true });
        const index = join(saved, "index.ts");
        assert.equal(stableSource(name, dir), index);
        const style = join(saved, "style.css");
        writeFileSync(style, "changed");
        assert.throws(() => rollback(assert.fail), /1\.3\.0/);
        rmSync(style);
        assert.equal(stableSource(name, dir), undefined);
        const copy = join(f.root, "copy.css");
        copyFileSync(join(fixtureFor(floor), "style.css"), copy);
        linkSync(copy, style);
        assert.equal(stableSource(name, dir), undefined);
        rmSync(style);
        copyFileSync(join(fixtureFor(floor), "style.css"), style);
        const extra = join(saved, "additional.ts");
        writeFileSync(extra, "custom");
        assert.equal(stableSource(name, dir), undefined);
        rmSync(extra);
        const linked = join(dir, name + "-1760000000001-ABCDEF");
        symlinkSync(saved, linked, "junction");
        assert.equal(stableSource(name, dir), index);
        fs.unlinkSync(linked);
        cpSync(saved, linked, { recursive: true });
        withReadDenied(t, join(linked, "style.css"), () => assert.equal(stableSource(name, dir), index));
        assert.equal(stableSource(name, dir), join(linked, "index.ts"));
        const build = marker => {
            writeFileSync(f.renderer, releasedBundle("1.3.0"));
            writeFileSync(join(dirname(f.renderer), "patcher.js"), marker);
        };
        assert.throws(() => rollback(() => build(patcher)), /restored/);
        assert.equal(inspect(f.root, name).plugin, "1.3.4");
        verifyRenderer(name, join(f.root, "dist"));
        rollback(() => build("SW_NATIVE_130_RELEASE"));
        assert.equal(inspect(f.root, name).plugin, floor);
        for (const file of pluginFiles)
            assert.deepEqual(readFileSync(join(f.plugin, file)), readFileSync(join(saved, file)));
        assert.throws(() => rollback(assert.fail), /1\.3\.4/);
        const generated = join(f.root, "generated-backups");
        const redirected = join(f.root, "redirected");
        mkdirSync(generated);
        symlinkSync(generated, redirected, "junction");
        assert.throws(() => replaceAndBuild(inspect(f.root, name), assert.fail, redirected), /link/i);
        assert.deepEqual(readdirSync(generated), []);
        assert.equal(inspect(f.root, name).plugin, floor);
        fs.unlinkSync(redirected);
        replaceAndBuild(inspect(f.root, name), f.build, generated);
        assert.equal(inspect(f.root, name).plugin, "1.3.4");
        const automatic = stableSource(name, generated);
        verifyRenderer(name, join(dirname(automatic), "dist"), "rollback");
        replaceAndBuild(inspect(f.root, name), () => build("SW_NATIVE_130_RELEASE"), generated, true);
        assert.equal(inspect(f.root, name).plugin, floor);
    });

    for (const version of ["1.0.0", "1.1.0"]) test(name + " rollback policy retires unmarked " + version,
        { skip: !fixtureFor(version) }, t => {
        const f = updateFixture(t, name);
        f.copy(version);
        writeFileSync(f.renderer, "StreamWindows " + version);
        writeFileSync(join(dirname(f.renderer), "patcher.js"), "original patcher");
        f.update();
        const old = verifyRetired(f, name);
        assert.equal(old.plugin, version);
        assert.equal(readFileSync(rendererPath(name, old.dist), "utf8"), "StreamWindows " + version);
    });

    for (const [candidate, action, suffix] of [
        [firstCandidate, "snapshot131rc1", ""], [undoCandidate, "snapshot132rc1", ""], ...candidates133
    ])
    test(name + " rollback policy refuses a retired snapshot with a current-looking version for " + candidate, { skip: !fixtureFor(candidate) }, t => {
        const f = updateFixture(t, name);
        f.copy(candidate);
        const version = candidate.split("-")[0];
        const controls = candidate !== firstCandidate;
        writeFileSync(f.renderer, releasedBundle(version) + suffix + (controls ? stripFeatures : ""));
        const marker = "SW_NATIVE_" + version.replaceAll(".", "") + "_RELEASE" + suffix;
        writeFileSync(join(dirname(f.renderer), "patcher.js"), marker + (controls ? " alignStreamWindowEdges" : ""));
        verifyRenderer(name, join(f.root, "dist"), action);
        const before = inspect(f.root, name).installed;
        f.update();
        const retired = verifyRetired(f, name);
        assert.equal(retired.plugin, candidate);
        assert.deepEqual(retired.installed, before);
        verifyRenderer(name, retired.dist, action);
        const storage = storedClient(f);
        const snapshot = join(storage, "snapshot.json");
        const original = JSON.parse(readFileSync(snapshot));
        assert.equal(original.plugin, candidate);
        renameSync(join(storage, "retired"), join(storage, "previous"));
        writeFileSync(snapshot, JSON.stringify({ ...original, plugin: version }));
        assert.throws(() => restoreClient(f.root, name, f.parent), /No previous.*1\.3\.0/);
        assert.equal(clientRevision(f.root), f.revision);
        assert.equal(inspect(f.root, name).plugin, "1.3.4");
        assert.equal(readFileSync(f.other, "utf8"), "custom");
    });

    test(name + " rollback policy skips a newer legacy snapshot for a verified v1.3.0 fallback",
        { skip: !fixtureFor(floor) || !fixtureFor("1.2.12-stable") }, t => {
        const f = updateFixture(t, name);
        const prior = updateFixture(t, name);
        for (const [target, label] of [[f, floor], [prior, "1.2.12-stable"]]) {
            target.copy(label);
            const version = label.split("-")[0];
            writeFileSync(target.renderer, releasedBundle(version));
            writeFileSync(join(dirname(target.renderer), "patcher.js"), "SW_NATIVE_" + version.replaceAll(".", "") + "_RELEASE");
            target.update();
        }
        const old = storedClient(prior);
        renameSync(join(old, "retired"), join(old, "previous"));
        const newer = join(f.parent, ".sw-" + name + "-9999999999999-abc123");
        renameSync(old, newer);
        restoreClient(f.root, name, f.parent);
        assert.equal(inspect(f.root, name).plugin, floor);
        assert.ok(existsSync(join(newer, "previous")));
        assert.throws(() => restoreClient(f.root, name, f.parent), /No previous.*1\.3\.0/);
        assert.equal(inspect(f.root, name).plugin, floor);
    });

    test(name + " rollback policy skips damaged snapshots but stops on a failed switch", t => {
        const f = updateFixture(t, name);
        f.update();
        const valid = storedClient(f);
        const duplicate = i => {
            const path = join(f.parent, ".sw-" + name + "-999999999999" + i + "-abc123");
            cpSync(valid, path, { recursive: true });
            return path;
        };
        const blocked = duplicate(1);
        const manifest = join(blocked, "snapshot.json");
        withReadDenied(t, manifest, () => {
            assert.throws(() => restoreClient(f.root, name, f.parent), { code: "EACCES" });
        });
        assert.equal(clientRevision(f.root), f.revision);
        for (const path of [valid, blocked]) assert.ok(existsSync(join(path, "previous")));
        const collision = join(blocked, "replaced");
        mkdirSync(collision);
        writeFileSync(join(collision, "custom.txt"), "preserve");
        assert.throws(() => restoreClient(f.root, name, f.parent), /EEXIST|ENOTEMPTY|EPERM|EACCES/);
        assert.equal(clientRevision(f.root), f.revision);
        assert.equal(readFileSync(join(collision, "custom.txt"), "utf8"), "preserve");
        const edited = join(blocked, "previous/src/userplugins/streamWindows/style.css");
        writeFileSync(edited, "edits");
        const missing = join(duplicate(2), "snapshot.json");
        rmSync(missing);
        const malformed = join(duplicate(3), "snapshot.json");
        writeFileSync(malformed, "{");
        const renderer = rendererPath(name, join(duplicate(4), "previous/dist"));
        rmSync(renderer);
        restoreClient(f.root, name, f.parent);
        assert.equal(clientRevision(f.root), f.from);
        assert.equal(readFileSync(edited, "utf8"), "edits");
        assert.equal(readFileSync(malformed, "utf8"), "{");
        assert.ok(!existsSync(missing));
        assert.ok(!existsSync(renderer));
    });

    for (const [label, action, renderer, helper] of [
        ["1.2.12-stable", "snapshot1212", releasedBundle("1.2.12"), "SW_NATIVE_1212_RELEASE"],
        [reopenCandidate, "snapshot133rc5", releasedBundle(reopenCandidate.split("-")[0]) + "_5" + stripFeatures, "SW_NATIVE_133_RELEASE_5 alignStreamWindowEdges"]
    ])
    test(name + " rollback policy recovers an interrupted upgrade from " + label,
        { skip: !fixtureFor(label) }, t => {
        const f = updateFixture(t, name);
        f.copy(label);
        writeFileSync(f.renderer, renderer);
        writeFileSync(join(dirname(f.renderer), "patcher.js"), helper);
        const before = inspect(f.root, name).installed;
        assert.throws(() => f.update({ move(from, to) {
            if (from.endsWith("candidate")) {
                const old = join(storedClient(f), "retired");
                assert.equal(inspect(old, name).plugin, label);
                assert.equal(readFileSync(join(old, "src/userplugins/extra.ts"), "utf8"), "custom");
                throw Error("interrupted switch");
            }
            renameSync(from, to);
        } }), /Previous client restored.*interrupted switch/);
        assert.equal(clientRevision(f.root), f.from);
        const restored = inspect(f.root, name);
        assert.equal(restored.plugin, label);
        assert.deepEqual(restored.installed, before);
        verifyRenderer(name, restored.dist, action);
        assert.equal(readFileSync(f.renderer, "utf8"), renderer);
        assert.equal(readFileSync(join(dirname(f.renderer), "patcher.js"), "utf8"), helper);
        assert.equal(readFileSync(f.other, "utf8"), "custom");
    });
}

test("installer phases distinguish a client switch from an offline restore", t => {
    const f = updateFixture(t, "Equicord");
    const phases = [];
    const progress = phase => phases.push(phase);
    f.update({ progress });
    assert.deepEqual(phases, ["download", "switch"]);
    phases.length = 0;
    restoreClient(f.root, "Equicord", f.parent, progress);
    assert.deepEqual(phases, ["restore"]);
});

for (const name of ["Vencord","Equicord"]) {
    test(name+" previews a revision, builds alongside the existing client and restores offline", t => {
        const f = updateFixture(t,name);
        const {root,from,parent,revision,renderer} = f;
        const old = readFileSync(renderer,"utf8");
        assert.deepEqual(reviewClient(root,name,parent,()=>revision),{current:from,revision,tested:false});
        assert.equal(reviewClient(root,name,parent,()=>clients[name].tested).tested,true);
        assert.throws(()=>reviewClient(root,name,dirname(parent)),/managed/);
        assert.throws(()=>updateClient(root,name,revision,from,f.options),/changed/);
        f.update();
        assert.equal(clientRevision(root),revision);
        assert.equal(readFileSync(renderer,"utf8"),bundle);
        assert.equal(readFileSync(f.other,"utf8"),"custom");
        restoreClient(root,name,parent);
        assert.equal(clientRevision(root),from);
        assert.equal(readFileSync(renderer,"utf8"),old);
        assert.throws(()=>restoreClient(root,name,parent),/No previous/);
    });
    test(name+" protects the original after build failure, concurrent edits and failed activation", t => {
        const f = updateFixture(t,name);
        assert.throws(()=>f.update({build(){throw Error("failed build");}}),/failed build/);
        assert.throws(()=>f.update({build(p){f.options.build(p);writeFileSync(f.other,"edited");}}),/changed/);
        assert.equal(readFileSync(f.other,"utf8"),"edited");
        writeFileSync(f.other,"custom");
        assert.throws(()=>f.update({move(a,b){
            if(a.endsWith("candidate")) throw Error("locked");
            renameSync(a,b);
        }}),/Previous client restored/);
        assert.equal(clientRevision(f.root),f.from);
        assert.throws(()=>restoreClient(f.root,name,f.parent),/No previous/);
    });
    test(name+" refuses a modified backup before touching the active client", t => {
        const f = updateFixture(t,name);
        f.update();
        const dir = readdirSync(f.parent).find(x=>x.startsWith(".sw-"));
        writeFileSync(rendererPath(name,join(f.parent,dir,"previous/dist")),bundle+" changed");
        assert.throws(()=>restoreClient(f.root,name,f.parent),/incomplete|changed/);
        assert.equal(clientRevision(f.root),f.revision);
    });
}

for (const name of ["Vencord","Equicord"]) {
    test(name + " rejects stale bundles and an empty patcher before committing", t => {
        const f = managedFixture(t, name);
        f.copy(); f.build(); f.point(f.loader);
        writeFileSync(f.renderer, "vc-stream-windows-grip vc-stream-windows-manager StreamWindows 1.3.4");
        assert.equal(f.check().action, "rebuild");
        f.build();
        const patcher = join(dirname(f.renderer), "patcher.js");
        const old = readFileSync(patcher, "utf8");
        assert.throws(() => replaceAndBuild(inspect(f.root, name), () => writeFileSync(patcher, ""), join(f.root,"backups")), /restored/);
        assert.equal(readFileSync(patcher, "utf8"), old);
        writeFileSync(patcher, "");
        assert.equal(f.check().action, "rebuild");
    });
    test(name + " quarantines partial output and removes only its own empty directory on failure", t => {
        const f = managedFixture(t, name);
        const linked = join(f.root, "linked-backups");
        const outside = join(f.root, "unrelated");
        mkdirSync(outside);
        symlinkSync(outside, linked, "junction");
        assert.throws(() => replaceAndBuild(inspect(f.root, name), () => {
            f.build(); throw Error("partial");
        }, linked), /link/i);
        assert.ok(!existsSync(f.plugin) && !existsSync(f.renderer));
        assert.deepEqual(readdirSync(outside), []);
        fs.unlinkSync(linked);
        assert.throws(() => replaceAndBuild(inspect(f.root, name), () => {
            f.build(); throw Error("broken");
        }, join(f.root,"backups")), /restored/);
        assert.ok(!existsSync(f.plugin)); assert.ok(!existsSync(f.renderer));
    });
}

test("Test Build 3 upgrades only as an intact four-file set", () => {
    const files = new Map([
        ["index.ts","9138ae21b3932d1dc1992f0ee89b9bacf9a5b72658d8ef024a0d7b14810624b0"],
        ["ui.tsx","473b6692ab2792b18e845ba6b390e3fa0f79454958ebc5af8e440f0265931188"],
        ["layout.ts","5597fbeefaae5a5cd6a2f7ada8fc770acb72c6edd5a2584b4d3c9464c803cd1f"],
        ["style.css","5a1bd0fd37d487202f630cf8e71a004eaaddb3798126cd72f84ca0357439fc18"]
    ]);
    assert.equal(installedVersion(files),"1.1.1-test");
    files.set("native.ts","unexpected");
    assert.equal(installedVersion(files),"Older or incomplete");
});

test("interactive setup checks the active build and rechecks Discord before connecting", async t => {
    const { checkInteractive } = await import("./worker.mjs");
    const f = fixture(t);
    f.point();
    const running = () => ({ status: 0, stdout: JSON.stringify([dirname(f.resources)]) });
    const other = { ...f.project, root: f.root + "-other" };
    assert.throws(() => checkInteractive(f.project, false, running), /Quit Discord before changing/);
    checkInteractive(other, false, running);
    assert.throws(() => checkInteractive(other, true, running), /Quit Discord/);
    checkInteractive(f.project, true, () => ({ status: 0, stdout: "[]" }));
    for (const response of [{ status: 1 }, { status: 0, stdout: "null" }, { status: 0, stdout: "" }])
        assert.throws(() => checkInteractive(f.project, false, () => response), /could not be identified/);
});

test("connection lock excludes a second setup and releases on failure", async t => {
    const { withConnectionLock } = await import("./worker.mjs");
    const { root } = fixture(t);
    const connect = () => withConnectionLock(() => "connected", root);
    assert.throws(() => withConnectionLock(() => {
        assert.throws(connect, /Another setup/);
        throw Error("Installer failed");
    }, root), /Installer failed/);
    assert.equal(connect(), "connected");
});

function directoryLoader(f, path) {
    rmSync(f.file);
    mkdirSync(f.file);
    writeFileSync(f.backup, "original");
    writeFileSync(join(f.file, "package.json"), JSON.stringify({ name: "discord", main: "index.js" }));
    writeFileSync(join(f.file, "index.js"), "require(" + JSON.stringify(path) + ");\r\n");
}

for (const [name, format] of [["Vencord", "patcher"], ["Equicord", "desktop"],
    ["Equicord", "desktop/patcher.js"], ["Equicord", "directory"]]) {
    test("Windows loader identifies " + name + " and protects its " + format + " build", t => {
        const f = fixture(t, name);
        const patcher = join(f.project.dist, "desktop", "patcher.js");
        if (format === "directory") directoryLoader(f, patcher);
        else if (format === "desktop/patcher.js") f.point(patcher);
        else f.point();

        assert.equal(targetAt(f.location).kind, name);
        assert.throws(() => targetAt(f.location, name === "Vencord" ? "Equicord" : "Vencord"), /different modification/);
        const config = { SW_CLIENT: name, SW_SOURCE: f.root, SW_RUNNING: JSON.stringify([dirname(f.resources)]) };
        assert.throws(() => checkRunning(config), /Quit Discord before changing the build/);
        checkRunning({ ...config, SW_SOURCE: f.root + "-other" });
    });
}

test("a junction above the running checkout cannot bypass the build lock", t => {
    const f = managedFixture(t, "Vencord");
    f.build();
    const alias = join(dirname(f.location), "alias");
    symlinkSync(dirname(f.root), alias, "junction");
    const linked = join(alias, "Vencord");
    const config = { SW_CLIENT: "Vencord", SW_SOURCE: linked, SW_RUNNING: JSON.stringify([f.location]) };
    f.point(f.loader);
    assert.throws(() => checkRunning(config), /Quit Discord before changing the build/);
    f.point(join(linked, "dist", "patcher.js"));
    assert.throws(() => checkRunning({ ...config, SW_SOURCE: f.root }), /Quit Discord before changing the build/);
    rmSync(join(f.root, "dist"), { recursive: true });
    assert.throws(() => checkRunning({ ...config, SW_SOURCE: f.root }), /Quit Discord before changing the build/);
    checkRunning({ ...config, SW_SOURCE: dirname(f.location) });
});

if (process.platform === "win32") test("running checks never resolve a network or device path supplied by a loader", t => {
    const f = fixture(t);
    const canonical = fs.realpathSync.native;
    const attempts = [];
    t.mock.method(fs.realpathSync, "native", path => {
        if (path.startsWith("\\\\")) {
            attempts.push(path);
            throw Error("unexpected lookup");
        }
        return canonical(path);
    });
    for (const path of ["\\\\fixture.invalid\\build\\patcher.js", "\\\\?\\C:\\build\\patcher.js"]) {
        f.point(path);
        assert.throws(() => checkRunning({ SW_CLIENT: "Vencord", SW_SOURCE: f.root,
            SW_RUNNING: JSON.stringify([f.location]) }), /could not be identified/);
    }
    assert.deepEqual(attempts, []);
});

test("Windows loader locks an active Equicord desktop/patcher.js even when only the Discord parent is known", t => {
    const f = fixture(t, "Equicord");
    f.point(join(f.project.dist, "desktop", "patcher.js"));
    const config = { SW_CLIENT: "Equicord", SW_SOURCE: f.root, SW_RUNNING: JSON.stringify([f.location]) };
    assert.throws(() => checkRunning(config), /Quit Discord before changing the build/);
});

for (const format of ["directory", "archive"]) {
    test("Windows loader verifies Equicord " + format + " installs, detects the source and skips redundant repair", t => {
        const f = managedFixture(t, "Equicord");
        f.copy(); f.build();
        const project = inspect(f.root, "Equicord");
        const target = () => targetAt(f.location, "Equicord");
        const patcher = join(f.loader, "patcher.js");
        apply(project, target(), () => {
            if (format === "directory") directoryLoader(f, patcher);
            else f.point(patcher);
            return { status: 0 };
        });
        const result = f.check();
        assert.equal(result.name, "Equicord");
        assert.equal(result.source, "Equicord");
        assert.equal(result.action, "ready");
        apply(project, target(), () => assert.fail("unexpected second application"));
        rmSync(f.renderer);
        assert.equal(f.check().action, "rebuild");
    });
}

test("Windows loader rejects unknown, incomplete and linked directories without running their contents", t => {
    const f = fixture(t, "Equicord");
    const entry = join(f.file, "index.js"), manifest = join(f.file, "package.json");
    const marker = join(f.resources, "executed");
    const reject = expected => {
        assert.throws(() => targetAt(f.location), expected);
        assert.throws(() => checkRunning({ SW_CLIENT: "Vencord", SW_SOURCE: f.root,
            SW_RUNNING: JSON.stringify([f.location]) }), /Quit Discord/);
        assert.ok(!existsSync(marker));
    };
    directoryLoader(f, join(f.project.dist, "desktop", "patcher.js"));
    const original = readFileSync(entry, "utf8");
    for (const invalid of ["// unknown", 'require("./patcher.js")', 'require("/unknown.js")',
        'require("node:fs").writeFileSync(' + JSON.stringify(marker) + ', "ran");' + original,
        original + 'require("other");', " ".repeat(65536) + original]) {
        writeFileSync(entry, invalid);
        reject();
    }
    writeFileSync(entry, original);
    for (const invalid of ["{", "{}", '{"main":"../index.js"}', '{"main":"index.js","type":"module"}']) {
        writeFileSync(manifest, invalid);
        reject(/Unrecognized Discord modification/);
    }
    writeFileSync(manifest, '{"main":"index.js"}');
    const extra = join(f.file, "other.js");
    writeFileSync(extra, "");
    reject();
    rmSync(extra);
    rmSync(f.backup);
    reject();
    writeFileSync(f.backup, "original");
    writeFileSync(f.file + ".tmp", "pending");
    assert.throws(() => targetAt(f.location), /Incomplete/);
    rmSync(f.file + ".tmp");
    assert.equal(targetAt(f.location).kind, "Equicord");
    for (const file of [manifest, entry]) {
        const alias = join(f.resources, "alias");
        linkSync(file, alias);
        reject();
        rmSync(alias);
    }
    const moved = join(f.resources, "moved");
    renameSync(f.file, moved);
    symlinkSync(moved, f.file, "junction");
    reject();
});

test("a running Discord locks its build but unrelated checkouts remain usable", t => {
    const f = managedFixture(t, "Equicord");
    f.copy(); f.build(); f.point(f.loader);
    const config = { SW_CLIENT: "Equicord", SW_SOURCE: f.root, SW_RUNNING: JSON.stringify([f.location]) };
    assert.throws(() => checkRunning(config), /Quit Discord/);
    checkRunning({ ...config, SW_SOURCE: f.plugin });
    const release = acquireLock(f.root, dirname(f.root));
    assert.throws(() => acquireLock(f.root, dirname(f.root)), /Another setup/);
    acquireLock(f.plugin, dirname(f.root))();
    release();
    acquireLock(f.root, dirname(f.root))();
});

if (process.platform === "win32") test("an edit saved while setup waits for a locked file survives", { skip: !fixtureFor("1.3.2-stable") }, t => {
    const f = managedFixture(t, "Vencord");
    f.copy("1.3.2-stable");
    f.build();
    const project = inspect(f.root, "Vencord"), file = join(f.plugin, "diagnostics.ts");
    const rename = fs.renameSync;
    let blocked = false;
    const stub = t.mock.method(fs, "renameSync", (from, to) => {
        if (to !== file || blocked) return rename(from, to);
        blocked = true;
        writeFileSync(file, "local work");
        throw Object.assign(Error("EPERM"), { code: "EPERM" });
    });
    syncBuiltinESMExports();
    try {
        assert.throws(() => replaceAndBuild(project, () => assert.fail("The build must not start"), join(f.root, "backups")),
            /source changed during setup/);
    } finally {
        stub.mock.restore();
        syncBuiltinESMExports();
    }
    assert.ok(blocked);
    assert.equal(readFileSync(file, "utf8"), "local work");
    assert.equal(readFileSync(f.renderer, "utf8"), bundle);
});

test("an edit saved while a client switch waits keeps the original client", t => {
    const f = updateFixture(t, "Vencord");
    assert.throws(() => f.update({ move(from, to) {
        if (from === f.root) writeFileSync(f.other, "local work");
        renameSync(from, to);
    } }), /Previous client restored.*changed during setup/);
    assert.equal(readFileSync(f.other, "utf8"), "local work");
    assert.equal(clientRevision(f.root), f.from);
});

test("an interrupted setup leaves a recoverable lock", t => {
    const f = fixture(t), dir = join(f.root, "locks");
    const first = acquireLock(f.root, dir), file = join(dir, readdirSync(dir)[0]);
    first();
    const hold = (content, age = 0) => {
        writeFileSync(file, content);
        if (age) fs.utimesSync(file, new Date(Date.now() - age), new Date(Date.now() - age));
    };
    // The child has exited, so its process ID is no longer running.
    const dead = childProcess.spawnSync(process.execPath, ["-e", ""]).pid;
    hold(String(dead));
    const release = acquireLock(f.root, dir);
    assert.equal(readFileSync(file, "utf8"), String(process.pid));
    assert.throws(() => acquireLock(f.root, dir), /Another setup/, "The recovered lock is exclusive");
    hold(String(process.ppid));
    release();
    assert.equal(readFileSync(file, "utf8"), String(process.ppid), "Another owner keeps its lock");
    hold(String(process.pid));
    release();
    assert.deepEqual(readdirSync(dir), []);
    hold(String(process.ppid));
    assert.throws(() => acquireLock(f.root, dir), /Another setup/, "A live process keeps its lock");
    assert.equal(readFileSync(file, "utf8"), String(process.ppid));
    hold("");
    assert.throws(() => acquireLock(f.root, dir), /Another setup/, "A new empty lock may still be in progress");
    hold("", 120000);
    acquireLock(f.root, dir)();
    // Only one of two recoveries may proceed.
    hold(String(dead));
    writeFileSync(file + ".recover", String(process.ppid));
    assert.throws(() => acquireLock(f.root, dir), /Another setup/);
    assert.equal(readFileSync(file, "utf8"), String(dead));
});

test("a failed first download never takes the managed name", t => {
    const f = fixture(t), parent = join(f.root, "clients"), root = join(parent, "Vencord");
    const git = target => mkdirSync(join(target, ".git"), { recursive: true });
    const config = { SW_DISCORD: f.location, SW_CLIENT: "Vencord", SW_DETECT: "1" };
    assert.throws(() => clone("Vencord", root, (name, target) => { git(target); throw Error("fetch failed"); }), /fetch failed/);
    assert.deepEqual(readdirSync(parent), []);
    assert.equal(plan(config, parent).action, "install");
    // Earlier installers left this folder behind and then refused to continue.
    git(root);
    assert.ok(unfinishedClone(root));
    assert.equal(plan(config, parent).action, "install");
    assert.equal(newCheckout("Vencord", parent), root);
    const complete = (name, target) => { git(target); writeFileSync(join(target, "package.json"), "{}"); };
    assert.equal(clone("Vencord", root, complete), root);
    assert.ok(existsSync(join(root, "package.json")));
    const [old] = readdirSync(parent).filter(item => item.startsWith("."));
    assert.match(old, /^\.sw-unfinished-Vencord-/);
    assert.ok(existsSync(join(parent, old, ".git")));
    assert.ok(!unfinishedClone(root));
    assert.match(newCheckout("Vencord", parent), /Vencord-\d+$/);
    const linked = join(f.root, "linked"), bare = join(f.root, "bare");
    git(bare);
    symlinkSync(bare, linked, "junction");
    assert.ok(!unfinishedClone(linked), "A linked folder needs the user's decision");
    // Anything besides Git data still needs the user's decision.
    rmSync(join(root, "package.json"));
    writeFileSync(join(root, "notes.txt"), "mine");
    assert.throws(() => plan(config, parent), /incomplete or linked/);
});

if (process.platform === "win32") test("a briefly open file does not discard a finished folder", t => {
    const f = fixture(t), from = join(f.root, "from"), to = join(f.root, "to");
    mkdirSync(from);
    writeFileSync(join(from, "file.txt"), "new");
    const ready = join(f.root, "ready");
    const holder = childProcess.spawn(process.execPath, ["-e",
        `const fs=require("fs");fs.openSync(${JSON.stringify(join(from, "file.txt"))},"r");fs.writeFileSync(${JSON.stringify(ready)},"");setTimeout(()=>{},1200)`]);
    t.after(() => holder.kill());
    while (!existsSync(ready)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    assert.throws(() => renameSync(from, to), { code: "EPERM" });
    moveFolder(from, to);
    assert.equal(readFileSync(join(to, "file.txt"), "utf8"), "new");
    const start = Date.now();
    mkdirSync(from);
    assert.throws(() => moveFolder(from, to));
    assert.ok(Date.now() - start < 1000, "A real collision fails immediately");
});

// Run the worker as the launcher does, with an isolated profile.
function runWorker(f, env) {
    const home = join(f.root, "Test User");
    mkdirSync(home, { recursive: true });
    return childProcess.spawnSync(process.execPath, [fileURLToPath(new URL("./worker.mjs", import.meta.url))], {
        env: { ...process.env, HOME: home, LOCALAPPDATA: home, SW_ACTION: "auto", SW_REVIEW: "0", SW_DETECT: "0",
            SW_SOURCE: "", SW_RUNNING: "[]", SW_DISCORD: f.location, SW_CLIENT: "Vencord", ...env },
        encoding: "utf8", timeout: 30000
    });
}
test("setup without Node.js asks for a rescan when Discord uses the other client", t => {
    const f = fixture(t, "Equicord");
    f.point();
    const before = readFileSync(f.file, "utf8");
    const result = runWorker(f, { SW_PLAN: "prepare" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Discord is using Equicord/);
    assert.match(result.stderr, /Next step: Click Rescan/);
    assert.doesNotMatch(result.stdout + result.stderr, /Remove it|SWPHASE\|download/);
    assert.equal(readFileSync(f.file, "utf8"), before);
});
if (process.platform === "win32") test("setup checks real Discord folder permissions before downloading", t => {
    const f = fixture(t);
    const account = process.env.USERDOMAIN + "\\" + process.env.USERNAME;
    const acl = (...args) => execFileSync("icacls.exe", [f.resources, ...args], { stdio: "ignore" });
    acl("/deny", account + ":(WD)");
    t.after(() => { if (existsSync(f.resources)) acl("/remove:d", account); });
    fs.accessSync(f.resources, fs.constants.W_OK);
    const result = runWorker(f, { SW_ACTION: "install" });
    acl("/remove:d", account);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /SWHELP\|permission/);
    assert.doesNotMatch(result.stdout, /SWPHASE\|download/);
    assert.deepEqual(readdirSync(f.resources), ["app.asar"]);
});

test("a reclassified preview stays retired and a no-op rebuild fails", {skip:!preview}, t => {
    const f = updateFixture(t,"Vencord");
    f.copy("1.1.1-test"); f.build();
    writeFileSync(f.renderer,bundle.replace("1.3.4","1.1.1"));
    f.update();
    const path = join(f.parent, readdirSync(f.parent).find(name => name.startsWith(".sw-")), "snapshot.json");
    const saved = JSON.parse(readFileSync(path,"utf8"));
    assert.equal(saved.plugin, "1.1.1-test");
    writeFileSync(path, JSON.stringify({ ...saved, plugin: "1.1.1" }));
    assert.equal(verifyRetired(f, "Vencord").plugin, "1.1.1-test");
    assert.throws(() => replaceAndBuild(inspect(f.root,"Vencord"), () => {}, join(f.parent,"backups")), /restored/);
});

test("Test Build 4 upgrades only with the exact five files including the native helper", () => {
    const files = new Map([
        ["index.ts","10f2486c87367a0b457217cabffdd09cfd1bdc404aeb5c0ab73161430afcbe28"],
        ["ui.tsx","0bbbff1c7fd7ac5bcf71218a1ed772daf1625944330bba72a1cf0507aee33180"],
        ["layout.ts","5597fbeefaae5a5cd6a2f7ada8fc770acb72c6edd5a2584b4d3c9464c803cd1f"],
        ["style.css","5a1bd0fd37d487202f630cf8e71a004eaaddb3798126cd72f84ca0357439fc18"],
        ["native.ts","421d5d830e06fa4d5491cf373f7d53af34fd3b8caf24423103babeff24c0a7ba"]
    ]);
    assert.equal(installedVersion(files),"1.1.1-test");
    files.delete("native.ts");
    assert.equal(installedVersion(files),"Older or incomplete");
});


test("Test Build 5 with camera support upgrades only with the original files", () => {
    const files = new Map([
        ["index.ts","2e2cabd8f9fca77ff52efadb1add33d1b8fe20286a0bf81037c0300f62af1ba9"],
        ["layout.ts","a112e736fa86299400c501f1e5fc0bba5dc5a3d49e1d0fba0f04a1e3942e34f9"],
        ["native.ts","173863d9366af94a32501c0c05c13951fbda37d4c52894b42502a82ea00cf850"],
        ["style.css","c9b44fe0cf3804503e8392212bd2dc8f962045b96b17df2d27c0dcf33deda0ef"],
        ["ui.tsx","4e4499eb3fa2be0db771154be55c23d5db1e412419657bd96e8537e964130784"]
    ]);
    assert.equal(installedVersion(files),"1.1.1-test");
    files.set("ui.tsx","modified");
    assert.equal(installedVersion(files),"Older or incomplete");
});


test("renderer and patcher must agree about native StreamWindows splits", t => {
    const { project: { dist } } = fixture(t);
    const renderer = rendererPath("Vencord", dist);
    const helper = join(dirname(renderer), "patcher.js");
    const original = readFileSync(helper, "utf8");
    const flag = " supportsStreamWindowSplit";
    verifyRenderer("Vencord", dist);
    writeFileSync(renderer, bundle + flag);
    assert.throws(() => verifyRenderer("Vencord", dist), /Unexpected/);
    writeFileSync(helper, original + flag);
    verifyRenderer("Vencord", dist);
    writeFileSync(renderer, bundle);
    assert.throws(() => verifyRenderer("Vencord", dist), /Unexpected/);
});

test("v1.1.1 upgrades intact Test Build 6 sources and rejects mixed release bundles", t => {
    const files = new Map([
        ["index.ts", "d5a51358781b82ccdf45ff190370cba756ac01b29e1cd6f19aa0cb465f6e1937"],
        ["layout.ts", "a112e736fa86299400c501f1e5fc0bba5dc5a3d49e1d0fba0f04a1e3942e34f9"],
        ["native.ts", "2f8b07b1564fec9011e67031050a2a52b1ae2e352a29e6ccb709c32b95b40161"],
        ["style.css", "c9b44fe0cf3804503e8392212bd2dc8f962045b96b17df2d27c0dcf33deda0ef"],
        ["ui.tsx", "55f3ccc8ec6e2cc4350d79bd54d8dbb8826e4ec91b69518cb66514a6059d13ea"]
    ]);
    assert.equal(installedVersion(files), "1.1.1-test");
    files.set("native.ts", "modified");
    assert.equal(installedVersion(files), "Older or incomplete");
    const { project: { dist } } = fixture(t);
    const renderer = rendererPath("Vencord", dist);
    const helper = join(dirname(renderer), "patcher.js");
    verifyRenderer("Vencord", dist);
    writeFileSync(helper, "SW_NATIVE_111_6");
    assert.throws(() => verifyRenderer("Vencord", dist), /Unexpected/);
    writeFileSync(helper, nativeMarker);
    writeFileSync(renderer, bundle.replace(rendererMarker, "SW_RENDERER_111_6"));
    assert.throws(() => verifyRenderer("Vencord", dist), /Unexpected/);
});

for (const name of ["Vencord","Equicord"]) {
    test(name+" protects the running app version even after another version is staged", t=>{
        const f=managedFixture(t,name);
        f.copy(); f.build(); f.point(f.loader);
        const newer=join(f.location,"app-1.0.2","resources");
        mkdirSync(newer,{recursive:true}); writeFileSync(join(newer,"app.asar"),"new");
        const config={SW_CLIENT:name,SW_SOURCE:f.root,SW_RUNNING:JSON.stringify([dirname(f.resources)])};
        assert.throws(()=>checkRunning(config),/Quit Discord/);
        checkRunning({...config,SW_SOURCE:f.plugin});
    });
    test(name+" refuses incomplete or mixed current plugin folders", t=>{
        const f=managedFixture(t,name);
        f.copy(); rmSync(join(f.plugin,"native.ts"));
        assert.throws(f.check,/incomplete/i);
        f.copy(); writeFileSync(join(f.plugin,"other.ts"),"local");
        assert.throws(f.check,/unexpected/i);
    });
    test(name+" restores a failed build when quarantine cannot cross volumes", t=>{
        const f=managedFixture(t,name);
        f.copy(); f.build(); f.point(f.loader);
        const project=inspect(f.root,name);
        let attempted=false;
        const move=()=>{attempted=true;throw Object.assign(Error("cross-device"),{code:"EXDEV"});};
        assert.throws(()=>replaceAndBuild(project,()=>{throw Error("broken");},join(f.root,"backups"),false,false,move),/restored/);
        assert.ok(attempted); assert.equal(f.check().action,"ready");
    });
}

for (const name of ["Vencord","Equicord"]) test(name+" updates and retires the v1.1.1 renderer and desktop helper together",
    {skip:!fixtureFor("1.1.1")},t=>{
        const f=updateFixture(t,name);
        f.copy("1.1.1");
        const helper=join(dirname(f.renderer),"patcher.js");
        writeFileSync(f.renderer,releasedBundle("1.1.1"));
        assert.throws(()=>reviewClient(f.root,name,f.parent,()=>f.revision),/Unexpected StreamWindows version/);
        writeFileSync(helper,"SW_NATIVE_111_RELEASE");
        f.update();
        assert.equal(f.check().version,"1.3.4");
        const retired = verifyRetired(f, name);
        assert.equal(retired.plugin,"1.1.1");
        const renderer = rendererPath(name, retired.dist);
        assert.equal(readFileSync(join(dirname(renderer),"patcher.js"),"utf8"),"SW_NATIVE_111_RELEASE");
        assert.match(readFileSync(renderer,"utf8"),/SW_RENDERER_111_RELEASE/);
    });

for(const name of ["Vencord","Equicord"])test(name+" checks the running loader even during an incomplete update",t=>{
    const f=managedFixture(t,name);f.copy();f.build();f.point(f.loader);
    const config={SW_CLIENT:name,SW_SOURCE:f.root,SW_RUNNING:JSON.stringify([dirname(f.resources)])};
    writeFileSync(join(f.resources,"app.asar.tmp"),"pending");
    assert.throws(()=>checkRunning(config),/Quit Discord/);
    checkRunning({...config,SW_SOURCE:f.plugin});
    writeFileSync(join(f.resources,"app.asar"),"unknown");
    assert.throws(()=>checkRunning(config),/Quit Discord/);
});

test("the installer manifest matches the exact plugin file set",()=>{
    assert.deepEqual([...pluginFiles].sort(),readdirSync(new URL("../streamWindows/",import.meta.url)).sort());
});
// Replay the original three-pixel border without requiring a Windows desktop in CI.
test("the Windows app icon contains a full-color frame at each title bar and taskbar size", () => {
    const icon = readFileSync(new URL("icons/StreamWindows.ico", import.meta.url));
    const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
    assert.equal(icon.readUInt16LE(2), 1);
    assert.equal(icon.readUInt16LE(4), sizes.length);
    for (const [index, size] of sizes.entries()) {
        const entry = 6 + index * 16;
        assert.equal(icon[entry] || 256, size);
        assert.equal(icon[entry + 1], icon[entry]);
        assert.equal(icon.readUInt16LE(entry + 6), 32);
        const start = icon.readUInt32LE(entry + 12), end = start + icon.readUInt32LE(entry + 8);
        const frame = icon.subarray(start, end);
        assert.ok(end <= icon.length);
        assert.equal(frame.toString("ascii", 1, 4), "PNG");
        assert.equal(frame.readUInt32BE(16), size);
        assert.equal(frame.readUInt32BE(20), size);
    }
});

test("installer previews exclude invisible window margins and opaque black edges", async () => {
    const { checkFrame } = await import("./windows/preview.mjs");
    const visible = [712, 466];
    const edges = [0x77646464, 0x77646464, 0x88585858];
    const black = 0xff000000;
    assert.throws(() => checkFrame([716, 468], visible, [black, black, black]), /visible bounds/);
    assert.throws(() => checkFrame(visible, visible, [NaN, ...edges.slice(1)]), /samples/);
    for (let i = 0; i < edges.length; i++) {
        assert.throws(() => checkFrame(visible, visible, edges.with(i, black)), /black edge/);
    }
    checkFrame(visible, visible, edges);
    checkFrame([1068, 998], [1068, 998], edges);
});

test("the Windows EXE and preview opt into the same per-monitor DPI handling", () => {
    const source = file => readFileSync(new URL("./windows/" + file, import.meta.url), "utf8");
    assert.match(source("package.cmd"), /\/win32manifest:native\\windows\\Installer\.manifest/i);
    assert.match(source("preview.mjs"), /\/win32manifest:.*Installer\.manifest/i);
    assert.match(source("Installer.manifest"), /<dpiAwareness\b[^>]*>PerMonitorV2\b/);
});

if (process.platform === "win32") {
    test("illustrated setup keeps update actions and advice clear through DPI and compact transitions", async t => {
        const { compilePreview, installerFixture } = await import("./windows/preview.mjs");
        const root = mkdtempSync(join(tmpdir(), "StreamWindows artwork "));
        t.after(() => rmSync(root, { recursive: true, force: true }));
        const target = fixture(t);
        const advice = ["Equicord", "Vencord"].map(name =>
            plan({ SW_CLIENT: name, SW_DISCORD: target.location }, root).message);
        const source = join(root, "Form.cs"), probe = join(root, "Update.cs"), exe = join(root, "Update.exe");
        writeFileSync(source, installerFixture());
        writeFileSync(probe, `
            using System;
            using System.Drawing;
            using System.Windows.Forms;
            sealed partial class Installer {
                static int previewLight;
                [STAThread] static void Main() {
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
                    foreach(int theme in new[]{1,0}) {
                        previewLight=theme;
                        using(var f=new Installer(false)) {
                            f.ShowInTaskbar=false;
                            f.Opacity=0;
                            f.Show();
                            f.probing=true;
                            f.SetBusy(true);
                            f.log.Text="SWPLAN|update|Equicord|Equicord|1.2.11-stable||detected";
                            f.ShowPlan();
                            f.SetBusy(false);
                            f.probing=false;
                            f.Changed();
                            f.CheckUpdate();
                            foreach(int scale in new[]{96,120,144,168,192,96}) {
                                f.MaximumSize=scale>=168 ? new Size(1100,660) : Size.Empty;
                                f.ApplyDpi(scale);
                                f.CheckUpdate();
                            }
                        }
                    }
                }
                void CheckUpdate() {
                    string update=advice.Text;
                    foreach(string text in new[]{${advice.map(text => JSON.stringify(text)).join(",")}}) {
                        advice.Text=text;
                        if(advice.GetPreferredSize(new Size(advice.Width,0)).Height>advice.Height)
                            throw new Exception("Install advice clipped at "+dpi);
                    }
                    advice.Text=update;
                    if(!status.Text.Contains("Update") || !advice.Text.Contains("back up") ||
                        !values[0].Text.Contains("1.2.11") || !start.Visible || !start.Enabled)
                        throw new Exception("Update context lost at "+dpi);
                    if(!Contrast && !compactLayout) {
                        var modes=Rectangle.Union(standardMode.Bounds,advancedMode.Bounds);
                        if(modes.Top<=sheet.Bottom || modes.Right>=start.Left || modes.Left<=updates.Right)
                            throw new Exception("Mode selector must fit between update actions");
                        if(status.Right>=sheet.Right-ScaleX(200) || advice.Right>=sheet.Right-ScaleX(200))
                            throw new Exception("Artwork overlaps the update text");
                        using(var bitmap=new Bitmap(content.Width,content.Height))
                        using(var g=Graphics.FromImage(bitmap))
                        using(var paint=new PaintEventArgs(g,content.ClientRectangle)) {
                            DrawFrame(this,paint);
                            var colors=new System.Collections.Generic.HashSet<int>();
                            for(int x=sheet.Right-ScaleX(190);x<sheet.Right;x+=3)
                                for(int y=ScaleX(20);y<sheet.Top;y+=3)
                                    colors.Add(bitmap.GetPixel(x,y).ToArgb());
                            if(colors.Count<40) throw new Exception("Missing header illustration");
                        }
                    } else if(advancedMode.Right>content.Width || advancedMode.Bottom>=status.Top)
                        throw new Exception("Compact selector is clipped");
                }
            }`);
        compilePreview(exe, source, probe);
        execFileSync(exe, [], { cwd: root, windowsHide: true, timeout: 30000 });
    });

    test("Repair keeps Check for updates visible and usable in both themes after a busy cycle", async t => {
        const { compilePreview, installerFixture } = await import("./windows/preview.mjs");
        const root = mkdtempSync(join(tmpdir(), "StreamWindows repair footer "));
        t.after(() => rmSync(root, { recursive: true, force: true }));
        const source = join(root, "Form.cs"), probe = join(root, "Footer.cs"), exe = join(root, "Footer.exe");
        writeFileSync(source, installerFixture());
        writeFileSync(probe, `
            using System;
            using System.Drawing;
            using System.Windows.Forms;
            sealed partial class Installer {
                static int previewLight;
                [STAThread] static void Main() {
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
                    foreach(int theme in new[]{1,0}) {
                        previewLight=theme;
                        using(var f=new Installer(false)) {
                            f.ShowInTaskbar=false;
                            f.Opacity=0;
                            f.MaximumSize=new Size(1280,672);
                            f.Show(); // Visible on a child also depends on the form.
                            f.Finished(21);
                            foreach(int dpi in new[]{96,120,144,168,192,96}) {
                                f.ApplyDpi(dpi);
                                foreach(bool expanded in new[]{true,false}) {
                                    f.ShowDetails(expanded);
                                    f.Changed();
                                    f.CheckFooter();
                                    f.SetBusy(true);
                                    if(f.updates.Visible) throw new Exception("Update check shown during work");
                                    f.SetBusy(false);
                                    f.CheckFooter();
                                }
                            }
                        }
                    }
                }
                void CheckFooter() {
                    if(!updates.Visible || !updates.Enabled || !details.Visible || !start.Visible ||
                        start.Text!="Repair connection" || !ClientRectangle.Contains(updates.Bounds) ||
                        updates.Bounds.IntersectsWith(details.Bounds) || updates.Bounds.IntersectsWith(start.Bounds))
                        throw new Exception("Repair footer unavailable at "+dpi+" DPI");
                }
            }`);
        compilePreview(exe, source, probe);
        execFileSync(exe, [], { cwd: root, windowsHide: true, timeout: 30000 });
    });

    test("repeated DPI suggested bounds keep Windows installer fonts usable in both themes", async t => {
        const { compilePreview, installerFixture } = await import("./windows/preview.mjs");
        const root = mkdtempSync(join(tmpdir(), "StreamWindows DPI "));
        t.after(() => rmSync(root, { recursive: true, force: true }));
        const source = join(root, "Form.cs"), probe = join(root, "Dpi.cs"), exe = join(root, "Dpi.exe");
        writeFileSync(source, installerFixture());
        writeFileSync(probe, `
            using System;
            using System.Drawing;
            using System.Windows.Forms;
            sealed partial class Installer {
                static int previewLight;
                [STAThread] static int Main() {
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    if(Local!=Application.StartupPath) return 2;
                    foreach(int theme in new[]{1,0}) {
                        previewLight=theme;
                        using(var f=new Installer(false))
                        using(var g=f.CreateGraphics()) {
                            foreach(int dpi in new[]{96,97,120,144,168,192,96}) {
                                f.ApplyDpi(dpi);
                                f.ApplyDpi(dpi);
                                int width=Measure(g,f.start.Text,f.start.Font);
                                var bounds=f.Bounds;
                                bounds.Offset(3,2);
                                f.ApplyDpi(dpi,bounds);
                                if(f.Location!=bounds.Location || f.start.Font.GetHeight(g)<=0 ||
                                    f.status.Font.GetHeight(g)<=0 || width<=0 || Measure(g,f.start.Text,f.start.Font)!=width)
                                    throw new Exception("Invalid form after repeated DPI "+dpi);
                            }
                        }
                    }
                    return 0;
                }
            }`);
        compilePreview(exe, source, probe);
        execFileSync(exe, [], { cwd: root, windowsHide: true, timeout: 30000 });
    });

    test("the Windows installer can test every DPI on a small build desktop", t => {
        const root = mkdtempSync(join(tmpdir(), "StreamWindows small desktop "));
        t.after(() => rmSync(root, { recursive: true, force: true }));
        const repo = fileURLToPath(new URL("..", import.meta.url));
        for (const file of ["native/windows/package.cmd", "native/windows/Installer.manifest", "native/icons/StreamWindows.ico",
            "Setup.cmd", "installer.mjs", "native/worker.mjs", "plugin-files.txt", ...pluginFiles.map(name => "streamWindows/" + name)]) {
            mkdirSync(dirname(join(root, file)), { recursive: true });
            copyFileSync(join(repo, file), join(root, file));
        }
        // Cap the actual window, including its frame, without changing desktop
        // settings. Check the Update action before running the repair smoke test.
        const file = "native/windows/Installer.cs";
        const source = readFileSync(join(repo, file), "utf8");
        const limited = source.replace("else SmokeTest();", `else {
            // Create the whole handle chain without showing the installer.
            var handles=new[]{Handle,viewport.Handle,content.Handle};
            log.Text="SWPLAN|update|Equicord|Equicord|1.1.4-stable|Back up and update.|detected";
            ShowPlan(); Changed();
            foreach(var limit in new[]{new Size(1280,672),new Size(1024,672),new Size(800,600)}) {
                MaximumSize=limit;
                foreach(int scale in new[]{192,168,144,120,96,192,96}) {
                    ApplyDpi(scale);
                    foreach(bool show in new[]{false,true,false}) {
                        ShowDetails(show);
                        if(!start.Text.StartsWith("Update") || !ClientRectangle.Contains(start.Bounds) ||
                            !ClientRectangle.Contains(details.Bounds) || !ClientRectangle.Contains(updates.Bounds) ||
                            working.Bounds!=start.Bounds || updates.Bounds.IntersectsWith(start.Bounds) ||
                            details.Bounds.IntersectsWith(updates.Bounds) || Width>limit.Width || Height>limit.Height)
                            throw new InvalidOperationException("Update controls clipped at "+scale+" DPI on "+limit);
                        if(compactLayout) {
                            var button=start.Bounds;
                            // MaximumSize cannot enlarge a 1024-wide build desktop.
                            // Exercise the 1280-wide layout on the hidden panel, then
                            // test scrolling and the pinned buttons at the real size.
                            var actual=viewport.Size;
                            int wide=Math.Min(ScaleX(710),1280-(Width-ClientSize.Width));
                            if(actual.Width<wide) FitContent(new Size(wide,actual.Height),content.Height);
                            if(viewport.HorizontalScroll.Visible || content.Left!=0 ||
                                content.Width>viewport.ClientSize.Width || advancedMode.Right>content.Width ||
                                sheet.Right>content.Width || rescan.Right>sheet.Width || detected.Right>rescan.Left ||
                                source.Right>choose.Left || discord.Right>locate.Left || choose.Right>sheet.Width ||
                                locate.Right>sheet.Width || showApp.Right>sheet.Width || showSource.Right>sheet.Width ||
                                pathLabel.Right>copySource.Left || copySource.Right>sheet.Width ||
                                history.Right>scanResult.Left || scanResult.Right>git.Left || git.Right>openLog.Left ||
                                openLog.Right>content.Width || log.Right>logFrame.Right || logFrame.Right>content.Width ||
                                progress.Bounds!=sheet.Bounds || progressTarget.Right>progress.Width ||
                                values[1].Right>showApp.Left || values[2].Right>showSource.Left || status.Right!=sheet.Right)
                                throw new InvalidOperationException("Compact controls require horizontal scrolling at "+scale+
                                    " DPI on "+limit+" content "+content.Bounds+" viewport "+viewport.ClientSize);
                            if(viewport.Size!=actual) FitContent(actual,content.Height);
                            if(scale==192 && limit.Width<=1024 && !viewport.HorizontalScroll.Visible)
                                throw new InvalidOperationException("Narrow fallback missing on "+limit);
                            // Exercise the scrollbars directly while the window is hidden.
                            if(viewport.HorizontalScroll.Visible) viewport.HorizontalScroll.Value=viewport.HorizontalScroll.Maximum;
                            if(viewport.VerticalScroll.Visible) viewport.VerticalScroll.Value=viewport.VerticalScroll.Maximum;
                            int bottom=show?logFrame.Bottom:sheet.Bottom;
                            if(content.Left+sheet.Right>viewport.ClientSize.Width || content.Top+bottom>viewport.ClientSize.Height ||
                                start.Bounds!=button || start.Top<viewport.Bottom)
                                throw new InvalidOperationException("Unreachable installer content at "+scale+" DPI on "+limit+
                                    " panel "+content.Bounds+" area "+viewport.ClientSize+" scroll "+viewport.AutoScrollPosition+
                                    " extent "+viewport.DisplayRectangle+" button "+button);
                            viewport.HorizontalScroll.Value=viewport.VerticalScroll.Value=0;
                        }
                    }
                    if(limit.Width==1280 && scale==192) {
                        var full=new[]{sheet.Bounds,source.Bounds,advancedMode.Bounds,openLog.Bounds};
                        bool scroll=viewport.HorizontalScroll.Visible;
                        MaximumSize=new Size(800,600);
                        SizeToContent();
                        if(!viewport.HorizontalScroll.Visible) throw new InvalidOperationException("Narrow fallback missing.");
                        MaximumSize=limit;
                        SizeToContent();
                        if(viewport.HorizontalScroll.Visible!=scroll || content.Left!=0 ||
                            !full.SequenceEqual(new[]{sheet.Bounds,source.Bounds,advancedMode.Bounds,openLog.Bounds}))
                            throw new InvalidOperationException("Compact layout drifted at the same DPI.");
                    }
                }
            }
            SmokeTest();
        }`);
        assert.notEqual(limited, source, "Update the small desktop fixture");
        // The GUI executable has no stderr when launched by package.cmd.
        writeFileSync(join(root, file), limited.replace("Console.Error.WriteLine(ex.Message);",
            'File.WriteAllText(Path.Combine(Application.StartupPath,"smoke-error.txt"),ex.ToString());'));
        try {
            execFileSync(process.env.ComSpec, ["/d", "/c", "native\\windows\\package.cmd"], {
                cwd: root, windowsHide: true, timeout: 60000
            });
        } catch (error) {
            const report = join(root, "dist", "smoke-error.txt");
            if (existsSync(report)) assert.fail(readFileSync(report, "utf8"));
            throw error;
        }
    });
}

test("Windows text renders at the monitor DPI without stretching the client bitmap", async () => {
    const { checkRaster } = await import("./windows/preview.mjs");
    for (const [dpi, width, titleHeight] of [[96, 710, 25], [120, 888, 31], [144, 1065, 38], [168, 1243, 44], [192, 1420, 50]]) {
        checkRaster(dpi, width, width, titleHeight);
        if (dpi === 96) continue;
        assert.throws(() => checkRaster(dpi, 710, width, 25), /stretched/);
        assert.throws(() => checkRaster(dpi, 710, 710, 25), /client width/);
        assert.throws(() => checkRaster(dpi, width, width, 25), /font/);
    }
});

test("the expanded repair divider moves one logical row and returns on collapse", async () => {
    const { checkDividers } = await import("./windows/preview.mjs");
    for (const [scale, regular, repair] of [[100, 370, 371], [125, 463, 464], [150, 555, 557], [175, 648, 649], [200, 740, 742]]) {
        assert.throws(() => checkDividers(scale, regular, regular, regular), /repair divider/);
        assert.throws(() => checkDividers(scale, regular, repair, repair), /collapsed divider/);
        checkDividers(scale, regular, repair, regular);
    }
});

test("Windows installer distinguishes installation, progress, recovery and success", () => {
    const ui = readFileSync(new URL("windows/Installer.cs", import.meta.url), "utf8");
    for (const label of ["Detected", "Managed", "Included in this installer", "What stays",
        "Show full source path", "Checks", "Connecting…", "Verified", "Connection",
        "Verification failed", "Connected", "Default shortcut after enabling"]) {
        assert.ok(ui.includes('"' + label + '"'), "Missing distinct field or status label " + label);
    }
    for (const phase of ["runtime", "checks", "download", "dependencies", "build", "verify", "connect", "switch", "restore"]) {
        assert.ok(ui.includes('"' + phase + '"'), "Missing worker phase " + phase);
    }
});

const releaseFile = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Windows-only setup no longer ships alternative launchers or native tools", () => {
    for (const path of ["Setup.command", "Build Mac Installer.command", "native/mac/Installer.swift", "native/mac/Info.plist",
        "native/mac/package.sh", "native/mac/test-package.sh", "native/simulate.py", "native/icons/StreamWindows.icns", "scripts/retry-native.mjs"]) {
        assert.equal(existsSync(new URL("../" + path, import.meta.url)), false, path);
    }
    assert.doesNotMatch(releaseFile("native/worker.mjs"), /darwin|Discord\.app|App Management/);
    assert.doesNotMatch(releaseFile("installer.mjs"), /darwin|Setup\.command|Command\+Q/);
});

test("Windows CI uses one complete history and the same upgrade suite as local checks", () => {
    const workflow = releaseFile(".github/workflows/native.yml");
    assert.equal(workflow.match(/uses: actions\/checkout@/g)?.length, 1);
    assert.match(workflow, /fetch-depth: 0\b/);
    assert.match(workflow, /run: node scripts\/check\.mjs\s*\n/);
    assert.doesNotMatch(workflow, /STREAMWINDOWS_RELEASE\d+|sparse-checkout:/);
});

test("Windows-only packaging checks the exact downloaded EXE against the smoke-tested file", () => {
    const build = releaseFile(".github/workflows/native.yml");
    assert.doesNotMatch(build, /macos|\.zip|:\s*write\b/i);
    assert.equal(existsSync(new URL("../.github/workflows/retry-native.yml", import.meta.url)), false);
    assert.match(build, /runs-on: windows-latest/);
    assert.match(build, /--smoke-test/);
    assert.match(build, /Get-FileHash -LiteralPath \$exe\.FullName -Algorithm SHA256/);
    assert.match(build, /sha256: \$\{\{ steps\.smoke\.outputs\.sha256 \}\}/);
    assert.match(build, /needs: windows\b/);
    assert.equal(build.match(/name: StreamWindows-Windows\b/g)?.length, 2);
    assert.match(build, /EXPECTED_SHA256: \$\{\{ needs\.windows\.outputs\.sha256 \}\}/);
    assert.match(build, /sha256sum --check --strict SHA256SUMS\.txt/);
});

test("Windows-only publication requires both checks on the pinned source and exactly two assets", () => {
    const publish = releaseFile(".github/workflows/release.yml");
    assert.doesNotMatch(publish, /macos|\.zip/i);
    assert.ok(publish.includes("paths: [releases/v1.3.4.md]"));
    assert.ok(publish.includes("git rev-parse HEAD^"));
    for (const pin of ["TESTED_SHA", "NATIVE_RUN", "CLIENT_RUN", "WINDOWS_SHA256"])
        assert.ok(publish.includes(pin + ":?"), "Publication must fail if " + pin + " is absent");
    for (const name of ["Client compatibility", "Standalone installers"])
        assert.ok(publish.includes("|success|feature/standalone-installers|" + name));
    assert.ok(publish.includes("--name StreamWindows-Windows"));
    assert.ok(publish.includes("StreamWindows-1.3.4-Windows.exe"));
    assert.ok(publish.includes("false|false|2"));
    assert.equal(publish.match(/sha256sum --check --strict SHA256SUMS\.txt/g)?.length, 2);
});

test("Windows-only setup describes one download, both clients and a matching PowerShell checksum", () => {
    for (const path of ["START-HERE.txt", "README.md", "docs/setup.md", "docs/development.md", "native/TESTING.md"]) {
        const text = releaseFile(path);
        assert.doesNotMatch(text, /-macOS-.*\.zip|Build Mac Installer\.command|macos-\d+|bash Setup\.command/i, path);
    }
    const guide = releaseFile("docs/setup.md");
    assert.ok(guide.includes("Get-FileHash -Algorithm SHA256"));
    assert.ok(guide.includes("StreamWindows-1.3.4-Windows.exe"));
    assert.ok(guide.includes("Vencord") && guide.includes("Equicord"));
    assert.match(releaseFile("README.md"), /Windows.only/i);
    assert.match(releaseFile(".github/workflows/compatibility.yml"), /client: \[Vencord, Equicord\]/);
});

test("v1.3.4 Windows metadata, filename and launcher match the plugin release", () => {
    const old = new Set(Object.keys(upgrades).map(v => v.split("-")[0]));
    old.delete("1.3.4"); // A preview can share the current version.
    for (const path of ["Setup.cmd", "native/windows/Installer.cs", "native/windows/package.cmd",
        "START-HERE.txt", ".github/workflows/native.yml"]) {
        const text = releaseFile(path);
        assert.match(text, /1\.3\.4\b/, path);
        // Only the explicit rollback target may name the stable fallback.
        const metadata = path === "native/windows/Installer.cs" ? text.replace('const string RollbackVersion = "1.3.0";', "") : text;
        for (const version of metadata.match(/\d+\.\d+\.\d+\b/g) ?? []) {
            // The installer's update smoke test simulates this older build.
            if (path === "native/windows/Installer.cs" && version === "1.1.4") continue;
            assert.ok(!old.has(version), path + " still references " + version);
        }
    }
    assert.match(releaseFile("native/windows/Installer.cs"), /AssemblyVersion\("1\.3\.4\.0"\)/);
    assert.ok(releaseFile("native/windows/package.cmd").includes("StreamWindows-1.3.4-Windows.exe"));
});

for (const name of ["Vencord", "Equicord"]) {
    test(name + " rejects a longer version with otherwise valid 1.2.1 snapshot markers", t => {
        const f = managedFixture(t, name);
        f.build();
        const dist = join(f.root, "dist");
        writeFileSync(join(dirname(f.renderer), "patcher.js"), "SW_NATIVE_121_RELEASE");
        const renderer = releasedBundle("1.2.1");
        writeFileSync(f.renderer, renderer);
        verifyRenderer(name, dist, "snapshot121");
        for (const version of ["1.2.10", "1.2.1.0"]) {
            writeFileSync(f.renderer, renderer.replace("1.2.1", version));
            assert.throws(() => verifyRenderer(name, dist, "snapshot121"), /Unexpected StreamWindows version/, version);
        }
    });

    test(name + " rejects mixed v1.2.7 and v1.3.4 bundles and the unpublished v1.2.7 build", t => {
        const f = managedFixture(t, name);
        f.copy(); f.build();
        const dist = join(f.root, "dist");
        const helper = join(dirname(f.renderer), "patcher.js");
        for (const [renderer, native] of [
            [bundle127, nativeMarker], [bundle, "SW_NATIVE_127_RELEASE"],
            [bundle127, "SW_NATIVE_127_DEV"], [dev127, "SW_NATIVE_127_RELEASE"],
            [dev127, "SW_NATIVE_127_DEV"], [dev127, nativeMarker], [bundle, "SW_NATIVE_127_DEV"],
            [bundle.replace("1.3.4", "1.2.7"), nativeMarker],
            [bundle127.replace("1.2.7", "1.3.4"), "SW_NATIVE_127_RELEASE"]
        ]) {
            writeFileSync(f.renderer, renderer);
            writeFileSync(helper, native);
            for (const action of ["install", "snapshot127"])
                assert.throws(() => verifyRenderer(name, dist, action), /Unexpected StreamWindows version/);
        }
    });

    test(name + " refuses mixed v1.2.6, v1.2.7 and v1.3.4 bundles for installs and restores", t => {
        const f = managedFixture(t, name);
        f.copy(); f.build();
        const dist = join(f.root, "dist");
        const helper = join(dirname(f.renderer), "patcher.js");
        for (const [renderer, native] of [
            [bundle126, "SW_NATIVE_127_RELEASE"], [bundle127, "SW_NATIVE_126_RELEASE"],
            [bundle126, "SW_NATIVE_127_DEV"], [dev127, "SW_NATIVE_126_RELEASE"],
            [bundle126, nativeMarker], [bundle, "SW_NATIVE_126_RELEASE"]
        ]) {
            writeFileSync(f.renderer, renderer);
            writeFileSync(helper, native);
            assert.throws(() => verifyRenderer(name, dist), /Unexpected StreamWindows version/);
            assert.throws(() => verifyRenderer(name, dist, "snapshot126"), /Unexpected StreamWindows version/);
            assert.throws(() => verifyRenderer(name, dist, "snapshot127"), /Unexpected StreamWindows version/);
        }
    });

    for (const [label, fixture] of Object.entries(releaseFixtures)) {
        const version = label.split("-")[0];
        const id = version.replaceAll(".", "");
        // These releases share controls with their respective candidates.
        const suffix = id === "133" ? "_6" : ["131", "132"].includes(id) ? "_2" : "";
        const previous = releasedBundle(version) + suffix + (suffix ? stripFeatures : "");
        const marker = "SW_NATIVE_" + id + "_RELEASE" + suffix + (suffix ? " alignStreamWindowEdges" : "");

        test(name + " upgrades and checks restore policy for published v" + version, { skip: !fixture }, t => {
            const f = updateFixture(t, name);
            f.copy(label);
            const helper = join(dirname(f.renderer), "patcher.js");
            const dist = join(f.root, "dist");
            const review = () => reviewClient(f.root, name, f.parent, () => f.revision);

            // A partial upgrade can leave either half of the previous build.
            for (const [renderer, native] of [[previous, nativeMarker], [bundle, marker]]) {
                writeFileSync(f.renderer, renderer);
                writeFileSync(helper, native);
                assert.throws(review, /Unexpected StreamWindows version/);
                for (const action of ["install", "snapshot" + id])
                    assert.throws(() => verifyRenderer(name, dist, action), /Unexpected StreamWindows version/);
            }
            writeFileSync(f.renderer, previous);
            writeFileSync(helper, marker);
            if (name === "Equicord" && ["1.1.3", "1.1.5", "1.2.0"].includes(version))
                directoryLoader(f, join(f.loader, "patcher.js"));
            else if (version !== "1.1.2") f.point(f.loader);

            const before = f.check();
            assert.equal(before.version, label);
            assert.equal(before.action, "update");
            f.update();
            const updated = f.check();
            assert.equal(updated.version, "1.3.4");
            assert.equal(updated.action, version === "1.1.2" ? "link" : "ready");
            verifyRenderer(name, dist);
            assert.equal(readFileSync(f.renderer, "utf8"), bundle);
            assert.equal(readFileSync(helper, "utf8"), "new " + patcher);
            for (const file of pluginFiles)
                assert.deepEqual(readFileSync(join(f.plugin, file)), readFileSync(new URL("../streamWindows/" + file, import.meta.url)));

            // Older installers recorded their own version without the stable suffix.
            const file = join(f.parent, readdirSync(f.parent).find(dir => dir.startsWith(".sw-")), "snapshot.json");
            const saved = JSON.parse(readFileSync(file, "utf8"));
            assert.equal(saved.plugin, label);
            if (label !== version) writeFileSync(file, JSON.stringify({ ...saved, plugin: version }));
            let prior;
            if (label === floor) {
                restoreClient(f.root, name, f.parent);
                assert.deepEqual(f.check(), before);
                prior = inspect(f.root, name);
            } else {
                prior = verifyRetired(f, name);
            }
            const renderer = rendererPath(name, prior.dist);
            assert.equal(readFileSync(renderer, "utf8"), previous);
            assert.equal(readFileSync(join(dirname(renderer), "patcher.js"), "utf8"), marker);
            const plugin = dirname(prior.target);
            assert.deepEqual(readdirSync(plugin).sort(), readdirSync(fixture).sort());
            for (const file of readdirSync(fixture))
                assert.deepEqual(readFileSync(join(plugin, file)), readFileSync(join(fixture, file)));

            writeFileSync(join(f.plugin, version === "1.1.4" ? "native.ts" : "ui.tsx"), "local edits");
            assert.throws(f.check, /unrecognized edits/i);
        });
    }
}

test("Test Build 1 requires all ten unmodified files and a matching native helper",t=>{
    const preview112a = new Map([
        ["audio.ts", "472536a3935d15d17dfc729332d344c629ce364ce0f27caf49ebd0d6d5fea2ca"],
        ["index.ts", "b19cc6393dac5585d74c28a15a497c1685e15ce700deb84994a7c39213584a31"],
        ["layout.ts", "a112e736fa86299400c501f1e5fc0bba5dc5a3d49e1d0fba0f04a1e3942e34f9"],
        ["native.ts", "922ee9fb50c19dfa0e2b5f8cc02b549398da2790555211bd84797bb3332f9393"],
        ["overlays.ts", "c4fc035893afb4351fe8c6ca2d0cf5140992e84ce93b3339cd8665eb5d0ceb28"],
        ["profiles.ts", "db05963af18d1f95582729f6798d4c7f97a26c0d30f83a39885a83c11f9219c8"],
        ["style.css", "c9b44fe0cf3804503e8392212bd2dc8f962045b96b17df2d27c0dcf33deda0ef"],
        ["ui.tsx", "954e0c6ae3f502df5f6ad002308f0177fc0e37791a292d056c5f6f8f34d8ae1b"],
        ["video.ts", "a8657dd3c1bb5ffdb9ab2b0199cc5581e1070b022da29e61c9bd7c88fa1812dc"],
        ["windows.ts", "075bc21c7fe78b81327ba462f5397167495fd12660dd555fd475e7e913d54bf9"]
    ]);
    assert.equal(installedVersion(preview112a),"1.1.2-test1");
    for (const [file] of preview112a) {
        const edited=new Map(preview112a); edited.set(file,"modified");
        assert.equal(installedVersion(edited),"Older or incomplete");
        edited.delete(file);
        assert.equal(installedVersion(edited),"Older or incomplete");
    }
    const f=managedFixture(t,"Vencord");
    f.build();
    writeFileSync(f.renderer,bundle112.replace("112_RELEASE","112_TEST1"));
    const verify=()=>verifyRenderer("Vencord",dirname(f.renderer),"snapshot112a");
    assert.throws(verify,/Unexpected StreamWindows/);
    writeFileSync(join(dirname(f.renderer),"patcher.js"),"SW_NATIVE_112_TEST1");
    verify();
    assert.throws(()=>verifyRenderer("Vencord",dirname(f.renderer)),/Unexpected StreamWindows/);
});

for (const name of ["Vencord", "Equicord"]) test(name + " updates only an intact first Settings candidate", {skip:!fixtureFor(firstCandidate)}, t => {
    const f = updateFixture(t, name);
    f.copy(firstCandidate);
    const dir = join(f.root, "dist"), helper = join(dirname(f.renderer), "patcher.js");
    const version = firstCandidate.split("-")[0];
    const old = releasedBundle(version);
    const marker = "SW_NATIVE_" + version.replaceAll(".", "") + "_RELEASE";
    writeFileSync(f.renderer, old);
    writeFileSync(helper, marker);
    assert.equal(f.check().action, "update");
    const files = inspect(f.root, name).installed;
    assert.equal(installedVersion(files), firstCandidate);
    files.set("ui.tsx", "local edit");
    assert.equal(installedVersion(files), "Older or incomplete");
    verifyRenderer(name, dir, "snapshot131rc1");
    assert.throws(() => verifyRenderer(name, dir), /Unexpected StreamWindows/);
    for (const [renderer, patcher] of [[old + " alignStreamWindowEdges", marker], [old, marker + " alignStreamWindowEdges"]]) {
        writeFileSync(f.renderer, renderer);
        writeFileSync(helper, patcher);
        for (const action of ["install", "snapshot131rc1"])
            assert.throws(() => verifyRenderer(name, dir, action), /Unexpected StreamWindows/);
    }
    writeFileSync(f.renderer, old);
    writeFileSync(helper, marker);
    f.update();
    verifyRenderer(name, dir);
    // Backups written before the fix recorded the bare version.
    const snapshot = join(f.parent, readdirSync(f.parent).find(d => d.startsWith(".sw-")), "snapshot.json");
    const saved = JSON.parse(readFileSync(snapshot, "utf8"));
    assert.equal(saved.plugin, firstCandidate);
    writeFileSync(snapshot, JSON.stringify({ ...saved, plugin: version }));
    assert.equal(verifyRetired(f, name).plugin, firstCandidate);
});

for (const name of ["Vencord", "Equicord"]) test(name + " requires exact renderer and native markers for 1.3.3 candidates and the current build", t => {
    const { project: { dist } } = fixture(t, name);
    const version = soloCandidate.split("-")[0];
    const renderer = rendererPath(name, dist);
    const helper = join(dirname(renderer), "patcher.js");
    for (const [action, desktop, native] of [
        ...candidates133.map(([, action, suffix]) => [
            action, releasedBundle(version) + suffix + stripFeatures, "SW_NATIVE_133_RELEASE" + suffix + " alignStreamWindowEdges"
        ]),
        ["install", bundle, patcher]
    ]) {
        writeFileSync(renderer, desktop);
        writeFileSync(helper, native);
        verifyRenderer(name, dist, action);
        for (const replacement of ["", "$&0", "$&x", "$&$", "x$&"]) {
            writeFileSync(renderer, desktop.replace(/SW_RENDERER_[A-Z0-9_]+/, replacement));
            assert.throws(() => verifyRenderer(name, dist, action), /Unexpected StreamWindows version/);
            writeFileSync(renderer, desktop);
            writeFileSync(helper, native.replace(/SW_NATIVE_[A-Z0-9_]+/, replacement));
            assert.throws(() => verifyRenderer(name, dist, action), /Unexpected StreamWindows version/);
            writeFileSync(helper, native);
        }
    }
});

// Same-version builds share controls and require matching renderer and native markers.
const release131 = "1.3.1-stable";
const release132 = "1.3.2-stable";
const sameVersionBuilds = [
    [stripCandidate, "snapshot131rc10", ""],
    [release131, "snapshot131", "_2"],
    [undoCandidate, "snapshot132rc1", ""],
    [release132, "snapshot132", "_2"],
    ...candidates133
];
const checks = ["install", ...sameVersionBuilds.map(([, action]) => action)];
for (const [label, action, suffix] of sameVersionBuilds)
for (const name of ["Vencord", "Equicord"]) test(name + " upgrades the intact " + label + " source and recovers a mixed rebuild",
    { skip: !fixtureFor(label) }, t => {
    const f = managedFixture(t, name);
    f.copy(label);
    f.build();
    assert.equal(inspect(f.root, name).plugin, label);
    const version = label.split("-")[0];
    const candidate133 = candidates133.some(([candidate]) => candidate === label);
    const oldRenderer = releasedBundle(version) + suffix + stripFeatures;
    const oldPatcher = "SW_NATIVE_" + version.replaceAll(".", "") + "_RELEASE" + suffix + " alignStreamWindowEdges";
    const helper = join(dirname(f.renderer), "patcher.js");
    const dist = join(f.root, "dist");
    const backups = join(f.root, "backups");
    const run = build => replaceAndBuild(inspect(f.root, name), build, backups);
    const source = join(f.plugin, "native.ts");
    const original = readFileSync(source);
    if (candidate133) {
        const incomplete = inspect(f.root, name).installed;
        incomplete.delete("audio.ts");
        assert.equal(installedVersion(incomplete), "Older or incomplete");
        // Each changed module on its own must fail source recognition, even
        // when both build markers still belong to the previous candidate.
        for (const file of pluginFiles) {
            const target = join(f.plugin, file);
            const prior = readFileSync(target);
            const next = readFileSync(new URL("../streamWindows/" + file, import.meta.url));
            if (prior.equals(next)) continue;
            writeFileSync(target, next);
            assert.throws(() => run(assert.fail), /unrecognized edits/i, file);
            writeFileSync(target, prior);
        }
    }
    writeFileSync(source, "local edit");
    assert.throws(() => run(assert.fail), /unrecognized edits/i);
    assert.equal(readFileSync(source, "utf8"), "local edit");
    writeFileSync(source, original);

    const mixed = [[oldRenderer, patcher], [bundle, oldPatcher]];
    if (suffix && !candidate133) mixed.push(
        [oldRenderer, oldPatcher.replace("_RELEASE" + suffix, "_RELEASE")],
        [releasedBundle(version) + stripFeatures, oldPatcher]
    );
    if (label === release132) mixed.push(
        [oldRenderer + " SW_RENDERER_132_RELEASE", oldPatcher],
        [oldRenderer, oldPatcher + " SW_NATIVE_132_RELEASE"]
    );
    if (label === undoCandidate || candidate133) mixed.push(
        [oldRenderer + " " + rendererMarker, oldPatcher],
        [oldRenderer, oldPatcher + " " + nativeMarker],
        [releasedBundle(version) + " alignStreamWindowEdges", oldPatcher]
    );
    if (candidate133) {
        for (const [, , other] of candidates133) {
            if (other === suffix) continue;
            const otherRenderer = "SW_RENDERER_133_RELEASE" + other;
            const otherNative = "SW_NATIVE_133_RELEASE" + other;
            mixed.push(
                [releasedBundle(version) + other + stripFeatures, oldPatcher],
                [oldRenderer, otherNative + " alignStreamWindowEdges"],
                [oldRenderer + " " + otherRenderer, oldPatcher],
                [oldRenderer, oldPatcher + " " + otherNative]
            );
        }
        mixed.push([oldRenderer.replace(stripFeatures, " alignStreamWindowEdges"), oldPatcher]);
    }
    for (const [renderer, native] of mixed) {
        writeFileSync(f.renderer, renderer);
        writeFileSync(helper, native);
        for (const check of checks)
            assert.throws(() => verifyRenderer(name, dist, check), /Unexpected StreamWindows version/);
    }
    writeFileSync(f.renderer, oldRenderer);
    writeFileSync(helper, oldPatcher);
    f.point(f.loader);
    const before = f.check();
    assert.equal(before.version, label);
    assert.equal(before.action, "update");
    if (candidate133 && fixtureFor(floor)) {
        const rollback = join(f.root, "rollback");
        const fallback = join(rollback, name + "-1760000000000-aBC123");
        cpSync(fixtureFor(floor), fallback, { recursive: true });
        assert.equal(stableSource(name, rollback), join(fallback, "index.ts"));
        assert.throws(() => replaceAndBuild(inspect(f.root, name), assert.fail, rollback, true), /Rollback requires/);
    }
    verifyRenderer(name, dist, action);
    for (const other of checks)
        if (other !== action) assert.throws(() => verifyRenderer(name, dist, other), /Unexpected StreamWindows version/);
    assert.throws(() => run(() => {
        f.build();
        writeFileSync(helper, oldPatcher);
    }), /restored.*Unexpected StreamWindows version/);
    assert.deepEqual(f.check(), before);
    verifyRenderer(name, dist, action);
    assert.deepEqual(readFileSync(source), original);
    assert.equal(inspect(f.root, name).plugin, label);
    assert.equal(readFileSync(f.renderer, "utf8"), oldRenderer);
    assert.equal(readFileSync(helper, "utf8"), oldPatcher);
    run(f.build);
    assert.equal(inspect(f.root, name).plugin, "1.3.4");
    assert.equal(f.check().action, "ready");
    verifyRenderer(name, dist);
    assert.throws(() => verifyRenderer(name, dist, action), /Unexpected StreamWindows version/);
    assert.equal(stableSource(name, backups), undefined);
});

for (const [candidate, action, markers] of [
    [menuCandidate, "snapshot131rc2", " alignStreamWindowEdges"],
    [studioCandidate, "snapshot131rc3", " alignStreamWindowEdges vc-sw-standby"],
    [layoutsCandidate, "snapshot131rc4", " alignStreamWindowEdges vc-sw-standby data-layout-sheet"],
    [tabsCandidate, "snapshot131rc5", " alignStreamWindowEdges vc-sw-standby data-layout-sheet vc-sw-layouts"],
    [motionCandidate, "snapshot131rc6", " alignStreamWindowEdges vc-sw-standby data-layout-sheet vc-sw-layouts data-sw-page"],
    [settingsCandidate, "snapshot131rc7", " alignStreamWindowEdges vc-sw-standby data-layout-sheet vc-sw-layouts data-sw-page vc-sw-settings-dialog"],
    [controlsCandidate, "snapshot131rc8", " alignStreamWindowEdges vc-sw-standby data-layout-sheet vc-sw-layouts data-sw-page vc-sw-settings-dialog vc-sw-tile-hint"],
    [previewsCandidate, "snapshot131rc9", " alignStreamWindowEdges vc-sw-standby data-layout-sheet vc-sw-layouts data-sw-page vc-sw-settings-dialog vc-sw-tile-hint data-sw-preview-fps"],
    [stripCandidate, "snapshot131rc10", stripFeatures]
]) for (const name of ["Vencord", "Equicord"]) test(name + " upgrades and retires " + candidate, { skip: !fixtureFor(candidate) }, t => {
    const f = updateFixture(t, name);
    const dir = join(f.root, "dist");
    const version = candidate.split("-")[0];
    const marker = "SW_NATIVE_" + version.replaceAll(".", "") + "_RELEASE";
    f.copy(candidate);
    writeFileSync(f.renderer, releasedBundle(version) + markers);
    writeFileSync(join(dirname(f.renderer), "patcher.js"), marker + " alignStreamWindowEdges");
    const detected = f.check();
    assert.equal(detected.version, candidate);
    assert.equal(detected.action, "update");
    const files = inspect(f.root, name).installed;
    files.set("style.css", "local edit");
    assert.equal(installedVersion(files), "Older or incomplete");
    verifyRenderer(name, dir, action);
    assert.throws(() => verifyRenderer(name, dir), /Unexpected StreamWindows/);
    for (const other of ["snapshot131rc1", "snapshot131rc2", "snapshot131rc3", "snapshot131rc4", "snapshot131rc5", "snapshot131rc6", "snapshot131rc7", "snapshot131rc8", "snapshot131rc9", "snapshot131rc10"])
        if (other !== action) assert.throws(() => verifyRenderer(name, dir, other), /Unexpected StreamWindows/);
    f.update();
    verifyRenderer(name, dir);
    assert.throws(() => verifyRenderer(name, dir, action), /Unexpected StreamWindows/);
    const retired = verifyRetired(f, name);
    assert.equal(retired.plugin, candidate);
    verifyRenderer(name, retired.dist, action);
});

test("the first release candidate upgrades only with its original files and renderer", {skip:!fixtureFor("1.1.2-stable")}, t=>{
    const f=managedFixture(t,"Vencord");
    f.copy("1.1.2-stable"); f.build();
    const files=inspect(f.root,"Vencord").installed;
    assert.equal(installedVersion(files),"1.1.2-stable");
    files.set("ui.tsx","7ad5ba11e359551c8812fd64cfa6e037d17c049867d8117c5d6c5a56208ed83d");
    assert.equal(installedVersion(files),"1.1.2-rc1");
    files.set("native.ts","edited");
    assert.equal(installedVersion(files),"Older or incomplete");
    const dir=dirname(f.renderer);
    writeFileSync(join(dir,"patcher.js"),"SW_NATIVE_112_RELEASE");
    writeFileSync(f.renderer,bundle112);
    verifyRenderer("Vencord",dir,"snapshot112");
    assert.throws(()=>verifyRenderer("Vencord",dir,"snapshot112rc1"),/Unexpected StreamWindows/);
    writeFileSync(f.renderer,bundle112.replace("data-sw-idle ",""));
    verifyRenderer("Vencord",dir,"snapshot112rc1");
    assert.throws(()=>verifyRenderer("Vencord",dir),/Unexpected StreamWindows/);
});

for (const name of ["Vencord","Equicord"]) {
    test(name+" repair distinguishes incomplete builds from verified connection failures",t=>{
        const f=fixture(t,name), dir=dirname(rendererPath(name,f.project.dist));
        const renderer=join(dir,"renderer.js"), helper=join(dir,"patcher.js");
        const target=targetAt(f.location,name);
        let attempts=0;
        const connect=()=>apply(f.project,target,()=>{ attempts++; return {status:1}; });
        for (const broken of ["renderer","patcher","version","mixed"]) {
            writeFileSync(renderer,broken==="version" ? bundle.replace("1.3.4","1.1.1") : bundle);
            writeFileSync(helper,broken==="mixed" ? "SW_NATIVE_111_RELEASE" : patcher);
            if(broken==="renderer" || broken==="patcher") rmSync(join(dir,broken+".js"));
            assert.throws(connect,err=>{
                assert.match(err.message,/rebuild/i);
                assert.doesNotMatch(err.message,/Repair connection|build saved/i);
                assert.match(recoveryHint(err),/rebuild/i);
                assert.equal(err.exitCode,20);
                return true;
            });
        }
        assert.equal(attempts,0);
        writeFileSync(helper,patcher);
        assert.throws(connect,err=>{
            assert.match(err.message,/Repair connection/i);
            assert.equal(err.exitCode,21);
            return true;
        });
        assert.equal(attempts,1);
        assert.equal(readFileSync(f.file,"utf8"),"original");
    });

    test(name+" detects the documented plugin-only checkout before staging a duplicate",t=>{
        const f=managedFixture(t,name);
        const plugins=dirname(f.plugin), existing=join(plugins,"StreamWindows-Plugin");
        mkdirSync(join(plugins,"OtherPlugin"),{recursive:true});
        const neighbor=join(plugins,"OtherPlugin","index.ts");
        writeFileSync(neighbor,"untouched");
        const project=inspect(f.root,name);
        cpSync(fileURLToPath(new URL("../streamWindows",import.meta.url)),existing,{recursive:true});
        assert.throws(()=>inspect(f.root,name),/StreamWindows-Plugin.*separate/i);
        let built=false;
        assert.throws(()=>replaceAndBuild(project,()=>{built=true;},join(f.root,"backups")),/StreamWindows-Plugin/);
        assert.equal(built,false);
        assert.ok(!existsSync(f.plugin));
        assert.ok(existsSync(join(existing,"index.ts")));
        assert.equal(readFileSync(neighbor,"utf8"),"untouched");
    });
}

if (process.platform === "win32") {
    test("desktop launcher retries a verified managed build without rebuilding or changing targets", t => {
        const f = managedFixture(t, "Equicord");
        f.copy(); f.build();
        const env = desktopEnv(f, "auto");
        const source = join(dataFolder(env.HOME, env.HOME), "clients", "Equicord-beta");
        cpSync(f.root, source, { recursive:true });
        Object.assign(env, { SW_CLIENT:"Equicord", SW_PLAN:"link", SW_SOURCE:source, SW_DETECT:"0" });
        const target = join(source, "dist", "desktop");
        const renderer = join(target, "renderer.js");
        const original = readFileSync(renderer);
        const wrapper = join(source, "scripts/runInstaller.mjs");
        const run = () => childProcess.spawnSync(process.env.ComSpec,
            ["/d","/c",".\\Setup.cmd","--desktop"],
            { cwd:fileURLToPath(new URL("../",import.meta.url)), env, encoding:"utf8", timeout:30000 });
        writeFileSync(wrapper, "process.exitCode=1;");
        const stopped = run();
        assert.equal(stopped.status, 21, stopped.stderr);
        assert.equal(readFileSync(f.file, "utf8"), "original");
        const loader = "require(" + JSON.stringify(target) + ")";
        writeFileSync(wrapper, `import { writeFileSync } from "node:fs";
            writeFileSync(${JSON.stringify(f.backup)}, "original");
            writeFileSync(${JSON.stringify(f.file)}, ${JSON.stringify(loader)});`);
        const retry = run();
        assert.equal(retry.status, 0, retry.stderr);
        assert.deepEqual([...retry.stdout.matchAll(/^SWPHASE\|(\w+)\s*$/gm)].map(m => m[1]), ["checks","verify","connect"]);
        assert.equal(targetAt(f.location, "Equicord").loader, target);
        assert.deepEqual(readFileSync(renderer), original);
    });

    test("desktop launcher propagates rebuild and repair outcomes without changing Discord",t=>{
        const f=managedFixture(t,"Vencord");
        f.copy();
        const env = desktopEnv(f, "link");
        const cmd=process.env.ComSpec;
        const args=["/d","/c",".\\Setup.cmd","--desktop"];
        const run=()=>execFileSync(cmd,args,{cwd:fileURLToPath(new URL("../",import.meta.url)),env,
            stdio:"pipe",encoding:"utf8",timeout:30000});
        const phases = text => [...text.matchAll(/^SWPHASE\|(\w+)\s*$/gm)].map(m => m[1]);
        assert.throws(run,err=>{
            assert.equal(err.status,20);
            assert.deepEqual(phases(err.stdout), ["checks", "verify"]);
            assert.match(err.stderr,/Rebuild required/);
            assert.doesNotMatch(err.stderr,/Repair connection/);
            return true;
        });
        f.build();
        writeFileSync(join(f.root,"scripts/runInstaller.mjs"),"process.exitCode=1;");
        assert.throws(run,err=>{
            assert.equal(err.status,21);
            assert.deepEqual(phases(err.stdout), ["checks", "verify", "connect"]);
            assert.match(err.stderr,/Repair connection/);
            assert.doesNotMatch(err.stderr,/SWHELP\|permission/);
            return true;
        });
        assert.equal(readFileSync(f.file,"utf8"),"original");
        f.point(f.loader);
        assert.deepEqual(phases(run()), ["checks", "verify", "connect"]);
    });
}
