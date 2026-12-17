// SPDX-License-Identifier: GPL-3.0-or-later

import { ApplicationStreamingStore, ChannelRTCStore } from "@webpack/common";

import type { Tile } from "./layout";

export const incompleteCameras = new WeakSet<Tile[]>();
export function readTiles(channelId: string | undefined, self: string): Tile[] {
    if (!channelId || !self) return [];
    const result: Tile[] = [];
    for (const p of ChannelRTCStore.getStreamParticipants(channelId)) {
        if (p.stream && (typeof p.id !== "string" || typeof p.stream.ownerId !== "string" || typeof p.stream.channelId !== "string"))
            throw Error("Unexpected participant format");
        if (!p.stream || p.stream.channelId !== channelId || p.stream.ownerId === self) continue;
        const active = ApplicationStreamingStore.getActiveStreamForStreamKey(p.id);
        if (!active || !("state" in active) || typeof active.state !== "string"
            || !["ACTIVE", "PAUSED", "RECONNECTING"].includes(active.state)) continue;
        result.push({
            channelId, participantId: p.id, ownerId: p.stream.ownerId,
            key: `DISCORD_CALL_TILE_POPOUT_${channelId}_${p.id}`
        });
    }
    // Discord indexes live USER tiles separately from screen shares. A
    // participant can appear in both lists with distinct native window keys.
    type VideoParticipant = {
        id: string; user?: { id: string; }; stream?: unknown; localVideoDisabled?: boolean;
        voiceState?: { selfVideo?: boolean; channelId?: string; };
    };
    const store = ChannelRTCStore as unknown as { getVideoParticipants?(id: string): VideoParticipant[]; };
    try {
        const seen = new Set(result.map(t => t.participantId));
        const cameras = store.getVideoParticipants?.(channelId);
        if (!cameras) incompleteCameras.add(result);
        for (const p of cameras ?? []) {
            if (!p || typeof p.id !== "string" || !p.id || p.id !== p.user?.id || p.id === self ||
                p.stream || p.localVideoDisabled || p.voiceState?.selfVideo === false || seen.has(p.id)) continue;
            if (p.voiceState?.channelId && p.voiceState.channelId !== channelId) continue;
            seen.add(p.id);
            result.push({
                channelId, participantId: p.id, ownerId: p.id, camera: true,
                key: `DISCORD_CALL_TILE_POPOUT_${channelId}_${p.id}`
            });
        }
    } catch { incompleteCameras.add(result); }
    return result;
}


export function reconnecting(t: Tile) {
    return !t.camera && (ApplicationStreamingStore.getActiveStreamForStreamKey(t.participantId) as {state?: string})?.state === "RECONNECTING";
}
