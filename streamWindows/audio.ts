// SPDX-License-Identifier: GPL-3.0-or-later

import type { Tile } from "./layout";

// Only change the owner on a unique, live stream connection. Never fall back
// to the default voice context, shared output or HTML media elements.
export type Connection = {
    context: string; streamUserId?: string; destroyed?: boolean; connectionState?: string;
    getLocalVolume?(user: string): number;
    setLocalVolume?(user: string, value: number): void;
};
export type AudioTarget = { connection: Connection; native: boolean; read(): number; set(level: number, transient?: boolean): boolean; };
export type AudioActions = { setLocalVolume(owner: string, amplitude: number, context: "stream"): void; };
// Discord's stream slider uses perceptual percentages, while the audio
// settings store uses amplitude with unity at 100 and +6 dB at 200%.
export function toAmplitude(percent: number) {
    const ratio = percent / 100;
    return 100 * (ratio <= 1 ? ratio ** 2.8 : 10 ** (0.3 * (ratio - 1)));
}
export function fromAmplitude(amplitude: number) {
    const ratio = amplitude / 100;
    return Math.min(200, 100 * (ratio <= 1 ? ratio ** (1 / 2.8) : 1 + Math.log10(ratio) / 0.3));
}
// Some desktop stream connections expose a gain (1 = normal, 2 = max).
// Others use percentages. Keep the unit on the connection, not the user:
// dragging a percentage slider through 1 or 2 must not change its scale.
export type VolumeUnits = "auto" | "percent" | "gain";
export type SliderWrite = { stale: Set<number>; level: number; until: number; };

type AudioState = {
    mediaStore?: { getLocalVolume?(owner: string, context: "stream"): number; };
    audioActions?: AudioActions;
    audioUnits: WeakMap<Connection, number>;
    unitOverrides: WeakMap<Connection, VolumeUnits>;
    silent: WeakMap<Connection, { raw: number; amplitude: number; }>;
    sliderWrites: WeakMap<Connection, SliderWrite>;
};

export function indexConnections(connections: Connection[]) {
    const index = new Map<string, Connection | null>();
    for (const connection of connections) {
        if (connection?.context !== "stream" || connection.destroyed || !connection.streamUserId) continue;
        const owner = connection.streamUserId;
        index.set(owner, index.has(owner) ? null : connection);
    }
    return index;
}

function volumeScale(c: Connection, owner: string, raw: number, state: AudioState) {
    const { unitOverrides, audioUnits, mediaStore } = state;
    const override = unitOverrides.get(c);
    if (override === "percent") return 1;
    if (raw > 2) {
        // A gain cannot represent this reading. Drop an incompatible override.
        unitOverrides.delete(c);
        audioUnits.set(c, 1);
    }
    if (override === "gain" && raw <= 2) return 100;
    if (!audioUnits.has(c) && raw > 0) {
        // Only use the stream-scoped percentage as corroboration. The store
        // can lag behind direct connection writes. Never probe by writing.
        try {
            const percent = mediaStore?.getLocalVolume?.(owner, "stream");
            if (percent === raw) audioUnits.set(c, 1);
            else if (percent === Math.round(raw * 100)) audioUnits.set(c, 100);
        } catch { /* Optional on older clients. */ }
    }
    return audioUnits.get(c) ?? 100;
}
export function createTarget(t: Tile, connections: Connection[] | Map<string, Connection | null>, state: AudioState): AudioTarget | undefined {
    const c = (Array.isArray(connections) ? indexConnections(connections) : connections).get(t.ownerId);
    if (!c || t.camera) return;
    const live = () => !c.destroyed && c.context === "stream" && c.streamUserId === t.ownerId
        && (c.connectionState == null || c.connectionState === "CONNECTED");
    if (!live() || typeof c.getLocalVolume !== "function" || typeof c.setLocalVolume !== "function") return;
    const { mediaStore: store, audioActions: actions, unitOverrides, silent, sliderWrites, audioUnits } = state;
    const native = !!actions && typeof store?.getLocalVolume === "function" && (unitOverrides.get(c) ?? "auto") === "auto";
    const amplitude = () => store!.getLocalVolume!(t.ownerId, "stream");
    const read = () => {
        const raw = c.getLocalVolume!(t.ownerId);
        if (!Number.isFinite(raw) || raw < 0 || (!native && raw > 200)) return NaN;
        let level: number;
        if (native) {
            const value = amplitude();
            if (!Number.isFinite(value) || value < 0 || value > 200) return NaN;
            const muted = silent.get(c);
            if (muted && muted.amplitude === value && raw === 0) return 0;
            silent.delete(c);
            level = fromAmplitude(value);
        } else level = raw * volumeScale(c, t.ownerId, raw, state);
        level = Math.round(level * 100) / 100;
        const pending = sliderWrites.get(c);
        if (pending) {
            if (level !== pending.level && pending.stale.has(level) && Date.now() < pending.until) return pending.level;
            sliderWrites.delete(c);
        }
        return level;
    };
    return {
        connection: c,
        native,
        read,
        set: (n, transient = false) => {
            if (!Number.isFinite(n) || !live()) return false;
            try {
                const percent = Math.min(200, Math.max(0, n));
                if (native) {
                    if (!transient) {
                        // Pair the same stream-scoped action and store. The
                        // connection getter may be capped at 2 indefinitely.
                        actions!.setLocalVolume(t.ownerId, toAmplitude(percent), "stream");
                    } else if (!percent) {
                        // Solo and mute-all must never persist in Discord.
                        const raw = c.getLocalVolume!(t.ownerId);
                        const value = amplitude();
                        if (!Number.isFinite(raw) || raw <= 0 || !Number.isFinite(value) || value <= 0) return false;
                        c.setLocalVolume!(t.ownerId, 0);
                        silent.set(c, { raw, amplitude: value });
                    } else {
                        const saved = silent.get(c);
                        if (!saved || saved.amplitude !== amplitude() || c.getLocalVolume!(t.ownerId) !== 0) return false;
                        c.setLocalVolume!(t.ownerId, saved.raw);
                        silent.delete(c);
                    }
                    sliderWrites.delete(c);
                    return true;
                }
                const raw = c.getLocalVolume!(t.ownerId);
                if (!Number.isFinite(raw) || raw < 0 || raw > 200) return false;
                const scale = volumeScale(c, t.ownerId, raw, state);
                c.setLocalVolume!(t.ownerId, percent / scale);
                audioUnits.set(c, scale);
                sliderWrites.delete(c);
                return true;
            } catch { return false; }
        }
    };
}
