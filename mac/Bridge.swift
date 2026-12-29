import Foundation
import ImageIO
import UniformTypeIdentifiers

/// One long-lived child owns the application state. Neither side opens a network port.
final class Bridge {
    private let process = Process()
    private let writer = DispatchQueue(label: "Subrosa.stdin")
    private let input = Pipe()
    private let output = Pipe()
    var onMessage: ([String: Any]) -> Void = { _ in }
    var onFailure: (String) -> Void = { _ in }
    var onExit: () -> Void = {}
    var choosePortrait: (@escaping (URL?) -> Void) -> Void = { done in done(nil) }

    func start(resources: URL) throws {
        let files = FileManager.default
        var environment = ProcessInfo.processInfo.environment
        var paths = (environment["PATH"] ?? "").split(separator: ":")
            .map(String.init).filter { $0.hasPrefix("/") }
        let home = files.homeDirectoryForCurrentUser.path
        paths += ["\(home)/.local/bin", "/opt/homebrew/bin", "/usr/local/bin",
                  "\(home)/.volta/bin", "/Applications/Codex.app/Contents/Resources",
                  "/usr/bin", "/bin", "/usr/sbin", "/sbin"]
        guard let node = paths.map({ $0 + "/node" }).first(where: files.isExecutableFile) else {
            throw NSError(domain: "Subrosa", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "Install Node.js with Homebrew, then reopen Midas Operandi."
            ])
        }

        environment["PATH"] = paths.joined(separator: ":")
        process.environment = environment
        process.executableURL = URL(fileURLWithPath: node)
        process.arguments = [resources.appendingPathComponent("server/bridge.mjs").path]
        process.currentDirectoryURL = resources
        process.standardInput = input
        process.standardOutput = output
        process.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async { self?.onExit() }
        }
        _ = fcntl(input.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
        try process.run()
        DispatchQueue.global(qos: .userInitiated).async { self.readMessages() }
    }

    // Pipes can split a line (even a UTF-8 character), or deliver several at once.
    private func readMessages() {
        var buffer = Data()
        let reader = output.fileHandleForReading
        do {
            while true {
                let chunk = reader.availableData
                if chunk.isEmpty { return }
                var start = chunk.startIndex
                for newline in chunk.indices where chunk[newline] == 10 {
                    buffer.append(chunk[start..<newline])
                    let value = try JSONSerialization.jsonObject(with: buffer)
                    buffer.removeAll(keepingCapacity: true)
                    guard let message = value as? [String: Any] else {
                        throw CocoaError(.fileReadCorruptFile)
                    }
                    DispatchQueue.main.async { self.onMessage(message) }
                    start = newline + 1
                }
                buffer.append(chunk[start...])
            }
        } catch {
            DispatchQueue.main.async { self.onFailure("Couldn't read the local agent response.") }
        }
    }

    func send(_ message: [String: Any]) {
        guard JSONSerialization.isValidJSONObject(message) else { return }
        if message["action"] as? String == "portrait", let id = message["id"] as? String {
            choosePortrait { url in
                guard let url else { self.onMessage(["id": id]); return }
                DispatchQueue.global(qos: .userInitiated).async {
                    let result = Self.thumbnail(url)
                    DispatchQueue.main.async {
                        if let result { self.onMessage(["id": id, "result": result]) }
                        else { self.onMessage(["id": id, "error": "Could not read this image. Try a different photo."]) }
                    }
                }
            }
            return
        }
        writer.async {
            do {
                var data = try JSONSerialization.data(withJSONObject: message)
                data.append(10)
                try self.input.fileHandleForWriting.write(contentsOf: data)
            } catch {
                DispatchQueue.main.async { self.onFailure("Couldn't reach the local agent process.") }
            }
        }
    }

    // Only the file chosen in the system picker is opened. The original URL,
    // image and metadata never reach the web content, database or Codex.
    private static func thumbnail(_ url: URL) -> String? {
        let options: [CFString:Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceThumbnailMaxPixelSize: 1024,
            kCGImageSourceCreateThumbnailWithTransform: true
        ]
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
              let photo = CGImageSourceCreateThumbnailAtIndex(src, 0, options as CFDictionary),
              let context = CGContext(data: nil, width: 256, height: 256, bitsPerComponent: 8, bytesPerRow: 0,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return nil }
        let scale = 256 / CGFloat(min(photo.width, photo.height))
        let width = scale * CGFloat(photo.width), height = scale * CGFloat(photo.height)
        context.interpolationQuality = .high
        context.draw(photo, in: CGRect(x: (256-width)/2, y: (256-height)/2, width: width, height: height))
        let buffer = NSMutableData()
        guard let image = context.makeImage(),
              let dest = CGImageDestinationCreateWithData(buffer, UTType.png.identifier as CFString, 1, nil)
        else { return nil }
        CGImageDestinationAddImage(dest, image, nil)
        guard CGImageDestinationFinalize(dest) else { return nil }
        return "data:image/png;base64," + buffer.base64EncodedString()
    }

    /// Signal EOF so the server can cancel outstanding Codex runs before the app exits.
    func stop() -> Bool {
        guard process.isRunning else { return false }
        writer.async { try? self.input.fileHandleForWriting.close() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
            if self.process.isRunning { self.process.terminate() }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) {
            if self.process.isRunning { kill(self.process.processIdentifier, SIGKILL) }
        }
        return true
    }
}
