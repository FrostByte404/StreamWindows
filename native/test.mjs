import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, renameSync, readdirSync, realpathSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { reviewClient, updateClient, restoreClient, apply, targetAt, plan, recoveryHint } from "./worker.mjs";
import { clients, clientRevision, installedVersion, replaceAndBuild, verifyRenderer, inspect, rendererPath } from "../installer.mjs";
import { execFileSync } from "node:child_process";

// CI checks out the real v0.7.0 tree alongside this one. In a source ZIP
// without that fixture we can still run all current-version checks.
const legacy = process.env.STREAMWINDOWS_LEGACY;
const previous = process.env.STREAMWINDOWS_PREVIOUS;
const recent = process.env.STREAMWINDOWS_RECENT;
const stable = process.env.STREAMWINDOWS_STABLE;
const currentRelease = process.env.STREAMWINDOWS_CURRENT;
const fixtureFor = version => version === "1.1.0" ? currentRelease : version === "1.0.0" ? stable : version === "0.9.0" ? recent : version === "0.8.0" ? previous : legacy;
const bundle = "vc-stream-windows-grip vc-stream-windows-manager StreamWindows 1.1.1";
function fixture(t, name="Vencord", windows=false) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "SW test & paths ")));
    t.after(() => rmSync(root, {recursive:true,force:true}));
    const location = join(root,windows ? "Discord" : "Application Support/discord/app-0.0.427/Discord.app");
    const resources = join(location,windows ? "app-1.0.1/resources" : "Contents/Resources");
    const dist = join(root, "dist"), desktop = name === "Equicord" ? join(dist,"desktop") : dist;
    const file = join(resources,"app.asar"), backup = join(resources,"_app.asar");
    for (const d of [resources, desktop, join(root,"src/plugins"),join(root,"scripts/build")]) mkdirSync(d,{recursive:true});
    writeFileSync(file,"original"); writeFileSync(join(desktop,"renderer.js"),bundle);
    writeFileSync(join(desktop,"patcher.js"),"patcher");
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
    for(const file of ["ui.tsx","style.css","index.ts","layout.ts"])
        copyFileSync(new URL("../streamWindows/"+file,import.meta.url),join(dir,file));
    const remove=fn=>replaceAndBuild(inspect(root,name),fn,join(root,"backups"),false,true);
    assert.throws(()=>remove(()=>writeFileSync(out,bundle)), /restored/);
    assert.ok(existsSync(join(dir,"index.ts")));
    assert.equal(readFileSync(out,"utf8"),bundle);
    remove(()=>writeFileSync(out,"client without plugin"));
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
        for(const file of ["index.ts","ui.tsx","style.css","layout.ts"]) {
            const data=readFileSync(version ? join(fixtureFor(version),file) : new URL("../streamWindows/"+file,import.meta.url),"utf8");
            writeFileSync(join(plugin,file),version==="0.5.0"?data.replace("StreamWindows 0.7.0","StreamWindows 0.5.0"):data);
        }
    };
    const build=()=>{
        mkdirSync(dirname(renderer),{recursive:true});
        writeFileSync(join(dirname(renderer),"patcher.js"),"patch");
        writeFileSync(renderer,bundle);
    };
    return {...f,root,config,check,plugin,renderer,loader,copy,build};
}
for(const name of ["Vencord","Equicord"]) for(const windows of [false,true]) {
    test(name+(windows?" Windows":" macOS")+" recommends install, upgrade, rebuild, repair and launch",t=>{
        const f=managedFixture(t,name,windows);
        assert.equal(f.check().name,name);
        assert.equal(f.check().action,"install");
        for (const version of ["0.5.0","0.7.0","0.8.0","0.9.0","1.0.0","1.1.0"]) {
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
for (const version of ["0.5.0","0.7.0","0.8.0","0.9.0","1.0.0","1.1.0"]) test("upgrade restores "+version+" on failure", {skip:!fixtureFor(version)}, t=>{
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
                writeFileSync(join(dirname(file),"patcher.js"),"new patch");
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
