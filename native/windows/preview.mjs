// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const here = import.meta.dirname;

export function compilePreview(exe, ...sources) {
    const framework = ["Framework64", "Framework"].map(dir =>
        join(process.env.WINDIR, "Microsoft.NET", dir, "v4.0.30319")).find(dir => existsSync(join(dir, "csc.exe")));
    const sdk = join(process.env["ProgramFiles(x86)"] ?? process.env.ProgramFiles, "Windows Kits", "10", "UnionMetadata");
    const metadata = (existsSync(sdk) ? readdirSync(sdk) : [])
        .filter(version => /^10\.0\.\d+\.0$/.test(version) && Number(version.split(".")[2]) >= 19041)
        .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
        .map(version => join(sdk, version, "Windows.winmd")).find(existsSync);
    if (!framework || !metadata) throw Error("Previews require .NET Framework 4.8 and Windows SDK 10.0.19041 or newer.");
    const refs = ["System.Windows.Forms", "System.Drawing", "System.Net.Http", "System.Web.Extensions",
        "System.Runtime", "System.Runtime.WindowsRuntime", "System.Runtime.InteropServices.WindowsRuntime"];
    execFileSync(join(framework, "csc.exe"), ["/nologo", "/codepage:65001", "/target:exe", "/optimize+", "/out:" + exe,
        "/win32manifest:" + join(here, "Installer.manifest"),
        "/win32icon:" + join(here, "../icons/StreamWindows.ico"), "/reference:" + metadata,
        ...refs.map(ref => "/reference:" + join(framework, ref + ".dll")), ...sources, join(here, "WindowPreview.cs")
    ], { stdio: "inherit", windowsHide: true });
}

// Keep preview inputs, fake client files and the capture API out of the release build.
function fixture() {
    let source = readFileSync(join(here, "Installer.cs"), "utf8");
    function substitute(pattern, replacement) {
        const next = source.replace(pattern, replacement);
        assert.notEqual(next, source, "Installer preview fixture is stale at " + pattern);
        source = next;
    }
    substitute("sealed class Installer : Form", "sealed partial class Installer : Form");
    substitute("Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)", "Application.StartupPath");
    substitute(/object light=Microsoft\.Win32\.Registry\.GetValue\([^;]+;/, "object light=previewLight;");
    substitute(/if \(!smoke\) Shown\+=delegate \{ Scan\(\); \};\s+else SmokeTest\(\);/, "if(smoke) SmokeTest();");
    substitute(/    bool Running\(\) \{[^}]+\}/, "    bool Running() { return false; }");
    substitute(/    \[STAThread\] static int Main\(string\[\] args\)[\s\S]+$/, "}\n");
    return source;
}

export { fixture as installerFixture };

export function checkFrame(size, visible, edges) {
    assert.deepEqual(size, visible, "The PNG must match Windows' visible bounds");
    assert.ok(edges.length === 3 && edges.every(color => (color >>> 0) === color), "Missing ARGB frame samples");
    assert.ok(!edges.includes(0xff000000), "The captured frame has an opaque black edge");
}

export function checkRaster(dpi, clientWidth, physicalWidth, titlePixels) {
    assert.equal(physicalWidth, clientWidth, "Windows stretched the rendered form");
    assert.equal(clientWidth, Math.round(710 * dpi / 96), "Incorrect client width for this monitor");
    assert.equal(titlePixels, Math.round(25 * dpi / 96), "Incorrect heading font size for this monitor");
}

export function checkDividers(scale, update, repair, collapsed) {
    assert.equal(update, Math.round(370 * scale / 100), "Misplaced update divider");
    assert.equal(repair, Math.round(371 * scale / 100), "Misplaced repair divider");
    assert.equal(collapsed, update, "Misplaced collapsed divider");
}

function previews() {
    if (process.platform !== "win32") throw Error("Run Windows installer previews on a Windows desktop.");
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 1 || args[0] !== "--displays")) throw Error("Expected --displays or no arguments");
    const output = resolve(here, "../../dist/previews");
    const temp = mkdtempSync(join(tmpdir(), "StreamWindows preview "));
    try {
        const exe = join(temp, "Preview.exe");
        const source = join(temp, "Installer.cs");
        writeFileSync(source, fixture());
        compilePreview(exe, source, join(here, "Preview.cs"));
        const report = execFileSync(exe, args, { encoding: "utf8", windowsHide: true, timeout: 60000 });
        const scales = new Map();
        for (const row of report.trim().split(/\r?\n/)) {
            const [name, ...values] = row.split(" ");
            const [dpi, clientWidth, physicalWidth, titlePixels, divider, width, height, ...edges] = values.map(Number);
            const scale = Math.round(dpi * 100 / 96);
            checkRaster(dpi, clientWidth, physicalWidth, titlePixels);
            assert.match(name, /^(update|repair|collapsed)-(light|dark)$/);
            const png = readFileSync(join(temp, name + "-" + scale + ".png"));
            checkFrame([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], edges);
            if (!scales.has(scale)) scales.set(scale, new Map());
            scales.get(scale).set(name, { divider, png });
        }
        for (const [scale, frames] of scales) {
            assert.equal(frames.size, 6, "Missing installer previews");
            for (const state of ["update", "repair", "collapsed"]) {
                assert.ok(!frames.get(state + "-light").png.equals(frames.get(state + "-dark").png),
                    "Both themes rendered identically for " + state);
            }
            for (const theme of ["light", "dark"]) {
                const rows = ["update", "repair", "collapsed"].map(state => frames.get(state + "-" + theme).divider);
                checkDividers(scale, ...rows);
                console.log(scale + "% " + theme + " divider rows " + rows.join(" → "));
            }
            const dir = args.length ? join(output, String(scale)) : output;
            mkdirSync(dir, { recursive: true });
            for (const [name, { png }] of frames) writeFileSync(join(dir, name + ".png"), png);
        }
        console.log("Verified both themes at " + [...scales.keys()].map(n => n + "%").join(" and "));
    } finally {
        rmSync(temp, { recursive: true, force: true });
    }
}
if (import.meta.main) previews();
