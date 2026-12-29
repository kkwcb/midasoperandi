import AVFoundation
import AppKit

/// The music bed lives for the app session, independent of WebKit page updates.
@MainActor
final class Audio {
    private enum Cue: String, CaseIterable {
        case chat, permission, complete
        case radio, grab, fall, baritone, splash

        var isScene: Bool {
            switch self {
            case .chat, .permission, .complete: return false
            default: return true
            }
        }
    }

    private let directory: URL
    private let defaults: UserDefaults
    private var music: Double
    private var effects: Double
    private var loop: AVAudioPlayer?
    private var players: [Cue: AVAudioPlayer] = [:]

    init(directory: URL, defaults: UserDefaults = .standard) {
        self.directory = directory
        self.defaults = defaults
        music = Self.level(defaults.object(forKey: "audio.music")) ?? 0.18
        effects = Self.level(defaults.object(forKey: "audio.effects")) ?? 0.65
        for event in [NSApplication.didHideNotification, NSWindow.didMiniaturizeNotification] {
            NotificationCenter.default.addObserver(self, selector: #selector(stopScene(_:)), name: event, object: nil)
        }
    }

    private static func level(_ value: Any?) -> Double? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
              (0...1).contains(number.doubleValue) else { return nil }
        return number.doubleValue
    }

    func start() {
        loop = try? AVAudioPlayer(contentsOf: directory.appendingPathComponent("music.m4a"))
        loop?.numberOfLoops = -1
        for cue in Cue.allCases {
            players[cue] = try? AVAudioPlayer(contentsOf: directory.appendingPathComponent(cue.rawValue + ".wav"))
        }
        adjustMusic(fade: 1.2)
    }

    private func adjustMusic(fade: TimeInterval) {
        guard let loop else { return }
        if music > 0 {
            if !loop.isPlaying {
                loop.volume = 0
                guard loop.play() else { return }
            }
            loop.setVolume(Float(music), fadeDuration: fade)
        } else if loop.isPlaying {
            loop.setVolume(0, fadeDuration: fade)
            // Release the silent loop after fading. A quick unmute cancels the pause.
            DispatchQueue.main.asyncAfter(deadline: .now() + fade) { [weak self] in
                if self?.music == 0 { self?.loop?.pause() }
            }
        }
    }

    func stop() {
        for player in [loop].compactMap({ $0 }) + players.values where player.isPlaying {
            player.setVolume(0, fadeDuration: 0.08)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { player.stop() }
        }
    }

    func play(_ sound: String) {
        // Only known cues can select a player. Coalesce simultaneous replies of the same kind.
        guard let cue = Cue(rawValue: sound), !cue.isScene else { return }
        play(cue)
    }

    private func play(_ cue: Cue) {
        guard effects > 0, let player = players[cue], !player.isPlaying else { return }
        player.currentTime = 0
        player.volume = Float(effects)
        player.play()
    }

    @objc private func stopScene(_ event: Notification? = nil) {
        for (cue, player) in players where cue.isScene { player.stop() }
    }

    private func sceneSound(_ sound: String?) {
        guard let sound, sound != "stop" else { stopScene(); return }
        guard let cue = Cue(rawValue: sound), cue.isScene else { return }
        if cue == .radio { stopScene() }
        guard NSApp?.isHidden != true else { return }
        play(cue)
    }

    /// Return nil for requests that should continue to the local agent process.
    func handle(_ request: [String: Any]) -> [String: Any]? {
        guard let id = request["id"] as? String, let action = request["action"] as? String else { return nil }
        let payload = request["payload"] as? [String: Any]
        switch action {
        case "audioGet":
            break
        case "audioSet":
            guard let newMusic = Self.level(payload?["music"]), let newEffects = Self.level(payload?["effects"]) else {
                return ["id": id, "error": "Both audio levels must be between 0 and 1."]
            }
            if music != newMusic {
                music = newMusic
                defaults.set(music, forKey: "audio.music")
                adjustMusic(fade: 0.12)
            }
            if effects != newEffects {
                effects = newEffects
                defaults.set(effects, forKey: "audio.effects")
                for player in players.values where player.isPlaying {
                    player.setVolume(Float(effects), fadeDuration: 0.04)
                }
            }
        case "audioPreview":
            guard let sound = payload?["sound"] as? String, let cue = Cue(rawValue: sound), !cue.isScene else {
                return ["id": id, "error": "Unknown sound effect."]
            }
            play(sound)
        case "sceneSound":
            sceneSound(payload?["sound"] as? String)
        default:
            return nil
        }
        return ["id": id, "result": ["music": music, "effects": effects]]
    }
}
