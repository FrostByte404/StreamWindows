// SPDX-License-Identifier: GPL-3.0-or-later

export type Tile = { channelId: string; participantId: string; ownerId: string; key: string; };

export type Area = { left: number; top: number; width: number; height: number; };

export type Slot = { owner: string; area: Area; pin: boolean; screen: Area; };

export function valid(a?: Area): a is Area {
    return !!a && [a.left, a.top, a.width, a.height].every(Number.isFinite)
        && a.width >= 180 && a.height >= 100 && a.width <= 32768 && a.height <= 32768
        && Math.abs(a.left) <= 65536 && Math.abs(a.top) <= 65536;
}


// Pick the grid with the largest 16:9 picture per cell. Keep negative
// screen coordinates for monitors above or to the left of the primary.
export function grid(area: Area, count: number): Area[] {
    let columns = 1, best = -1;
    for (let c = 1; c <= count; c++) {
        const rows = Math.ceil(count / c);
        const score = Math.min(area.width / c, area.height / rows * 16 / 9);
        if (score >= best) { best = score; columns = c; }
    }
    const rows = Math.ceil(count / columns);
    const width = Math.floor(area.width / columns);
    const height = Math.floor(area.height / rows);
    return Array.from({ length: count }, (_, i) => {
        const row = Math.floor(i / columns);
        const inRow = Math.min(columns, count - row * columns);
        return {
            left: area.left + Math.floor((area.width - width * inRow) / 2) + i % columns * width,
            top: area.top + row * height, width, height
        };
    });
}


export function constrain(a: Area, s: Area): Area {
    const width = Math.min(a.width, s.width), height = Math.min(a.height, s.height);
    return { width, height, left: Math.max(s.left, Math.min(a.left, s.left + s.width - width)),
        top: Math.max(s.top, Math.min(a.top, s.top + s.height - height)) };
}

export function matchSlots(tiles: Tile[], slots: Slot[]) {
    const free = [...slots], pairs = new Map<Tile, Slot>();
    for (const t of tiles) {
        const i = free.findIndex(s => s.owner === t.ownerId);
        if (i >= 0) pairs.set(t, free.splice(i, 1)[0]);
    }
    for (const t of tiles) if (!pairs.has(t) && free.length) pairs.set(t, free.shift()!);
    return pairs;
}

export function snapArea(a: Area, s: Area, others: Area[]) {
    const dx = [s.left - a.left, s.left + s.width - a.left - a.width];
    const dy = [s.top - a.top, s.top + s.height - a.top - a.height];
    for (const b of others) {
        if (a.top < b.top + b.height && b.top < a.top + a.height) dx.push(b.left - a.left - a.width, b.left + b.width - a.left);
        if (a.left < b.left + b.width && b.left < a.left + a.width) dy.push(b.top - a.top - a.height, b.top + b.height - a.top);
    }
    const nearest = (offsets: number[]) => offsets.filter(d => Math.abs(d) <= 12).sort((x, y) => Math.abs(x) - Math.abs(y))[0] ?? 0;
    return { ...a, left: a.left + nearest(dx), top: a.top + nearest(dy) };
}
export function correctedSize(a: Area, old: Area, ratio: number, chrome: number) {
    if (Math.abs(a.width - old.width) >= Math.abs(a.height - old.height))
        return { ...a, height: Math.round(a.width / ratio) + chrome };
    return { ...a, width: Math.round((a.height - chrome) * ratio) };
}

