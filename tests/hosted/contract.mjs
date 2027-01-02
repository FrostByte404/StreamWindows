// The same assertions guard both intentionally broken and production fixtures.
export function checkShare(card, window) {
    if (!card || !window) throw Error("Watched share missing after RTC update");
}

export function checkOrder(order) {
    if (order !== "above") throw Error("Expected foreground window is covered");
}

export function checkSeam(pixels) {
    if (pixels !== 0) throw Error("Visible seam or invalid desktop sample");
}

export function verifyInputs(inputs, expected) {
    for (const file of expected)
        if (!inputs.includes(file)) throw Error("Missing client input " + file);
}

export const originalGains = Object.freeze({ 11: 0.44, 12: 1, 13: 1.37 });

export async function checkMix(engine, meter, solo) {
    for (const [id, gain] of Object.entries(originalGains)) {
        const expected = solo && id !== "11" ? 0 : gain;
        const actual = await meter(id);
        // OfflineAudioContext renders a Float32 sample.
        if (!Number.isFinite(actual) || Math.fround(actual) !== Math.fround(expected))
            throw Error("Unexpected stream gain for " + id);
    }
    if (engine.voice.raw !== 73 || engine.unrelated.raw !== 0.6 ||
        engine.writes.some(e => e.context !== "stream" || e.connection === engine.unrelated || e.connection.streamUserId !== e.owner))
        throw Error("Unexpected write outside watched streams");
}

// A frozen video holds one picture while its feed keeps producing new ones.
// Compare both clocks so a blocked call page is reported as its own fault.
export const stallLimit = 300;
export function longestStall(start, end, presented, produced) {
    const inside = list => list.filter(t => t > start && t < end);
    const widest = list => {
        const times = [start, ...inside(list), end];
        let from = start, gap = 0;
        for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] > gap) {
            from = times[i - 1];
            gap = times[i] - from;
        }
        return { from, gap };
    };
    const { from, gap } = widest(presented);
    return {
        frames: inside(presented).length, stall: Math.round(gap), feedStall: Math.round(widest(produced).gap),
        missed: produced.filter(t => t > from && t < from + gap).length
    };
}

export function checkPlayback(samples, stage, limit = stallLimit) {
    if (!samples.length) throw Error("No videos measured during " + stage);
    for (const { name, frames, stall, feedStall, missed, hidden } of samples) {
        if (![frames, stall, feedStall, missed].every(Number.isFinite) || typeof hidden !== "boolean")
            throw Error("Invalid playback sample for " + name);
        // Discord stops all incoming video 30 seconds after Chromium reports its
        // main window and every call popout hidden. Catch the report itself.
        if (hidden) throw Error(name + " was reported hidden while on screen during " + stage);
        if (feedStall > limit) throw Error("Call page stalled for " + feedStall + " ms during " + stage);
        if (!frames || stall > limit)
            throw Error(name + " froze for " + stall + " ms during " + stage + " while its feed sent " + missed + " frames");
    }
}

// Keep the baseline independent of the observed TAP counts so a missing
// group of tests cannot qualify two equally incomplete runs.
const minimumCalls = 763;
export const frameStyles = ["framed", "frameless", "thin", "transparent"];

export function verifyRuns(runs) {
    if (runs.length !== 2) throw Error("Two fresh runs required");
    const required = ["preflight", "video", "controls", "snapping", "priority", "tile", "fullscreen", "fresh-split", "restore-split", "card-reopen", "freeze-control", "layout-playback", "reopen-each", "camera-call", "cleanup"];
    for (const [index, run] of runs.entries()) {
        if (run.attempt !== index + 1 || run.error || run.desktop !== "passed" || run.windows !== frameStyles.length ||
            !Number.isInteger(run.calls) || run.calls < minimumCalls || !Array.isArray(run.checks) ||
            !required.every(name => run.checks.includes(name)))
            throw Error("Missing desktop or call checks");
    }
    const results = ({ checks, calls, windows }) => JSON.stringify({ checks, calls, windows });
    if (results(runs[0]) !== results(runs[1])) throw Error("Clean runs disagree");
}

// Scratch disposal is separate from verifying the plugin's own cleanup.
export function finishReport(report, removeScratch) {
    try {
        removeScratch();
        report.scratchCleanup = "passed";
    } catch {
        report.scratchCleanup = "warning";
    }
    const summary = ["## " + report.client + " · " + report.status, report.integration, report.revision || "Setup incomplete"];
    for (const r of report.runs)
        summary.push("- Run " + r.attempt + " · " + (r.calls || 0) + " call tests · " + (r.windows || 0) +
            " frame styles · desktop " + r.desktop + (r.error ? " · failed" : ""));
    // Known plugin problem. Keep it visible without failing unrelated changes.
    if (report.runs.some(r => r.pinCovered?.covered && !r.pinCovered.frames))
        summary.push("Known issue: a covered popout stays frozen after Pin brings it forward.");
    if (report.scratchCleanup === "warning") summary.push("Warning: scratch cleanup failed. Temporary files may remain.");
    return summary.join("\n") + "\n";
}

export function suiteCount(tap) {
    const count = name => Number(tap.match(new RegExp("^# " + name + " (\\d+)\\r?$", "m"))?.[1]);
    const tests = count("tests");
    if (!(tests > 0) || count("pass") !== tests || ["fail", "cancelled", "skipped", "todo"].some(k => count(k) !== 0))
        throw Error("Incomplete or failed test suite");
    return tests;
}

// Retry only during desktop calibration. A failed real seam read stays a failure.
export async function waitForSample(sample, accepts, label, delay) {
    let reason = "unexpected measurement";
    const deadline = Date.now() + 5000;
    for (let i = 0; i < 30 && Date.now() < deadline; i++) {
        try {
            const value = await sample();
            if (accepts(value)) return value;
            reason = "unexpected measurement";
        } catch (error) { reason = error.message; }
        await delay(80);
    }
    throw Error("Desktop unavailable: " + label + " (" + reason + ")");
}

// Every cell must lie inside the work area, touch its neighbors and leave no gap.
export function verifyGrid(area, cells) {
    for (const [i, a] of cells.entries()) {
        if (a.x < area.x || a.y < area.y || a.x + a.width > area.x + area.width || a.y + a.height > area.y + area.height)
            throw Error("Grid extends past the work area: " + JSON.stringify(cells));
        for (const b of cells.slice(i + 1))
            if (a.x + a.width > b.x && b.x + b.width > a.x && a.y + a.height > b.y && b.y + b.height > a.y)
                throw Error("Overlapping grid cells: " + JSON.stringify(cells));
    }
    if (!cells.length || cells.reduce((sum, a) => sum + a.width * a.height, 0) !== area.width * area.height)
        throw Error("Incomplete grid: " + JSON.stringify(cells));
}

// For two 16:9 videos the larger fit switches orientation at 16:9.
// Check all four edges of each half independently of the plugin's grid code.
export function verifyTile(area, windows, layout = "auto") {
    const columns = layout === "side by side" || area.width * 9 >= area.height * 16;
    const origin = columns ? "x" : "y", dimension = columns ? "width" : "height";
    const half = Math.round(area[dimension] / 2);
    const cells = [
        { ...area, [dimension]: half },
        { ...area, [origin]: area[origin] + half, [dimension]: area[dimension] - half }
    ];
    const sorted = [...windows].sort((a, b) => a[origin] - b[origin]);
    if (sorted.length !== 2 || cells.some((cell, i) => Object.keys(cell).some(k => sorted[i][k] !== cell[k])))
        throw Error("Tile did not fill the work area with two exact halves: " + JSON.stringify(sorted));
    return columns ? "columns" : "rows";
}
