// SPDX-License-Identifier: GPL-3.0-or-later

import * as DataStore from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";
import { UserStore } from "@webpack/common";

import { type Slot, valid } from "./layout";
import { cancelLater, enabled, fault, feedback, invalidate, later, rebindWindows, resetPulse } from "./runtime";

export function keyLabel(value: string) {
    return value.replace("Meta+", "Win+");
}
export type Command = "open" | "pin" | "grid" | "return" | "home";
// Keep account and participant IDs out of the default store exported by host sync.
// Read pre-upgrade settings only until this device has saved its own copy.
let device: ReturnType<typeof DataStore.createStore> | undefined;
export function deviceStore() {
    return device ??= DataStore.createStore("StreamWindows", "preferences");
}

export async function readDevice<T>(key: string) {
    const local = await DataStore.get<T>(key, deviceStore());
    return local === undefined ? DataStore.get<T>(key) : local;
}

export type Preset = { name: string; slots: Slot[]; };
// Retain levels across host changes. The live mixer checks support before applying them.
export const maxStreamLevel = 1000;
export type Action = Exclude<Command, "pin"> | "manager" | "fullscreen";
export const defaults: Record<Action, string> = {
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
const behaviorDefaults = { autoOpen: false, autoTile: false, borderless: false, compactBar: false, remember: false, shortcuts: true };
type Behavior = typeof behaviorDefaults;
const behaviorKeys = Object.keys(behaviorDefaults) as (keyof Behavior)[];
const migrationKey = "StreamWindows:accountOptions";
function freshProfile() {
    return {
        behavior: { ...behaviorDefaults }, options: { ...options }, keys: { ...defaults }, presets: [] as Preset[],
        friends: [] as Slot[], volumes: [] as { owner: string; level: number; }[], opacity: 92
    };
}
type Profile = ReturnType<typeof freshProfile>;

// Local storage can contain a partial write or data from an older build.
// Start from known defaults and copy only fields the current UI can use.
function readProfile(data: Partial<Profile>): Profile {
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
        typeof v?.owner === "string" && v.owner && Number.isFinite(v.level) && v.level >= 0 && v.level <= maxStreamLevel).slice(0, 50);
    if (typeof data.opacity === "number" && Number.isFinite(data.opacity)) clean.opacity = Math.max(40, Math.min(100, data.opacity));
    return clean;
}

function hostOption(key: keyof Behavior, description: string) {
    return {
        type: OptionType.BOOLEAN, description, default: behaviorDefaults[key],
        onChange: (value: boolean) => hostChanged(key, value)
    } as const;
}
export const hostSettings = definePluginSettings({
    // The mirror and the DataStore migration marker can be saved independently.
    accountScoped: { type: OptionType.BOOLEAN, default: false, hidden: true, description: "Options belong to an account profile." },
    legacyRetry: { type: OptionType.STRING, default: "", hidden: true, description: "Pending recovery after an unsuccessful settings import." },
    borderless: hostOption("borderless", "Keep the title bar visible until fullscreen. Double-click the video or use the fullscreen shortcut."),
    compactBar: hostOption("compactBar", "With Borderless enabled, replace the title bar with a top-center drag handle. It hides after 1.5 seconds without pointer movement."),
    remember: hostOption("remember", "Remember the last window size and position for each stream in this call across sessions."),
    shortcuts: hostOption("shortcuts", "Use your configured shortcuts. The manager opens by default with Ctrl+Alt+M."),
    autoOpen: hostOption("autoOpen", "Open a window when you start watching a new stream. Leave this off to open streams manually."),
    autoTile: hostOption("autoTile", "Tile windows on each monitor when popouts open or close. This overrides saved positions.")
});

// A first login may have legacy options, or the host may still mirror the
// previous account. Use neutral values until ownership is known. Do not
// overwrite the only legacy copy just to mask it during a failed read.
let legacyOwner: string | undefined;
let unverified: Behavior | undefined;
function pendingLegacy(id: string) {
    const retry = hostSettings.store.legacyRetry;
    if (!retry) return;
    try {
        const saved = JSON.parse(retry);
        if (saved?.owner === id && saved.behavior)
            return { values: readProfile({ behavior: saved.behavior }).behavior, verified: saved.verified === true };
    } catch { /* Ignore incomplete recovery data. */ }
}
function keepLegacy(owner: string, behavior: Behavior, verified: boolean) {
    hostSettings.store.legacyRetry = JSON.stringify({ owner, behavior, verified });
    hostSettings.store.accountScoped = true;
}
export const settings = {
    get store() { return unverified ?? hostSettings.store; }
};
let syncingOptions = false, migrated = false;
export function behavior() {
    const result = { ...behaviorDefaults };
    for (const key of behaviorKeys) result[key] = settings.store[key];
    return result;
}
function hostChanged(key: keyof Behavior, value: boolean) {
    if (syncingOptions || !enabled || !ready || account !== currentAccount()) return;
    if (unverified) unverified[key] = value;
    if (readOnly) {
        const retry = pendingLegacy(account);
        if (retry) keepLegacy(account, { ...retry.values, [key]: value }, retry.verified);
    }
    persist();
    rebindWindows();
}
export function applyBehavior(values: Behavior) {
    syncingOptions = true;
    try {
        for (const key of behaviorKeys) {
            if (settings.store[key] !== values[key]) settings.store[key] = values[key];
        }
    } finally { syncingOptions = false; }
}
export let profile = freshProfile(), account = "", ready = false, generation = 0, readOnly = false;

export function currentAccount() {
    try { return UserStore?.getCurrentUser?.()?.id ?? ""; }
    catch { fault("getCurrentUser"); return ""; }
}
export function loadProfile() {
    const previous = account;
    const id = account = currentAccount(), version = ++generation;
    ready = readOnly = false;
    profile = freshProfile();
    // Discord may start before UserStore is ready. Leave the legacy values
    // in their original store until there is an account to migrate them to.
    // A real logout still clears the previous account's mirrored settings.
    if (!id && !previous) return;
    // Mirror the host settings UI into each account's existing profile.
    // Import legacy global values once, before another account can use them.
    const first = !previous || legacyOwner === id;
    unverified = undefined;
    const legacy = behavior();
    const hasLegacy = behaviorKeys.some(key => legacy[key] !== behaviorDefaults[key]);
    const candidate = first && !migrated && !hostSettings.store.accountScoped && hasLegacy;
    legacyOwner = candidate ? id : undefined;
    if (candidate) {
        // A login switch or a cold restart can interrupt even the first read.
        // Keep the old values bound to this account until the marker is known.
        keepLegacy(id, legacy, false);
        unverified = { ...behaviorDefaults };
    } else if (hasLegacy) applyBehavior(behaviorDefaults);
    if (!id) return;
    Promise.allSettled([readDevice<Profile>("StreamWindows:manager:" + id),
        DataStore.get<boolean>(migrationKey)]).then(([saved, migration]) => {
        if (version !== generation || !enabled) return;
        if (migration.status === "rejected") throw migration.reason;
        migrated = migrated || !!migration.value;
        unverified = undefined;
        // A missing profile read may still need the original values on retry.
        if (migrated || saved.status === "fulfilled") legacyOwner = undefined;
        if (candidate && migrated) applyBehavior(behaviorDefaults);
        if (saved.status === "rejected") throw saved.reason;
        const data = saved.value;
        if (data) profile = readProfile(data);
        const retry = pendingLegacy(id);
        const importing = !data?.behavior && (retry ? retry.verified || !migrated : !migrated && candidate);
        if (retry && !importing) hostSettings.store.legacyRetry = "";
        if (data?.behavior) {
            if (!hostSettings.store.accountScoped) hostSettings.store.accountScoped = true;
            applyBehavior(profile.behavior);
        } else if (importing) {
            const values = retry?.values ?? legacy;
            // Stage the original before either write. A cold restart can
            // interrupt both and a different account can replace the mirror.
            keepLegacy(id, values, true);
            applyBehavior(values);
        }
        ready = true;
        if (importing) persist();
        if (data || importing) rebindWindows();
        resetPulse();
        invalidate();
    }).catch(() => {
        if (version !== generation || !enabled) return;
        if (candidate && !migrated) {
            keepLegacy(id, legacy, !unverified);
            unverified ??= { ...legacy };
        }
        ready = readOnly = true;
        invalidate();
        feedback("Could not load local settings. Manager changes are temporary until restart.");
    });
}
let opacityTimer: number | undefined;
export function flushOpacity() {
    if (opacityTimer == null) return;
    cancelLater(opacityTimer);
    opacityTimer = undefined;
    saveProfile();
}
export function persist() {
    if (account !== currentAccount()) return;
    if (opacityTimer != null) return flushOpacity();
    saveProfile();
}
function saveProfile() {
    if (!ready || !account) return;
    if (!unverified && !hostSettings.store.accountScoped) hostSettings.store.accountScoped = true;
    if (readOnly) return feedback("Manager changes are temporary until restart.");
    invalidate();
    profile.behavior = behavior();
    // A different account must not mark an unresolved legacy import complete.
    if (!migrated && (!hostSettings.store.legacyRetry || pendingLegacy(account))) {
        migrated = true;
        void DataStore.update<boolean>(migrationKey, () => true).catch(() => { migrated = false; });
    }
    const snapshot = structuredClone(profile);
    const owner = account;
    void DataStore.update<Profile>("StreamWindows:manager:" + owner, () => snapshot, deviceStore()).then(() => {
        if (pendingLegacy(owner)) hostSettings.store.legacyRetry = "";
    }).catch(() => {
        if (owner === account && enabled) feedback("Could not save these settings. Check local storage.");
    });
}

export function closeProfile() {
    generation++;
    ready = false;
}

export function setOpacity(value: number) {
    profile.opacity = value;
    invalidate();
    cancelLater(opacityTimer);
    opacityTimer = later(flushOpacity, 220);
}
