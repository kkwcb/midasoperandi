import Foundation

// JSON lines on stdin/stdout. Service UI and backend work between requests.
@main
struct WebDriver {
    static func pump(_ seconds: Double) {
        RunLoop.main.run(until: Date(timeIntervalSinceNow: seconds))
    }

    static func run(_ line: String) -> String {
        guard let request = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any] else {
            return #"{"error":"Expected a JSON object"}"#
        }
        if let js = request["js"] as? String {
            return evaluatePage(js)
        }
        if let width = request["width"] as? Double, let height = request["height"] as? Double {
            resizePage(width, height)
            return #"{"ok":true}"#
        }
        if let file = request["screenshot"] as? String {
            return capturePage(file) ? #"{"ok":true}"# : #"{"error":"Failed to capture page"}"#
        }
        return #"{"error":"Unknown driver request"}"#
    }

    @MainActor static func main() throws {
        let files = FileManager.default
        let root = URL(fileURLWithPath: files.currentDirectoryPath)
        let temp = files.temporaryDirectory.resolvingSymlinksInPath()
        guard let path = ProcessInfo.processInfo.environment["SUBROSA_HOME"],
              URL(fileURLWithPath: path).resolvingSymlinksInPath().path.hasPrefix(temp.path + "/subrosa-ui-")
        else { fatalError("Run this driver through npm run ui with an isolated test directory") }
        setenv("SUBROSA_CODEX", root.appendingPathComponent("tests/codex-fixture.mjs").path, 1)
        unsetenv("SUBROSA_FIXTURE_RECORD")
        let bridge = Bridge()
        var stopped = false
        bridge.onMessage = { sendResponse($0) }
        bridge.onFailure = { fputs($0 + "\n", stderr) }
        bridge.onExit = { stopped = true }
        let resources = root.appendingPathComponent("Midas Operandi.app/Contents/Resources")
        // Exercise native preferences without starting players or using the app's defaults.
        let suite = "local.subrosa.ui.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let audio = Audio(directory: resources.appendingPathComponent("dist/audio"), defaults: defaults)
        bridge.choosePortrait = { done in done(resources.appendingPathComponent("dist/eye.png")) }
        try bridge.start(resources: resources)
        loadPage(resources.appendingPathComponent("dist/index.html")) { request in
            if request["action"] as? String == "markets" {
                // Financial fixtures never touch the signed-in account.
                let profits = [3.55, -1.60, 3.55, -1.60, 3.55, 116.0]
                let daily: [[String:Any]] = profits.enumerated().map { index, profit in
                    ["title": "Example market \(index+1)", "side": "SELL", "outcome": "Up",
                     "action": "Close", "size": index == 5 ? 500 : 10, "price": 0.6, "at": "2026-05-01T14:\(32-index):00Z",
                     "pnlKind": "settled", "pnl": profit]
                }
                let data: [String:Any] = ["profit24h":123.45,"funds":4500,"walletBalance":5000,
                    "trades":Array(daily.prefix(5)),"trades24h":daily,
                    "tradesAvailable":true,"warnings":[],"asOf":"2026-05-01T14:35:00Z","fixture":true]
                let id = request["id"] as? String ?? ""
                DispatchQueue.main.async { sendResponse(["id": id, "result": data]) }
            } else if let response = audio.handle(request) {
                DispatchQueue.main.async { sendResponse(response) }
            } else {
                bridge.send(request)
            }
        }
        pump(0.5)

        var done = false
        DispatchQueue.global().async {
            while let line = readLine() {
                let result = DispatchQueue.main.sync { run(line) }
                Thread.sleep(forTimeInterval: 0.05)
                print(result)
                fflush(stdout)
            }
            DispatchQueue.main.async { done = true }
        }
        while !done && !stopped { autoreleasepool { pump(0.02) } }
        if bridge.stop() { while !stopped { pump(0.02) } }
    }
}
