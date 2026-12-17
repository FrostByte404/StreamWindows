import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, renameSync, readdirSync, realpathSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { checkRunning, reviewClient, updateClient, restoreClient, apply, targetAt, plan, recoveryHint } from "./worker.mjs";
import { acquireLock, clients, clientRevision, installedVersion, replaceAndBuild, verifyRenderer, inspect, rendererPath } from "../installer.mjs";
import { execFileSync } from "node:child_process";

// CI checks out the real v0.7.0 tree alongside this one. In a source ZIP
// without that fixture we can still run all current-version checks.
const legacy = process.env.STREAMWINDOWS_LEGACY;
const previous = process.env.STREAMWINDOWS_PREVIOUS;
const recent = process.env.STREAMWINDOWS_RECENT;
const stable = process.env.STREAMWINDOWS_STABLE;
const currentRelease = process.env.STREAMWINDOWS_CURRENT;
const preview = process.env.STREAMWINDOWS_PREVIEW;
const upgrades = {
    "0.5.0": legacy, "0.7.0": legacy, "0.8.0": previous, "0.9.0": recent,
    "1.0.0": stable, "1.1.0": currentRelease, "1.1.1-test": preview
};
const fixtureFor = version => upgrades[version];
const bundle = "vc-stream-windows-grip vc-stream-windows-manager StreamWindows 1.1.1 SW_RENDERER_111_RELEASE";
function fixture(t, name="Vencord", windows=false) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "SW test & paths ")));
    t.after(() => rmSync(root, {recursive:true,force:true}));
    const location = join(root,windows ? "Discord" : "Application Support/discord/app-0.0.427/Discord.app");
    const resources = join(location,windows ? "app-1.0.1/resources" : "Contents/Resources");
    const dist = join(root, "dist"), desktop = name === "Equicord" ? join(dist,"desktop") : dist;
    const file = join(resources,"app.asar"), backup = join(resources,"_app.asar");
    for (const d of [resources, desktop, join(root,"src/plugins"),join(root,"scripts/build")]) mkdirSync(d,{recursive:true});
    writeFileSync(file,"original"); writeFileSync(join(desktop,"renderer.js"),bundle);
    writeFileSync(join(desktop,"patcher.js"),"SW_NATIVE_111_RELEASE");
    const point = (target=name==="Equicord"?desktop:join(dist,"patcher.js")) => {
        writeFileSync(backup,"original");
        writeFileSync(file, "header" + "require("+ JSON.stringify(target) +")"+ "package");
    };
    return {root,location,resources,file,backup,point,project:{name,root,dist}};
}
for (const name of ["Vencord","Equicord"]) for (const windows of [false,true]) {
    const label = name + (windows ? " Windows" : " macOS");
    test(label + " verifies application and skips a second apply", t => {
        const f=fixture(t,name,windows);
        const target=()=>targetAt(f.location,name,windows);
        apply(f.project,target(),(exe,args,options)=>{
            assert.deepEqual(args.slice(-2),["--location",target().location]);
            assert.equal(options.cwd,f.root);
            assert.equal(exe,process.execPath);
            f.point(); return {status:0};
        },windows);
        apply(f.project,target(),()=>assert.fail("unnecessary patch"),windows);
    });
    test(label+" rejects swallowed upstream errors and other clients", t=>{
        const f=fixture(t,name,windows);
        const target=()=>targetAt(f.location,name,windows);
        assert.throws(()=>apply(f.project,target(),()=>({status:0}),windows), /could not be verified/);
        f.point(name==="Vencord"?join(f.root,"equicord.asar"):join(f.root,"patcher.js"));
        assert.throws(target,/different modification/);
    });
}
test("launcher stubs, incomplete updates and unknown patches are rejected", t=>{
    const f=fixture(t);
    const check=()=>targetAt(f.location,"Vencord",false);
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
    for(const file of ["ui.tsx","style.css","index.ts","layout.ts","native.ts"])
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
    const target=targetAt(f.location,"Vencord",false);
    f.point();
    assert.throws(()=>apply(f.project,target,()=>assert.fail("unexpected write"),false),/Discord changed/);
});
test("denied installer write cannot report success, repair can retry",t=>{
    const f=fixture(t);
    const target=targetAt(f.location,"Vencord",false);
    assert.throws(()=>apply(f.project,target,()=>({error:Object.assign(new Error("operation not permitted"),{code:"EPERM"})}),false),/operation not permitted/);
    assert.equal(readFileSync(f.file,"utf8"),"original");
    apply(f.project,target,()=>{f.point();return {status:0};},false);
});
test("only the selected version of the Windows client is verified",t=>{
    const f=fixture(t,"Equicord",true);
    for(const version of ["1.0.9","1.0.10"]) {
        const folder=join(f.location,"app-"+version,"resources");
        mkdirSync(folder,{recursive:true});
        writeFileSync(join(folder,"app.asar"),"original");
    }
    assert.equal(basenameForTest(targetAt(f.location,"Equicord",true).resources),"app-1.0.10");
    assert.throws(()=>targetAt(f.location,"Vencord",true),/older Discord folder/);
    function basenameForTest(path) { return path.split(/[\\/]/).at(-2); }
});


function managedFixture(t,name,windows) {
    const f=fixture(t,name,windows);
    const parent=join(f.root,"clients"),root=join(parent,name);
    const config={SW_DISCORD:f.location,SW_CLIENT:"Vencord",SW_DETECT:"1"};
    const check=()=>plan(config,parent,windows);
    assert.equal(check().action,"install");
    assert.ok(!existsSync(parent));
    mkdirSync(root,{recursive:true});
    execFileSync("git",["init","-q"],{cwd:root});
    const org=name==="Equicord"?"Equicord":"Vendicated";
    execFileSync("git",["remote","add","origin","https://github.com/"+org+"/"+name+".git"],{cwd:root});
    writeFileSync(join(root,"package.json"),JSON.stringify({name:name.toLowerCase(),packageManager:"pnpm@12.15.0"}));
    mkdirSync(join(root,"src/plugins"),{recursive:true});
    mkdirSync(join(root,"scripts/build"),{recursive:true});
    writeFileSync(join(root,"scripts/build/build.mjs"),"");
    writeFileSync(join(root,"pnpm-lock.yaml"),"");
    const plugin=join(root,"src/userplugins/streamWindows");
    const renderer=rendererPath(name,join(root,"dist"));
    const loader=join(root,"dist",name==="Vencord"?"patcher.js":"desktop");
    const copy=(version="")=>{
        mkdirSync(plugin,{recursive:true});
        for(const file of ["index.ts","ui.tsx","style.css","layout.ts",...(version ? [] : ["native.ts"])]) {
            const data=readFileSync(version ? join(fixtureFor(version),file) : new URL("../streamWindows/"+file,import.meta.url),"utf8");
            writeFileSync(join(plugin,file),version==="0.5.0"?data.replace("StreamWindows 0.7.0","StreamWindows 0.5.0"):data);
        }
    };
    const build=()=>{
        mkdirSync(dirname(renderer),{recursive:true});
        writeFileSync(join(dirname(renderer),"patcher.js"),"SW_NATIVE_111_RELEASE");
        writeFileSync(renderer,bundle);
    };
    return {...f,root,config,check,plugin,renderer,loader,copy,build};
}
for(const name of ["Vencord","Equicord"]) for(const windows of [false,true]) {
    test(name+(windows?" Windows":" macOS")+" recommends install, upgrade, rebuild, repair and launch",t=>{
        const f=managedFixture(t,name,windows);
        assert.equal(f.check().name,name);
        assert.equal(f.check().action,"install");
        for (const version of Object.keys(upgrades)) {
            if (!fixtureFor(version)) continue;
            f.copy(version);
            assert.equal(f.check().version,version);
            assert.equal(f.check().action,"update");
        }
        f.copy(); assert.equal(f.check().action,"rebuild");
        f.build(); assert.equal(f.check().action,"link");
        assert.equal(readFileSync(f.file,"utf8"),"original");
        f.point(f.loader);
        assert.equal(f.check().action,"ready");
        assert.equal(f.check().version,"1.1.1");
        rmSync(f.renderer); assert.equal(f.check().action,"rebuild");
        if (name==="Equicord") {
            f.config.SW_DETECT="0";
            assert.throws(f.check,/different modification/);
        }
    });
}
for (const version of Object.keys(upgrades)) test("upgrade restores "+version+" on failure", {skip:!fixtureFor(version)}, t=>{
    const f=managedFixture(t,"Vencord",false);
    f.copy(version); f.build();
    const backups=join(f.root,"backups");
    const run=fn=>replaceAndBuild(inspect(f.root,"Vencord"),fn,backups);
    assert.throws(()=>run(()=>{throw Error("broken build");}),/restored/);
    assert.equal(f.check().version,version);
    run(f.build);
    assert.equal(installedVersion(inspect(f.root,"Vencord").installed),"1.1.1");
    assert.equal(f.check().action,"link");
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
    const f=managedFixture(t,"Equicord",true);
    f.copy("1.1.1-test");f.build();f.point(f.loader);
    assert.equal(f.check().action,"update");
    copyFileSync(new URL("../streamWindows/ui.tsx", import.meta.url),join(f.plugin,"ui.tsx"));
    assert.throws(f.check,/Unrecognized edits/);
});
test("modified plugin, ambiguous copies and external loaders require explicit review",t=>{
    const f=managedFixture(t,"Vencord",false);
    f.copy(currentRelease ? "1.1.0" : stable ? "1.0.0" : "");
    writeFileSync(join(f.plugin,"ui.tsx"),"custom work");
    assert.throws(f.check,/Unrecognized edits/);
    const other=f.root+"-2";
    mkdirSync(other);writeFileSync(join(other,"package.json"),"{}");
    assert.throws(f.check,/Multiple/);
    f.point(join(f.root,"other","patcher.js"));
    assert.throws(f.check,/different folder/);
    assert.equal(readFileSync(join(f.plugin,"ui.tsx"),"utf8"),"custom work");
});

// Exercise the real shell/batch entry point on the native build hosts. Use
// isolated data directories and a fake, unmodified Discord installation.
if (["win32","darwin"].includes(process.platform)) {
    test("desktop launcher returns a read-only setup recommendation", t => {
        const windows=process.platform==="win32";
        const f=fixture(t,"Vencord",windows);
        const home=join(f.root,"Test User");
        mkdirSync(home);
        const env={...process.env,HOME:home,LOCALAPPDATA:home,SW_CLIENT:"Vencord",
            SW_ACTION:"probe",SW_DETECT:"1",SW_DISCORD:f.location,SW_SOURCE:""};
        const cmd=windows ? process.env.ComSpec : "/bin/bash";
        const args=windows ? ["/d","/c","Setup.cmd","--desktop"] : ["Setup.command","--desktop"];
        const probe=()=>execFileSync(cmd,args,{cwd:fileURLToPath(new URL("../",import.meta.url)),env,encoding:"utf8",timeout:30000});
        assert.match(probe(),/SWPLAN\|install\|Vencord\|\|None\|/);
        assert.equal(readFileSync(f.file,"utf8"),"original");
        assert.ok(!existsSync(join(home,"StreamWindows","clients")));
        assert.ok(!existsSync(join(home,"Library/Application Support/StreamWindows/clients")));
        writeFileSync(f.file+".tmp","incomplete");
        assert.match(probe(),/SWPLAN\|blocked\|Vencord\|\|Unknown\|Incomplete Discord files/);
    });
}

test("setup errors give targeted next steps without disclosing paths",()=>{
    for(const [message,hint] of [
        ["ENOSPC","disk space"],["unrecognized edits in ui.tsx","separate source"],
        ["ENOTFOUND","connection"],["installation changed","Rescan"],
        ["Previous plugin and build files restored","previous build"],["EPERM","permissions|App Management"]
    ]) {
        const result=recoveryHint(Error(message+" /Users/test/private"));
        assert.match(result,new RegExp(hint,"i"));
        assert.doesNotMatch(result,/private/);
    }
});

function updateFixture(t, name) {
    const f = managedFixture(t, name, process.platform === "win32");
    const parent = dirname(f.root);
    const fresh = join(dirname(parent), "upstream");
    function commit(dir, title) {
        execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org",
            "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-qm", title], { cwd: dir });
        return clientRevision(dir);
    }
    const from = commit(f.root, "before");
    cpSync(f.root, fresh, {recursive:true});
    const revision = commit(fresh, "after");
    f.copy(currentRelease ? "1.1.0" : stable ? "1.0.0" : "");
    f.build();
    if (currentRelease || stable) writeFileSync(f.renderer, bundle.replace("1.1.1",currentRelease ? "1.1.0" : "1.0.0"));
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
                writeFileSync(join(dirname(file),"patcher.js"),"new SW_NATIVE_111_RELEASE");
                writeFileSync(file,bundle);
            },join(parent,"backups"));
        }
    };
    const update = overrides => updateClient(f.root,name,from,revision,{...options,...overrides});
    return {...f,update,parent,from,revision,options,other};
}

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
        const f = managedFixture(t, name, true);
        f.copy(); f.build(); f.point(f.loader);
        writeFileSync(f.renderer, "vc-stream-windows-grip vc-stream-windows-manager StreamWindows 1.1.1");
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
        const f = managedFixture(t, name, true);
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

test("a running Discord locks its build but unrelated checkouts remain usable", t => {
    const f = managedFixture(t, "Equicord", true);
    f.copy(); f.build(); f.point(f.loader);
    const config = { SW_CLIENT: "Equicord", SW_SOURCE: f.root, SW_RUNNING: JSON.stringify([f.location]) };
    assert.throws(() => checkRunning(config, true), /Quit Discord/);
    checkRunning({ ...config, SW_SOURCE: f.plugin }, true);
    const release = acquireLock(f.root, dirname(f.root));
    assert.throws(() => acquireLock(f.root, dirname(f.root)), /Another setup/);
    acquireLock(f.plugin, dirname(f.root))();
    release();
    acquireLock(f.root, dirname(f.root))();
});

test("a reclassified preview restores with unchanged hashes and a no-op rebuild fails", {skip:!preview}, t => {
    const f = updateFixture(t,"Vencord");
    f.copy("1.1.1-test"); f.build();
    f.update();
    const path = join(f.parent, readdirSync(f.parent).find(name => name.startsWith(".sw-")), "snapshot.json");
    const saved = JSON.parse(readFileSync(path,"utf8"));
    assert.equal(saved.plugin, "1.1.1-test");
    writeFileSync(path, JSON.stringify({ ...saved, plugin: "1.1.1" }));
    restoreClient(f.root, "Vencord", f.parent);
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
    writeFileSync(helper, "SW_NATIVE_111_RELEASE");
    writeFileSync(renderer, bundle.replace("SW_RENDERER_111_RELEASE", "SW_RENDERER_111_6"));
    assert.throws(() => verifyRenderer("Vencord", dist), /Unexpected/);
});
