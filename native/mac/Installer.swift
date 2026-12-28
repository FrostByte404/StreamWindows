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
    "Only this source will be rebuilt. If Discord uses it, restart Discord to load the changes.",
    "Remove only StreamWindows from this build. Keep the client and other plugins.",
    "Rebuild using a verified 0.3.0 backup for this client. Requires an installed 1.2.4 copy.",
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

// Resolve the review colours against the window's appearance on every redraw.
enum SetupColor {
    static func pair(_ light: Int, _ dark: Int) -> NSColor {
        NSColor(name:nil) { appearance in
            let rgb = appearance.bestMatch(from:[.darkAqua,.aqua]) == .darkAqua ? dark : light
            return NSColor(srgbRed:CGFloat((rgb >> 16) & 255)/255, green:CGFloat((rgb >> 8) & 255)/255,
                           blue:CGFloat(rgb & 255)/255, alpha:1)
        }
    }
    static let paper = pair(0xffffff,0x191b2a), surface = pair(0xf5f7fb,0x23263a)
    static let ink = pair(0x1c2740,0xf6f7ff), secondary = pair(0x4b5a74,0xc0c6dc)
    static let rule = pair(0xdfe4ee,0x3c415d), primary = pair(0x4d4eca,0x5759d3)
    static let accent = pair(0x4849b6,0xbbbfff), soft = pair(0xebedfd,0x35385c)
    static let good = pair(0x087460,0x79e3c2), mint = pair(0xe0f6ef,0x143e3b)
    static let warning = pair(0x8a4b00,0xffd291), amber = pair(0xfff0d6,0x4b381f)
}

final class Badge: NSTextField {
    var success = false
    override func draw(_ dirtyRect: NSRect) {
        (success ? SetupColor.mint : SetupColor.soft).setFill()
        NSBezierPath(roundedRect:bounds,xRadius:5,yRadius:5).fill()
        super.draw(dirtyRect)
    }
}

final class Installer: NSObject, NSApplicationDelegate, NSWindowDelegate {
    let window = NSWindow(contentRect: NSRect(x: 0,y: 0,width: 710,height: 650),
                          styleMask: [.titled,.closable,.miniaturizable], backing: .buffered, defer: false)
    let client = NSPopUpButton(frame:.zero, pullsDown:false)
    let task = NSPopUpButton(frame:.zero, pullsDown:false), source = NSPopUpButton(frame:.zero, pullsDown:false), discord = NSPopUpButton(frame:.zero, pullsDown:false)
    let editor = NSView(), progress = NSView(), log = NSTextView()
    var group: NSView?
    var marks = [NSBox](), stages = [NSTextField](), badges = [Badge]()
    var clientKey: NSTextField!, clientValue: NSTextField!, progressKey: NSTextField!, progressBuild: NSTextField!, progressTarget: NSTextField!
    var revealButton: NSButton!, updates: NSButton!, scanResult: NSButton!
    var mark: NSBox!
    let symbol = NSImageView()
    var result = false, repairing = false
    let pathLabel = NSTextField(labelWithString:"")
    let status = NSTextField(labelWithString:"")
    var controls = [NSControl]()
    var sources = [String](), targets = [String]()
    let viewMode = NSSegmentedControl(labels:["Standard", "Advanced"], trackingMode:.selectOne, target:nil, action:nil)
    var detected: Badge!
    var keys = [NSTextField](), values = [NSTextField]()
    var showSource: NSButton!, showApp: NSButton!, copySource: NSButton!, choose: NSButton!
    var privacy: NSButton!
    var waiting = false, identified = false, permissionHelp = false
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
    var mod: String { client.titleOfSelectedItem ?? "Vencord" }
    var mode: String { modes[task.indexOfSelectedItem] }
    var connects: Bool { !advanced || mode == "install" || mode == "link" }
    var root: String { sources.indices.contains(source.indexOfSelectedItem) ? sources[source.indexOfSelectedItem] : "" }
    var app: String { targets.indices.contains(discord.indexOfSelectedItem) ? targets[discord.indexOfSelectedItem] : "" }
    var folder: String { root.isEmpty ? base.appendingPathComponent("clients/" + mod).path : root }
    var needsSource: Bool { advanced && !["install","build"].contains(mode) && root.isEmpty }
    var needsDiscord: Bool { advanced && connects && app.isEmpty }
    var mustQuit: Bool { connects || mode == "client" || mode == "restore" }
    var enableHint: String { "Open Discord and enable StreamWindows in Settings → " + mod + " → Plugins." }

    // An operation replaces the editor with the phase summary in the same space.
    func put(_ view: NSView, _ x: Int, _ y: Int, _ w: Int, _ h: Int) {
        let top = CGFloat(650-y-h) - (group?.frame.minY ?? 0)
        view.frame = NSRect(x: CGFloat(x), y: top, width: CGFloat(w), height: CGFloat(h))
        view.autoresizingMask.insert(.minYMargin)
        (group ?? window.contentView!).addSubview(view)
    }
    @discardableResult func box(_ x:Int, _ y:Int, _ width:Int, _ height:Int, _ color:NSColor, radius:CGFloat = 0, border:Bool = false) -> NSBox {
        let b = NSBox()
        b.boxType = .custom
        b.fillColor = color
        b.cornerRadius = radius
        b.borderWidth = border ? 1 : 0
        b.borderColor = border ? SetupColor.rule : .clear
        put(b,x,y,width,height)
        return b
    }
    func rows(_ count:Int, at y:Int) {
        box(30,y,650,count*44+2,SetupColor.surface,radius:9,border:true)
        for i in 1..<count { box(47,y+44*i+1,616,1,SetupColor.rule) }
    }
    @discardableResult func label(_ text: String, _ x: Int, _ y: Int, _ w: Int, _ size: CGFloat = 14, secondary: Bool = false) -> NSTextField {
        let v = NSTextField(labelWithString:text)
        v.font = .systemFont(ofSize:size,weight:secondary ? .regular : .semibold)
        v.textColor = secondary ? SetupColor.secondary : SetupColor.ink
        v.lineBreakMode = .byTruncatingTail
        put(v,x,y,w,Int(size)+10)
        return v
    }
    func badge(_ text:String, _ x:Int, _ y:Int) -> Badge {
        let tag = Badge(labelWithString:text)
        tag.font = .systemFont(ofSize:12,weight:.semibold)
        tag.textColor = SetupColor.accent
        tag.alignment = .center
        put(tag,x,y,80,19)
        return tag
    }
    @discardableResult func button(_ title: String, _ action: Selector, _ x: Int, _ y: Int, _ width: Int, lock: Bool = true, icon: String? = nil) -> NSButton {
        let b = NSButton(title:title,target:self,action:action)
        b.isBordered = false
        b.font = .systemFont(ofSize:14, weight:.medium)
        b.contentTintColor = SetupColor.accent
        if let name = icon {
            b.image = NSImage(systemSymbolName:name,accessibilityDescription:nil)
            b.imagePosition = .imageLeading
        }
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
        window.backgroundColor = SetupColor.paper
        let icon = NSImageView()
        // The system icon lookup can block the main thread in IconServices on Intel Macs.
        if let file = Bundle.main.object(forInfoDictionaryKey: "CFBundleIconFile") as? String,
           let url = Bundle.main.resourceURL?.appendingPathComponent(file) {
            icon.image = NSImage(contentsOf: url)
        }
        icon.imageScaling = .scaleProportionallyUpOrDown
        put(icon,28,18,44,44)
        label("StreamWindows",81,15,360,21).font = .systemFont(ofSize:21,weight:.bold)
        label("Installer  ·  v1.2.4",81,43,320,13,secondary:true)
        viewMode.selectedSegment = 0
        viewMode.target = self; viewMode.action = #selector(switchMode)
        viewMode.segmentStyle = .rounded
        viewMode.controlSize = .large
        put(viewMode,482,21,200,38)
        controls.append(viewMode)
        box(30,81,650,1,SetupColor.rule)
        mark = box(30,102,30,30,SetupColor.mint,radius:15)
        put(symbol,36,108,18,18)
        mark.isHidden = true; symbol.isHidden = true
        status.font = .systemFont(ofSize:24,weight:.bold)
        status.textColor = SetupColor.ink
        status.lineBreakMode = .byTruncatingTail
        put(status,28,101,652,34)
        advice.font = .systemFont(ofSize:15)
        advice.textColor = SetupColor.secondary
        advice.maximumNumberOfLines = 2
        put(advice,29,137,653,39)

        put(editor,0,176,710,178)
        group = editor
        rows(4,at:176)
        clientKey = label("Client",45,190,116,14,secondary:true)
        client.addItems(withTitles:["Vencord","Equicord"])
        client.target = self; client.action = #selector(selectClient)
        for picker in [client,task,source,discord] {
            picker.font = .systemFont(ofSize:14,weight:.medium)
            picker.controlSize = .large
            controls.append(picker)
        }
        put(client,169,182,140,35)
        detected = badge("Detected",313,189)
        clientValue = label("",171,189,490,15)
        badges.append(badge("",173,189))
        rescan = button("Rescan",#selector(scan),581,182,90,icon:"arrow.clockwise")
        for i in 0..<3 {
            let y = 233+44*i
            keys.append(label("",45,y+1,118,14,secondary:true))
            let value = label("",171,y,490,15)
            value.isSelectable = true
            values.append(value)
            badges.append(badge("",173,y))
        }
        showApp = button("Show path",#selector(revealApp),573,270,100,lock:false)
        showSource = button("Show path",#selector(revealSource),573,314,100,lock:false)
        let before = editor.subviews.count
        task.addItems(withTitles:tasks); task.target = self; task.action = #selector(reviewTask)
        put(task,169,226,208,35)
        put(source,169,270,342,35)
        choose = button("Choose…",#selector(pickSource),573,270,100)
        put(discord,169,314,342,35)
        locateButton = button("Locate…",#selector(pickApp),573,314,100)
        pathLabel.textColor = SetupColor.secondary
        pathLabel.lineBreakMode = .byTruncatingMiddle
        pathLabel.font = .systemFont(ofSize:14)
        put(pathLabel,171,323,390,24)
        revealButton = button("Show full source path",#selector(revealSource),171,314,200,lock:false)
        revealButton.alignment = .left
        revealButton.contentTintColor = SetupColor.secondary
        copySource = button("Copy path",#selector(copyFolder),573,314,100,lock:false)
        advancedViews = Array(editor.subviews.dropFirst(before))
        source.target = self; source.action = #selector(reviewTask)
        discord.target = self; discord.action = #selector(reviewTask)
        group = nil

        put(progress,0,176,710,178)
        group = progress
        for i in 0..<3 {
            marks.append(box(30+220*i,187,210,5,SetupColor.rule))
            stages.append(label("",30+220*i,202,210))
        }
        rows(2,at:248)
        label("Build",45,262,115,14,secondary:true)
        progressBuild = label("",171,261,490,15)
        progressKey = label("",45,306,115,14,secondary:true)
        progressTarget = label("",171,305,490,15)
        group = nil
        progress.isHidden = true
        box(30,370,650,1,SetupColor.rule)
        details = button("Details",#selector(toggleDetails),25,388,81,lock:false,icon:"chevron.right")
        updates = button("Check for updates",#selector(releases(_:)),107,388,156,lock:false)
        details.contentTintColor = SetupColor.secondary
        updates.contentTintColor = SetupColor.secondary
        startButton = NSButton(title:"Continue…",target:self,action:#selector(start))
        startButton.bezelStyle = .rounded
        startButton.bezelColor = SetupColor.primary
        startButton.controlSize = .large
        startButton.font = .systemFont(ofSize:15,weight:.semibold)
        startButton.keyEquivalent = "\r"
        put(startButton,487,382,198,46)
        controls.append(startButton)
        let first = window.contentView!.subviews.count
        label("Setup history",29,454,162)
        box(30,439,650,1,SetupColor.rule)
        scanResult = button("Rescan",#selector(scan),188,445,102,icon:"arrow.clockwise")
        privacy = button("Privacy Settings",#selector(settings),290,445,137,lock:false)
        installTools = button("Install Tools",#selector(tools),430,445,104)
        openLog = button("Show full log",#selector(reveal),543,445,143,lock:false,icon:"arrow.up.right.square")
        openLog.imagePosition = .imageTrailing
        box(30,484,650,126,SetupColor.surface,radius:6,border:true)
        let scroll = NSScrollView()
        scroll.borderType = .noBorder; scroll.hasVerticalScroller = true
        scroll.backgroundColor = SetupColor.surface
        log.backgroundColor = SetupColor.surface
        log.textColor = SetupColor.ink
        log.isEditable = false; log.isSelectable = true; log.font = .monospacedSystemFont(ofSize:12, weight:.regular)
        log.textContainerInset = NSSize(width:8,height:8)
        log.autoresizingMask = [.width]; log.isVerticallyResizable = true
        log.textContainer?.widthTracksTextView = true
        put(scroll,36,490,638,114); scroll.documentView = log
        log.frame = NSRect(origin:.zero, size:scroll.contentSize)
        log.string = "Setup logs stay on this Mac."
        detailViews = Array(window.contentView!.subviews.dropFirst(first))
        refreshSources(); displayMode(); changed(); showDetails(false)
        window.center()
        if !CommandLine.arguments.contains("--smoke-test") { scan() }
        else { targets = [""]; fill(discord, paths:targets, fallback:"Choose Discord.app…") }
        if CommandLine.arguments.contains("--smoke-test") {
            guard icon.image?.isValid == true else {
                fatalError("Missing or invalid installer icon")
            }
            precondition(releaseMessage("v1.10.0")?.contains("available") == true)
            precondition(releaseMessage("v1.2.4")?.contains("No newer") == true && releaseMessage("invalid") == nil)
            precondition(task.numberOfItems == 7 && !sources.isEmpty && source.numberOfItems > 0)
            precondition(!advanced && task.isHidden && !values[0].isHidden)
            viewMode.selectedSegment = 1; switchMode()
            precondition(!task.isHidden && values[0].isHidden && showApp.isHidden && showSource.isHidden)
            sources = [""]
            fill(source, paths:sources, fallback:"New managed copy of Vencord")
            for i in [1,3,4,5,6] {
                task.selectItem(at:i); reviewTask()
                if i == 3 { precondition(keys[2].stringValue == "What stays" && pathLabel.stringValue.contains("other plugins")) }
                precondition(needsSource && startButton.title == "Choose source…" && source.titleOfSelectedItem == "No existing source selected")
            }
            task.selectItem(at:2); reviewTask()
            precondition(!locateButton.isEnabled && !discord.isEnabled && advice.stringValue.contains("restart Discord"))
            precondition(locateButton.isHidden && discord.isHidden && !revealButton.isHidden && !copySource.isHidden)
            sources = ["/Test/alpha/Vencord","/Test/beta/Vencord"]
            fill(source, paths:sources, fallback:"")
            source.selectItem(at:1)
            precondition(source.numberOfItems == 2 && root == sources[1])
            precondition(source.titleOfSelectedItem?.contains("beta/Vencord") == true)
            task.selectItem(at:1); reviewTask()
            precondition(startButton.title == "Locate Discord…" && locateButton.isHidden)
            targets = ["/Test/Discord.app"]
            fill(discord, paths:targets, fallback:""); reviewTask()
            precondition(locateButton.isEnabled && discord.isEnabled && startButton.title.hasPrefix("Repair"))
            precondition(!locateButton.isHidden && !discord.isHidden && pathLabel.isHidden)
            quitNotice(); start()
            precondition(!waiting && process == nil && root == sources[1] && startButton.title.hasPrefix("Repair"))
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
            log.string = "SWPLAN|install|Equicord||None|Download and connect."
            showPlan()
            precondition(!identified && startButton.title == "Install StreamWindows")
            log.string = "SWPLAN|update|Equicord|Equicord|1.1.4-stable|Back up and update.|detected"
            showPlan()
            precondition(identified && values[0].stringValue.contains("1.1.4") && !values[0].stringValue.contains("-stable"))
            precondition(log.string.contains("1.1.4-stable") && !detected.isHidden)
            precondition(editor.frame == progress.frame && startButton.frame.maxY < editor.frame.minY)
            phase("connect")
            precondition(stages[1].stringValue.contains("Build") && stages[2].stringValue == "Connecting…")
            precondition(progressTarget.stringValue == channel && plan == "update" && !result)
            changed()
            quitNotice()
            precondition(waiting && startButton.title == "Check again")
            waiting = false
            log.string = "SWPLAN|ready|Equicord|Equicord|1.2.4|Open Discord."
            showPlan(); showDetails(false)
            precondition(startButton.title == "Open Discord" && !expanded && advice.stringValue.contains("Equicord"))
            precondition(values[1].stringValue.contains("Control + Command + M") && badges[1].stringValue == "Connected")
            precondition(keys[2].stringValue == "Source" && !showSource.isHidden && client.isHidden)
            for name in ["runtime","checks","download","dependencies","build","verify","connect","switch","restore"] {
                let before = status.stringValue
                phase(name)
                precondition(status.stringValue != before && !status.stringValue.contains(" of 5"))
            }
            phase("build")
            precondition(status.stringValue.contains("Building Equicord"))
            log.string = "A repair failed."
            sources = ["/Test/Equicord-beta"]; fill(source,paths:sources,fallback:"")
            finished(21)
            precondition(root == "/Test/Equicord-beta" && plan == "link" && !steps().contains("Build"))
            precondition(expanded && !detailViews[0].isHidden && startButton.title == "Repair connection")
            precondition(steps()[1] == "Verify" && keys[2].stringValue == "Source" && repairing)
            precondition(badges[0].stringValue == "Verified" && values[1].stringValue == "Verification failed")
            precondition(privacy.isHidden && installTools.isHidden && log.string.contains("failed"))
            permissionHelp = true; updateHelp()
            precondition(!privacy.isHidden)
            finished(20)
            precondition(startButton.title == "Rebuild and repair")
            exit(0)
        }
        window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
    }
    func releaseMessage(_ tag: String) -> String? {
        guard tag.range(of: #"^v[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}\z"#, options:.regularExpression) != nil else { return nil }
        return tag.compare("v1.2.4", options:.numeric) == .orderedDescending
            ? "StreamWindows \(tag) is available." : "No newer stable release found. This installer includes v1.2.4."
    }
    @objc func releases(_ sender: NSButton) {
        sender.isEnabled = false
        sender.title = "Checking GitHub…"
        var request = URLRequest(url: URL(string:"https://api.github.com/repos/FrostByte404/StreamWindows/releases/latest")!, timeoutInterval:8)
        request.setValue("StreamWindows/1.2.4", forHTTPHeaderField:"User-Agent")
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
        let marked = warning || success
        mark.isHidden = !marked
        symbol.isHidden = !marked
        mark.fillColor = warning ? SetupColor.amber : SetupColor.mint
        symbol.image = NSImage(systemSymbolName:warning ? "exclamationmark.triangle" : "checkmark",
                               accessibilityDescription:warning ? "Attention" : "Success")
        symbol.contentTintColor = warning ? SetupColor.warning : SetupColor.good
        status.frame.origin.x = marked ? 69 : 28
        status.frame.size.width = 680-status.frame.minX
        status.stringValue = title
    }
    @objc func toggleDetails() { showDetails(!expanded) }
    func showDetails(_ visible: Bool) {
        expanded = visible
        for view in detailViews { view.isHidden = !visible }
        updateHelp()
        details.image = NSImage(systemSymbolName:visible ? "chevron.up" : "chevron.right",accessibilityDescription:nil)
        details.toolTip = visible ? "Hide setup history" : "Show setup history"
        // Keep controls anchored to the title bar when the history drawer opens.
        var frame = window.frame
        let delta: CGFloat = (visible ? 638 : 439) - window.contentView!.bounds.height
        frame.size.height += delta
        frame.origin.y -= delta
        window.setFrame(window.constrainFrameRect(frame, to: window.screen), display: true)
    }
    func updateHelp() {
        scanResult.isHidden = !expanded || !result || process != nil || waiting
        updates.isHidden = process != nil || repairing
        installTools.isHidden = !expanded || !advanced || plan != "git"
        privacy.isHidden = !expanded || !permissionHelp
        openLog.isHidden = !expanded || lastSetupLog == nil
    }
    func clearSummary() {
        result = false; repairing = false
        clientKey.stringValue = "Client"
        clientValue.isHidden = true
        for badge in badges { badge.isHidden = true }
        for item in keys + values { item.stringValue = ""; item.toolTip = nil }
        showSource.isHidden = true
        showApp.isHidden = true
        detected.isHidden = true
    }
    func displayMode() {
        for view in advancedViews { view.isHidden = !advanced }
        for value in values { value.isHidden = advanced }
        waiting = false
        identified = false
        permissionHelp = false
        clearSummary()
        if advanced {
            keys[0].stringValue = "Action"
            keys[1].stringValue = "Source"
            keys[2].stringValue = "Discord"
        }
    }
    var channel: String {
        let name = (app as NSString).lastPathComponent
        return name == "Discord.app" ? "Discord Stable" : (name as NSString).deletingPathExtension
    }
    // Each status badge gets its own space, even for a long source name.
    func row(_ index:Int, _ text:String, note:String = "", tag:String = "", success:Bool = false, path:Bool = false) {
        let value = index == 0 ? clientValue! : values[index-1]
        let badge = badges[index]
        let main = NSMutableAttributedString(string:text, attributes:[.font:NSFont.systemFont(ofSize:15,weight:.medium),
                                                                     .foregroundColor:SetupColor.ink])
        if !note.isEmpty {
            main.append(NSAttributedString(string:(text.isEmpty ? "" : "   ") + note,
                attributes:[.font:NSFont.systemFont(ofSize:13),.foregroundColor:SetupColor.secondary]))
        }
        value.attributedStringValue = main
        badge.isHidden = tag.isEmpty
        badge.success = success
        badge.stringValue = tag
        badge.textColor = success ? SetupColor.good : SetupColor.accent
        let width = ceil(badge.attributedStringValue.size().width) + 16
        let limit:CGFloat = path ? 392 : 490
        let length = min(limit - (tag.isEmpty ? 0 : width+8),ceil(main.size().width)+5)
        value.frame.size.width = length
        badge.frame.size.width = width
        badge.frame.origin.x = value.frame.maxX + 8
        badge.needsDisplay = true
    }
    func showSummary(_ version: String, known: Bool, repair: Bool = false) {
        let ready = plan == "ready"
        result = ready || repair
        repairing = repair
        clientKey.stringValue = repair ? "Build" : "Client"
        keys[0].stringValue = repair ? "Discord" : "Plugin"
        keys[1].stringValue = repair ? "Connection" : ready ? "Manager" : "Discord"
        keys[2].stringValue = "Source"
        if repair {
            row(0,mod + " with StreamWindows 1.2.4",tag:"Verified",success:true)
            row(1,channel,path:true)
            row(2,"Verification failed")
        } else if ready {
            row(0,mod,note:"on " + channel)
            row(1,"StreamWindows " + version,tag:"Connected",success:true)
            row(2,"Control + Command + M",note:"Default shortcut after enabling")
        } else {
            row(0,"")
            if version == "Unknown" { row(1,"Installed version unknown",note:"Installer includes 1.2.4") }
            else if version == "None" || version == "1.2.4" { row(1,"StreamWindows 1.2.4") }
            else { row(1,version + "    →    1.2.4",note:"Included in this installer") }
            row(2,channel,path:true)
        }
        if !known { row(3,"Not selected") }
        else if root.isEmpty { row(3,"New " + mod + " folder",note:"Managed by StreamWindows",path:true) }
        else { row(3,(root as NSString).lastPathComponent,tag:"Managed",path:true) }
        showApp.frame.origin.y = showSource.frame.minY + (repair ? 88 : 44)
        showApp.isHidden = ready || app.isEmpty
        showSource.isHidden = !known
        clientValue.toolTip = app
        showApp.toolTip = app
        showSource.toolTip = known ? folder : nil
    }
    func copyPath(_ path: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(path, forType: .string)
    }
    func showPath(_ name: String, _ path: String) {
        let alert = NSAlert()
        alert.messageText = name + " path"
        alert.informativeText = path
        alert.addButton(withTitle:"Close")
        alert.addButton(withTitle:"Copy path")
        if alert.runModal() == .alertSecondButtonReturn { copyPath(path) }
    }
    @objc func revealApp() { showPath("Discord", app) }
    @objc func revealSource() { showPath("Source", folder) }
    @objc func copyFolder() { copyPath(folder) }
    @objc func switchMode() {
        displayMode()
        if advanced { reviewTask() } else { selectClient() }
    }
    @objc func selectClient() {
        refreshSources()
        if advanced { reviewTask() } else { check(false) }
    }
    func quitNotice() {
        waiting = true
        state(!advanced && plan == "update" ? "Quit Discord to update" : "Quit Discord to continue", warning:true)
        advice.stringValue = "Press Command-Q in Discord to quit it. Then check again."
        changed()
    }
    @objc func reviewTask() {
        guard advanced, process == nil else { return }
        permissionHelp = false
        waiting = mustQuit && !needsSource && !needsDiscord && running
        changed()
        progress.isHidden = true
        if needsSource {
            state("Choose an existing build", warning:true)
            switch mode {
            case "remove": advice.stringValue = "To remove StreamWindows, select the " + mod + " folder that contains it."
            case "link": advice.stringValue = "Choose the verified " + mod + " build you want to connect to Discord."
            case "rollback": advice.stringValue = "Choose the " + mod + " folder with StreamWindows 1.2.4 and a saved 0.3.0 copy."
            default: advice.stringValue = "Choose the managed " + mod + " folder you want to " + (mode == "client" ? "update." : "restore.")
            }
        } else if needsDiscord {
            state("Choose a Discord installation", warning:true)
            advice.stringValue = "Locate the Discord app you want to connect to " + mod + "."
        } else if waiting { quitNotice() }
        else {
            let target = root.isEmpty ? mod : (root as NSString).lastPathComponent
            state(mode == "build" ? "Build " + target : tasks[task.indexOfSelectedItem] + " · " + mod)
            advice.stringValue = help[task.indexOfSelectedItem]
        }
    }
    func changed() {
        client.isHidden = result
        clientValue.isHidden = !result
        detected.isHidden = advanced || result || !identified
        discord.isEnabled = connects && process == nil
        locateButton.isEnabled = discord.isEnabled
        discord.isHidden = !advanced || !connects
        locateButton.isHidden = discord.isHidden || needsDiscord
        choose.isHidden = !advanced || needsSource
        let missing = needsSource && sources.count == 1
        source.isHidden = !advanced || missing
        values[1].isHidden = advanced && !missing
        if missing { row(2,"",note:"No existing source selected") }
        pathLabel.isHidden = !advanced || connects || !needsSource
        revealButton.isHidden = !advanced || connects || needsSource
        copySource.isHidden = revealButton.isHidden
        if advanced {
            if let i = sources.firstIndex(of:"") {
                source.item(at:i)?.title = !["install","build"].contains(mode) ? "No existing source selected" : "New managed copy of " + mod
            }
            let remove = needsSource && mode == "remove"
            keys[2].stringValue = connects ? "Discord" : remove ? "What stays" : needsSource ? "Required" : "Full path"
            pathLabel.stringValue = remove ? mod + " and your other plugins" : "A source folder containing package.json"
            revealButton.toolTip = needsSource ? nil : folder
        }
        let next = recovery == "source" ? "Choose source…" : recovery == "discord" ? "Locate Discord…" : "Rescan"
        let titles = ["install":"Install StreamWindows", "update":"Update to 1.2.4", "link":"Repair connection",
                      "rebuild":"Rebuild and repair", "ready":"Open Discord", "blocked":next,
                      "git":"Install Tools", "prepare":"Prepare and install"]
        if waiting { startButton.title = "Check again" }
        else if needsSource { startButton.title = "Choose source…" }
        else if needsDiscord { startButton.title = "Locate Discord…" }
        else if advanced { startButton.title = tasks[task.indexOfSelectedItem] + "…" }
        else { startButton.title = titles[plan] ?? "Rescan" }
        rescan.isHidden = result || waiting || (!advanced && startButton.title == "Rescan")
        updateHelp()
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
        waiting = false; identified = false; permissionHelp = false
        progress.isHidden = true
        advice.stringValue = "Checking local tools and client files. No downloads or changes to Discord."
        clearSummary()
        changed()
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
        client.selectItem(withTitle:parts[2])
        refreshSources()
        if !parts[3].isEmpty, let i = sources.firstIndex(where:{ ($0 as NSString).lastPathComponent == parts[3] }) {
            source.selectItem(at:i)
        }
        plan = parts[1]
        if plan == "blocked" && parts.count == 7 { recovery = parts[6] }
        let version = parts[4].replacingOccurrences(of:"-stable", with:"")
        let known = !["blocked","git","prepare"].contains(plan)
        identified = known && parts.count == 7 && parts[6] == "detected"
        showSummary(version, known:known)
        let blocked = ["git","blocked"].contains(plan)
        let titles = ["ready":"StreamWindows is connected", "git":"Command Line Tools required", "blocked":"Action needed",
                      "update":"Update StreamWindows", "link":"Connection required", "rebuild":"Rebuild required"]
        state(titles[plan] ?? "Install StreamWindows", warning:blocked, success:plan == "ready")
        advice.stringValue = plan == "ready" ? enableHint : plan == "update" ? "Setup will back up the current build and keep your settings." : parts[5]
        if !blocked && plan != "ready" && running { quitNotice() }
        let sourceName = known ? folder : "Not selected"
        log.string = "Setup check · \(mod) · \(plan)\nPlugin build  \(parts[4])\nDiscord  \(app)\nSource  " + sourceName
        if lastSetupLog != nil { log.string += "\nPrevious setup output is available in Show full log." }
        changed()
        if permissionHelp && blocked { showDetails(true) }
    }
    var running: Bool {
        NSWorkspace.shared.runningApplications.contains { $0.bundleURL?.path == app && !app.isEmpty }
    }
    func fill(_ popup: NSPopUpButton, paths: [String], fallback: String) {
        popup.removeAllItems()
        for (index,path) in paths.enumerated() {
            let title: String
            if path.isEmpty { title = fallback }
            else {
                let leaf = (path as NSString).lastPathComponent
                let matches = paths.filter { ($0 as NSString).lastPathComponent == leaf }
                var suffix = leaf
                var parent = (path as NSString).deletingLastPathComponent
                while matches.count > 1 && parent != "/" && !parent.isEmpty {
                    suffix = (parent as NSString).lastPathComponent + "/" + suffix
                    if matches.filter({ $0.hasSuffix("/" + suffix) }).count == 1 { break }
                    parent = (parent as NSString).deletingLastPathComponent
                }
                let prefix = matches.count > 1 ? String(index+1) + " · " : ""
                let parts = path.split(separator:"/")
                if matches.count == 1 && parts.count > 3 {
                    title = "/" + String(parts[0]) + "/…/" + String(parts[parts.count-2]) + "/" + leaf
                } else { title = prefix + suffix }
            }
            popup.addItem(withTitle:title)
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
        // Keep the target selected. Rechecking never confirms or starts an operation.
        if waiting {
            if advanced { reviewTask() } else { check(false) }
            return
        }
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
        if needsSource { pickSource(); return }
        if needsDiscord { pickApp(); return }
        if mustQuit && running { quitNotice(); return }
        if advanced && mode == "client" {
            reviewing = true
            probing = true
            execute(false)
            return
        }
        let prompt = NSAlert()
        prompt.messageText = startButton.title + " · " + mod
        prompt.informativeText = (advanced ? help[task.indexOfSelectedItem] : advice.stringValue) + "\n\nSource\n" + folder + (connects ? "\n\nDiscord may be modified at\n" + app : "") + "\n\nSetup may download tools and run the selected project’s scripts. Only continue with trusted source."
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
            if mustQuit && running { quitNotice(); return }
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
            permissionHelp = false
            updateHelp()
            progress.isHidden = probing
            editor.isHidden = !probing
            if probing { state("Checking setup…"); startButton.title = "Checking…" }
            else { phase("checks") }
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
    func steps() -> [String] {
        let action = advanced ? mode : plan
        if action == "link" { return ["Checks","Verify","Connect"] }
        if action == "restore" { return ["Checks","Restore"] }
        if action == "prepare" { return ["Checks","Setup","Connect"] }
        return ["Checks","Build",connects ? "Connect" : action == "client" ? "Switch" : "Verify"]
    }
    func phase(_ name: String) {
        let phases = [
            "runtime":("Downloading Node.js","Downloading…"), "checks":("Checking the selected installation","Checking…"),
            "download":("Downloading " + mod,"Downloading…"), "dependencies":("Installing dependencies","Installing…"),
            "build":("Building " + mod,"Building…"), "verify":("Verifying the desktop build","Verifying…"),
            "connect":("Connecting " + mod + " to Discord","Connecting…"), "switch":("Activating the verified client","Switching…"),
            "restore":("Checking and restoring the saved client","Restoring…")]
        guard let (title,active) = phases[name] else { return }
        let names = steps()
        let final = ["switch","restore","connect"].contains(name) || (name == "verify" && !connects && mode != "client")
        let index = ["runtime","checks"].contains(name) ? 0 : final ? names.count-1 : 1
        let stride = CGFloat(660/names.count)
        for i in stages.indices {
            let stage = stages[i], bar = marks[i]
            bar.isHidden = i >= names.count
            stage.isHidden = bar.isHidden
            if stage.isHidden { continue }
            bar.frame.origin.x = 30 + CGFloat(i)*stride
            bar.frame.size.width = stride-10
            stage.frame.origin.x = bar.frame.minX
            stage.frame.size.width = bar.frame.width
            stage.stringValue = i == index ? active : (i < index ? "✓  " : "") + names[i]
            stage.textColor = i < index ? SetupColor.good : i == index ? SetupColor.accent : SetupColor.secondary
            bar.fillColor = i < index ? SetupColor.good : i == index ? SetupColor.primary : SetupColor.rule
        }
        progressBuild.stringValue = mod + (connects || mode == "build" || mode == "client" ? " with StreamWindows 1.2.4" : " · " + tasks[task.indexOfSelectedItem])
        progressKey.stringValue = connects ? "Discord" : "Source"
        progressTarget.stringValue = connects ? channel : (folder as NSString).lastPathComponent
        startButton.title = active
        state(title)
        advice.stringValue = name == "connect" ? "The build passed verification. Keep setup open until the connection is confirmed." :
            "Keep setup open until this operation finishes. You can follow the work in Details."
    }
    func readLog() {
        guard let url = logURL, let handle = try? FileHandle(forReadingFrom: url) else { return }
        defer { try? handle.close() }
        guard let size = try? handle.seekToEnd() else { return }
        do { try handle.seek(toOffset: size > 48000 ? size - 48000 : 0) } catch { return }
        guard let data = try? handle.read(upToCount: 48000) else { return }
        let lines = String(decoding:data, as:UTF8.self).components(separatedBy:"\n")
        if lines.contains("SWHELP|permission") { permissionHelp = true }
        if process != nil && !probing, let marker = lines.last(where:{ $0.hasPrefix("SWPHASE|") }) {
            phase(String(marker.dropFirst(8)))
        }
        let text = lines.filter { !$0.hasPrefix("SWPHASE|") && !$0.hasPrefix("SWHELP|") }.joined(separator:"\n")
        if log.string != text { log.string = text; log.scrollToEndOfDocument(nil) }
    }
    func finished(_ code: Int32) {
        timer?.invalidate(); timer = nil; process = nil; readLog()
        progress.isHidden = true; editor.isHidden = false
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
                guard !running else { quitNotice(); return }
                fromRevision = parts[1]
                revision = parts[2]
                execute(false)
                return
            }
            showPlan()
            return
        }
        if root.isEmpty {
            let target = folder
            refreshSources()
            if let i = sources.firstIndex(of:target) { source.selectItem(at:i) }
        }
        recovery = ""; waiting = false
        let rebuild = code == 20, retry = code == 21
        if rebuild || retry {
            if retry, let file = lastSetupLog, fm.isReadableFile(atPath:file.path) {
                log.string = "Checked the selected installation.\n\nVerified the " + mod + " desktop build.\n\n" +
                    "Connection verification failed. " + (permissionHelp ? "Check Privacy Settings." : "See the full log for details.")
            }
            task.selectItem(at:rebuild ? 0 : 1)
            plan = rebuild ? "rebuild" : "link"
            advice.stringValue = rebuild ? "Rebuild the desktop client before reconnecting." :
                "StreamWindows 1.2.4 passed the build check. Retry the connection without rebuilding."
            if !advanced {
                showSummary("1.2.4", known:true, repair:retry)
                if rebuild { row(1,"Build missing or incomplete") }
            }
        } else if code == 0 {
            if !advanced {
                plan = "ready"
                showSummary("1.2.4", known:true)
            }
            if connects { advice.stringValue = enableHint }
            else if mode == "build" { advice.stringValue = "Build verified. Restart Discord if it uses this source." }
            else if mode == "remove" { advice.stringValue = "StreamWindows was removed from this build. Your other plugins remain in place." }
            else { advice.stringValue = "Restart Discord to use this build." }
        } else {
            if !advanced { plan = "blocked"; clearSummary(); identified = false }
            advice.stringValue = log.string.components(separatedBy:"\n").last { $0.hasPrefix("Next step: ") } ?? "Review Details, correct the issue and rescan."
        }
        changed()
        if code == 0 { state(advanced ? "Finished · " + tasks[task.indexOfSelectedItem] : "StreamWindows is connected", success:true) }
        else {
            state(rebuild ? "Rebuild required" : retry ? "Finish connecting Discord" : "Setup stopped · Review Details", warning:true)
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
