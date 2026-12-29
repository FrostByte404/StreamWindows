// Shared Discord store boundary for the deterministic and Electron calls.
export const share = owner => "guild:1:7:" + owner;
export const windowKey = id => "DISCORD_CALL_TILE_POPOUT_7_" + id;
const camera = id => ({ id, user: { id }, voiceState: { channelId: "7", selfVideo: true } });

function store(api) {
    const listeners = new Set();
    return Object.assign(api, {
        listeners,
        addChangeListener: fn => listeners.add(fn),
        removeChangeListener: fn => listeners.delete(fn),
        emit() { for (const fn of listeners) fn(); }
    });
}

function audioEngine(mode) {
    const live = new Map(), writes = [];
    function connect(id, value = mode === "percent" ? 100 : 1, context = "stream") {
        const c = {
            context, streamUserId: id, raw: value, amplitude: 100, connectionState: "CONNECTED",
            getLocalVolume: () => c.raw,
            setLocalVolume(owner, volume) {
                writes.push({ connection: c, owner, volume, context });
                if (!c.stale) c.raw = volume;
            }
        };
        if (context === "stream") live.set(id, c);
        return c;
    }
    const voice = connect("11", 73, "default");
    const unrelated = connect("99", 0.6);
    const MediaEngineStore = {
        getMediaEngine: () => ({ connections: [voice, ...live.values()] })
    };
    if (mode === "discord") MediaEngineStore.getLocalVolume = (id, context) =>
        context === "stream" ? live.get(id)?.amplitude : voice.raw;
    const actions = {
        setLocalVolume(owner, volume, context) {
            const c = live.get(owner);
            writes.push({ connection: c, owner, volume, context });
            if (!c.stale) c.amplitude = volume;
        }
    };
    return {
        MediaEngineStore, connect, live, writes, voice, unrelated,
        findByProps: name => name === "setLocalVolume" && mode === "discord" ? actions : undefined
    };
}

export function fictionalCall({ shares, cameras, audio, windows, destination }) {
    const engine = audioEngine(audio);
    const states = new Map(shares.map(owner => [owner, "ACTIVE"]));
    for (const id of shares) engine.connect(id);
    const popped = new Set(), db = new Map();
    const state = { channel: "7", cameras, openDelay: 0, closeDelay: 0, destination, notifications: [] };
    const streams = () => [...states.keys()].map(ownerId => ({ id: share(ownerId), stream: { ownerId, channelId: "7" } }));
    const rtc = store({
        getStreamParticipants: () => streams().filter(p => p.id !== state.missingParticipant),
        isParticipantPoppedOut: (_, id) => popped.has(id),
        getVideoParticipants: () => state.cameras && [
            ...state.cameras.map(camera), camera("self"), { ...camera("55"), localVideoDisabled: true },
            { ...camera("66"), voiceState: { selfVideo: false } }
        ]
    });
    const streaming = store({
        getActiveStreamForStreamKey(key) {
            const state = states.get(key.split(":").at(-1));
            return state == null ? null : { state };
        }
    });
    const popouts = store({
        getWindow: key => windows.get(key)?.w,
        getIsAlwaysOnTop: key => state.pinReadback ?? windows.get(key)?.pinned
    });
    const channel = store({ getVoiceChannelId: () => state.channel });
    const user = store({ getCurrentUser: () => ({ id: "self" }) });
    const stores = [rtc, streaming, popouts, channel, user];

    return { engine, states, popped, db, state, streams, rtc, streaming, popouts, channel, user, stores };
}

export function dispatcher({ errors, windows, state, popped, rtc, popouts, timers, view, requested, open, close }) {
    function violation(message) {
        errors.push(message);
        throw Error(message);
    }
    return function dispatch(action) {
        const { type, key, participantId: id } = action;
        switch (type) {
            case "CHANNEL_RTC_POPOUT_PARTICIPANT": popped.add(id); break;
            case "CHANNEL_RTC_RETURN_PARTICIPANT": popped.delete(id); break;
            case "CALL_TILE_POPOUT_WINDOW_OPEN":
                if (!popped.has(id)) violation("Window opened without a participant");
                requested(action);
                timers.setTimeout(() => {
                    const key = windowKey(id);
                    if (!windows.has(key)) open(key, id);
                    popouts.emit();
                }, state.openDelay);
                break;
            case "POPOUT_WINDOW_CLOSE": {
                const win = windows.get(key);
                if (!win) violation("Unknown window");
                if (win.doc.querySelector(".vc-sw-layer")) violation("Portal still mounted on close");
                timers.setTimeout(() => {
                    close(win);
                    windows.delete(key);
                    popped.delete(key.slice(windowKey("").length));
                    view();
                    popouts.emit();
                }, state.closeDelay);
                break;
            }
            case "POPOUT_WINDOW_SET_ALWAYS_ON_TOP":
                requested(action);
                if (!state.ignorePin) windows.get(key).pinned = action.alwaysOnTop;
                return;
            default: violation("Unexpected Discord action " + type);
        }
        view();
        rtc.emit();
    };
}
