// SPDX-License-Identifier: GPL-3.0-or-later

import "./style.css";

import ErrorBoundary from "@components/ErrorBoundary";
import type { RenderModalProps } from "@vencord/discord-types";
import { Modal, React, ReactDOM, useState } from "@webpack/common";
import type { ReactNode } from "react";

import type { Action, Model, Preset } from "./index";
import type { Area, Slot, Tile } from "./layout";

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
    const value = model.level(tile);
    if (value == null) return <small>Independent audio unavailable. Use Discord’s stream volume.</small>;
    const level = Math.round(value);
    const solo = model.solo === tile.key;
    return (
        <div className="vc-sw-actions vc-sw-level">
            <input type="range" min={0} max={200} value={level}
                aria-label={"Volume for " + model.titleFor(tile.ownerId)}
                onChange={e => {
                    const value = e.currentTarget.valueAsNumber;
                    model.act(() => model.changeLevel(tile, value));
                }} />
            <span>{level}%</span>
            <button disabled={model.mixing && !solo} onClick={() => model.act(() => model.mute(tile))}>{value ? "Mute" : "Restore"}</button>
            <button aria-pressed={solo} disabled={model.channelCount < 2 || (!value && !model.mixing)}
                onClick={() => model.act(() => model.mixMode(tile))}>{solo ? "End solo" : "Solo"}</button>
            <button disabled={value === 100 && !model.mixing} onClick={() => model.act(() => model.changeLevel(tile, 100))}>Reset</button>
        </div>
    );
}

function StreamCard({ tile, model: m }: StreamProps) {
    const w = m.getWindow(tile);
    const name = m.titleFor(tile.ownerId);
    const pin = !!w && m.isPinned(tile);
    const full = !!(w && m.liveDocument(w)?.fullscreenElement);
    const position = w ? (full ? "Fullscreen" : w.outerWidth + " × " + w.outerHeight) :
        m.detached(tile) ? "Opening…" : "Watching in call";
    const screens = m.monitors();
    return (
        <div className="vc-sw-card">
            <Row title={name} hint={position}>
                {w
                    ? <button onClick={() => w.focus()}>Bring forward</button>
                    : <button className="vc-sw-primary" disabled={m.detached(tile)}
                        onClick={() => m.act(() => m.run("open", tile))}>Pop out</button>}
            </Row>
            {w && (
                <div className="vc-sw-actions">
                    <button aria-pressed={m.focused === tile.key} disabled={!m.movable(w)}
                        onClick={() => m.act(() => m.focusMode(tile))}>{m.focused === tile.key ? "Exit focus" : "Focus mode"}</button>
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
    if (!tiles.length) return <div className="vc-sw-card">
        <strong>Ready for a screen share</strong>
        <p>Join a call and watch a friend’s stream to open it here. You can design a layout before the call starts.</p>
    </div>;
    return (
        <>
            <p className="vc-sw-count">{count} popped out · {tiles.length} watching · {m.monitors().length} displays detected</p>
            {m.focused && <Row title="Focus mode" hint="Temporarily arranged on one display.">
                <button onClick={() => m.act(m.endFocus)}>Restore windows</button>
            </Row>}
            {m.mixing && <button onClick={() => m.act(m.restoreMix)}>Restore mix</button>}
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

type Draft = { slots: Slot[]; name: string; editing?: Preset; };

function Editor({ model: m, draft, close }: Props & { draft: Draft; close(): void; }) {
    const [slots, setSlots] = useState(draft.slots);
    const [name, setName] = useState(draft.name);
    const [selected, select] = useState(0);
    const tiles = m.watched();
    const screens = m.monitors();
    const active = slots[selected];
    const watched = tiles.map(t => t.ownerId);
    const owners = [...new Set([...watched, ...slots.map(s => s.owner).filter(Boolean)])];
    const missing = slots.some(s => !m.displayFor(s.screen, screens));
    function update(i: number, change: Partial<Slot>) {
        setSlots(slots.map((s, j) => i === j ? { ...s, ...change } : s));
    }
    function assign(i: number, owner: string) {
        if (owner && !owners.includes(owner)) return;
        setSlots(slots.map((s, j) => i === j ? { ...s, owner }
            : owner && s.owner === owner ? { ...s, owner: slots[i].owner } : s));
        select(i);
    }
    function arrange(screen: Area, design: string) {
        const here = (s: Slot) => m.displayFor(s.screen, screens) === screen;
        const keep = slots.filter(s => !here(s)), prior = slots.filter(here);
        const areas = m.template(screen, design);
        if (areas.some(a => a.width < 180 || a.height < 100)) return m.notify("This display is too small for that template.");
        const free = watched.filter(id => !keep.some(s => s.owner === id) && !prior.slice(0, areas.length).some(s => s.owner === id));
        if (areas.length + keep.length > 50) return m.notify("Remove a slot first. Layouts hold up to 50 windows.");
        const next = areas.map((area, i) => ({
            area, screen, pin: prior[i]?.pin ?? false, owner: prior[i]?.owner || free.shift() || ""
        }));
        setSlots([...keep, ...next]);
        select(next.length ? keep.length : 0);
    }
    function save() {
        const error = m.savePreset(name, false, slots, draft.editing);
        if (error) return m.notify(error);
        m.notify("Layout saved.");
        close();
    }
    function adjust(key: keyof Area, value: number) {
        if (!Number.isFinite(value)) return;
        const { screen, area } = active;
        const next = { ...area, [key]: Math.round(value) + (key === "left" || key === "top" ? screen[key] : 0) };
        next.width = Math.max(180, Math.min(screen.width, next.width));
        next.height = Math.max(100, Math.min(screen.height, next.height));
        update(selected, { area: m.scaleArea(next, screen, screen) });
    }
    return <>
        <div className="vc-sw-actions">
            <input type="text" aria-label="Design name" maxLength={36} placeholder="Layout name"
                value={name} onChange={e => setName(e.currentTarget.value)} />
            <button className="vc-sw-primary" disabled={!slots.length} onClick={save}>{draft.editing ? "Save changes" : "Save layout"}</button>
            <button onClick={close}>Cancel</button>
        </div>
        <p>Choose a template on each display. Drag a stream onto a slot, or select a slot to edit it. Saving keeps your windows in place.</p>
        <div className="vc-sw-actions">
            <button onClick={() => void m.detectDisplays()}>Find displays</button>
            {tiles.map(t => (
                <button key={t.key} draggable disabled={!active} aria-pressed={active?.owner === t.ownerId}
                    onDragStart={e => e.dataTransfer.setData("application/x-streamwindows", t.ownerId)}
                    onClick={() => assign(selected, t.ownerId)}>{m.titleFor(t.ownerId)}</button>
            ))}
        </div>
        {missing && <p>Some slots use missing displays. Select them below to move them to another display.</p>}
        <div className="vc-sw-displays">
            {screens.map((screen, index) => (
                <div key={index}>
                    <strong>Display {index + 1}</strong>
                    <small>{screen.width} × {screen.height} · {screen.left}, {screen.top}</small>
                    <select aria-label={"Template for display " + (index + 1)} value=""
                        onChange={e => arrange(screen, e.currentTarget.value)}>
                        <option value="" disabled>Choose template…</option>
                        {["Single", "Side by side", "Vertical stack", "Four-grid", "One large + two small", "Ultrawide", "Clear display"]
                            .map(label => <option key={label}>{label}</option>)}
                    </select>
                    <div className="vc-sw-preview" style={{ aspectRatio: screen.width / screen.height }}>
                        {slots.map((s, i) => {
                            if (m.displayFor(s.screen, screens) !== screen) return null;
                            const a = m.scaleArea(s.area, s.screen, screen);
                            const label = s.owner ? m.titleFor(s.owner) : "Any stream";
                            return <button key={i} aria-pressed={i === selected} title={label}
                                aria-label={"Slot " + (i + 1) + " · " + label}
                                draggable={!!s.owner}
                                onDragStart={e => e.dataTransfer.setData("application/x-streamwindows", s.owner)}
                                onDragOver={e => e.preventDefault()}
                                onDrop={e => {
                                    e.preventDefault();
                                    const id = e.dataTransfer.getData("application/x-streamwindows");
                                    if (id) assign(i, id);
                                }}
                                onClick={() => select(i)}
                                style={{ left: (a.left - screen.left) * 100 / screen.width + "%",
                                    top: (a.top - screen.top) * 100 / screen.height + "%",
                                    width: a.width * 100 / screen.width + "%", height: a.height * 100 / screen.height + "%" }}>
                                {i + 1} · {label}{s.pin && " · Pinned"}
                            </button>;
                        })}
                    </div>
                </div>
            ))}
        </div>
        <div className="vc-sw-actions">
            {active && <select aria-label="Selected slot" value={selected} onChange={e => select(Number(e.currentTarget.value))}>
                {slots.map((s, i) => <option key={i} value={i}>Slot {i + 1}{!m.displayFor(s.screen, screens) && " · Missing display"}</option>)}
            </select>}
            <button disabled={!screens.length || slots.length >= 50} onClick={() => {
                const screen = (active && m.displayFor(active.screen, screens)) || screens[0];
                const area = m.scaleArea(m.template(screen, "Four-grid")[0], screen, screen);
                select(slots.length);
                setSlots([...slots, { screen, area, pin: false, owner: "" }]);
            }}>Add custom slot</button>
            {active && <button onClick={() => {
                setSlots(slots.filter((_, i) => selected !== i));
                select(0);
            }}>Remove slot</button>}
        </div>
        {active && <div className="vc-sw-card">
            <div className="vc-sw-actions">
                <select aria-label="Assign stream" value={active.owner} onChange={e => assign(selected, e.currentTarget.value)}>
                    <option value="">Any stream</option>
                    {owners.map(id => <option key={id} value={id}>{m.titleFor(id)}</option>)}
                </select>
                <select aria-label="Slot display" value={screens.indexOf(m.displayFor(active.screen, screens)!)}
                    onChange={e => {
                        const screen = screens[Number(e.currentTarget.value)];
                        update(selected, { screen, area: m.scaleArea(active.area, active.screen, screen) });
                    }}>
                    <option value={-1} disabled>Missing display</option>
                    {screens.map((_, i) => <option key={i} value={i}>Display {i + 1}</option>)}
                </select>
                <button aria-pressed={active.pin} onClick={() => update(selected, { pin: !active.pin })}>Pin</button>
            </div>
            <div className="vc-sw-actions vc-sw-dimensions">
                {(["left", "top", "width", "height"] as const).map(key => {
                    const value = active.area[key] - (key === "left" || key === "top" ? active.screen[key] : 0);
                    return <label key={key}>{key}
                        <input type="number" key={selected + "/" + value} defaultValue={value}
                            onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                            onBlur={e => {
                                const n = e.currentTarget.valueAsNumber;
                                e.currentTarget.value = String(value);
                                adjust(key, n);
                            }} />
                    </label>;
                })}
            </div>
            <small>Pixels relative to this display. Press Enter to preview a change.</small>
        </div>}
        <button className="vc-sw-primary vc-sw-try" disabled={!slots.length || !tiles.length}
            onClick={() => m.act(() => m.applyPreset({ name: name.trim() || "preview", slots }))}>Apply now</button>
        <small>Moves watched streams and turns off auto-tile. Cancel discards edits only.</small>
    </>;
}

function LayoutRow({ model: m, preset, edit, share }: Props & { preset: Preset; edit(draft: Draft): void; share(text: string): void; }) {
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
                <button onClick={() => edit({ ...preset, editing: preset })}>Edit / rename</button>
                <button onClick={() => edit({ slots: preset.slots, name: preset.name.slice(0, 31) + " copy" })}>Duplicate</button>
                <button onClick={() => share(m.exportLayout(preset.slots))}>Export</button>
                <button onClick={() => setConfirm("update")}>Update</button>
                <button onClick={() => setConfirm("delete")}>Delete</button>
            </>}
        </Row>
    );
}

function Layouts({ model: m }: Props) {
    const [name, setName] = useState("");
    const screens = m.monitors();
    function preferred(s: Slot) {
        const display = s.screen && m.displayFor(s.screen, screens);
        return (display ? "Display " + (screens.indexOf(display) + 1) : "Display unavailable")
            + " · " + s.area.width + " × " + s.area.height + (s.pin ? " · Pinned" : "");
    }
    const [draft, edit] = useState<Draft | null>(null);
    const [transfer, setTransfer] = useState<string | null>(null);
    const [code, setCode] = useState("");
    if (draft) return <Editor model={m} draft={draft} close={() => edit(null)} />;
    if (transfer !== null) return <>
        <h3>{transfer ? "Export layout" : "Import layout"}</h3>
        <p>{transfer ? "Copy this text to share sizes, positions and pins. Streamer IDs and the layout name are omitted."
            : "Paste an exported layout. Displays are assigned in order. Review the preview before saving."}</p>
        <textarea aria-label="Layout JSON" value={transfer || code} readOnly={!!transfer}
            maxLength={32768} onChange={e => setCode(e.currentTarget.value)}
            onFocus={e => { if (transfer) e.currentTarget.select(); }} />
        <div className="vc-sw-actions">
            {!transfer && <button className="vc-sw-primary" onClick={() => {
                try {
                    edit({ slots: m.importLayout(code, m.monitors()), name: "" });
                    setTransfer(null);
                    setCode("");
                } catch (error) {
                    m.notify(error instanceof Error && error.message === "Missing display."
                        ? "This layout needs more displays. Use Find displays first." : "Check the exported layout text and try again.");
                }
            }}>Preview import</button>}
            <button onClick={() => setTransfer(null)}>Back</button>
        </div>
    </>;
    function save() {
        const error = m.savePreset(name);
        if (!error) setName("");
        m.notify(error || "Layout saved.");
    }
    return (
        <>
            <div className="vc-sw-actions">
                <button className="vc-sw-primary" onClick={() => edit({ slots: [], name: "" })}>Design layout</button>
                <button onClick={() => setTransfer("")}>Import</button>
                <button onClick={() => void m.detectDisplays()}>Find displays</button>
            </div>
            <p>Save open windows and pins, or design a layout from a template. Apply turns off auto-tile and fills spare slots with watched streams.</p>
            <div className="vc-sw-actions">
                <input type="text" maxLength={36} value={name} placeholder="Layout name" aria-label="Layout name"
                    onChange={e => setName(e.currentTarget.value)}
                    onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) save(); }} />
                <button className="vc-sw-primary" onClick={save}>Save current</button>
            </div>
            {m.profile.presets.map(p => <LayoutRow key={p.name} model={m} preset={p} edit={edit} share={setTransfer} />)}
            <h3>Streamer defaults</h3>
            {!m.profile.friends.length && <p>Use Set default on an open stream to remember its display, position and pin across calls.</p>}
            {m.profile.friends.map(s => (
                <Row key={s.owner} title={m.titleFor(s.owner)} hint={preferred(s)}>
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

function Mixer({ model: m }: Props) {
    const tiles = m.watched();
    const solo = tiles.find(t => t.key === m.solo);
    return <>
        <Toggle model={m} option="audio" label="Enable stream volume"
            hint="Experimental. Controls appear only for shares with a separate audio connection. Voice chat stays unchanged." />
        {m.options.audio && <>
            <div className="vc-sw-card">
                <strong>{solo ? "Solo · " + m.titleFor(solo.ownerId) : m.mixing ? "Streams muted" : "Stream mixer"}</strong>
                <small>{m.channelCount} of {tiles.length} watched streams available</small>
                <div className="vc-sw-actions">
                    {m.mixing
                        ? <button className="vc-sw-primary" onClick={() => m.act(m.restoreMix)}>Restore mix</button>
                        : <button disabled={!m.channelCount} onClick={() => m.act(() => m.mixMode())}>Mute all streams</button>}
                    <button onClick={() => m.act(m.refreshAudio)}>Refresh audio</button>
                </div>
            </div>
            <p>{m.mixing ? "Changing a slider or the available streams ends the temporary mix."
                : "Solo silences other available streams. Reset returns one stream to 100%. Save a level to reuse it when that person streams again."}</p>
            {tiles.map(t => (
                <div key={t.key} className="vc-sw-card">
                    <Row title={m.titleFor(t.ownerId)}>
                        {m.level(t) != null && <button disabled={m.mixing}
                            onClick={() => m.act(() => m.saveLevel(t))}>
                            {m.profile.volumes.some(v => v.owner === t.ownerId) ? "Update level" : "Save level"}
                        </button>}
                    </Row>
                    <Volume model={m} tile={t} />
                </div>
            ))}
            {!!m.profile.volumes.length && <>
                <h3>Saved levels</h3>
                {m.profile.volumes.map(v => (
                    <Row key={v.owner} title={m.titleFor(v.owner)} hint={Math.round(v.level) + "%"}>
                        <button onClick={() => m.act(() => m.forgetLevel(v.owner))}>Forget level</button>
                    </Row>
                ))}
            </>}
        </>}
    </>;
}

function Support({ model: m }: Props) {
    const [report, setReport] = useState("");
    return <>
        <div className="vc-sw-card">
            <Row title="StreamWindows 1.1.1" hint={m.updateStatus || "Check GitHub for a newer stable version."}>
                <button disabled={m.checking} onClick={() => void m.checkUpdates()}>Check for updates</button>
                <a href={m.releasePage} target="_blank" rel="noreferrer">Releases ↗</a>
            </Row>
        </div>
        <h3>Performance</h3>
        <Toggle model={m} option="eco" label="Reduce background checks" hint="Slower position and interruption checks reduce background work." />
        <h3>Diagnostics</h3>
        <Toggle model={m} option="debug" label="Local diagnostics" hint="Keep up to 30 events in memory. Turning this off clears them." />
        <p>The report includes feature settings, counts and any recorded events. It leaves out names, IDs and file paths. Nothing is uploaded.</p>
        <div className="vc-sw-actions">
            <button onClick={() => setReport(m.diagnosticReport())}>{report ? "Refresh report" : "Preview report"}</button>
            {report && <>
                <a download="StreamWindows-diagnostics.json" href={"data:application/json;charset=utf-8," + encodeURIComponent(report)}>Save JSON</a>
                <button onClick={() => setReport("")}>Close report</button>
            </>}
        </div>
        {report && <textarea aria-label="Diagnostics report" value={report} readOnly onFocus={e => e.currentTarget.select()} />}
    </>;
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
        case "Audio": return <Mixer model={m} />;
        case "Advanced": return <Support key={String(m.options.debug)} model={m} />;
    }
}

const icons: Record<Page, string> = {
    Streams: "M3 4h18v14H3z M8 21h8 M12 18v3 M10 8l5 3-5 3z",
    Layouts: "M3 4h18v16H3z M13 4v16 M13 12h8",
    General: "M4 7h5m4 0h7M4 17h9m4 0h3 M9 4h4v6H9z M13 14h4v6h-4z",
    Appearance: "M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18 M12 3v18 M15 7v10 M18 10v4",
    Windows: "M3 4h14v12H3z M3 8h14 M7 19v1h14V8h-1",
    Automation: "M14 2 4 14h7l-1 8 10-12h-7z",
    Audio: "M3 10v4 M7 6v12 M12 3v18 M17 7v10 M21 10v4",
    Shortcuts: "M2 5h20v14H2z M6 9h1m3 0h1m3 0h1m3 0h.1 M7 15h10",
    Advanced: "M5 7 10 12 5 17 M12 17h7"
};

export function Manager({ model, modalProps }: Props & { modalProps: RenderModalProps; }) {
    useModel(model);
    const [page, select] = useState<Page>("Streams");
    return (
        <Modal {...modalProps} title="Stream Manager" size="lg">
            <div id="vc-stream-windows-manager">
                <nav aria-label="Stream Manager pages">
                    {pages.map(name => (
                        <button key={name} aria-pressed={name === page} onClick={() => select(name)}>
                            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
                                <path d={icons[name]} />
                            </svg>
                            {name}
                        </button>
                    ))}
                </nav>
                <section key={page} aria-label={page}>
                    <h2>{page}</h2>
                    <ErrorBoundary>
                        {model.health.length > 0 && <div role="alert">
                            <strong>Stream controls paused</strong>
                            <p>Discord functions unavailable · {model.health.join(", ")}</p>
                            <p>Retry after Discord loads. If this continues, check for a compatible client or restore your previous build in the installer.</p>
                            <button onClick={() => model.recheck()}>Check again</button>
                        </div>}
                        {model.ready ? <PageContent model={model} page={page} /> : !model.health.length && <p>Loading settings…</p>}
                    </ErrorBoundary>
                </section>
                <footer role="status">{model.status || "StreamWindows 1.1.1 · Settings are saved locally"}</footer>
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
                    <button onClick={() => void m.fullscreen(w)}>{m.liveDocument(w)?.fullscreenElement ? "Exit fullscreen" : "Fullscreen"}</button>
                    <button onClick={() => m.act(() => m.setPin(tile, !pinned))}>{pinned ? "Unpin" : "Pin"}</button>
                    {m.options.audio && m.level(tile) != null && <>
                        <input type="range" aria-label="Stream volume" min={0} max={200} value={Math.round(m.level(tile)!)}
                            onChange={e => {
                                const level = e.currentTarget.valueAsNumber;
                                m.act(() => m.changeLevel(tile, level));
                            }} />
                        <button onClick={() => m.act(() => m.mixing ? m.restoreMix() : m.mute(tile))}>
                            {m.mixing ? "Restore mix" : m.level(tile) ? "Mute" : "Restore"}
                        </button>
                    </>}
                    <button onClick={() => m.act(() => m.run("return", tile))}>Return</button>
                </div>
            </div>
        </>}
    </>;
}

function Overlay({ tile, model: m, doc, w }: StreamProps & { doc: Document; w: Window; }) {
    if (m.liveDocument(w) !== doc || m.getWindow(tile) !== w) return null;
    const mount = doc.getElementById("app-mount");
    return mount ? ReactDOM.createPortal(<PopoutControls model={m} tile={tile} w={w} />, mount, tile.key) : null;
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
        {(m.config.borderless || m.options.floating) && m.overlays.map(({ tile, doc, w }) => (
            <ErrorBoundary noop key={tile.key}>
                <Overlay model={m} tile={tile} doc={doc} w={w} />
            </ErrorBoundary>
        ))}
    </>;
}

const controlsCSS = `
.vc-sw-controls {position:fixed;left:50%;bottom:0;transform:translateX(-50%);padding:25px 2px 12px;z-index:2147483645;-webkit-app-region:no-drag}
.vc-sw-controls>div {display:flex;flex-wrap:wrap;max-width:94vw;align-items:center;justify-content:center;gap:4px;border-radius:12px;padding:5px;opacity:0;transition:opacity .15s;pointer-events:none}
.vc-sw-controls:hover>div,.vc-sw-controls:focus-within>div {opacity:1;pointer-events:auto}
.vc-sw-controls input {width:88px;accent-color:#929aff;-webkit-app-region:no-drag}
.vc-sw-controls button {color:#fff;background:transparent;font:600 13px system-ui;padding:7px 10px;white-space:nowrap;border:0;border-radius:7px;cursor:pointer}
.vc-sw-controls button:hover,.vc-sw-controls button:focus-visible {background:#505bc6}
`;
