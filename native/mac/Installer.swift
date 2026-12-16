// SPDX-License-Identifier: GPL-3.0-or-later
import AppKit
import Darwin

let fm = FileManager.default
let support = fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support")
let base = support.appendingPathComponent("StreamWindows")
let tasks = ["Install or update", "Repair connection", "Build only", "Remove plugin", "Restore 0.3.0"]
let modes = ["install", "link", "build", "remove", "rollback"]
let help = [
    "Build from source. Connect Discord only if it isn’t already using this build.",
    "Connect a previously built copy without downloading dependencies or rebuilding.",
    "Build the plugin without applying it to Discord. An already connected build will update.",
    "Remove only StreamWindows from this build. Keep the client and other plugins.",
    "Rebuild using a verified 0.3.0 backup for this client. Requires an installed 0.5.0 copy."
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
    var startButton: NSButton!
    var process: Process?
    var logURL: URL?
    var timer: Timer?
    var mod: String { client.selectedSegment == 0 ? "Vencord" : "Equicord" }
    var mode: String { modes[task.indexOfSelectedItem] }
    var connects: Bool { mode == "install" || mode == "link" }
    var root: String { sources[source.indexOfSelectedItem] }
    var app: String { targets[discord.indexOfSelectedItem] }

    func put(_ view: NSView, _ x: Int, _ y: Int, _ w: Int, _ h: Int) {
        view.frame = NSRect(x: CGFloat(x), y: CGFloat(650-y-h), width: CGFloat(w), height: CGFloat(h))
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
        icon.image = NSImage(systemSymbolName: "rectangle.on.rectangle", accessibilityDescription: nil)
        icon.imageScaling = .scaleProportionallyUpOrDown
        icon.contentTintColor = .systemIndigo
        put(icon,30,26,48,46)
        label("StreamWindows",92,18,480,25)
        label("Installer 0.6.2   •   Plugin 0.5.0",93,53,480,13,secondary:true)
        let rule = NSBox(); rule.boxType = .separator; put(rule,30,91,610,1)
        label("Client",30,119,100)
        client.selectedSegment = 0; client.target = self; client.action = #selector(refreshSources)
        client.segmentStyle = .rounded
        put(client,133,111,255,32)
        label("Action",30,164,100)
        task.addItems(withTitles: tasks); task.target = self; task.action = #selector(changed)
        put(task,132,157,252,32)
        hint.font = .systemFont(ofSize: 12); hint.textColor = .secondaryLabelColor
        put(hint,136,194,500,38)
        label("Source",30,241,100); put(source,132,234,399,32)
        button("Choose…",#selector(pickSource),535,232,109)
        label("Discord",30,286,100); put(discord,132,279,399,32)
        button("Locate…",#selector(pickApp),535,277,109)
        button("Rescan",#selector(scan),126,315,100)
        button("Privacy Settings",#selector(settings),225,315,159,lock:false)
        button("Install Tools",#selector(tools),383,315,135)
        button("Show Log",#selector(reveal),519,315,125,lock:false)
        controls += [client,task,source,discord]
        status.font = .systemFont(ofSize: 13, weight: .medium)
        put(status,30,365,610,42)
        progress.isIndeterminate = true; progress.style = .bar; progress.isDisplayedWhenStopped = true
        put(progress,30,409,610,10)
        let scroll = NSScrollView()
        scroll.borderType = .bezelBorder; scroll.hasVerticalScroller = true
        log.isEditable = false; log.isSelectable = true; log.font = .monospacedSystemFont(ofSize: 11, weight: .regular)
        log.textContainerInset = NSSize(width: 8,height: 8)
        log.autoresizingMask = [.width]; log.isVerticallyResizable = true
        log.textContainer?.widthTracksTextView = true
        put(scroll,30,431,610,137); scroll.documentView = log
        log.frame = NSRect(origin:.zero, size:scroll.contentSize)
        log.string = "Setup logs stay on this Mac. If macOS blocks changes, review Privacy & Security → App Management, then retry Repair connection."
        label("Quit Discord before applying changes.",30,600,380,12,secondary:true)
        startButton = button("Continue…",#selector(start),432,587,213)
        startButton.keyEquivalent = "\r"
        refreshSources(); changed()
        if !CommandLine.arguments.contains("--smoke-test") { scan() } else { targets = [""] }
        if CommandLine.arguments.contains("--smoke-test") {
            guard let file = Bundle.main.object(forInfoDictionaryKey: "CFBundleIconFile") as? String,
                  let url = Bundle.main.resourceURL?.appendingPathComponent(file),
                  let icon = NSImage(contentsOf: url), icon.isValid else {
                fatalError("Missing or invalid installer icon")
            }
            precondition(task.numberOfItems == 5 && !sources.isEmpty && source.numberOfItems > 0)
            exit(0)
        }
        window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
    }
    @objc func changed() {
        hint.stringValue = help[task.indexOfSelectedItem]
        discord.isEnabled = connects
        startButton.title = tasks[task.indexOfSelectedItem] + "…"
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
        status.stringValue = app.isEmpty ? "No readable Discord app found. Start Discord, click Rescan, then quit Discord. You can also use Locate." : "Ready. Review the selected source and Discord app."
    }
    @objc func pickSource() {
        let p = NSOpenPanel(); p.canChooseDirectories = true; p.canChooseFiles = false
        p.message = "Choose a trusted " + mod + " source folder containing package.json."
        if p.runModal() == .OK, let url = p.url {
            sources.removeAll { $0 == url.path }; sources.insert(url.path,at:0)
            fill(source,paths:sources,fallback:"New managed copy of " + mod)
        }
    }
    @objc func pickApp() {
        let p = NSOpenPanel(); p.canChooseDirectories = false; p.canChooseFiles = true
        p.message = "Choose the Discord app containing app.asar. The copy in Applications may be a launcher."
        p.directoryURL = support.appendingPathComponent("discord")
        if p.runModal() == .OK, let url = p.url {
            targets.removeAll { $0 == url.path }; targets.insert(url.path,at:0)
            fill(discord,paths:targets,fallback:"Choose Discord.app…")
            status.stringValue = "Selected " + url.path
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
        if let file = logURL { NSWorkspace.shared.activateFileViewerSelecting([file]) }
        else { status.stringValue = "The first log is created when setup starts." }
    }
    @objc func start() {
        guard process == nil else { return }
        if connects && app.isEmpty { scan(); if app.isEmpty { return } }
        if ["remove","link","rollback"].contains(mode) && root.isEmpty {
            status.stringValue = "Choose an existing source folder first."; return
        }
        if NSWorkspace.shared.runningApplications.contains(where: { $0.bundleURL?.path == app && !app.isEmpty }) {
            status.stringValue = "Quit Discord with Command-Q, then try again."; return
        }
        let prompt = NSAlert()
        prompt.messageText = tasks[task.indexOfSelectedItem] + " · " + mod
        let path = root.isEmpty ? base.appendingPathComponent("clients/" + mod).path : root
        prompt.informativeText = help[task.indexOfSelectedItem] + "\n\n" + path + (connects ? "\n\nDiscord may be modified at\n" + app : "") + "\n\nSetup may download tools and run the selected project’s scripts. Only continue with trusted source."
        prompt.addButton(withTitle:"Continue"); prompt.addButton(withTitle:"Cancel")
        guard prompt.runModal() == .alertFirstButtonReturn else { return }
        let p = Process(), folder = Bundle.main.resourceURL!
        p.executableURL = URL(fileURLWithPath:"/bin/bash")
        p.arguments = [folder.appendingPathComponent("Setup.command").path,"--desktop"]
        p.currentDirectoryURL = folder
        var env = ProcessInfo.processInfo.environment
        env["SW_CLIENT"] = mod; env["SW_ACTION"] = mode; env["SW_DISCORD"] = app; env["SW_SOURCE"] = root
        p.environment = env; p.standardInput = FileHandle.nullDevice
        let logs = base.appendingPathComponent("logs")
        do {
            try fm.createDirectory(at:logs,withIntermediateDirectories:true)
            let file = logs.appendingPathComponent("setup-" + UUID().uuidString + ".log")
            guard fm.createFile(atPath:file.path,contents:nil,attributes:[.posixPermissions:0o600]) else { throw CocoaError(.fileWriteUnknown) }
            logURL = file
            let handle = try FileHandle(forWritingTo:file)
            p.standardOutput = handle; p.standardError = handle
            p.terminationHandler = { child in
                DispatchQueue.main.async { self.finished(child.terminationStatus) }
            }
            try p.run(); process = p
            controls.forEach { $0.isEnabled = false }
            progress.startAnimation(nil); status.stringValue = "Working…"; log.string = ""
            timer = Timer.scheduledTimer(withTimeInterval:0.5,repeats:true) { _ in self.readLog() }
        } catch { status.stringValue = error.localizedDescription }
    }
    func readLog() {
        guard let url = logURL, let data = try? Data(contentsOf:url) else { return }
        let text = String(decoding:data.suffix(48000),as:UTF8.self)
        if process != nil, let line = text.split(separator:"\n").last(where: {
            $0.hasPrefix("Checking ") || $0.hasPrefix("Building ") || $0.hasPrefix("Applying ") ||
            $0.hasPrefix("Installing ") || $0.hasPrefix("Downloading ")
        }) { status.stringValue = String(line) }
        if log.string != text { log.string = text; log.scrollToEndOfDocument(nil) }
    }
    func finished(_ code: Int32) {
        timer?.invalidate(); timer = nil; process = nil; readLog(); progress.stopAnimation(nil)
        controls.forEach { $0.isEnabled = true }
        if root.isEmpty { refreshSources() }
        if code != 0 && log.string.contains("Connection failed.") { task.selectItem(at:1) }
        changed()
        status.stringValue = code == 0 ? String(log.string.split(separator:"\n").last ?? "Finished.") :
            (log.string.contains("Connection failed.") ? "Check App Management, then retry Repair connection. Your build is saved." : "Setup stopped. Check the log below and retry.")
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
