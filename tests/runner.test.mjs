import assert from "node:assert/strict";
import test from "node:test";
import { parseBatch, plan } from "../scripts/test-plan.mjs";

test("selection includes indirect renderer changes and falls back on uncertain inputs", () => {
    for (const change of ["streamWindows/native.ts", "streamWindows/ui.tsx", "streamWindows/style.css", "streamWindows/runtime.ts"]) {
        assert.equal(plan([change], true), "fast");
        assert.equal(plan([change], false), "feature");
    }
    for (const path of ["installer.mjs", "tests/desktop.mjs", "tests/call.mjs", "scripts/check.mjs", "plugin-files.txt",
        "native/test.mjs", "docs/development.md", ".github/workflows/simulator.yml", "unknown"]) {
        assert.equal(plan(["streamWindows/ui.tsx", path], true), "full");
    }
    assert.equal(plan([], true), "full");
    assert.equal(plan(["tests/call.test.mjs"], false), "plugin");
    assert.equal(plan(["tests/call.test.mjs"], true), "plugin");
    assert.equal(plan(["tests/appearance.mjs"], true), "feature");
    assert.equal(plan(["tests/call.test.mjs", "streamWindows/layout.ts"], true), "feature");
});

test("history reader preserves byte boundaries and rejects missing, non-blob and truncated inputs", () => {
    const header = "a".repeat(40);
    const data = Buffer.from(header + " blob 5\nβ\r\nX\n" + header + " blob 0\n\n");
    const blobs = parseBatch(data, ["one", "two"]);
    assert.deepEqual(blobs.get("one"), Buffer.from("β\r\nX"));
    assert.equal(blobs.get("two").length, 0);
    assert.throws(() => parseBatch(data, ["one"]), /extra/);
    for (const invalid of [data.subarray(0, -1), Buffer.from("unknown missing\n"), Buffer.from(header + " tree 1\nx\n"),
        Buffer.from(header + " blob 4\nX")])
        assert.throws(() => parseBatch(invalid, ["one", "two"]), /fixture/);
});
