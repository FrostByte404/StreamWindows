import { execFileSync } from "node:child_process";
import { join } from "node:path";

export function compileProbe(dir) {
    const csc = join(process.env.WINDIR, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
    execFileSync(csc, ["/nologo", "/out:" + join(dir, "FrameBounds.exe"), join(import.meta.dirname, "FrameBounds.cs")],
        { windowsHide: true, encoding: "utf8" });
}
