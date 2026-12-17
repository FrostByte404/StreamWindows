// SPDX-License-Identifier: GPL-3.0-or-later

import type { Area } from "./layout";

export const bar = '[data-popout-root] :is([class^="popout_"],[class*=" popout_"]) > :is([class^="titleBar_"],[class*=" titleBar_"])';
export const grip = "vc-stream-windows-grip";
export function borderlessCSS(compact: boolean, full = false) {
    // A native drag region can stop delivering mouse events. Its visibility
    // must not depend on a hover timer or mouseleave.
    return `
        ${bar} {
            display: ${compact ? "none" : "flex"} !important;
            flex-shrink: 0 !important; min-height: 28px !important;
            margin: 8px 8px 0 !important; width: auto !important;
            -webkit-app-region: drag !important; app-region: drag !important;
        }
        ${bar} :is(button, a, input, [role="button"], [class*="winButton"]) {
            -webkit-app-region: no-drag !important; app-region: no-drag !important;
        }
        #${grip} {
            position: fixed; top: 12px; left: 50%; transform: translateX(-50%);
            width: min(144px, 48vw); height: 22px; border-radius: 11px;
            background: rgb(20 22 28 / 75%); z-index: 2147483646;
            display: grid; place-items: center; user-select: none;
            -webkit-app-region: drag; app-region: drag;
        }
        #${grip}::before {
            content: ""; width: 45%; height: 4px; border-radius: 2px;
            background: rgb(255 255 255 / 80%);
        }
        ${compact ? "" : `html:has(${bar}) #${grip} { display: none !important; }`}
        ${full ? `${bar}, #${grip} { display: none !important; }` : ""}
        html:has(:fullscreen) ${bar}, html:has(:fullscreen) #${grip} { display: none !important; }
    `;
}
export function bounds(w: Window): Area {
    return { left: w.screenX, top: w.screenY, width: w.outerWidth, height: w.outerHeight };
}

export function sameValues(before: readonly unknown[], after: readonly unknown[]) {
    return before.length === after.length && before.every((value, i) => value === after[i]);
}

// One synchronous refresh can consult the same Screen for recovery, layout,
// display changes and snapping. Never retain measurements across refreshes.
let areas: Map<Screen, Area> | undefined;
export function measureScreens(refresh: () => void) {
    const previous = areas;
    areas = new Map();
    try { refresh(); } finally { areas = previous; }
}
export function workArea(s: Screen): Area {
    const cached = areas?.get(s);
    if (cached) return cached;
    const display = s as Screen & { availLeft?: number; availTop?: number; left?: number; top?: number; };
    const area = { left: display.availLeft ?? display.left ?? 0, top: display.availTop ?? display.top ?? 0,
        width: s.availWidth, height: s.availHeight };
    areas?.set(s, area);
    return area;
}
// Vencord and Equicord expose userplugin native methods through the preload.
// Keep IDs in memory only. Portable layouts contain rectangles, never IDs.
export type DesktopWindow = { key: string; id: number; full: boolean; };
type Desktop = {
    snapshot(keys: string[]): Promise<{ displays: (Area & { id: number; })[]; windows: DesktopWindow[]; }>;
    move(key: string, id: number, display: number): Promise<boolean>;
    fullscreen(key: string, id: number, full: boolean): Promise<boolean | { full: boolean; changed: boolean; }>;
    detach?(): Promise<void>;
};
export function desktop(): Desktop | undefined {
    if (typeof VencordNative === "undefined") return;
    return VencordNative.pluginHelpers?.StreamWindows as unknown as Desktop | undefined;
}
export function titleVisible(area: Area, screens: Area[]) {
    return screens.some(s => area.left < s.left + s.width - 40 && area.left + area.width > s.left + 40
        && area.top >= s.top && area.top < s.top + s.height - 24);
}
