import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { apply, targetAt } from "./worker.mjs";
import { replaceAndBuild, verifyRenderer, inspect, rendererPath } from "../installer.mjs";
import { execFileSync } from "node:child_process";

const bundle = "vc-stream-windows-grip vc-stream-windows-manager StreamWindows 0.5.0";
function fixture(t, name="Vencord", windows=false) {
    const root = mkdtempSync(join(tmpdir(), "SW test & paths "));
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
