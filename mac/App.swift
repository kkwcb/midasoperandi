import AppKit
import WebKit
import UniformTypeIdentifiers

@MainActor
final class App: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private let bridge = Bridge()
    private let resources = Bundle.main.resourceURL!
    private lazy var audio = Audio(directory: resources.appendingPathComponent("dist/audio"))
    private lazy var index = resources.appendingPathComponent("dist/index.html")
    private var window: NSWindow!
    private var page: WKWebView!
    private var quitting = false
    private var failed = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.appearance = NSAppearance(named: .darkAqua)
        configureMenus()
        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "subrosa")
        config.websiteDataStore = .nonPersistent()
        page = WKWebView(frame: .zero, configuration: config)
        page.navigationDelegate = self
        page.uiDelegate = self
        page.underPageBackgroundColor = NSColor(calibratedRed: 0.06, green: 0.09, blue: 0.15, alpha: 1)

        let size = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1400, height: 950)
        let rect = NSRect(x: 0, y: 0, width: min(1400, size.width), height: min(900, size.height - 40))
        window = NSWindow(contentRect: rect, styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.title = "Midas Operandi"
        window.contentMinSize = NSSize(width: 800, height: 600)
        window.backgroundColor = page.underPageBackgroundColor
        window.contentView = page
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        bridge.onFailure = { [weak self] message in self?.fail(message) }
        bridge.choosePortrait = { [weak self] done in
            guard let self else { done(nil); return }
            let picker = NSOpenPanel()
            picker.allowedContentTypes = [.png, .jpeg, .webP, .heic, .tiff]
            picker.beginSheetModal(for: self.window) { result in
                done(result == .OK ? picker.url : nil)
            }
        }
        bridge.onExit = { [weak self] in
            if self?.quitting == true { NSApp.reply(toApplicationShouldTerminate: true) }
            else { self?.fail("The local agent process stopped. Check your Node.js installation and reopen Midas Operandi.") }
        }
        bridge.onMessage = { [weak self] message in
            guard let self = self, !self.quitting else { return }
            if let sound = message["sound"] as? String { self.audio.play(sound) }
            // WebKit serializes the data separately. Agent output never becomes script source.
            self.page.callAsyncJavaScript("window.receiveSubrosa(message); return true", arguments: ["message": message],
                                          in: nil, in: .page) { result in
                if case .failure = result { self.fail("Couldn't deliver a response to the interface.") }
            }
        }
        do {
            try bridge.start(resources: resources)
            page.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
            audio.start()
        } catch {
            fail(error.localizedDescription)
        }
    }

    private func configureMenus() {
        let bar = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let item = NSMenuItem()
            let menu = NSMenu(title: title)
            bar.addItem(item)
            item.submenu = menu
            return menu
        }
        let app = menu("Midas Operandi")
        app.addItem(withTitle: "Hide Midas Operandi", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Quit Midas Operandi", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = menu("Edit")
        for (title, key, selector) in [("Undo", "z", "undo:"), ("Redo", "Z", "redo:"), ("Cut", "x", "cut:"),
                                       ("Copy", "c", "copy:"), ("Paste", "v", "paste:"), ("Select All", "a", "selectAll:")] {
            edit.addItem(withTitle: title, action: Selector(selector), keyEquivalent: key)
        }
        let window = menu("Window")
        window.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        window.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.windowsMenu = window
        NSApp.mainMenu = bar
    }

    private func fail(_ message: String) {
        guard !failed, !quitting else { return }
        failed = true
        let alert = NSAlert()
        alert.messageText = "Midas Operandi couldn't continue"
        alert.informativeText = message
        alert.addButton(withTitle: "Quit")
        alert.runModal()
        NSApp.terminate(nil)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        quitting = true
        audio.stop()
        return bridge.stop() ? .terminateLater : .terminateNow
    }

    private func isLocal(_ url: URL?) -> Bool {
        guard let url = url, url.isFileURL else { return false }
        return url.standardizedFileURL.path == index.standardizedFileURL.path
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.targetFrame?.isMainFrame == true && isLocal(action.request.url) ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        fail(error.localizedDescription)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        fail("The interface stopped. Reopen Midas Operandi to reconnect.")
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard !quitting, message.frameInfo.isMainFrame, isLocal(message.frameInfo.request.url),
              let request = message.body as? [String: Any], request["id"] is String, request["action"] is String
        else { return }
        if let response = audio.handle(request) {
            bridge.onMessage(response)
            return
        }
        if request["action"] as? String == "showWorkspace" {
            let root = ProcessInfo.processInfo.environment["SUBROSA_HOME"].flatMap {
                $0.isEmpty ? nil : URL(fileURLWithPath: $0, isDirectory: true)
            } ?? FileManager.default.homeDirectoryForCurrentUser
                .appendingPathComponent("Library/Application Support/Subrosa", isDirectory: true)
            let folder = root.appendingPathComponent("workspace", isDirectory: true)
            let id = request["id"]!
            var isDirectory: ObjCBool = false
            guard FileManager.default.fileExists(atPath: folder.path, isDirectory: &isDirectory),
                  isDirectory.boolValue, NSWorkspace.shared.open(folder) else {
                bridge.onMessage(["id": id, "error": "Couldn't open the shared workspace."])
                return
            }
            bridge.onMessage(["id": id, "result": true])
            return
        }
        bridge.send(request)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
    }
}

@main
struct Subrosa {
    @MainActor
    static func main() {
        // Launch Services normally reactivates a running app. Guard direct executable launches too.
        let identifier = Bundle.main.bundleIdentifier!
        let lockPath = FileManager.default.temporaryDirectory.appendingPathComponent(identifier + ".lock")
        let lockFD = open(lockPath.path, O_CREAT | O_CLOEXEC | O_NOFOLLOW | O_RDWR, 0o600)
        if lockFD < 0 { perror("Midas Operandi launch lock"); exit(1) }
        if flock(lockFD, LOCK_EX | LOCK_NB) != 0 {
            let current = ProcessInfo.processInfo.processIdentifier
            NSRunningApplication.runningApplications(withBundleIdentifier: identifier)
                .first(where: { $0.processIdentifier != current })?.activate(options: [.activateAllWindows])
            exit(0)
        }

        let delegate = App()
        let application = NSApplication.shared
        application.setActivationPolicy(.regular)
        application.delegate = delegate
        withExtendedLifetime(delegate) { application.run() }
    }
}
