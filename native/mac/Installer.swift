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
    let window = NSWindow(contentRect: NSRect(x: 0,y: 0,width: 710,height: 650),
                          styleMask: [.titled,.closable,.miniaturizable], backing: .buffered, defer: false)
    let client = NSSegmentedControl(labels: ["Vencord","Equicord"], trackingMode: .selectOne, target: nil, action: nil)
    let task = NSPopUpButton(frame:.zero, pullsDown:false), source = NSPopUpButton(frame:.zero, pullsDown:false), discord = NSPopUpButton(frame:.zero, pullsDown:false)
    let progress = NSProgressIndicator(), log = NSTextView()
    let pathLabel = NSTextField(labelWithString:"")
    let status = NSTextField(labelWithString:"")
    var controls = [NSControl]()
    var sources = [String](), targets = [String]()
    let viewMode = NSSegmentedControl(labels:["Standard", "Advanced"], trackingMode:.selectOne, target:nil, action:nil)
    let detected = NSTextField(labelWithString:"Detected")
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
    var mod: String { client.selectedSegment == 0 ? "Vencord" : "Equicord" }
    var mode: String { modes[task.indexOfSelectedItem] }
    var connects: Bool { !advanced || mode == "install" || mode == "link" }
    var root: String { sources.indices.contains(source.indexOfSelectedItem) ? sources[source.indexOfSelectedItem] : "" }
    var app: String { targets.indices.contains(discord.indexOfSelectedItem) ? targets[discord.indexOfSelectedItem] : "" }
    var folder: String { root.isEmpty ? base.appendingPathComponent("clients/" + mod).path : root }
    var needsSource: Bool { advanced && !["install","build"].contains(mode) && root.isEmpty }
    var needsDiscord: Bool { advanced && connects && app.isEmpty }
    var mustQuit: Bool { connects || mode == "client" || mode == "restore" }
    var enableHint: String { "Open Discord and enable StreamWindows in Settings → " + mod + " → Plugins." }

    func put(_ view: NSView, _ x: Int, _ y: Int, _ w: Int, _ h: Int) {
        view.frame = NSRect(x: CGFloat(x), y: CGFloat(650-y-h), width: CGFloat(w), height: CGFloat(h))
        view.autoresizingMask.insert(.minYMargin)
        window.contentView!.addSubview(view)
    }
    @discardableResult func label(_ text: String, _ x: Int, _ y: Int, _ w: Int, _ size: CGFloat = 13, secondary: Bool = false) -> NSTextField {
        let v = NSTextField(labelWithString: text)
        v.font = .systemFont(ofSize: size, weight: secondary ? .regular : .semibold)
        v.textColor = secondary ? .secondaryLabelColor : .labelColor
        v.lineBreakMode = .byTruncatingTail
        put(v,x,y,w,Int(size)+10)
        return v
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
        put(icon,28,18,46,46)
        label("StreamWindows",85,13,360,21)
        label("Installer  ·  v1.2.0",86,45,320,13,secondary:true)
        viewMode.selectedSegment = 0
        viewMode.target = self; viewMode.action = #selector(switchMode)
        put(viewMode,453,25,230,32)
        controls.append(viewMode)
        let rule = NSBox(); rule.boxType = .separator; put(rule,30,82,650,1)
        status.lineBreakMode = .byTruncatingTail
        put(status,28,95,654,34)
        advice.font = .systemFont(ofSize: 14)
        advice.textColor = .secondaryLabelColor
        advice.maximumNumberOfLines = 2
        put(advice,29,132,652,42)

        let sheet = NSBox()
        sheet.boxType = .custom
        sheet.borderColor = .separatorColor
        sheet.fillColor = .controlBackgroundColor
        sheet.cornerRadius = 8
        sheet.borderWidth = 1
        put(sheet,30,177,650,176)
        label("Client",45,190,108,13,secondary:true)
        client.selectedSegment = 0; client.target = self; client.action = #selector(selectClient)
        client.segmentStyle = .rounded
        put(client,159,184,224,32)
        detected.textColor = .controlAccentColor
        detected.font = .systemFont(ofSize: 12, weight: .semibold)
        put(detected,399,191,125,20)
        rescan = button("Rescan",#selector(scan),548,182,117)
        for i in 0..<3 {
            let row = 221 + 44*i
            let divider = NSBox(); divider.boxType = .separator
            put(divider,45,row,620,1)
            keys.append(label("",45,row+13,106,13,secondary:true))
            let value = label("",162,row+12,i == 0 ? 493 : 378,14)
            value.isSelectable = true
            values.append(value)
        }
        showApp = button("Show path",#selector(revealApp),548,270,117,lock:false)
        showSource = button("Show path",#selector(revealSource),548,314,117,lock:false)
        let before = window.contentView!.subviews.count
        task.addItems(withTitles: tasks); task.target = self; task.action = #selector(reviewTask)
        put(task,157,228,260,32)
        put(source,157,272,385,32)
        choose = button("Choose…",#selector(pickSource),548,270,117)
        put(discord,157,316,385,32)
        locateButton = button("Locate…",#selector(pickApp),548,314,117)
        pathLabel.textColor = .secondaryLabelColor
        pathLabel.lineBreakMode = .byTruncatingMiddle
        pathLabel.isSelectable = true
        put(pathLabel,162,322,376,25)
        copySource = button("Copy path",#selector(copyFolder),548,314,117,lock:false)
        advancedViews = Array(window.contentView!.subviews.dropFirst(before))
        source.target = self; source.action = #selector(reviewTask)
        discord.target = self; discord.action = #selector(reviewTask)
        controls += [client,task,source,discord]
        progress.isIndeterminate = true; progress.style = .bar; progress.isHidden = true
        put(progress,30,356,650,14)
        let footer = NSBox(); footer.boxType = .separator; put(footer,30,372,650,1)
        details = button("Details  ▸",#selector(toggleDetails),26,385,105,lock:false)
        button("Check for updates",#selector(releases(_:)),133,385,180,lock:false)
        startButton = button("Continue…",#selector(start),455,385,228)
        startButton.keyEquivalent = "\r"
        let first = window.contentView!.subviews.count
        label("Setup history",30,440,154)
        privacy = button("Privacy Settings",#selector(settings),220,433,160,lock:false)
        installTools = button("Install Tools",#selector(tools),387,433,130)
        openLog = button("Show full log",#selector(reveal),527,433,152,lock:false)
        let scroll = NSScrollView()
        scroll.borderType = .bezelBorder; scroll.hasVerticalScroller = true
        log.isEditable = false; log.isSelectable = true; log.font = .monospacedSystemFont(ofSize: 11, weight: .regular)
        log.textContainerInset = NSSize(width: 8,height: 8)
        log.autoresizingMask = [.width]; log.isVerticallyResizable = true
        log.textContainer?.widthTracksTextView = true
        put(scroll,30,475,650,137); scroll.documentView = log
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
            precondition(!advanced && task.isHidden && !values[0].isHidden)
            viewMode.selectedSegment = 1; switchMode()
            precondition(!task.isHidden && values[0].isHidden && showApp.isHidden && showSource.isHidden)
            sources = [""]
            fill(source, paths:sources, fallback:"New managed copy of Vencord")
            for i in [1,3,4,5,6] {
                task.selectItem(at:i); reviewTask()
                precondition(needsSource && startButton.title == "Choose source…" && source.titleOfSelectedItem == "No existing source selected")
            }
            task.selectItem(at:2); reviewTask()
            precondition(!locateButton.isEnabled && !discord.isEnabled && advice.stringValue.contains("already connected"))
            precondition(locateButton.isHidden && discord.isHidden && !pathLabel.isHidden)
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
            precondition(log.string.contains("1.1.4-stable"))
            quitNotice()
            precondition(waiting && startButton.title == "Check again")
            waiting = false
            log.string = "SWPLAN|ready|Equicord|Equicord|1.2.0|Open Discord."
            showPlan(); showDetails(false)
            precondition(startButton.title == "Open Discord" && !expanded && advice.stringValue.contains("Equicord"))
            precondition(values[2].stringValue.contains("Control + Command + M"))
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
            precondition(root == "/Test/Equicord-beta" && plan == "link" && !steps().contains("→   Build"))
            precondition(expanded && !detailViews[0].isHidden && startButton.title == "Repair connection")
            precondition(values[0].stringValue.contains("Verified") && values[1].stringValue.contains("unconfirmed"))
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
        status.font = .systemFont(ofSize: 21, weight: .semibold)
        status.stringValue = (warning ? "⚠  " : success ? "✓  " : "") + title
        status.textColor = warning ? .systemOrange : success ? .systemGreen : .labelColor
    }
    @objc func toggleDetails() { showDetails(!expanded) }
    func showDetails(_ visible: Bool) {
        expanded = visible
        for view in detailViews { view.isHidden = !visible }
        updateHelp()
        details.title = visible ? "Details  ▾" : "Details  ▸"
        // Keep controls anchored to the title bar when the history drawer opens.
        var frame = window.frame
        let delta: CGFloat = (visible ? 636 : 438) - window.contentView!.bounds.height
        frame.size.height += delta
        frame.origin.y -= delta
        window.setFrame(window.constrainFrameRect(frame, to: window.screen), display: true)
    }
    func updateHelp() {
        installTools.isHidden = !expanded || !advanced || plan != "git"
        privacy.isHidden = !expanded || !permissionHelp
        openLog.isHidden = !expanded || lastSetupLog == nil
    }
    func clearSummary() {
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
    func showSummary(_ version: String, known: Bool, repair: Bool = false) {
        let ready = plan == "ready"
        let channel = (app as NSString).lastPathComponent
        let name = channel == "Discord.app" ? "Discord Stable" : (channel as NSString).deletingPathExtension
        keys[0].stringValue = repair ? "Build" : "Plugin"
        if repair { values[0].stringValue = mod + " with StreamWindows 1.2.0   ·   Verified" }
        else if ready { values[0].stringValue = "StreamWindows " + version + "   ·   Connected" }
        else if version == "None" { values[0].stringValue = "StreamWindows 1.2.0   ·   New installation" }
        else if version == "Unknown" { values[0].stringValue = "Installed version unknown   ·   Installer includes 1.2.0" }
        else if version == "1.2.0" { values[0].stringValue = "StreamWindows 1.2.0" }
        else { values[0].stringValue = version + "   →   1.2.0     ·     Included in this installer" }
        keys[1].stringValue = "Discord"
        values[1].stringValue = name + (repair ? "   ·   Connection unconfirmed" : "")
        keys[2].stringValue = ready ? "Manager" : "Source"
        if ready { values[2].stringValue = "Control + Command + M   ·   Default after enabling" }
        else if !known { values[2].stringValue = "Not selected" }
        else if root.isEmpty { values[2].stringValue = "New " + mod + " folder   ·   Managed by StreamWindows" }
        else { values[2].stringValue = (root as NSString).lastPathComponent + "   ·   Managed" }
        showApp.isHidden = app.isEmpty
        showSource.isHidden = !known || ready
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
        state("Quit Discord to continue", warning:true)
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
            case "remove": advice.stringValue = "Choose the " + mod + " folder that contains the plugin you want to remove."
            case "link": advice.stringValue = "Choose the verified " + mod + " build you want to connect to Discord."
            case "rollback": advice.stringValue = "Choose the " + mod + " folder with StreamWindows 1.2.0 and a saved 0.3.0 copy."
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
        detected.isHidden = advanced || !identified
        discord.isEnabled = connects && process == nil
        locateButton.isEnabled = discord.isEnabled
        discord.isHidden = !advanced || !connects
        locateButton.isHidden = discord.isHidden || needsDiscord
        choose.isHidden = !advanced || needsSource
        pathLabel.isHidden = !advanced || connects
        copySource.isHidden = pathLabel.isHidden || needsSource
        if advanced {
            if let i = sources.firstIndex(of:"") {
                source.item(at:i)?.title = !["install","build"].contains(mode) ? "No existing source selected" : "New managed copy of " + mod
            }
            keys[2].stringValue = connects ? "Discord" : needsSource ? "Required" : "Full path"
            pathLabel.stringValue = needsSource ? "A source folder containing package.json" : folder
            pathLabel.toolTip = needsSource ? nil : folder
        }
        let next = recovery == "source" ? "Choose source…" : recovery == "discord" ? "Locate Discord…" : "Rescan"
        let titles = ["install":"Install StreamWindows", "update":"Update to 1.2.0", "link":"Repair connection",
                      "rebuild":"Rebuild and repair", "ready":"Open Discord", "blocked":next,
                      "git":"Install Tools", "prepare":"Prepare and install"]
        if waiting { startButton.title = "Check again" }
        else if needsSource { startButton.title = "Choose source…" }
        else if needsDiscord { startButton.title = "Locate Discord…" }
        else if advanced { startButton.title = tasks[task.indexOfSelectedItem] + "…" }
        else { startButton.title = titles[plan] ?? "Rescan" }
        rescan.isHidden = waiting || (!advanced && startButton.title == "Rescan")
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
        client.selectedSegment = parts[2] == "Vencord" ? 0 : 1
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
        advice.stringValue = plan == "ready" ? enableHint : parts[5]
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
                title = prefix + suffix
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
            state(probing ? "Checking setup…" : "Checking tools…")
            startButton.title = probing ? "Checking…" : "Working…"
            if !probing {
                progress.startAnimation(nil)
                advice.stringValue = steps()
            }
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
    func steps() -> String {
        let action = advanced ? mode : plan
        switch action {
        case "link": return "Checks   →   Verify build   →   Connect"
        case "restore": return "Checks   →   Verify backup   →   Restore"
        case "client": return "Checks   →   Download   →   Build   →   Verify   →   Switch"
        case "prepare": return "Prepare tools and check the selected installation before continuing."
        default: return "Checks   →   Build   →   Verify" + (connects ? "   →   Connect" : "")
        }
    }
    func phase(_ name: String) {
        let titles = ["runtime":"Downloading Node.js", "checks":"Checking the selected installation",
            "download":"Downloading " + mod, "dependencies":"Installing dependencies",
            "build":"Building " + mod, "verify":"Verifying the desktop build",
            "connect":"Connecting " + mod + " to Discord", "switch":"Activating the verified client",
            "restore":"Checking and restoring the saved client"]
        guard let title = titles[name] else { return }
        state(title + "…")
        if name == "connect" {
            advice.stringValue = "The build passed verification. Keep setup open until the connection is confirmed."
        }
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
            task.selectItem(at:rebuild ? 0 : 1)
            plan = rebuild ? "rebuild" : "link"
            advice.stringValue = rebuild ? "Rebuild the desktop client before reconnecting." :
                "StreamWindows 1.2.0 passed the build check. Retry the connection without rebuilding."
            if !advanced {
                showSummary("1.2.0", known:true, repair:retry)
                if rebuild { values[0].stringValue = "Build missing or incomplete" }
            }
        } else if code == 0 {
            if !advanced {
                plan = "ready"
                showSummary("1.2.0", known:true)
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
