// SPDX-License-Identifier: GPL-3.0-or-later

import "./style.css";

import ErrorBoundary from "@components/ErrorBoundary";
import type { RenderModalProps } from "@vencord/discord-types";
import { Modal, React, ReactDOM, useState } from "@webpack/common";
import type { ReactNode } from "react";

import type { Action, Model, Preset } from "./index";
import type { Tile } from "./layout";

type Props = { model: Model; };
type StreamProps = Props & { tile: Tile; };
const pages = ["Streams", "Layouts", "General", "Appearance", "Windows", "Automation", "Audio", "Shortcuts", "Advanced"] as const;
type Page = typeof pages[number];

function useModel(model: Model) {
    React.useSyncExternalStore(model.subscribe, model.revision);
}

function Row({ title, hint, children }: { title: string; hint?: string; children?: ReactNode; }) {
    return (
        <div className="vc-sw-row">
            <div><strong>{title}</strong>{hint && <small>{hint}</small>}</div>
            {children}
        </div>
    );
}

function Toggle({ model, option, label, hint }: Props & {
    option: Parameters<Model["changeSetting"]>[0]; label: string; hint: string;
}) {
    return (
        <Row title={label} hint={hint}>
            <input aria-label={label} type="checkbox" role="switch"
                checked={model.config[option]}
                onChange={e => model.changeSetting(option, e.currentTarget.checked)} />
        </Row>
    );
}

function Volume({ model, tile }: StreamProps) {
    if (!model.options.audio) return null;
    const audio = model.audioFor(tile);
    if (!audio) return <small>Use Discord’s stream volume for this share.</small>;
    const level = Math.round(audio.read());
    return (
        <div className="vc-sw-actions">
            <input type="range" min={0} max={200} value={level}
                aria-label={"Volume for " + model.titleFor(tile.ownerId)}
                onChange={e => {
                    const value = e.currentTarget.valueAsNumber;
                    model.act(() => model.changeLevel(tile, value));
                }} />
            <span>{level}%</span>
            <button onClick={() => model.act(() => model.mute(tile))}>{level ? "Mute" : "Restore"}</button>
        </div>
    );
}

function StreamCard({ tile, model: m }: StreamProps) {
    const w = m.getWindow(tile);
    const name = m.titleFor(tile.ownerId);
    const pin = !!w && m.isPinned(tile);
    const full = !!w?.document.fullscreenElement;
    const position = w ? (full ? "Fullscreen" : w.outerWidth + " × " + w.outerHeight) :
        m.detached(tile) ? "Opening…" : "Watching in call";
    const screens = m.monitors();
    return (
        <div className="vc-sw-card">
            <Row title={name} hint={position}>
                {w
                    ? <button onClick={() => w.focus()}>Focus</button>
                    : <button className="vc-sw-primary" disabled={m.detached(tile)}
                        onClick={() => m.act(() => m.run("open", tile))}>Pop out</button>}
            </Row>
            {w && (
                <div className="vc-sw-actions">
                    <button aria-pressed={pin} onClick={() => m.act(() => m.setPin(tile, !pin))}>{pin ? "Unpin" : "Pin"}</button>
                    <button onClick={() => void m.fullscreen(w)}>{full ? "Exit fullscreen" : "Fullscreen"}</button>
                    <select aria-label={"Move " + name + " to display"} value="" disabled={!m.movable(w)}
                        onChange={e => {
                            const s = screens[Number(e.currentTarget.value)];
                            if (s) m.act(() => m.moveToDisplay(w, s));
                        }}>
                        <option value="" disabled>Move to…</option>
                        {screens.map((s, i) => (
                            <option key={i} value={i}>Display {i + 1} · {s.left}, {s.top}</option>
                        ))}
                    </select>
                    <button onClick={() => m.act(() => m.saveDefault(tile))}>
                        {m.profile.friends.some(s => s.owner === tile.ownerId) ? "Update default" : "Set default"}
                    </button>
                    <button onClick={() => m.act(() => m.run("return", tile))}>Return</button>
                </div>
            )}
            <Volume model={m} tile={tile} />
        </div>
    );
}

function Streams({ model: m }: Props) {
    const tiles = m.watched();
    const count = tiles.filter(t => m.getWindow(t)).length;
    if (!tiles.length) return <p>Start watching a screen share in your call to manage it here.</p>;
    return (
        <>
            <p>{count} popped out · {tiles.length} watching</p>
            <div className="vc-sw-actions">
                {(["open", "grid", "home", "return"] as const).map(id => (
                    <button key={id} className={id === "open" ? "vc-sw-primary" : undefined}
                        disabled={id === "open" ? tiles.every(m.detached) : count < (id === "grid" ? 2 : 1)}
                        onClick={() => m.act(() => m.run(id))}>{m.labels[id]}</button>
                ))}
                <button onClick={() => void m.detectDisplays()}>Find displays</button>
            </div>
            {tiles.map(t => <StreamCard key={t.key} model={m} tile={t} />)}
        </>
    );
}

function LayoutRow({ model: m, preset }: Props & { preset: Preset; }) {
    const [confirm, setConfirm] = useState<"update" | "delete" | null>(null);
    function commit() {
        if (confirm === "update") m.notify(m.savePreset(preset.name, true) || "Layout updated.");
        if (confirm === "delete") m.remove(preset);
        setConfirm(null);
    }
    return (
        <Row title={preset.name} hint={preset.slots.length + " window(s)"}>
            {confirm ? <>
                <button onClick={commit}>{confirm === "update" ? "Replace layout" : "Delete layout"}</button>
                <button onClick={() => setConfirm(null)}>Cancel</button>
            </> : <>
                <button onClick={() => m.act(() => m.applyPreset(preset))}>Apply</button>
                <button onClick={() => setConfirm("update")}>Update</button>
                <button onClick={() => setConfirm("delete")}>Delete</button>
            </>}
        </Row>
    );
}

function Layouts({ model: m }: Props) {
    const [name, setName] = useState("");
    function save() {
        const error = m.savePreset(name);
        if (!error) setName("");
        m.notify(error || "Layout saved.");
    }
    return (
        <>
            <p>Save visible windows and pins. Applying a layout turns off auto-tile and matches streamers before filling spare slots.</p>
            <div className="vc-sw-actions">
                <input type="text" maxLength={36} value={name} placeholder="Layout name" aria-label="Layout name"
                    onChange={e => setName(e.currentTarget.value)}
                    onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) save(); }} />
                <button className="vc-sw-primary" onClick={save}>Save current</button>
            </div>
            {m.profile.presets.map(p => <LayoutRow key={p.name} model={m} preset={p} />)}
            <h3>Streamer defaults</h3>
            {!m.profile.friends.length && <p>Use Set default on an open stream to remember its position and pin across calls.</p>}
            {m.profile.friends.map(s => (
                <Row key={s.owner} title={m.titleFor(s.owner)} hint={s.area.width + " × " + s.area.height + (s.pin ? " · Pinned" : "")}>
                    <button onClick={() => m.forget(s.owner)}>Forget</button>
                </Row>
            ))}
        </>
    );
}

function Shortcuts({ model: m }: Props) {
    const [recording, setRecording] = useState<Action | null>(null);
    return (
        <>
            <p>Select a shortcut and press the new keys. Escape cancels. Fullscreen requires Borderless.</p>
            <Toggle model={m} option="shortcuts" label="Main window shortcuts" hint="Active while Discord has focus, outside text fields." />
            {(Object.keys(m.defaults) as Action[]).map(action => (
                <Row key={action} title={m.labels[action]}>
                    <button aria-pressed={recording === action} onClick={() => setRecording(action)}
                        onBlur={() => setRecording(null)}
                        onKeyDown={e => {
                            if (recording !== action || e.key === "Tab") return;
                            e.preventDefault();
                            e.stopPropagation();
                            if (e.repeat || ["Control", "Meta", "Alt", "Shift"].includes(e.key)) return;
                            if (e.key === "Escape") return setRecording(null);
                            const error = m.binding(action, e.nativeEvent);
                            m.notify(error || "Shortcut saved.");
                            if (!error) setRecording(null);
                        }}>
                        {recording === action ? "Press keys…" : m.keyLabel(m.profile.keys[action])}
                    </button>
                </Row>
            ))}
            <button onClick={m.resetKeys}>Reset shortcuts</button>
        </>
    );
}

function PageContent({ page, model: m }: Props & { page: Page; }) {
    const toggle = (option: Parameters<Model["changeSetting"]>[0], label: string, hint: string) =>
        <Toggle model={m} option={option} label={label} hint={hint} />;
    switch (page) {
        case "Streams": return <Streams model={m} />;
        case "Layouts": return <Layouts model={m} />;
        case "Shortcuts": return <Shortcuts model={m} />;
        case "General": return <>
            {toggle("button", "Show Streams button", "Show a shortcut in the server rail while connected to a call.")}
            {toggle("pinNew", "Pin new popouts", "Keep streams opened by StreamWindows above other windows.")}
            {toggle("profiles", "Use streamer defaults", "Saved positions, sizes and pins take priority over call history.")}
        </>;
        case "Appearance": return <>
            {toggle("borderless", "Borderless fullscreen", "Keep the title bar until fullscreen. Double-click the picture or use the fullscreen shortcut.")}
            {toggle("compactBar", "Compact bar", "Use a smaller drag handle when Borderless is enabled.")}
            {toggle("floating", "Floating controls", "Hover near the bottom center of a popped-out stream to see its controls.")}
            <Row title="Control opacity" hint={m.profile.opacity + "%"}>
                <input aria-label="Control opacity" type="range" min={40} max={100} value={m.profile.opacity}
                    onChange={e => m.opacity(e.currentTarget.valueAsNumber)} />
            </Row>
        </>;
        case "Windows": return <>
            {toggle("snap", "Snap to edges", "Align edges within 12 pixels of another stream or a display after dragging.")}
            {toggle("aspect", "Match video shape", "Fit the video ratio after a resize. Uses 16:9 until video dimensions load.")}
            {toggle("remember", "Remember each call", "Restore the last window position and size for each share.")}
            <button onClick={() => void m.detectDisplays()}>Find displays</button>
            <p>If display access is unavailable, drag a popout to the display first. Exit fullscreen before moving windows.</p>
        </>;
        case "Automation": return <>
            <p>These settings apply only to shares you choose to watch.</p>
            {toggle("autoOpen", "Auto-open", "Pop out a stream when you start watching it.")}
            {toggle("autoTile", "Auto-tile", "Rearrange windows on each display after opening or closing a popout. Overrides saved positions and sizing.")}
            {toggle("restore", "Restore after interruption", "Reopen popouts when viewing resumes in this call within two minutes. You may need to click Watch again.")}
        </>;
        case "Audio": return <>
            <p>Experimental. Voice chat is left alone. Each slider requires a separate stream connection.</p>
            {toggle("audio", "Enable stream volume", "Show volume and mute controls on supported streams.")}
            {m.options.audio && m.watched().map(t => (
                <Row key={t.key} title={m.titleFor(t.ownerId)}><Volume model={m} tile={t} /></Row>
            ))}
            {m.options.audio && <button onClick={() => m.act(() => m.notify("Audio refreshed."))}>Refresh audio</button>}
        </>;
        case "Advanced": return <>
            <p>{m.monitors().length} known display(s)</p>
            {toggle("eco", "Reduce background checks", "Slower position and interruption checks reduce background work.")}
            {toggle("debug", "Local diagnostics", "Keep up to 30 events in memory. Turning this off clears them.")}
            {m.options.debug && <pre>{m.log.join("\n") || "No recent events."}</pre>}
        </>;
    }
}

export function Manager({ model, modalProps }: Props & { modalProps: RenderModalProps; }) {
    useModel(model);
    const [page, select] = useState<Page>("Streams");
    return (
        <Modal {...modalProps} title="Stream Manager" size="lg">
            <div id="vc-stream-windows-manager">
                <nav aria-label="Stream Manager pages">
                    {pages.map(name => (
                        <button key={name} aria-pressed={name === page} onClick={() => select(name)}>{name}</button>
                    ))}
                </nav>
                <section key={page} aria-label={page}>
                    <h2>{page}</h2>
                    <ErrorBoundary>
                        {model.ready ? <PageContent model={model} page={page} /> : <p>Loading settings…</p>}
                    </ErrorBoundary>
                </section>
                <footer role="status">{model.status || "StreamWindows 0.5.0 · Settings are saved locally"}</footer>
            </div>
        </Modal>
    );
}

// A portal keeps controls in the same document as the video, including
// when Discord makes app-mount the fullscreen element.
function PopoutControls({ tile, model: m, w }: StreamProps & { w: Window; }) {
    const pinned = m.isPinned(tile);
    return <>
        {m.config.borderless && <>
            <style>{m.borderlessCSS(m.config.compactBar)}</style>
            <div id={m.grip} title="Drag to move this stream" />
        </>}
        {m.options.floating && <>
            <style>{controlsCSS}</style>
            <div className="vc-sw-controls" role="group" aria-label="Stream controls"
                onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                <div style={{ backgroundColor: "rgba(29,32,43," + m.profile.opacity / 100 + ")" }}>
                    <button onClick={() => void m.fullscreen(w)}>{w.document.fullscreenElement ? "Exit fullscreen" : "Fullscreen"}</button>
                    <button onClick={() => m.act(() => m.setPin(tile, !pinned))}>{pinned ? "Unpin" : "Pin"}</button>
                    {m.audioFor(tile) && <button onClick={() => m.act(() => m.mute(tile))}>Mute / restore</button>}
                    <button onClick={() => m.act(() => m.run("return", tile))}>Return</button>
                </div>
            </div>
        </>}
    </>;
}

export function StreamSurface({ model: m }: Props) {
    useModel(m);
    if (!m.active) return null;
    const shortcut = m.config.shortcuts ? " · " + m.keyLabel(m.profile.keys.manager) : "";
    return <>
        {m.options.button && m.inCall && (
            <button className="vc-sw-launch" title={"Stream Manager" + shortcut} aria-label="Stream Manager" onClick={m.openManager}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <rect x="2" y="4" width="20" height="16" rx="3" />
                    <path d="M13 4v16m0-8h9" />
                </svg>
            </button>
        )}
        {(m.config.borderless || m.options.floating) && m.overlays.map(({ tile, doc, w }) => {
            const mount = !w.closed && doc.getElementById("app-mount");
            return mount ? ReactDOM.createPortal(
                <ErrorBoundary noop><PopoutControls model={m} tile={tile} w={w} /></ErrorBoundary>,
                mount, tile.key
            ) : null;
        })}
    </>;
}

const controlsCSS = `
.vc-sw-controls {position:fixed;left:50%;bottom:0;transform:translateX(-50%);padding:25px 2px 12px;z-index:2147483645;-webkit-app-region:no-drag}
.vc-sw-controls>div {display:flex;gap:4px;border-radius:12px;padding:5px;opacity:0;transition:opacity .15s;pointer-events:none}
.vc-sw-controls:hover>div,.vc-sw-controls:focus-within>div {opacity:1;pointer-events:auto}
.vc-sw-controls button {color:#fff;background:transparent;font:600 13px system-ui;padding:7px 10px;white-space:nowrap;border:0;border-radius:7px;cursor:pointer}
.vc-sw-controls button:hover,.vc-sw-controls button:focus-visible {background:#505bc6}
`;
