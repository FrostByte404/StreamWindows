// SPDX-License-Identifier: GPL-3.0-or-later

import { type Slot, valid } from "./layout";

export const isMac = typeof navigator !== "undefined" && /^Mac/i.test(navigator.platform);
export function keyLabel(value: string) {
    return isMac ? value.replace("Ctrl+", "Control+").replace("Meta+", "Command+").replace("Alt+", "Option+").replace("Enter", "Return") : value;
}
export type Command = "open" | "pin" | "grid" | "return" | "home";
// Manager data is local. Keep presets scoped by signed-in account.
export type Preset = { name: string; slots: Slot[]; };
export type Action = Exclude<Command, "pin"> | "manager" | "fullscreen";
export const defaults: Record<Action, string> = isMac ? {
    manager: "Ctrl+Meta+M", open: "Ctrl+Meta+P", grid: "Ctrl+Meta+G",
    return: "Ctrl+Meta+R", home: "Ctrl+Meta+H", fullscreen: "Ctrl+Meta+Enter"
} : {
    manager: "Ctrl+Alt+M", open: "Ctrl+Alt+P", grid: "Ctrl+Alt+G",
    return: "Ctrl+Alt+R", home: "Ctrl+Alt+H", fullscreen: "F11"
};
export const labels: Record<Action, string> = {
    manager: "Stream Manager", open: "Pop out all", grid: "Tile windows",
    return: "Return all", home: "Bring here", fullscreen: "Fullscreen in popout"
};
export const options = {
    button: true, floating: false, snap: false, aspect: false, restore: false,
    profiles: true, audio: false, eco: false, debug: false, pinNew: false, autoCameras: false
};
export const behaviorDefaults = { autoOpen: false, autoTile: false, borderless: false, compactBar: false, remember: false, shortcuts: true };
export type Behavior = typeof behaviorDefaults;
export const behaviorKeys = Object.keys(behaviorDefaults) as (keyof Behavior)[];
export const migrationKey = "StreamWindows:accountOptions";
export function freshProfile() {
    return {
        behavior: { ...behaviorDefaults }, options: { ...options }, keys: { ...defaults }, presets: [] as Preset[],
        friends: [] as Slot[], volumes: [] as { owner: string; level: number; }[], opacity: 92
    };
}
export type Profile = ReturnType<typeof freshProfile>;

// Local storage can contain a partial write or data from an older build.
// Start from known defaults and copy only fields the current UI can use.
export function readProfile(data: Partial<Profile>): Profile {
    const clean = freshProfile();
    for (const key of behaviorKeys) {
        const value = data.behavior?.[key];
        if (typeof value === "boolean") clean.behavior[key] = value;
    }
    for (const key of Object.keys(options) as (keyof typeof options)[]) {
        const value = data.options?.[key];
        if (typeof value === "boolean") clean.options[key] = value;
    }
    const actions = Object.keys(defaults) as Action[];
    for (const action of actions) {
        const value = data.keys?.[action];
        if (typeof value === "string" && /^(?:(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:Meta\+)?)(?:[A-Z0-9]|Enter|F(?:[1-9]|1\d|2[0-4]))$/.test(value)
            && (/Ctrl\+|Alt\+|Meta\+/.test(value) || /^F\d+$/.test(value))) clean.keys[action] = value;
    }
    // Resolve collisions introduced by invalid keys falling back to defaults.
    for (let i = 0; i < actions.length; i++) {
        const conflict = actions.find(a => clean.keys[a] !== defaults[a] && actions.some(b => a !== b && clean.keys[a] === clean.keys[b]));
        if (!conflict) break;
        clean.keys[conflict] = defaults[conflict];
    }
    const slotOK = (slot: Slot) => typeof slot?.owner === "string" && typeof slot.pin === "boolean"
        && valid(slot.area) && valid(slot.screen);
    if (Array.isArray(data.presets)) for (const preset of data.presets) {
        if (typeof preset?.name !== "string" || !preset.name.trim() || !Array.isArray(preset.slots)
            || !preset.slots.length || preset.slots.length > 50 || !preset.slots.every(slotOK)) continue;
        clean.presets.push({ name: preset.name.trim().slice(0, 36), slots: preset.slots });
        if (clean.presets.length === 24) break;
    }
    if (Array.isArray(data.friends)) clean.friends = data.friends.filter(s => slotOK(s) && s.owner).slice(0, 50);
    if (Array.isArray(data.volumes)) clean.volumes = data.volumes.filter(v =>
        typeof v?.owner === "string" && v.owner && Number.isFinite(v.level) && v.level >= 0 && v.level <= 200).slice(0, 50);
    if (typeof data.opacity === "number" && Number.isFinite(data.opacity)) clean.opacity = Math.max(40, Math.min(100, data.opacity));
    return clean;
}
