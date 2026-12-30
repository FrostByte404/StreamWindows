import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { domTools, parseBatch, plan, typeTest, verifyTypeTest } from "../scripts/test-plan.mjs";

test("selection includes indirect renderer changes and falls back on uncertain inputs", () => {
    for (const change of ["streamWindows/native.ts", "streamWindows/ui.tsx", "streamWindows/runtime.ts"]) {
        assert.equal(plan([change], true), "fast");
        assert.equal(plan([change], false), "feature");
    }
    for (const path of ["installer.mjs", "tests/desktop.mjs", "tests/call.mjs", "scripts/check.mjs", "plugin-files.txt",
        "native/test.mjs", "docs/development.md", ".github/workflows/simulator.yml", "unknown"]) {
        assert.equal(plan(["streamWindows/ui.tsx", path], true), "full");
    }
    assert.equal(plan([], true), "full");
    assert.equal(plan(["streamWindows/extra.ts"], true), "full");
    assert.equal(plan(["streamWindows/style.css"], true), "feature");
    assert.equal(plan(["tests/appearance.mjs", "docs/development.md"], true), "full");
    assert.equal(plan(["tests/call.test.mjs"], false), "plugin");
    assert.equal(plan(["tests/call.test.mjs"], true), "plugin");
    assert.equal(plan(["tests/appearance.mjs"], true), "feature");
    assert.equal(plan(["tests/call.test.mjs", "streamWindows/layout.ts"], true), "feature");
});

test("every Windows verification step can use the documented DOM tools or an explicit checkout", t => {
    const root = mkdtempSync(join(tmpdir(), "sw-tools-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const tools = join(root, "dist", "dom-tools");
    assert.equal(domTools(root, {}), undefined);
    mkdirSync(join(tools, "node_modules", "jsdom"), { recursive: true });
    assert.equal(domTools(root, {}), tools);
    assert.equal(domTools(root, { STREAMWINDOWS_DOM_ROOT: root }), root);
});

test("a green test file without the actual client type check cannot qualify", () => {
    const report = "ok 1 - " + typeTest + "\n# tests 1\n# pass 1\n# fail 0\n# skipped 0\n# cancelled 0\n# todo 0\n";
    verifyTypeTest(report);
    assert.throws(() => verifyTypeTest(report.replace(typeTest, "test.mjs")), /Missing/);
    assert.throws(() => verifyTypeTest(report.replace("skipped 0", "skipped 1")), /Incomplete/);
    assert.throws(() => verifyTypeTest(report.replace("tests 1", "tests 0")), /Incomplete/);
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
