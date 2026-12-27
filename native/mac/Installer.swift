// SPDX-License-Identifier: GPL-3.0-or-later
import AppKit
import Darwin

let fm = FileManager.default
let support = fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support")
let base = support.appendingPathComponent("StreamWindows")
let tasks = ["Install or update", "Repair connection", "Build only", "Remove plugin", "Restore 0.3.0", "Update client", "Restore previous"]
let modes = ["install", "link", "build", "remove", "rollback", "client", "restore"]
let help = [
    "Build from source. Connect Discord only if it isn’t already using this build.",
    "Connect a previously built copy without downloading dependencies or rebuilding.",
    "Build the plugin without applying it to Discord. An already connected build will update.",
    "Remove only StreamWindows from this build. Keep the client and other plugins.",
    "Rebuild using a verified 0.3.0 backup for this client. Requires an installed 1.2.0 copy.",
    "Check the latest client code and build separately. The current managed build is saved.",
    "Restore the full build saved before the last client update. Keep the replaced files."
]

func locate() -> [URL] {
    var found = [URL]()
    func add(_ url: URL) {
        if ["Discord.app", "Discord Canary.app", "Discord PTB.app", "Discord Development.app"].contains(url.lastPathComponent),
           fm.fileExists(atPath: url.appendingPathComponent("Contents/Resources/app.asar").path),
           !found.contains(where: { $0.path == url.path }) { found.append(url) }
    }
    for app in NSWorkspace.shared.runningApplications {
        if let url = app.bundleURL { add(url) }
    }
    for (key, name) in [("discord", "Discord.app"), ("discordptb", "Discord PTB.app"),
                        ("discordcanary", "Discord Canary.app"), ("discorddevelopment", "Discord Development.app")] {
        let folder = support.appendingPathComponent(key)
        let versions = (try? fm.contentsOfDirectory(atPath: folder.path)) ?? []
        for v in versions.filter({ $0.hasPrefix("app-") }).sorted(by: { $0.compare($1, options: .numeric) == .orderedDescending }) {
            add(folder.appendingPathComponent(v).appendingPathComponent(name))
        }
        add(URL(fileURLWithPath: "/Applications").appendingPathComponent(name))
        add(fm.homeDirectoryForCurrentUser.appendingPathComponent("Applications").appendingPathComponent(name))
    }
    return found
}

final class Installer: NSObject, NSApplicationDelegate, NSWindowDelegate {
    let window = NSWindow(contentRect: NSRect(x: 0,y: 0,width: 670,height: 650),
                          styleMask: [.titled,.closable,.miniaturizable], backing: .buffered, defer: false)
    let client = NSSegmentedControl(labels: ["Vencord","Equicord"], trackingMode: .selectOne, target: nil, action: nil)
    let task = NSPopUpButton(frame:.zero, pullsDown:false), source = NSPopUpButton(frame:.zero, pullsDown:false), discord = NSPopUpButton(frame:.zero, pullsDown:false)
    let progress = NSProgressIndicator(), log = NSTextView()
    let hint = NSTextField(wrappingLabelWithString: ""), status = NSTextField(wrappingLabelWithString: "")
    var controls = [NSControl]()
    var sources = [String](), targets = [String]()
    let viewMode = NSSegmentedControl(labels:["Standard", "Advanced"], trackingMode:.selectOne, target:nil, action:nil)
    let unusedDiscord = NSTextField(labelWithString:"")
    let summary = NSTextField(wrappingLabelWithString:"")
    let advice = NSTextField(wrappingLabelWithString:"")
    var advancedViews = [NSView](), detailViews = [NSView]()
    var locateButton: NSButton!, rescan: NSButton!, details: NSButton!
    var installTools: NSButton!, openLog: NSButton!
    var expanded = false, recovery = ""
    var advanced: Bool { viewMode.selectedSegment == 1 }
    var plan = "blocked"
    var probing = false
    var reviewing = false
    var fromRevision = "", revision = ""
    var startButton: NSButton!
    var process: Process?
    var logURL: URL?
    var lastSetupLog: URL?
    var timer: Timer?
    var mod: String { client.selectedSegment == 0 ? "Vencord" : "Equicord" }
    var mode: String { modes[task.indexOfSelectedItem] }
    var connects: Bool { !advanced || mode == "install" || mode == "link" }
    var root: String { sources[source.indexOfSelectedItem] }
    var app: String { targets[discord.indexOfSelectedItem] }

    func put(_ view: NSView, _ x: Int, _ y: Int, _ w: Int, _ h: Int) {
        view.frame = NSRect(x: CGFloat(x), y: CGFloat(650-y-h), width: CGFloat(w), height: CGFloat(h))
        view.autoresizingMask.insert(.minYMargin)
        window.contentView!.addSubview(view)
    }
    func label(_ text: String, _ x: Int, _ y: Int, _ w: Int, _ size: CGFloat = 13, secondary: Bool = false) {
        let v = NSTextField(labelWithString: text)
        v.font = .systemFont(ofSize: size, weight: secondary ? .regular : .semibold)
        v.textColor = secondary ? .secondaryLabelColor : .labelColor
        put(v,x,y,w,Int(size)+10)
    }
    @discardableResult func button(_ title: String, _ action: Selector, _ x: Int, _ y: Int, _ width: Int, lock: Bool = true) -> NSButton {
        let b = NSButton(title: title, target: self, action: action)
        b.bezelStyle = .rounded
        put(b,x,y,width,34)
        if lock { controls.append(b) }
        return b
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        window.title = "StreamWindows Installer"
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()
        let menu = NSMenu(), top = NSMenuItem(), sub = NSMenu()
        menu.addItem(top); top.submenu = sub
        sub.addItem(withTitle: "Quit StreamWindows", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = NSMenuItem(), editMenu = NSMenu(title: "Edit")
        menu.addItem(edit); edit.submenu = editMenu
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        NSApp.mainMenu = menu
        let icon = NSImageView()
        icon.image = NSApp.applicationIconImage
        icon.imageScaling = .scaleProportionallyUpOrDown
        put(icon,30,26,48,46)
        label("StreamWindows",92,18,480,25)
        label("Installer and plugin  •  v1.2.0",93,53,278,13,secondary:true)
        viewMode.selectedSegment = 0
        viewMode.target = self; viewMode.action = #selector(switchMode)
        put(viewMode,418,31,225,32)
        controls.append(viewMode)
        let rule = NSBox(); rule.boxType = .separator; put(rule,30,91,610,1)
        label("Client",30,119,100)
        client.selectedSegment = 0; client.target = self; client.action = #selector(selectClient)
        client.segmentStyle = .rounded
        put(client,133,111,255,32)
        rescan = button("Rescan",#selector(scan),535,111,109)
        let before = window.contentView!.subviews.count
        label("Action",30,164,100)
        task.addItems(withTitles: tasks); task.target = self; task.action = #selector(reviewTask)
        put(task,132,157,252,32)
        hint.font = .systemFont(ofSize: 12); hint.textColor = .secondaryLabelColor
        put(hint,136,194,500,38)
        label("Source",30,241,100); put(source,132,234,399,32)
        button("Choose…",#selector(pickSource),535,232,109)
        label("Discord",30,286,100); put(discord,132,279,399,32)
        locateButton = button("Locate…",#selector(pickApp),535,277,109)
        unusedDiscord.textColor = .secondaryLabelColor
        put(unusedDiscord,136,284,500,25)
        advancedViews = Array(window.contentView!.subviews.dropFirst(before))
        source.target = self; source.action = #selector(reviewTask)
        discord.target = self; discord.action = #selector(reviewTask)
        put(status,30,157,610,40)
        advice.font = .systemFont(ofSize: 14)
        put(advice,30,201,610,50)
        summary.font = .systemFont(ofSize: 13)
        summary.textColor = .secondaryLabelColor
        summary.isSelectable = true
        put(summary,30,258,610,92)
        controls += [client,task,source,discord]
        progress.isIndeterminate = false; progress.maxValue = 5; progress.style = .bar; progress.isHidden = true
        put(progress,30,360,610,10)
        details = button("Details  ▸",#selector(toggleDetails),26,382,105,lock:false)
        button("Check for updates",#selector(releases(_:)),133,382,180,lock:false)
        startButton = button("Continue…",#selector(start),432,382,213)
        startButton.keyEquivalent = "\r"
        let first = window.contentView!.subviews.count
        label("Setup history",30,440,154)
        button("Privacy Settings",#selector(settings),196,433,160,lock:false)
        installTools = button("Install Tools",#selector(tools),359,433,130)
        openLog = button("Show full log",#selector(reveal),492,433,152,lock:false)
        let scroll = NSScrollView()
        scroll.borderType = .bezelBorder; scroll.hasVerticalScroller = true
        log.isEditable = false; log.isSelectable = true; log.font = .monospacedSystemFont(ofSize: 11, weight: .regular)
        log.textContainerInset = NSSize(width: 8,height: 8)
        log.autoresizingMask = [.width]; log.isVerticallyResizable = true
        log.textContainer?.widthTracksTextView = true
        put(scroll,30,475,610,137); scroll.documentView = log
        log.frame = NSRect(origin:.zero, size:scroll.contentSize)
        log.string = "Setup logs stay on this Mac."
        detailViews = Array(window.contentView!.subviews.dropFirst(first))
        refreshSources(); displayMode(); changed(); showDetails(false)
        window.center()
        if !CommandLine.arguments.contains("--smoke-test") { scan() }
        else { targets = [""]; fill(discord, paths:targets, fallback:"Choose Discord.app…") }
        if CommandLine.arguments.contains("--smoke-test") {
            guard let file = Bundle.main.object(forInfoDictionaryKey: "CFBundleIconFile") as? String,
                  let url = Bundle.main.resourceURL?.appendingPathComponent(file),
                  let icon = NSImage(contentsOf: url), icon.isValid else {
                fatalError("Missing or invalid installer icon")
            }
            precondition(releaseMessage("v1.10.0")?.contains("available") == true)
            precondition(releaseMessage("v1.2.0")?.contains("No newer") == true && releaseMessage("invalid") == nil)
            precondition(task.numberOfItems == 7 && !sources.isEmpty && source.numberOfItems > 0)
            precondition(!advanced && task.isHidden && !summary.isHidden)
            viewMode.selectedSegment = 1; switchMode()
            precondition(!task.isHidden && summary.isHidden)
            task.selectItem(at:2); reviewTask()
            precondition(!locateButton.isEnabled && !discord.isEnabled && hint.stringValue.contains("already connected"))
            precondition(locateButton.isHidden && discord.isHidden && !unusedDiscord.isHidden)
            task.selectItem(at:1); reviewTask()
            precondition(locateButton.isEnabled && discord.isEnabled && startButton.title.hasPrefix("Repair"))
            precondition(!locateButton.isHidden && !discord.isHidden && unusedDiscord.isHidden)
            task.selectItem(at:6); reviewTask()
            precondition(!locateButton.isEnabled && !discord.isEnabled && startButton.title.hasPrefix("Restore previous"))
            viewMode.selectedSegment = 0; displayMode()
            precondition(connects)
            for (code, action) in ["source":"Choose source…", "discord":"Locate Discord…", "rescan":"Rescan"] {
                log.string = "SWPLAN|blocked|Equicord||Unknown|Arbitrary message|\(code)"
                showPlan()
                precondition(startButton.title == action && rescan.isHidden == (code == "rescan"))
            }
            log.string = "SWPLAN|git|Vencord||Unknown|Install Apple Command Line Tools."
            showPlan(); showDetails(true)
            precondition(startButton.title == "Install Tools" && installTools.isHidden && !detailViews[0].isHidden)
            log.string = "SWPLAN|ready|Equicord|Equicord|1.1.4-stable|Open Discord and enable StreamWindows in Plugins."
            showPlan(); showDetails(false)
            precondition(summary.stringValue.contains("Installed  1.1.4 ") && !summary.stringValue.contains("-stable"))
            precondition(log.string.contains("1.1.4-stable") && startButton.title == "Open Discord" && !expanded)
            log.string = "A repair failed."
            finished(21)
            precondition(expanded && !detailViews[0].isHidden && startButton.title == "Repair connection")
            precondition(log.string.contains("failed"))
            exit(0)
        }
        window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
    }
    func releaseMessage(_ tag: String) -> String? {
        guard tag.range(of: #"^v[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}\z"#, options:.regularExpression) != nil else { return nil }
        return tag.compare("v1.2.0", options:.numeric) == .orderedDescending
            ? "StreamWindows \(tag) is available." : "No newer stable release found. This installer includes v1.2.0."
    }
    @objc func releases(_ sender: NSButton) {
        sender.isEnabled = false
        sender.title = "Checking GitHub…"
        var request = URLRequest(url: URL(string:"https://api.github.com/repos/FrostByte404/StreamWindows/releases/latest")!, timeoutInterval:8)
        request.setValue("StreamWindows/1.2.0", forHTTPHeaderField:"User-Agent")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with:request) { data, response, _ in
            let json = data.flatMap { try? JSONSerialization.jsonObject(with:$0) as? [String:Any] }
            let tag = (response as? HTTPURLResponse)?.statusCode == 200 ? json?["tag_name"] as? String : nil
            DispatchQueue.main.async {
                sender.isEnabled = true
                sender.title = "Check for updates"
                let alert = NSAlert()
                alert.messageText = tag.flatMap(self.releaseMessage) ?? "Could not check GitHub. You can still install this version."
                alert.addButton(withTitle:"Open Releases")
                alert.addButton(withTitle:"Close")
                if alert.runModal() == .alertFirstButtonReturn {
                    NSWorkspace.shared.open(URL(string:"https://github.com/FrostByte404/StreamWindows/releases/latest")!)
                }
            }
        }.resume()
    }
    func state(_ title: String, warning: Bool = false, success: Bool = false) {
        status.font = .systemFont(ofSize: advanced ? 13 : 20, weight: .semibold)
        status.stringValue = (warning ? "⚠  " : success ? "✓  " : "") + title
        status.textColor = warning ? .systemOrange : success ? .systemGreen : .labelColor
    }
    @objc func toggleDetails() { showDetails(!expanded) }
    func showDetails(_ visible: Bool) {
        expanded = visible
        for view in detailViews { view.isHidden = !visible }
        installTools.isHidden = !visible || (!advanced && plan == "git")
        openLog.isEnabled = lastSetupLog != nil
        details.title = visible ? "Details  ▾" : "Details  ▸"
        // Keep controls anchored to the title bar when the history drawer opens.
        var frame = window.frame
        let delta: CGFloat = (visible ? 636 : 438) - window.contentView!.bounds.height
        frame.size.height += delta
        frame.origin.y -= delta
        window.setFrame(window.constrainFrameRect(frame, to: window.screen), display: true)
    }
    func displayMode() {
        for view in advancedViews { view.isHidden = !advanced }
        summary.isHidden = advanced
        advice.isHidden = advanced
        status.font = .systemFont(ofSize: advanced ? 13 : 20, weight: .semibold)
        status.frame.origin.y = window.contentView!.bounds.height - (advanced ? 363 : 197)
    }
    @objc func switchMode() {
        displayMode()
        if advanced { reviewTask() } else { selectClient() }
    }
    @objc func selectClient() {
        refreshSources()
        if advanced { reviewTask() } else { check(false) }
    }
    @objc func reviewTask() {
        changed()
        guard advanced, process == nil else { return }
        progress.isHidden = true
        if connects && app.isEmpty { state("Choose a Discord installation.") }
        else if mode == "build" { state("Only the selected source will be rebuilt.") }
        else { state(connects ? "Review the source and Discord location before continuing." : "Review the selected source before continuing.") }
    }
    func changed() {
        hint.stringValue = help[task.indexOfSelectedItem]
        discord.isEnabled = connects && process == nil
        locateButton.isEnabled = discord.isEnabled
        discord.isHidden = !advanced || !connects
        locateButton.isHidden = discord.isHidden
        unusedDiscord.isHidden = !advanced || connects
        unusedDiscord.stringValue = connects ? "" : "No Discord location needed for " + tasks[task.indexOfSelectedItem] + "."
        let next = recovery == "source" ? "Choose source…" : recovery == "discord" ? "Locate Discord…" : "Rescan"
        let titles = ["install":"Install StreamWindows", "update":"Update to 1.2.0", "link":"Repair connection",
                      "rebuild":"Rebuild and repair", "ready":"Open Discord", "blocked":next,
                      "git":"Install Tools", "prepare":"Prepare and install"]
        startButton.title = advanced ? tasks[task.indexOfSelectedItem] + "…" : titles[plan] ?? "Rescan"
        rescan.isHidden = !advanced && startButton.title == "Rescan"
        installTools.isHidden = !expanded || (!advanced && plan == "git")
        openLog.isEnabled = lastSetupLog != nil
    }
    func recover() {
        guard recovery == "source" || recovery == "discord" else { scan(); return }
        task.selectItem(at:0)
        viewMode.selectedSegment = 1
        switchMode()
        if recovery == "discord" { pickApp() }
        else if sources.count > 1 { source.performClick(nil) }
        else { pickSource() }
    }
    func check(_ detect: Bool) {
        plan = "blocked"; recovery = ""
        progress.isHidden = true
        advice.stringValue = "Checking local tools and client files. No downloads or changes to Discord."
        summary.stringValue = ""
        if app.isEmpty {
            recovery = "discord"
            state("Discord not found", warning:true)
            advice.stringValue = "Choose the Discord app, or launch Discord once and rescan."
            changed(); return
        }
        probing = true
        execute(detect)
    }
    func showPlan() {
        let line = log.string.components(separatedBy:"\n").last { $0.hasPrefix("SWPLAN|") } ?? ""
        let parts = line.components(separatedBy:"|")
        recovery = ""
        guard [6,7].contains(parts.count), ["Vencord","Equicord"].contains(parts[2]) else {
            state("Setup check failed", warning:true)
            advice.stringValue = "Review Details, check Git and Apple Command Line Tools and rescan."
            plan = "blocked"; changed(); showDetails(true); return
        }
        client.selectedSegment = parts[2] == "Vencord" ? 0 : 1
        refreshSources()
        if !parts[3].isEmpty, let i = sources.firstIndex(where:{ ($0 as NSString).lastPathComponent == parts[3] }) {
            source.selectItem(at:i)
        }
        plan = parts[1]
        if plan == "blocked" && parts.count == 7 { recovery = parts[6] }
        let version = parts[4].replacingOccurrences(of:"-stable", with:"")
        let known = !["blocked","git","prepare"].contains(plan)
        let sourceName = known ? (root.isEmpty ? "New managed copy" : (root as NSString).lastPathComponent) : "Not selected"
        summary.stringValue = "Installed  \(version)      ·      Available  1.2.0\nDiscord    \(app)\nSource     \(sourceName)"
        summary.toolTip = app + "\n" + (known ? root : sourceName)
        let blocked = ["git","blocked"].contains(plan)
        let quit = !blocked && plan != "ready" && running
        let titles = ["ready":"Connected", "git":"Command Line Tools required", "blocked":"Action needed",
                      "update":"Update available", "link":"Connection required", "rebuild":"Rebuild required"]
        state(quit ? "Discord is running" : titles[plan] ?? "Ready to install", warning:blocked || quit, success:plan == "ready")
        advice.stringValue = quit ? "Quit Discord with Command-Q, then continue with setup." : parts[5]
        log.string = "Setup check · \(mod) · \(plan)\nPlugin build  \(parts[4])\nDiscord  \(app)\nSource  " + (known && !root.isEmpty ? root : sourceName)
        if lastSetupLog != nil { log.string += "\nPrevious setup output is available in Show full log." }
        changed()
    }
    var running: Bool {
        NSWorkspace.shared.runningApplications.contains { $0.bundleURL?.path == app && !app.isEmpty }
    }
    func fill(_ popup: NSPopUpButton, paths: [String], fallback: String) {
        popup.removeAllItems()
        for path in paths {
            let title = path.isEmpty ? fallback : path.replacingOccurrences(of: fm.homeDirectoryForCurrentUser.path + "/", with: "~/", options: .anchored)
            popup.addItem(withTitle: title)
            popup.lastItem?.toolTip = path
        }
        popup.selectItem(at: 0)
        popup.cell?.lineBreakMode = .byTruncatingMiddle
    }
    @objc func refreshSources() {
        let folder = base.appendingPathComponent("clients")
        let entries = (try? fm.contentsOfDirectory(atPath: folder.path)) ?? []
        let matches = entries.filter { $0 == mod || $0.hasPrefix(mod + "-") }.sorted()
        sources = matches.map { folder.appendingPathComponent($0).path }.filter { fm.fileExists(atPath: $0 + "/package.json") }
        if sources.isEmpty { sources = [""] }
        fill(source, paths:sources, fallback:"New managed copy of " + mod)
    }
    @objc func scan() {
        targets = locate().map { $0.path }
        if targets.isEmpty { targets = [""] }
        fill(discord, paths:targets, fallback:"Choose Discord.app…")
        if !advanced { refreshSources(); check(true); return }
        reviewTask()
    }
    @objc func pickSource() {
        let p = NSOpenPanel(); p.canChooseDirectories = true; p.canChooseFiles = false
        p.message = "Choose a trusted " + mod + " source folder containing package.json."
        if p.runModal() == .OK, let url = p.url {
            sources.removeAll { $0 == url.path }; sources.insert(url.path,at:0)
            fill(source,paths:sources,fallback:"New managed copy of " + mod)
            reviewTask()
        }
    }
    @objc func pickApp() {
        let p = NSOpenPanel(); p.canChooseDirectories = false; p.canChooseFiles = true
        p.message = "Choose the Discord app containing app.asar. The copy in Applications may be a launcher."
        p.directoryURL = support.appendingPathComponent("discord")
        if p.runModal() == .OK, let url = p.url {
            targets.removeAll { $0 == url.path }; targets.insert(url.path,at:0)
            fill(discord,paths:targets,fallback:"Choose Discord.app…")
            reviewTask()
        }
    }
    @objc func settings() {
        NSWorkspace.shared.open(URL(string:"x-apple.systempreferences:com.apple.preference.security")!)
    }
    @objc func tools() {
        let p = Process(); p.executableURL = URL(fileURLWithPath:"/usr/bin/xcode-select")
        p.arguments = ["--install"]
        do { try p.run(); status.stringValue = "If prompted, complete Apple’s Command Line Tools installation before retrying." }
        catch { status.stringValue = error.localizedDescription }
    }
    @objc func reveal() {
        if let file = lastSetupLog { NSWorkspace.shared.activateFileViewerSelecting([file]) }
        else { status.stringValue = "The first log is created when setup starts." }
    }
    @objc func start() {
        guard process == nil else { return }
        if !advanced {
            if plan == "ready" {
                NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: app), configuration: NSWorkspace.OpenConfiguration()) { _, error in
                    if let error = error { self.status.stringValue = error.localizedDescription }
                }
                return
            }
            if plan == "git" { tools(); return }
            if plan == "blocked" || app.isEmpty { recover(); return }
        }
        if advanced && connects && app.isEmpty { scan(); if app.isEmpty { return } }
        if advanced && ["remove","link","rollback","client","restore"].contains(mode) && root.isEmpty {
            status.stringValue = "Choose an existing source folder first."; return
        }
        if (connects || mode == "client" || mode == "restore") && running {
            if advanced { state("Quit Discord with Command-Q, then try again.", warning:true) }
            else { state("Discord is running", warning:true); advice.stringValue = "Quit Discord with Command-Q, then try again." }
            return
        }
        if advanced && mode == "client" {
            reviewing = true
            probing = true
            execute(false)
            return
        }
        let prompt = NSAlert()
        prompt.messageText = startButton.title + " · " + mod
        let path = root.isEmpty ? base.appendingPathComponent("clients/" + mod).path : root
        prompt.informativeText = (advanced ? help[task.indexOfSelectedItem] : advice.stringValue) + "\n\n" + path + (connects ? "\n\nDiscord may be modified at\n" + app : "") + "\n\nSetup may download tools and run the selected project’s scripts. Only continue with trusted source."
        prompt.addButton(withTitle:"Continue"); prompt.addButton(withTitle:"Cancel")
        guard prompt.runModal() == .alertFirstButtonReturn else { return }
        probing = false
        execute(false)
    }
    func execute(_ detect: Bool) {
        let p = Process(), folder = Bundle.main.resourceURL!
        p.executableURL = URL(fileURLWithPath:"/bin/bash")
        p.arguments = [folder.appendingPathComponent("Setup.command").path,"--desktop"]
        p.currentDirectoryURL = folder
        var env = ProcessInfo.processInfo.environment
        env["SW_CLIENT"] = mod; env["SW_ACTION"] = probing ? "probe" : (advanced ? mode : "auto"); env["SW_DISCORD"] = app; env["SW_SOURCE"] = root
        env["SW_REVIEW"] = reviewing ? "1" : "0"
        env["SW_FROM"] = fromRevision
        env["SW_REVISION"] = revision
        env["SW_PLAN"] = plan
        env["SW_DETECT"] = detect ? "1" : "0"
        if !probing {
            if (connects || mode == "client" || mode == "restore") && running {
                state("Quit Discord with Command-Q, then try again.", warning:true)
                return
            }
            let paths = NSWorkspace.shared.runningApplications.compactMap { $0.bundleURL }
                .filter { ["Discord.app","Discord Canary.app","Discord PTB.app","Discord Development.app"].contains($0.lastPathComponent) }
                .map { $0.path }
            if let json = try? JSONEncoder().encode(paths) { env["SW_RUNNING"] = String(decoding: json, as: UTF8.self) }
        }
        p.environment = env; p.standardInput = FileHandle.nullDevice
        let logs = base.appendingPathComponent("logs")
        do {
            try fm.createDirectory(at:logs,withIntermediateDirectories:true)
            let file = logs.appendingPathComponent((probing ? "check-" : "setup-") + UUID().uuidString + ".log")
            guard fm.createFile(atPath:file.path,contents:nil,attributes:[.posixPermissions:0o600]) else { throw CocoaError(.fileWriteUnknown) }
            logURL = file
            if !probing { lastSetupLog = file }
            let handle = try FileHandle(forWritingTo:file)
            p.standardOutput = handle; p.standardError = handle
            p.terminationHandler = { child in
                DispatchQueue.main.async { self.finished(child.terminationStatus) }
            }
            try p.run(); process = p
            controls.forEach { $0.isEnabled = false }
            progress.isHidden = probing
            progress.doubleValue = probing ? 0 : 1
            openLog.isEnabled = lastSetupLog != nil
            state(probing ? "Checking setup…" : "Step 1 of 5   ·   Checking tools…")
            if !probing { status.font = .systemFont(ofSize: 13, weight: .semibold) }
            if !probing && !advanced { advice.stringValue = "Keep setup open while the selected operation finishes." }
            log.string = ""
            timer = Timer.scheduledTimer(withTimeInterval:0.5,repeats:true) { _ in self.readLog() }
        } catch {
            probing = false; reviewing = false
            if !advanced { plan = "blocked"; recovery = ""; advice.stringValue = "Review Details and rescan." }
            state("Could not start setup", warning:true)
            log.string = error.localizedDescription
            changed(); showDetails(true)
        }
    }
    func readLog() {
        guard let url = logURL, let handle = try? FileHandle(forReadingFrom: url) else { return }
        defer { try? handle.close() }
        guard let size = try? handle.seekToEnd() else { return }
        do { try handle.seek(toOffset: size > 48000 ? size - 48000 : 0) } catch { return }
        guard let data = try? handle.read(upToCount: 48000) else { return }
        let text = String(decoding:data,as:UTF8.self)
        if process != nil && !probing, let line = text.split(separator:"\n").last(where: {
            $0.hasPrefix("Checking ") || $0.hasPrefix("Building ") || $0.hasPrefix("Applying ") ||
            $0.hasPrefix("Installing ") || $0.hasPrefix("Downloading ") || $0.hasPrefix("Verifying ")
        }) {
            let step = line.hasPrefix("Building ") ? 3 : (line.hasPrefix("Applying ") || line.hasPrefix("Verifying ") ? 4 : 2)
            progress.doubleValue = Swift.max(progress.doubleValue, Double(step))
            status.stringValue = "Step \(Int(progress.doubleValue)) of 5   ·   \(line)"
        }
        if log.string != text { log.string = text; log.scrollToEndOfDocument(nil) }
    }
    func finished(_ code: Int32) {
        timer?.invalidate(); timer = nil; process = nil; readLog(); progress.stopAnimation(nil)
        progress.isHidden = true
        controls.forEach { $0.isEnabled = true }
        changed()
        if probing {
            probing = false
            if let file = logURL { try? fm.removeItem(at:file) }
            logURL = lastSetupLog
            if reviewing {
                reviewing = false
                let line = log.string.components(separatedBy:"\n").last { $0.hasPrefix("SWCLIENT|") } ?? ""
                let parts = line.components(separatedBy:"|")
                guard code == 0, parts.count == 4 else {
                    state("Could not review the update. See Details.", warning:true)
                    showDetails(true)
                    return
                }
                let prompt = NSAlert()
                prompt.messageText = "Update " + mod + "?"
                let verified = parts[3] == "tested"
                prompt.alertStyle = verified ? .informational : .warning
                let warning = verified ? "Included in build checks." : "This client revision is unverified. StreamWindows may stop working."
                prompt.informativeText = "\(warning)\n\nCurrent: \(parts[1])\nUpdate: \(parts[2])\n\n\(root)\n\nSetup downloads and runs client scripts. Only continue with trusted source. Other user plugins are copied. Local changes to client code stay in the backup."
                prompt.addButton(withTitle:"Update")
                prompt.addButton(withTitle:"Cancel")
                guard prompt.runModal() == .alertFirstButtonReturn else { status.stringValue = "Update canceled."; return }
                guard !running else { status.stringValue = "Quit Discord before updating."; return }
                fromRevision = parts[1]
                revision = parts[2]
                execute(false)
                return
            }
            showPlan()
            return
        }
        if root.isEmpty { refreshSources() }
        recovery = ""
        let rebuild = code == 20, retry = code == 21
        if rebuild {
            task.selectItem(at:0); plan = "rebuild"
            advice.stringValue = "Rebuild the desktop client before reconnecting."
        } else if retry {
            task.selectItem(at:1); plan = "link"
            advice.stringValue = "Check App Management, then repair without rebuilding."
        } else if code == 0 && !advanced {
            plan = "ready"
            summary.stringValue = "Installed  1.2.0      ·      Available  1.2.0\nDiscord    \(app)\nSource     \((root as NSString).lastPathComponent)"
            summary.toolTip = app + "\n" + root
            advice.stringValue = "Open Discord and enable StreamWindows in Plugins."
        } else if code != 0 && !advanced {
            plan = "blocked"
            advice.stringValue = log.string.components(separatedBy:"\n").last { $0.hasPrefix("Next step: ") } ?? "Review Details, correct the issue and rescan."
        }
        changed()
        if code == 0 { state(advanced ? "Finished · " + tasks[task.indexOfSelectedItem] : "Connected", success:true) }
        else {
            state(rebuild ? "Rebuild required" : retry ? "Build verified · Repair required" : "Setup stopped · Review Details", warning:true)
            showDetails(true)
        }
    }
    func windowShouldClose(_ sender: NSWindow) -> Bool { process == nil }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply { process == nil ? .terminateNow : .terminateCancel }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}
let application = NSApplication.shared
let installer = Installer()
application.setActivationPolicy(.regular)
application.delegate = installer
application.run()
