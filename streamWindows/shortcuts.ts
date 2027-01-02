// SPDX-License-Identifier: GPL-3.0-or-later

import { type Action, type Command, defaults, persist, profile, settings } from "./profiles";
import { managerKey } from "./runtime";
import { voiceChannel } from "./video";

export function chord(e: KeyboardEvent) {
    // Some Windows input tools send a letter without a physical key code.
    const code = e.code || (/^[a-z]$/i.test(e.key) ? "Key" + e.key.toUpperCase() : e.key);
    if (!code || !/^(Key[A-Z]|Digit[0-9]|Enter|F([1-9]|1[0-9]|2[0-4]))$/.test(code)) return "";
    return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Meta",
        code.replace(/^(Key|Digit)/, "")].filter(Boolean).join("+");
}
export function binding(action: Action, e: KeyboardEvent) {
    const value = chord(e);
    if (!value || (!e.ctrlKey && !e.altKey && !e.metaKey && !/^F\d+$/.test(value)))
        return "Use Ctrl, Alt or Win with a letter, number or Enter, or use a function key.";
    if (Object.entries(profile.keys).some(([key, v]) => key !== action && v === value))
        return "That shortcut is already assigned.";
    profile.keys[action] = value;
    persist();
    return "";
}

export function ignoreShortcut(e: KeyboardEvent) {
    if (e.defaultPrevented || e.repeat || e.isComposing || e.getModifierState?.("AltGraph")) return true;
    // A popout's elements belong to a different window's HTMLElement class.
    const target = e.target as HTMLElement | null;
    return target?.isContentEditable || !!target?.closest?.("input,textarea,select,[contenteditable=true],[role=textbox],[data-sw-recording]");
}

export function handleShortcut(e: KeyboardEvent, openManager: () => void, run: (command: Command) => void) {
    if (!settings.store.shortcuts || ignoreShortcut(e)) return;
    const keys = chord(e);
    const command = (Object.keys(defaults) as Action[]).find(k => profile.keys[k] === keys);
    if (managerKey && command !== "manager" && command !== "return") return;
    if (!keys || !command || command === "fullscreen" || (command !== "manager" && !voiceChannel())) return;
    e.preventDefault();
    e.stopPropagation();
    if (command === "manager") openManager();
    else run(command);
}
