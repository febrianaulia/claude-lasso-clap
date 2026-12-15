import Cocoa
import WebKit
import AVFoundation

// MARK: - Local Bundle Asset Scheme Handler (lasso://app/...)

final class LocalAssetSchemeHandler: NSObject, WKURLSchemeHandler {
    private let rootURL: URL

    init(rootURL: URL) {
        self.rootURL = rootURL
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(NSError(domain: "LocalAsset", code: 400))
            return
        }

        var path = url.path
        if path.isEmpty || path == "/" {
            path = "/index.html"
        }
        let relPath = path.hasPrefix("/") ? String(path.dropFirst()) : path
        let fileURL = rootURL.appendingPathComponent(relPath).standardizedFileURL

        guard fileURL.path.hasPrefix(rootURL.standardizedFileURL.path),
              let data = try? Data(contentsOf: fileURL) else {
            let notFound = HTTPURLResponse(
                url: url,
                statusCode: 404,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "text/plain"]
            )!
            urlSchemeTask.didReceive(notFound)
            urlSchemeTask.didReceive(Data("Not Found".utf8))
            urlSchemeTask.didFinish()
            return
        }

        let mime = mimeType(for: fileURL.pathExtension.lowercased())
        let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: [
                "Content-Type": mime,
                "Content-Length": "\(data.count)",
                "Access-Control-Allow-Origin": "*",
                "Cache-Control": "no-store",
            ]
        )!
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private func mimeType(for ext: String) -> String {
        switch ext {
        case "html": return "text/html; charset=utf-8"
        case "css":  return "text/css; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "png":  return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "svg":  return "image/svg+xml"
        default:     return "application/octet-stream"
        }
    }
}

// MARK: - Native CoreAudio Clap Detector

final class NativeClapDetector {
    var onClap: ((Double) -> Void)?
    var onLevel: ((Double) -> Void)?
    var onStateChange: ((Bool, String?) -> Void)?

    private var engine: AVAudioEngine?
    private let stateLock = NSLock()
    private var isRunning = false
    private var sensitivity: Double = 65.0

    private var prevX: Float = 0
    private var prevHp1: Float = 0
    private var noiseFloor: Double = 0.04
    private var prevScore: Double = 0
    private var suppressedUntil: TimeInterval = 0
    private var lastLevelSent: TimeInterval = 0

    var active: Bool {
        stateLock.lock()
        defer { stateLock.unlock() }
        return isRunning
    }

    var currentSensitivity: Double {
        stateLock.lock()
        defer { stateLock.unlock() }
        return sensitivity
    }

    func setSensitivity(_ value: Double) {
        stateLock.lock()
        sensitivity = max(15.0, min(95.0, value))
        stateLock.unlock()
    }

    func suppressFor(milliseconds: Double) {
        let until = ProcessInfo.processInfo.systemUptime + (milliseconds / 1000.0)
        stateLock.lock()
        if until > suppressedUntil {
            suppressedUntil = until
        }
        stateLock.unlock()
    }

    private func thresholdLocked() -> Double {
        let norm = (sensitivity - 15.0) / 80.0
        return 0.62 - norm * 0.46
    }

    func start() {
        let status = AVCaptureDevice.authorizationStatus(for: .audio)
        switch status {
        case .authorized:
            startAudioEngine()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .audio) { [weak self] granted in
                DispatchQueue.main.async {
                    if granted {
                        self?.startAudioEngine()
                    } else {
                        self?.onStateChange?(false, "Microphone permission denied.")
                    }
                }
            }
        case .denied, .restricted:
            DispatchQueue.main.async {
                self.onStateChange?(false, "Microphone permission not enabled in System Settings.")
            }
        @unknown default:
            startAudioEngine()
        }
    }

    func stop() {
        stateLock.lock()
        let wasRunning = isRunning
        isRunning = false
        stateLock.unlock()

        if let eng = engine {
            eng.inputNode.removeTap(onBus: 0)
            eng.stop()
            engine = nil
        }

        if wasRunning {
            DispatchQueue.main.async {
                self.onStateChange?(false, nil)
            }
        }
    }

    private func startAudioEngine() {
        stop()

        let eng = AVAudioEngine()
        let inputNode = eng.inputNode
        let format = inputNode.outputFormat(forBus: 0)

        guard format.channelCount > 0, format.sampleRate > 0 else {
            DispatchQueue.main.async {
                self.onStateChange?(false, "No active microphone found on laptop.")
            }
            return
        }

        stateLock.lock()
        prevX = 0
        prevHp1 = 0
        noiseFloor = 0.045
        prevScore = 0
        suppressedUntil = ProcessInfo.processInfo.systemUptime + 0.45
        isRunning = true
        stateLock.unlock()

        inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            self?.processBuffer(buffer)
        }

        do {
            eng.prepare()
            try eng.start()
            engine = eng
            DispatchQueue.main.async {
                self.onStateChange?(true, nil)
            }
        } catch {
            stop()
            DispatchQueue.main.async {
                self.onStateChange?(false, "Failed to start microphone.")
            }
        }
    }

    private func processBuffer(_ buffer: AVAudioPCMBuffer) {
        guard let channelData = buffer.floatChannelData else { return }
        let samples = channelData[0]
        let frameCount = Int(buffer.frameLength)
        guard frameCount > 0 else { return }

        stateLock.lock()
        guard isRunning else {
            stateLock.unlock()
            return
        }

        var sumRawSq: Double = 0
        var sumHpSq: Double = 0
        var hpPeak: Double = 0
        var rawPeak: Double = 0

        var px = prevX
        var ph1 = prevHp1

        for i in 0..<frameCount {
            let x = samples[i]
            let ax = Double(abs(x))
            if ax > rawPeak { rawPeak = ax }
            sumRawSq += Double(x * x)

            let hp1 = x - 0.90 * px
            let hp2 = hp1 - 0.84 * ph1
            px = x
            ph1 = hp1

            let ahp = Double(abs(hp2))
            if ahp > hpPeak { hpPeak = ahp }
            sumHpSq += Double(hp2 * hp2)
        }

        prevX = px
        prevHp1 = ph1

        let rawRms = sqrt(sumRawSq / Double(frameCount))
        let hpRms = sqrt(sumHpSq / Double(frameCount))

        let score = min(1.0, hpRms * 4.8 + hpPeak * 0.48 + rawPeak * 0.14)
        let attackDelta = score - prevScore
        let now = ProcessInfo.processInfo.systemUptime
        let threshold = thresholdLocked()
        let suppressed = now < suppressedUntil

        if score < threshold * 0.92 && !suppressed {
            noiseFloor = noiseFloor * 0.94 + score * 0.06
        } else if score < noiseFloor {
            noiseFloor = noiseFloor * 0.88 + score * 0.12
        }

        let aboveNoiseFloor = score > (noiseFloor * 1.65 + 0.055)
        let isSharpTransient = attackDelta > 0.055 || hpPeak > max(0.16, threshold * 0.62)
        let hasClapTimbre = hpRms >= rawRms * 0.26

        var triggerIntensity: Double? = nil
        if !suppressed && score >= threshold && aboveNoiseFloor && isSharpTransient && hasClapTimbre {
            triggerIntensity = min(1.35, max(0.82, 0.86 + (score - threshold) * 1.15))
            suppressedUntil = now + 0.30
        }

        prevScore = score

        var shouldSendLevel = false
        if now - lastLevelSent >= 0.045 {
            lastLevelSent = now
            shouldSendLevel = true
        }
        stateLock.unlock()

        if let intensity = triggerIntensity {
            DispatchQueue.main.async {
                self.onClap?(intensity)
            }
        } else if shouldSendLevel {
            DispatchQueue.main.async {
                self.onLevel?(score)
            }
        }
    }
}

// MARK: - Transparent Floating Windows

final class TransparentWindow: NSWindow {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

final class CharacterHandleWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

// MARK: - Independent 2D Draggable Handle View (with Sleek Frosted Glass Pill!)

final class CharacterHandleView: NSView {
    var onDragged: ((NSPoint, Bool) -> Void)?
    var onQuickClick: (() -> Void)?
    var onRightClick: ((NSEvent) -> Void)?
    var onHoverChanged: ((Bool) -> Void)?

    var micActive: Bool = false { didSet { needsDisplay = true } }
    var clapFlash: Bool = false { didSet { needsDisplay = true } }
    private var isHovered: Bool = false { didSet { needsDisplay = true } }
    private var isDragging: Bool = false { didSet { needsDisplay = true } }

    private var dragStartMouse: NSPoint?
    private var dragStartOrigin: NSPoint?
    private var didMove: Bool = false
    private var trackingArea: NSTrackingArea?

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let ta = trackingArea {
            removeTrackingArea(ta)
        }
        trackingArea = NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        if let ta = trackingArea {
            addTrackingArea(ta)
        }
    }

    override func mouseEntered(with event: NSEvent) {
        isHovered = true
        NSCursor.openHand.set()
        onHoverChanged?(true)
    }

    override func mouseExited(with event: NSEvent) {
        isHovered = false
        if !isDragging {
            NSCursor.arrow.set()
        }
        onHoverChanged?(false)
    }

    override func mouseDown(with event: NSEvent) {
        dragStartMouse = NSEvent.mouseLocation
        dragStartOrigin = window?.frame.origin
        didMove = false
        NSCursor.closedHand.set()
    }

    override func mouseDragged(with event: NSEvent) {
        guard let startMouse = dragStartMouse,
              let startOrigin = dragStartOrigin,
              let win = window else { return }

        let current = NSEvent.mouseLocation
        let dx = current.x - startMouse.x
        let dy = current.y - startMouse.y

        if !didMove && hypot(dx, dy) > 4.0 {
            didMove = true
            isDragging = true
        }

        if didMove {
            var next = NSPoint(x: startOrigin.x + dx, y: startOrigin.y + dy)
            // Keep comfortably reachable inside the display containing the pointer
            let targetScreen = NSScreen.screens.first(where: { $0.frame.contains(current) }) ?? NSScreen.main
            if let vf = targetScreen?.visibleFrame {
                let sz = win.frame.size
                next.x = max(vf.minX - 18, min(vf.maxX - sz.width + 18, next.x))
                next.y = max(vf.minY - 4, min(vf.maxY - sz.height + 24, next.y))
            }
            win.setFrameOrigin(next)
            onDragged?(next, true)
        }
    }

    override func mouseUp(with event: NSEvent) {
        if didMove, let origin = window?.frame.origin {
            isDragging = false
            onDragged?(origin, false)
        } else {
            onQuickClick?()
        }
        dragStartMouse = nil
        dragStartOrigin = nil
        didMove = false
        if isHovered {
            NSCursor.openHand.set()
        } else {
            NSCursor.arrow.set()
        }
    }

    override func rightMouseDown(with event: NSEvent) {
        onRightClick?(event)
    }

    override func draw(_ dirtyRect: NSRect) {
        // Near-invisible 0.5% alpha fill guarantees WindowServer delivers mouse/drag events
        // reliably across the character box while remaining 100% invisible to the user.
        NSColor(white: 0.0, alpha: 0.005).setFill()
        bounds.fill()

        // Draw sleek macOS frosted glass drag pill centered underneath each character's feet
        let pillW: CGFloat = isDragging ? 64 : (isHovered ? 58 : 50)
        let pillH: CGFloat = 10
        let pillRect = NSRect(
            x: (bounds.width - pillW) * 0.5,
            y: 6,
            width: pillW,
            height: pillH
        )
        let pillPath = NSBezierPath(roundedRect: pillRect, xRadius: pillH * 0.5, yRadius: pillH * 0.5)

        // Subtle drop shadow behind glass pill
        NSGraphicsContext.saveGraphicsState()
        let shadow = NSShadow()
        shadow.shadowColor = NSColor(white: 0.0, alpha: 0.32)
        shadow.shadowOffset = NSSize(width: 0, height: -1.5)
        shadow.shadowBlurRadius = 4.0
        shadow.set()

        let fillAlpha: CGFloat = isDragging ? 0.36 : (isHovered ? 0.30 : 0.22)
        NSColor(white: 1.0, alpha: fillAlpha).setFill()
        pillPath.fill()
        NSGraphicsContext.restoreGraphicsState()

        // Crisp translucent rim border
        let borderAlpha: CGFloat = isDragging ? 0.65 : (isHovered ? 0.52 : 0.38)
        NSColor(white: 1.0, alpha: borderAlpha).setStroke()
        pillPath.lineWidth = 1.0
        pillPath.stroke()

        // Tiny glowing mic/clap status dot inside the pill
        let dotSize: CGFloat = 4.5
        let dotRect = NSRect(
            x: pillRect.midX - dotSize * 0.5,
            y: pillRect.midY - dotSize * 0.5,
            width: dotSize,
            height: dotSize
        )
        let dotPath = NSBezierPath(ovalIn: dotRect)
        if clapFlash {
            NSColor(red: 0.98, green: 0.75, blue: 0.15, alpha: 0.98).setFill()
        } else if micActive {
            NSColor(red: 0.29, green: 0.87, blue: 0.50, alpha: 0.95).setFill()
        } else {
            NSColor(white: 1.0, alpha: 0.45).setFill()
        }
        dotPath.fill()
    }
}

// MARK: - App Delegate (Fullscreen Click-Through Overlay + 2 Independent Character Handles!)

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler {
    private var overlayWindow: TransparentWindow!
    private var overlayWebView: WKWebView!

    private var cowboyWindow: CharacterHandleWindow!
    private var cowboyView: CharacterHandleView!
    private var claudeWindow: CharacterHandleWindow!
    private var claudeView: CharacterHandleView!

    private let clapDetector = NativeClapDetector()
    private var statusItem: NSStatusItem!

    private var sfxEnabled: Bool = true
    private var sizePreset: Int = 1 // 0: Kecil, 1: Normal, 2: Besar
    private var clapFlashTimer: Timer?

    private let cowboyXKey = "free2dCowboyX"
    private let cowboyYKey = "free2dCowboyY"
    private let claudeXKey = "free2dClaudeX"
    private let claudeYKey = "free2dClaudeY"
    private let sizePresetKey = "free2dSizePreset"
    private let sensitivityKey = "free2dSensitivity"

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)

        let defaults = UserDefaults.standard
        sizePreset = defaults.object(forKey: sizePresetKey) as? Int ?? 1
        let savedSens = defaults.object(forKey: sensitivityKey) as? Double ?? 65.0
        clapDetector.setSensitivity(savedSens)

        setupMenuBar()
        setupOverlayWindow()
        setupCharacterHandles()
        setupClapDetector()

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleScreenChange),
            name: NSApplication.didChangeScreenParametersNotification,
            object: nil
        )
    }

    func applicationWillTerminate(_ notification: Notification) {
        clapDetector.stop()
    }

    private func currentScale() -> CGFloat {
        switch sizePreset {
        case 0:  return 0.78
        case 2:  return 1.26
        default: return 1.0
        }
    }

    private func handleSizes() -> (cowboy: NSSize, claude: NSSize, footInset: CGFloat) {
        let s = currentScale()
        return (
            cowboy: NSSize(width: round(148 * s), height: round(176 * s)),
            claude: NSSize(width: round(144 * s), height: round(122 * s)),
            footInset: round(26 * s)
        )
    }

    // MARK: - Menu Bar & Context Menu

    private func setupMenuBar() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let btn = statusItem.button {
            btn.title = "🤠"
            btn.toolTip = "Claude Code Lasso — Drag both characters anywhere on screen!"
        }
        rebuildMenuBarMenu()
    }

    private func rebuildMenuBarMenu() {
        statusItem.menu = buildMenu()
    }

    private func buildMenu() -> NSMenu {
        let menu = NSMenu()

        let micTitle = clapDetector.active
            ? "🟢 Microphone: ON (Click to mute)"
            : "⚪ Microphone: OFF (Click to enable)"
        let micItem = NSMenuItem(title: micTitle, action: #selector(toggleMic), keyEquivalent: "m")
        micItem.target = self
        menu.addItem(micItem)

        let whipItem = NSMenuItem(title: "⚡ Whip Now!", action: #selector(triggerManualWhip), keyEquivalent: " ")
        whipItem.target = self
        menu.addItem(whipItem)

        let sfxTitle = sfxEnabled ? "🔊 Whip Sound: ON" : "🔇 Whip Sound: OFF"
        let sfxItem = NSMenuItem(title: sfxTitle, action: #selector(toggleSfx), keyEquivalent: "s")
        sfxItem.target = self
        menu.addItem(sfxItem)

        menu.addItem(.separator())

        // Sensitivity submenu
        let sensMenu = NSMenu()
        let curSens = Int(round(clapDetector.currentSensitivity))
        for (label, val) in [("Low (35%)", 35), ("Medium (60%)", 60), ("Sensitive (75%)", 75), ("Very Sensitive (88%)", 88)] {
            let item = NSMenuItem(title: label, action: #selector(selectSensitivity(_:)), keyEquivalent: "")
            item.tag = val
            item.target = self
            item.state = abs(curSens - val) <= 8 ? .on : .off
            sensMenu.addItem(item)
        }
        let sensParent = NSMenuItem(title: "Clap Sensitivity", action: nil, keyEquivalent: "")
        sensParent.submenu = sensMenu
        menu.addItem(sensParent)

        // Size submenu
        let sizeMenu = NSMenu()
        for (label, tag) in [("Small", 0), ("Normal", 1), ("Large", 2)] {
            let item = NSMenuItem(title: label, action: #selector(changeSizePreset(_:)), keyEquivalent: "")
            item.tag = tag
            item.target = self
            item.state = (sizePreset == tag) ? .on : .off
            sizeMenu.addItem(item)
        }
        let sizeParent = NSMenuItem(title: "Character Size", action: nil, keyEquivalent: "")
        sizeParent.submenu = sizeMenu
        menu.addItem(sizeParent)

        // Quick 2D layout presets
        let posMenu = NSMenu()
        for (label, tag) in [
            ("Diagonal: Bottom-Left ↔ Top-Right", 0),
            ("Diagonal: Top-Left ↔ Bottom-Right", 1),
            ("Bottom-Left ↔ Bottom-Right", 2),
            ("Center Side-by-Side", 3),
        ] {
            let item = NSMenuItem(title: label, action: #selector(applyPositionPreset(_:)), keyEquivalent: "")
            item.tag = tag
            item.target = self
            posMenu.addItem(item)
        }
        let posParent = NSMenuItem(title: "Quick Layout", action: nil, keyEquivalent: "")
        posParent.submenu = posMenu
        menu.addItem(posParent)

        menu.addItem(.separator())

        let quitItem = NSMenuItem(title: "Quit Floating Lasso", action: #selector(quitApp), keyEquivalent: "q")
        quitItem.target = self
        menu.addItem(quitItem)

        return menu
    }

    // MARK: - Window Setup

    private func setupOverlayWindow() {
        let screenFrame = NSScreen.main?.frame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        overlayWindow = TransparentWindow(
            contentRect: screenFrame,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        overlayWindow.isOpaque = false
        overlayWindow.backgroundColor = .clear
        overlayWindow.hasShadow = false
        overlayWindow.level = .floating
        overlayWindow.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        overlayWindow.ignoresMouseEvents = true // 100% click-through across your entire desktop!

        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "nativeBridge")

        if let webDir = Bundle.main.resourceURL?.appendingPathComponent("web") {
            config.setURLSchemeHandler(LocalAssetSchemeHandler(rootURL: webDir), forURLScheme: "lasso")
        }

        overlayWebView = WKWebView(frame: NSRect(origin: .zero, size: screenFrame.size), configuration: config)
        overlayWebView.autoresizingMask = [.width, .height]
        overlayWebView.setValue(false, forKey: "drawsBackground")

        overlayWindow.contentView = overlayWebView
        overlayWindow.orderFrontRegardless()

        if let url = URL(string: "lasso://app/index.html?floating=1&transparent=1&native=1&free2d=1") {
            overlayWebView.load(URLRequest(url: url))
        }
    }

    private func makeHandleWindow(frame: NSRect) -> (CharacterHandleWindow, CharacterHandleView) {
        let win = CharacterHandleWindow(
            contentRect: frame,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        win.isOpaque = false
        win.backgroundColor = .clear
        win.hasShadow = false
        win.level = NSWindow.Level(rawValue: NSWindow.Level.floating.rawValue + 1)
        win.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        win.ignoresMouseEvents = false

        let view = CharacterHandleView(frame: NSRect(origin: .zero, size: frame.size))
        view.autoresizingMask = [.width, .height]
        win.contentView = view
        win.orderFrontRegardless()
        return (win, view)
    }

    private func setupCharacterHandles() {
        let vf = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let sizes = handleSizes()

        // Default: Cowboy at bottom-left, Claude Code at bottom-right (or restore last saved 2D coordinates!)
        let defaults = UserDefaults.standard
        var cowboyOrigin = NSPoint(x: vf.minX + 64, y: vf.minY + 34)
        var claudeOrigin = NSPoint(x: vf.maxX - sizes.claude.width - 64, y: vf.minY + 34)

        if defaults.object(forKey: cowboyXKey) != nil && defaults.object(forKey: claudeXKey) != nil {
            let savedCowboy = NSPoint(x: defaults.double(forKey: cowboyXKey), y: defaults.double(forKey: cowboyYKey))
            let savedClaude = NSPoint(x: defaults.double(forKey: claudeXKey), y: defaults.double(forKey: claudeYKey))
            if vf.intersects(NSRect(origin: savedCowboy, size: sizes.cowboy)) {
                cowboyOrigin = savedCowboy
            }
            if vf.intersects(NSRect(origin: savedClaude, size: sizes.claude)) {
                claudeOrigin = savedClaude
            }
        }

        let (cwWin, cwView) = makeHandleWindow(frame: NSRect(origin: cowboyOrigin, size: sizes.cowboy))
        cowboyWindow = cwWin
        cowboyView = cwView

        let (clWin, clView) = makeHandleWindow(frame: NSRect(origin: claudeOrigin, size: sizes.claude))
        claudeWindow = clWin
        claudeView = clView

        let wireCallbacks: (CharacterHandleView) -> Void = { [weak self] view in
            view.onDragged = { _, dragging in
                guard let self = self else { return }
                self.syncPositionsToWeb(dragging: dragging)
                if !dragging {
                    self.saveHandlePositions()
                }
            }
            view.onQuickClick = {
                self?.triggerManualWhip()
            }
            view.onRightClick = { event in
                guard let self = self else { return }
                let menu = self.buildMenu()
                NSMenu.popUpContextMenu(menu, with: event, for: view)
            }
            view.onHoverChanged = { hovered in
                guard let self = self else { return }
                // Show faint guide while hovering over either handle
                self.syncPositionsToWeb(dragging: false, hovering: hovered)
            }
        }

        wireCallbacks(cowboyView)
        wireCallbacks(claudeView)
    }

    private func saveHandlePositions() {
        let d = UserDefaults.standard
        d.set(Double(cowboyWindow.frame.origin.x), forKey: cowboyXKey)
        d.set(Double(cowboyWindow.frame.origin.y), forKey: cowboyYKey)
        d.set(Double(claudeWindow.frame.origin.x), forKey: claudeXKey)
        d.set(Double(claudeWindow.frame.origin.y), forKey: claudeYKey)
    }

    private func syncPositionsToWeb(dragging: Bool, hovering: Bool = false) {
        let overlayFrame = overlayWindow.frame
        let sizes = handleSizes()

        // Convert AppKit bottom-left screen coordinates -> Canvas top-left pixel coordinates!
        let cowboyCanvasX = cowboyWindow.frame.midX - overlayFrame.origin.x
        let cowboyCanvasY = overlayFrame.maxY - (cowboyWindow.frame.origin.y + sizes.footInset)

        let claudeCanvasX = claudeWindow.frame.midX - overlayFrame.origin.x
        let claudeCanvasY = overlayFrame.maxY - (claudeWindow.frame.origin.y + sizes.footInset)

        let js = String(
            format: "window.__nativeBridge && window.__nativeBridge.setPositions(%.1f, %.1f, %.1f, %.1f, %.3f, %@)",
            cowboyCanvasX,
            cowboyCanvasY,
            claudeCanvasX,
            claudeCanvasY,
            Double(currentScale()),
            dragging ? "true" : "false"
        )
        overlayWebView.evaluateJavaScript(js, completionHandler: nil)

        if !dragging && hovering {
            // Subtle hover indicator handled cleanly by the frosted pill
        }
    }

    @objc private func handleScreenChange() {
        guard let screen = NSScreen.main else { return }
        overlayWindow.setFrame(screen.frame, display: true)
        syncPositionsToWeb(dragging: false)
    }

    // MARK: - Clap Detector Wiring

    private func setupClapDetector() {
        clapDetector.onClap = { [weak self] intensity in
            guard let self = self else { return }
            self.cowboyView.clapFlash = true
            self.claudeView.clapFlash = true
            self.clapFlashTimer?.invalidate()
            self.clapFlashTimer = Timer.scheduledTimer(withTimeInterval: 0.34, repeats: false) { _ in
                self.cowboyView.clapFlash = false
                self.claudeView.clapFlash = false
            }

            self.overlayWebView.evaluateJavaScript(
                String(format: "window.__nativeBridge && window.__nativeBridge.onClap(%.3f)", intensity),
                completionHandler: nil
            )
        }

        clapDetector.onLevel = { [weak self] score in
            self?.overlayWebView.evaluateJavaScript(
                String(format: "window.__nativeBridge && window.__nativeBridge.onLevel(%.3f)", score),
                completionHandler: nil
            )
        }

        clapDetector.onStateChange = { [weak self] active, _ in
            guard let self = self else { return }
            self.cowboyView.micActive = active
            self.claudeView.micActive = active
            self.rebuildMenuBarMenu()
            self.overlayWebView.evaluateJavaScript(
                "window.__nativeBridge && window.__nativeBridge.onMicState(\(active ? "true" : "false"), '')",
                completionHandler: nil
            )
        }
    }

    // MARK: - JS -> Swift Bridge

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }

        switch action {
        case "ready":
            syncPositionsToWeb(dragging: false)
            overlayWebView.evaluateJavaScript(
                "window.__nativeBridge && window.__nativeBridge.setSfx(\(sfxEnabled ? "true" : "false"))",
                completionHandler: nil
            )
            clapDetector.start()

        case "suppress":
            if let ms = body["ms"] as? Double {
                clapDetector.suppressFor(milliseconds: ms)
            }

        default:
            break
        }
    }

    // MARK: - Menu Actions

    @objc private func toggleMic() {
        if clapDetector.active {
            clapDetector.stop()
        } else {
            clapDetector.start()
        }
    }

    @objc private func triggerManualWhip() {
        overlayWebView.evaluateJavaScript("window.__nativeBridge && window.__nativeBridge.onManualWhip()", completionHandler: nil)
    }

    @objc private func toggleSfx() {
        sfxEnabled.toggle()
        rebuildMenuBarMenu()
        overlayWebView.evaluateJavaScript(
            "window.__nativeBridge && window.__nativeBridge.setSfx(\(sfxEnabled ? "true" : "false"))",
            completionHandler: nil
        )
    }

    @objc private func selectSensitivity(_ sender: NSMenuItem) {
        let val = Double(sender.tag)
        clapDetector.setSensitivity(val)
        UserDefaults.standard.set(val, forKey: sensitivityKey)
        rebuildMenuBarMenu()
    }

    @objc private func changeSizePreset(_ sender: NSMenuItem) {
        sizePreset = sender.tag
        UserDefaults.standard.set(sizePreset, forKey: sizePresetKey)
        let sizes = handleSizes()

        let c1Old = cowboyWindow.frame
        let c1New = NSRect(
            x: c1Old.midX - sizes.cowboy.width * 0.5,
            y: c1Old.minY,
            width: sizes.cowboy.width,
            height: sizes.cowboy.height
        )
        cowboyWindow.setFrame(c1New, display: true)

        let c2Old = claudeWindow.frame
        let c2New = NSRect(
            x: c2Old.midX - sizes.claude.width * 0.5,
            y: c2Old.minY,
            width: sizes.claude.width,
            height: sizes.claude.height
        )
        claudeWindow.setFrame(c2New, display: true)

        saveHandlePositions()
        syncPositionsToWeb(dragging: false)
        rebuildMenuBarMenu()
    }

    @objc private func applyPositionPreset(_ sender: NSMenuItem) {
        let vf = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let sizes = handleSizes()
        let pad: CGFloat = 46

        let cowboyOrigin: NSPoint
        let claudeOrigin: NSPoint

        switch sender.tag {
        case 0:
            // Diagonal: Cowboy bottom-left, Claude Code top-right!
            cowboyOrigin = NSPoint(x: vf.minX + pad, y: vf.minY + 24)
            claudeOrigin = NSPoint(x: vf.maxX - sizes.claude.width - pad, y: vf.maxY - sizes.claude.height - 20)
        case 1:
            // Diagonal: Cowboy top-left, Claude Code bottom-right!
            cowboyOrigin = NSPoint(x: vf.minX + pad, y: vf.maxY - sizes.cowboy.height - 20)
            claudeOrigin = NSPoint(x: vf.maxX - sizes.claude.width - pad, y: vf.minY + 24)
        case 2:
            // Bottom-left <-> Bottom-right
            cowboyOrigin = NSPoint(x: vf.minX + pad, y: vf.minY + 24)
            claudeOrigin = NSPoint(x: vf.maxX - sizes.claude.width - pad, y: vf.minY + 24)
        default:
            // Centered side by side
            cowboyOrigin = NSPoint(x: vf.midX - 210, y: vf.midY - sizes.cowboy.height * 0.5)
            claudeOrigin = NSPoint(x: vf.midX + 75, y: vf.midY - sizes.claude.height * 0.5)
        }

        cowboyWindow.setFrameOrigin(cowboyOrigin)
        claudeWindow.setFrameOrigin(claudeOrigin)
        saveHandlePositions()
        syncPositionsToWeb(dragging: false)
    }

    @objc private func quitApp() {
        NSApp.terminate(nil)
    }
}

// MARK: - Entry Point

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
