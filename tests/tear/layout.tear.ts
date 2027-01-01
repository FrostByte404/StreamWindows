import { assert, choice, host, test } from "@anomaly/tear/mbt";
import { displayFor, exportLayout, importLayout, scaleArea, template, type Area, type Slot } from "../../streamWindows/layout";

type Action = { op: "resize" | "pin" | "edit" };
type Draft = { screen: Area; slots: Slot[] };
const hd = { left: 0, top: 0, width: 1920, height: 1080 };
const qhd = { ...hd, width: 2560, height: 1440 };

const editor = host({
    open(): Draft {
        return { screen: hd, slots: template(hd, "Side by side").map(area => ({ area, screen: hd, owner: "", pin: false })) };
    },
    act(d: Draft, a: Action) {
        if (a.op === "resize") d.screen = d.screen === hd ? qhd : hd;
        if (a.op === "pin") d.slots[0].pin = !d.slots[0].pin;
        if (a.op === "edit") {
            // Like adjust() in ui.tsx, rebase only the edited slot.
            const s = d.slots[0], screen = d.screen;
            const area = scaleArea(s.area, s.screen, screen);
            d.slots[0] = { ...s, screen, area: scaleArea({ ...area, width: area.width - 20 }, screen, screen) };
        }
        return null;
    },
    observe({ slots, screen }: Draft) {
        const code = exportLayout(slots, [screen]);
        const resolved = slots.every(s => displayFor(s.screen, [screen]) === screen);
        try {
            const restored = importLayout(code, [screen]);
            return { resolved, pins: restored.map(s => s.pin), original: slots.map(s => s.pin), error: "" };
        } catch (error) {
            return { resolved, pins: [], original: [], error: String(error) + " " + code };
        }
    }
});

export default test<Action, undefined, { editor: typeof editor }>({
    id: "portable-layout", maxSteps: 10, hosts: { editor },
    choices: () => [choice<Action>({ op: "resize" }), choice<Action>({ op: "pin" }), choice<Action>({ op: "edit" })],
    act(w, a) { w.hosts.editor.send(a); },
    check(w) {
        const { resolved, pins, original, error } = w.snapshots.editor;
        assert(resolved && !error, "one-monitor-round-trip", error);
        assert(JSON.stringify(pins) === JSON.stringify(original), "pins-survive");
    }
});
