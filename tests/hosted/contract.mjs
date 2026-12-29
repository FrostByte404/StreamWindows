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

export async function checkMix(engine, meter, solo) {
    for (const id of ["11", "12", "13"]) {
        const expected = solo && id !== "11" ? 0 : 1;
        if (await meter(id) !== expected) throw Error("Unexpected stream gain for " + id);
    }
    if (engine.voice.raw !== 73 || engine.unrelated.raw !== 0.6 ||
        engine.writes.some(e => e.context !== "stream" || e.connection === engine.unrelated || e.connection.streamUserId !== e.owner))
        throw Error("Unexpected write outside watched streams");
}

// Keep the baseline independent of the observed TAP counts so a missing
// group of tests cannot qualify two equally incomplete runs.
const minimumCalls = 246;
export const frameStyles = ["framed", "frameless", "thin", "transparent"];

export function verifyRuns(runs) {
    if (runs.length !== 2) throw Error("Two fresh runs required");
    const required = ["preflight", "video", "snapping", "priority", "tile", "fullscreen", "cleanup"];
    for (const [index, run] of runs.entries()) {
        if (run.attempt !== index + 1 || run.error || run.desktop !== "passed" || run.windows !== frameStyles.length ||
            !Number.isInteger(run.calls) || run.calls < minimumCalls || !Array.isArray(run.checks) ||
            !required.every(name => run.checks.includes(name)))
            throw Error("Missing desktop or call checks");
    }
    const results = ({ checks, calls, windows }) => JSON.stringify({ checks, calls, windows });
    if (results(runs[0]) !== results(runs[1])) throw Error("Clean runs disagree");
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
            const value = sample();
            if (accepts(value)) return value;
            reason = "unexpected measurement";
        } catch (error) { reason = error.message; }
        await delay(80);
    }
    throw Error("Desktop unavailable: " + label + " (" + reason + ")");
}
