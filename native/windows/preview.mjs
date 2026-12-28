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

export function checkFrame(size, visible, edges) {
    assert.deepEqual(size, visible, "The PNG must match Windows' visible bounds");
    assert.ok(edges.length === 3 && edges.every(color => (color >>> 0) === color), "Missing ARGB frame samples");
    assert.ok(!edges.includes(0xff000000), "The captured frame has an opaque black edge");
}

function previews() {
    if (process.platform !== "win32") throw Error("Run Windows installer previews on a Windows desktop.");
    const output = resolve(here, "../../dist/previews");
    const temp = mkdtempSync(join(tmpdir(), "StreamWindows preview "));
    try {
        const exe = join(temp, "Preview.exe");
        const source = join(temp, "Installer.cs");
        writeFileSync(source, fixture());
        compilePreview(exe, source, join(here, "Preview.cs"));
        const report = execFileSync(exe, { encoding: "utf8", windowsHide: true, timeout: 20000 });
        const frames = ["update-light", "update-dark"].map(name => {
            const row = report.split(/\r?\n/).find(line => line.startsWith(name + " "));
            assert.ok(row, "Missing preview for " + name);
            const [width, height, ...edges] = row.split(" ").slice(1).map(Number);
            const png = readFileSync(join(temp, name + ".png"));
            checkFrame([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], edges);
            return [name, png];
        });
        assert.ok(!frames[0][1].equals(frames[1][1]), "Both themes rendered identically");
        mkdirSync(output, { recursive: true });
        for (const [name, png] of frames) writeFileSync(join(output, name + ".png"), png);
        console.log("Verified light and dark Windows installer previews in dist/previews");
    } finally {
        rmSync(temp, { recursive: true, force: true });
    }
}
if (import.meta.main) previews();
