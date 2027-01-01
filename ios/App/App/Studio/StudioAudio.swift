import AVFoundation
import MediaPlayer
import UIKit

/// ci only: the log of the trips behind another app.
enum Probe {
    static var mode: String? = CommandLine.arguments.firstIndex(of: "-probe").map { CommandLine.arguments[$0 + 1] }
    private static let lock = NSLock()
    private static let file: FileHandle? = {
        guard let mode, let folder = ProcessInfo.processInfo.environment["PICTURES"] else { return nil }
        let path = folder + "/probe-\(mode).txt"
        FileManager.default.createFile(atPath: path, contents: nil)
        return FileHandle(forWritingAtPath: path)
    }()
    static func write(_ text: String) {
        guard mode != nil else { return }
        lock.withLock { file?.write(Data(String(format: "%.3f ", Date().timeIntervalSince1970).appending(text + "\n").utf8)) }
    }
    static func time<T>(_ name: String, _ body: () throws -> T) rethrows -> T {
        let began = Date()
        do { let value = try body(); write("\(name) took \(Int(Date().timeIntervalSince(began) * 1000)) ms"); return value }
        catch { write("\(name) FAILED after \(Int(Date().timeIntervalSince(began) * 1000)) ms: \(error)"); throw error }
    }
}

/// Owns the sound core, the audio session and the audio unit.
///
/// Two serial queues:
/// - `coreQueue` runs every `sc_command`. A command can block for 12 seconds.
/// - `audioQueue` owns the session, the unit and the live timer, so a slow command never delays an interruption.
/// `audioQueue` can wait for `coreQueue`. `coreQueue` never waits for `audioQueue`.
///
/// The core lives until the app ends. Nothing calls `sc_destroy`, so the unit can never use a dead core.
final class StudioAudio {
    enum Failure: String, Error { case micDenied = "mic_denied", audioFailed = "audio_failed" }

    var onLive: ((String) -> Void)?
    var onState: ((String) -> Void)?
    var onStream: ((Bool, String) -> Void)?
    var onInputs: (([String: Any]) -> Void)?
    /// The song began or ended without the page: on the lock screen, with a headset, or behind another app. The number is its place in seconds.
    var onCard: ((Bool, Double) -> Void)?

    let projectURL: URL
    #if DEBUG
    /// The self test sets this: silence as the mic, no mic permission, so the Mac shows no window.
    var outputOnly = false
    #endif

    private let coreQueue = DispatchQueue(label: "studio.core", qos: .userInitiated)
    private let audioQueue = DispatchQueue(label: "studio.audio", qos: .userInitiated)
    private var coreEngine: OpaquePointer? // coreQueue only

    // audioQueue only
    private var engine: OpaquePointer?
    private var io: OpaquePointer?
    private var wanted = false        // the web side asked for a stream
    private var mic = false           // the user allowed the microphone, and the Studio needs it
    private var inBackground = false
    private var openRate = 0.0
    private var openChannels = 1      // the unit was built for so many channels of the microphone
    private var newUnit = false       // a take runs, and after it comes a unit with more channels or with another buffer
    private var safe = false          // Audio Safe Mode: large buffers
    private var openSafe = false      // the unit runs with them
    private var builtFor = ""         // the microphone and the choice of the last such unit
    private var fault = ""            // the newest failure, for a bug report
    private var lastRoute = ""
    private var timer: DispatchSourceTimer?
    private var seenCallbacks: UInt64 = 0
    private var stillTicks = 0
    private var deadRestarts = 0
    private var song: String?         // the song that may play on behind another app. Nil = the sound of a tool: it ends with the page
    private var behind = false        // it does now
    private var hadMic = false        // and the front had the microphone
    private var shown = false         // the lock screen shows the song
    private var buttons = false       // its buttons are connected
    private var still = 0             // reports since the song stood still
    private var over = 0              // and since its last sound
    private var hold = 0              // so many reports can still show the time before Play or Pause

    init(projectURL: URL? = nil) {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let folder = projectURL ?? support.appendingPathComponent("project")
        self.projectURL = URL(fileURLWithPath: folder.path, isDirectory: true)
        // Imports that the end of the app stopped. No new file is there yet: the plugin takes files only when it has this object.
        try? FileManager.default.removeItem(at: self.projectURL.appendingPathComponent("import"))
        observe()
    }

    // MARK: - Calls from the plugin

    /// Opens the stream if it does not run, and gives the reply of `state.get` and if the microphone is open.
    /// Without `mic` the stream only plays, and the system asks nothing. When the user says no, the stream plays on.
    func start(mic: Bool, safe: Bool, _ done: @escaping (Result<(String, Bool), Failure>) -> Void) {
        let open = { (granted: Bool) in
            self.audioQueue.async {
                self.wanted = true
                self.deadRestarts = 0
                if granted && !self.mic {
                    self.mic = true
                    self.close(reason: "microphone")
                }
                self.safe = safe
                if self.safe != self.openSafe { self.takeChannels() }
                guard self.makeCore(), self.open(reason: "start") else { return done(.failure(.audioFailed)) }
                self.command(#"{"cmd":"state.get"}"#) { done(.success(($0, granted))) }
            }
        }
        if mic { askForMic(open) } else { open(canRecord) }
    }

    private var canRecord: Bool {
        #if DEBUG
        if outputOnly { return false }
        #endif
        return allowed
    }
    private var allowed: Bool {
        if #available(iOS 17.0, *) { return AVAudioApplication.shared.recordPermission == .granted }
        return AVAudioSession.sharedInstance().recordPermission == .granted
    }

    /// Runs one core command. `done` runs on the core queue. The first command opens the core: saved projects are there before any sound.
    func command(_ json: String, _ done: @escaping (String) -> Void) {
        coreQueue.async { done(self.run(json)) }
    }

    /// Gives an audio file to the core. Fails when the file is not readable audio.
    func importAudio(_ file: URL, name: String, _ done: @escaping (Result<String, Error>) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async {
            // The core reads a WAV file by itself. Before, the phone decoded it into a second and larger file, and the core read that one.
            guard let wav = BeatDecoder.wav(file) else { return self.importDecoded(file, name: name, done) }
            self.command(Self.json(["cmd": "clip.import", "fd": Int(wav.fileDescriptor), "name": name])) { reply in
                try? wav.close()
                // A full phone stays a full phone. What the core does not take goes through the decoder, without a message.
                if reply.contains(#""ok":true"#) || reply.contains("os error 28") { return done(.success(reply)) }
                self.importDecoded(file, name: name, done)
            }
        }
    }

    private func importDecoded(_ file: URL, name: String, _ done: @escaping (Result<String, Error>) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let raw = try BeatDecoder.decode(file)
                let json = Self.json(["cmd": "clip.import", "path": raw.url.path, "rate": raw.rate,
                                      "channels": raw.channels, "name": name])
                self.command(json) { reply in
                    try? FileManager.default.removeItem(at: raw.url)
                    done(.success(reply))
                }
            } catch {
                done(.failure(error))
            }
        }
    }

    // MARK: - The song behind another app

    func setSong(_ name: String?) { audioQueue.async { self.song = name } }

    /// A song sounds, and not a take or a tool.
    private func plays(_ live: String) -> Bool { song != nil && live.contains(#""playing":true"#) && live.contains(#""counting":false"#) && !Self.records(live) }
    private var live: String {
        guard let engine, let text = sc_poll(engine) else { return "" }
        defer { sc_string_free(text) }
        return String(cString: text)
    }
    #if DEBUG
    /// What the core says now, for the self test.
    var nowPlaying: String { audioQueue.sync { live } }
    /// ci only: what the sound queue says, when it has time.
    func probe(_ done: @escaping (String, Double) -> Void) { audioQueue.async { done("behind \(self.behind) unit \(self.io != nil) mic \(self.mic) timer \(self.timer != nil)", self.place) } }
    /// Play on a headset.
    func pressPlay() { audioQueue.sync { outside(true) } }
    #endif
    private var place: Double { ((try? JSONSerialization.jsonObject(with: Data(live.utf8))) as? [String: Any])?["position"] as? Double ?? 0 }

    /// The app leaves the front. A song goes on, without the microphone. False: nothing plays.
    private func rest() -> Bool {
        if Probe.mode == "broken" { return false } // ci only: as if nothing of the order were there
        guard io != nil, plays(live), over < 90 else { Probe.write("rest: nothing plays"); return false }
        behind = true
        hadMic = mic
        if mic, !Probe.time("change(mic: false)", { change(mic: false) }) { quit("background") }
        Probe.write("rest: the song goes on")
        return true
    }

    /// The song that plays goes on from its place in a new unit, with or without the microphone.
    private func change(mic: Bool) -> Bool {
        if let unit = io {
            studio_io_soften(unit)
            timer?.cancel()
            timer = nil
            io = nil
            studio_io_destroy(unit)
        }
        self.mic = mic
        return open(reason: "microphone", rise: true) // the page knows this reason: the same song plays on
    }

    /// The sound behind another app ends, and the phone keeps nothing of it. `card`: it waits on the lock screen for Play.
    private func quit(_ reason: String, card: Bool = false) {
        Probe.write("QUIT \(reason), fault \(fault)")
        onCard?(false, place)
        if let io { studio_io_soften(io) }
        if io == nil { runOwn(#"{"cmd":"transport.stop"}"#); onStream?(false, reason) } else { close(reason: reason) }
        behind = false
        mic = mic || hadMic
        hadMic = false
        if card { shown = false; show(playing: false) } else { turned(false) }
        try? AVAudioSession.sharedInstance().setActive(false, options: card ? [] : .notifyOthersOnDeactivation)
    }

    /// A song began or ended, in the page or by itself.
    private func turned(_ plays: Bool) {
        shown = plays
        show(playing: plays ? true : nil)
    }

    /// The name of the song on the lock screen. Nil = nothing is there.
    private func show(playing: Bool?) {
        if !buttons, playing != nil {
            buttons = true
            let center = MPRemoteCommandCenter.shared()
            for (command, wish) in [(center.playCommand, true), (center.pauseCommand, false), (center.stopCommand, false), (center.togglePlayPauseCommand, nil)] as [(MPRemoteCommand, Bool?)] {
                command.addTarget { [weak self] _ in
                    guard let self else { return .commandFailed }
                    self.audioQueue.async { self.outside(wish ?? !self.shown) }
                    return .success
                }
            }
        }
        let info = playing.map { [MPMediaItemPropertyTitle: song ?? "LabBand", MPMediaItemPropertyArtist: "LabBand", MPNowPlayingInfoPropertyPlaybackRate: $0 ? 1.0 : 0.0] as [String: Any] }
        DispatchQueue.main.async { MPNowPlayingInfoCenter.default().nowPlayingInfo = info }
    }

    /// A button of the lock screen or of a headset.
    private func outside(_ play: Bool) {
        let now = live, plays = io != nil && self.plays(now)
        // In a take the button does nothing: Play would end a take of notes.
        guard play != plays, song != nil, wanted, !Self.records(now) else { return }
        hold = 10
        if play {
            if io == nil {
                behind = inBackground
                if behind { hadMic = mic; mic = false }
                guard open(reason: "play", rise: true) else { return quit("audio_failed") }
            }
            let at = place
            runOwn(Self.json(["cmd": "transport.play", "at": at]))
            turned(true)
            onCard?(true, at)
        } else if behind { quit("background", card: true) } else {
            onCard?(false, place)
            runOwn(#"{"cmd":"transport.stop"}"#)
            shown = false
            show(playing: false)
        }
    }

    // MARK: - Microphones

    private static let kinds: [AVAudioSession.Port: String] = [.builtInMic: "Built–in", .headsetMic: "Wired Headset", .usbAudio: "USB", .lineIn: "Line In"]
    private static let bluetooth: Set<AVAudioSession.Port> = [.bluetoothA2DP, .bluetoothLE, .bluetoothHFP]
    private static var chosenInput: AVAudioSessionPortDescription? {
        guard let key = UserDefaults.standard.string(forKey: "input"), !key.isEmpty else { return nil }
        return AVAudioSession.sharedInstance().availableInputs?.first { $0.uid == key }
    }

    /// The microphone in use.
    private var used: AVAudioSessionPortDescription? { mic ? AVAudioSession.sharedInstance().currentRoute.inputs.first : nil }
    /// The place on the phone that can hear a left and a right side (iPhone XS and later).
    private var sides: AVAudioSessionDataSourceDescription? {
        guard let used, used.portType == .builtInMic else { return nil }
        return used.dataSources?.first { $0.supportedPolarPatterns?.contains(.stereo) == true }
    }
    /// So many channels to choose from does it have. The microphone of a headset is one voice, so there is nothing to choose.
    private var channels: Int {
        if sides != nil { return 2 }
        guard let used, used.portType != .builtInMic, used.portType != .headsetMic, !Self.bluetooth.contains(used.portType) else { return 1 }
        return min(8, max(1, AVAudioSession.sharedInstance().maximumInputNumberOfChannels))
    }
    /// The choice for this microphone, see input_channel.h: 1, 2 ..., 0 = 1 + 2, -1 = stereo. A box that came back with fewer channels gives the first one. The phone has no sockets, only mono and stereo.
    private var channel: Int {
        let all = channels
        guard all > 1, let used, let saved = UserDefaults.standard.dictionary(forKey: "channels")?[used.uid] as? Int, (-1...(sides == nil ? all : -1)).contains(saved) else { return 1 }
        return saved
    }
    private static func needed(_ channel: Int) -> Int { channel < 1 ? 2 : channel }
    /// The channel that the core really hears: a unit with fewer channels than the choice needs gives the first one.
    private var heard: Int { io != nil && Self.needed(channel) > openChannels ? 1 : channel }

    /// The microphones, and the key of the chosen one ("" = the phone decides). A type without a name of ours shows the name that the phone gives.
    /// No Bluetooth microphone: see `prepareSession`.
    private func inputs() -> [String: Any] {
        let all = (AVAudioSession.sharedInstance().availableInputs ?? []).filter { !Self.bluetooth.contains($0.portType) }
            .map { ["key": $0.uid, "name": $0.portName, "kind": Self.kinds[$0.portType] ?? ""] }
        return ["list": all, "chosen": Self.chosenInput?.uid ?? "", "channels": channels, "channel": heard, "phone": used?.portType == .builtInMic]
    }
    func inputs(_ done: @escaping ([String: Any]) -> Void) { audioQueue.async { done(self.inputs()) } }

    /// Takes another microphone. A song plays on: the system tells the new route, and `routeChange` answers it.
    func setInput(_ key: String, _ done: @escaping ([String: Any]) -> Void) {
        audioQueue.async {
            UserDefaults.standard.set(key, forKey: "input")
            if self.mic, self.io != nil {
                try? AVAudioSession.sharedInstance().setPreferredInput(Self.chosenInput)
                self.takeChannels()
                self.sendRoute()
            }
            done(self.inputs())
        }
    }

    /// The core hears another channel of the microphone in use, from the next block on. The choice stays with this microphone.
    /// Nil: a take runs in a unit with too few channels, so the choice must wait for its end.
    func setChannel(_ channel: Int, _ done: @escaping ([String: Any]?) -> Void) {
        audioQueue.async {
            if let used = self.used, self.channels > 1 {
                if self.io != nil, Self.needed(channel) > self.openChannels, self.recording { return done(nil) }
                var all = UserDefaults.standard.dictionary(forKey: "channels") ?? [:]
                all[used.uid] = channel
                UserDefaults.standard.set(all, forKey: "channels")
                self.takeChannels()
            }
            done(self.inputs())
        }
    }

    /// After a change of the microphone or of the choice. A box that came after the start can need a unit with more channels. The song plays on in it,
    /// like after the question for the microphone. A take that runs keeps its unit, and the new one comes after the take (`tick`).
    /// Another choice of Audio Safe Mode also needs a new unit.
    private func takeChannels() {
        newUnit = false
        if io != nil, safe != openSafe {
            if !recording {
                close(reason: "microphone")
                return restart(reason: "microphone")
            }
            newUnit = true
        }
        guard mic, let io, let used else { return }
        let channel = self.channel, choice = "\(used.uid) \(channel)"
        studio_io_set_channel(io, Int32(channel))
        // One new unit for each choice: a box that says something else each time must not stop the sound again and again.
        // The phone goes back to its mono microphone only in a new unit.
        guard Self.needed(channel) > openChannels || channel == 1 && openChannels > 1 && sides != nil, choice != builtFor else { return }
        if recording { newUnit = true; return }
        close(reason: "microphone")
        restart(reason: "microphone")
        builtFor = choice
    }
    private var recording: Bool {
        guard let engine, let text = sc_poll(engine) else { return false }
        defer { sc_string_free(text) }
        return Self.records(String(cString: text))
    }
    private static func records(_ live: String) -> Bool { live.contains(#""recording":true"#) }

    // MARK: - Bug reports

    /// One line about the sound, for a bug report. Only types of devices: the name of a port can hold the name of a person.
    func facts(_ done: @escaping (String) -> Void) {
        audioQueue.async {
            let session = AVAudioSession.sharedInstance(), route = session.currentRoute
            func types(_ ports: [AVAudioSessionPortDescription]?) -> String {
                guard let ports, !ports.isEmpty else { return "nothing" }
                return ports.map(\.portType.rawValue).joined(separator: "+")
            }
            let chosen = Self.chosenInput.map { ", chosen \($0.portType.rawValue)" } ?? ""
            let box = route.inputs.first?.channels?.count ?? 0, unit = self.io.map { studio_io_channels($0) } ?? 0
            var parts = ["to \(types(route.outputs))", "from \(types(route.inputs))", "microphones \(types(session.availableInputs))\(chosen)"]
            parts.append("channel \(self.channel == 0 ? "1 + 2" : self.channel < 0 ? "stereo" : String(self.channel)) of \(self.channels) (box \(box), session \(session.inputNumberOfChannels) of \(session.maximumInputNumberOfChannels), unit \(unit))")
            parts.append("rate \(Int(session.sampleRate)), buffer \(Int(session.ioBufferDuration * 1000)) ms\(self.openSafe ? " (safe mode)" : "")")
            parts.append("volume \(Int(session.outputVolume * 100))%")
            parts.append("microphone \(self.allowed ? "allowed" : "not allowed")\(self.mic ? "" : ", not open")")
            parts.append(self.io == nil ? "no stream" : "stream runs")
            parts.append("input error \(self.io.map { studio_io_input_error($0) } ?? 0)")
            parts.append(self.fault.isEmpty ? "no faults" : "fault \(self.fault)")
            done(parts.joined(separator: ", "))
        }
    }

    // MARK: - Core

    private func makeCore() -> Bool {
        if engine == nil { engine = coreQueue.sync { openCore() } }
        return engine != nil
    }

    private func openCore() -> OpaquePointer? {
        dispatchPrecondition(condition: .onQueue(coreQueue))
        if coreEngine == nil {
            try? FileManager.default.createDirectory(at: projectURL, withIntermediateDirectories: true)
            coreEngine = sc_create(projectURL.path)
            // The finished sounds of tracks are large, and the core can make them again.
            var prints = projectURL.appendingPathComponent("prints", isDirectory: true), values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? prints.setResourceValues(values)
            if let coreEngine { Self.instruments(coreEngine) }
        }
        return coreEngine
    }

    /// Tells the core where the real instruments are (native/sounds, in the app as the folder `sounds`), and where it keeps the opened ones.
    static func instruments(_ engine: OpaquePointer) {
        let packs = Bundle.main.bundleURL.appendingPathComponent("sounds"), cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("sounds")
        if let text = sc_command(engine, json(["cmd": "sounds.set", "dir": packs.path, "cache": cache.path])) { sc_string_free(text) }
    }

    private func run(_ json: String) -> String {
        dispatchPrecondition(condition: .onQueue(coreQueue))
        guard let text = sc_command(openCore(), json) else { return #"{"ok":false,"error":"internal"}"# }
        defer { sc_string_free(text) }
        return String(cString: text)
    }

    /// Runs a command that the web side did not ask for, and tells the web side the result.
    private func runOwn(_ json: String, _ done: (() -> Void)? = nil) {
        command(json) { reply in
            self.onState?(reply)
            done?()
        }
    }

    static func json(_ object: [String: Any]) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: object) else { return "{}" }
        return String(decoding: data, as: UTF8.self)
    }

    // MARK: - Stream (audioQueue)

    private func open(reason: String, rise: Bool = false) -> Bool {
        if io != nil { return true }
        guard let engine else { return false }
        do {
            try prepareSession()
        } catch {
            NSLog("Studio: session failed: %@", "\(error)")
            Probe.write("SESSION FAILED \(error)")
            fault = "session \((error as NSError).code)"
            return false
        }
        var status: OSStatus = 0
        // A person who never chose another channel gets the same unit as always, also with a box.
        let count = channel == 1 ? 1 : channels
        guard let unit = studio_io_create(engine, mic, UInt32(count), Int32(channel), &status) else {
            NSLog("Studio: audio unit failed: %d", status)
            Probe.write("UNIT FAILED \(status)")
            fault = "unit \(status)"
            return false
        }
        if rise { studio_io_rise(unit) }
        status = Probe.time("unit start") { studio_io_start(unit) }
        guard status == noErr else {
            NSLog("Studio: audio unit did not start: %d", status)
            Probe.write("START FAILED \(status)")
            fault = "start \(status)"
            studio_io_destroy(unit)
            return false
        }
        io = unit
        openChannels = Int(studio_io_channels(unit)) // 1 when the phone refused more
        openSafe = safe
        newUnit = false
        builtFor = ""
        openRate = AVAudioSession.sharedInstance().sampleRate
        lastRoute = "" // the buffer or the rate can be new, so report the route again
        sendRoute()
        startTimer()
        onStream?(true, reason)
        return true
    }

    /// Closes the unit. When `endTake` is true, the core ends an open take and keeps it.
    private func close(reason: String, endTake: Bool = true, _ done: (() -> Void)? = nil) {
        timer?.cancel()
        timer = nil
        let wasOpen = io != nil
        if let unit = io {
            io = nil
            studio_io_destroy(unit)
        }
        if wasOpen { onStream?(false, reason) }
        if wasOpen && endTake && reason != "microphone" { runOwn(#"{"cmd":"record.stop"}"#, done) } else { done?() }
    }

    private func reopen(reason: String) {
        close(reason: reason)
        restart(reason: reason)
    }

    private func restart(reason: String) {
        guard wanted, !inBackground, io == nil else { return }
        if !open(reason: reason) { onStream?(false, "audio_failed") }
    }

    private func prepareSession() throws {
        let session = AVAudioSession.sharedInstance()
        #if DEBUG
        if outputOnly {
            // ci only: "play" and "mic" use the session of the product.
            if Probe.mode == nil || ["mix", "behind", "broken"].contains(Probe.mode) {
                try Probe.time("setCategory mix") { try session.setCategory(.playback, mode: .default, options: [.mixWithOthers]) }
                try Probe.time("setActive mix") { try session.setActive(true) }
                return
            }
        }
        #endif
        if !mic {
            // Only listening: other apps go quiet, and the silent switch does not stop the music.
            try Probe.time("setCategory playback") { try session.setCategory(.playback, mode: .default) }
            try session.setPreferredSampleRate(48_000)
            try session.setPreferredIOBufferDuration((safe ? 1024.0 : 256.0) / 48_000)
            try Probe.time("setActive playback") { try session.setActive(true) }
            return
        }
        // Not `measurement`: that mode has no mic gain and no speaker boost, so takes and playback are far too quiet.
        // RemoteIO in the default mode has no echo cancel, so music that plays along stays clean.
        // No Bluetooth mic (HFP): it is telephone quality and has a long delay. Bluetooth output (A2DP) stays possible.
        try Probe.time("setCategory playAndRecord") { try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothA2DP]) }
        try session.setPreferredSampleRate(48_000)
        try session.setPreferredIOBufferDuration((safe ? 1024.0 : 128.0) / 48_000)
        // These are wishes. The stream also works without them.
        try? session.setPrefersNoInterruptionsFromSystemAlerts(true)
        if #available(iOS 17.0, *) { try? session.setPrefersInterruptionOnRouteDisconnect(false) }
        try Probe.time("setActive playAndRecord") { try session.setActive(true) }
        try? session.setPreferredInput(Self.chosenInput)
        // Only for a person who chose stereo, or who goes back to mono. For all others the phone chooses its microphone, as always.
        if let used, let sides, channel < 0 {
            try? sides.setPreferredPolarPattern(.stereo)
            try? used.setPreferredDataSource(sides)
            try? session.setPreferredInputOrientation(.portrait) // left and right for a phone that stands upright
        } else if let used, let sides, sides.preferredPolarPattern == .stereo {
            try? sides.setPreferredPolarPattern(nil)
            try? used.setPreferredDataSource(nil)
        }
        // One channel, as always. All of a box when the person chose another one than the first: the callback takes the chosen one.
        try? session.setPreferredInputNumberOfChannels(channel == 1 ? 1 : channels)
    }

    private func sendRoute() {
        if behind { return } // the delay belongs to the front
        let session = AVAudioSession.sharedInstance()
        let outputs = session.currentRoute.outputs
        let bluetooth = outputs.contains { Self.bluetooth.contains($0.portType) }
        let wired = outputs.contains { $0.portType == .headphones || $0.portType == .usbAudio }
        if let io { studio_io_set_input_latency(io, session.inputLatency) }
        // The mic block waits one buffer, and the speaker block waits one buffer.
        let seconds = session.inputLatency + session.outputLatency + 2 * session.ioBufferDuration
        let json = Self.json([
            "cmd": "route.set",
            // Another microphone has another delay, so a measured delay belongs to both.
            "name": (outputs.first.map { "\($0.portType.rawValue) \($0.portName)" } ?? "none") + (mic ? Self.chosenInput.map { ", \($0.uid)" } ?? "" : ""),
            "headphones": bluetooth || wired,
            "bluetooth": bluetooth,
            "latencyMs": (seconds * 10_000).rounded() / 10,
            // Only for Bluetooth: a measured delay moves with our buffers.
            "ownMs": (2 * session.ioBufferDuration * 10_000).rounded() / 10,
            "outMs": ((session.outputLatency + session.ioBufferDuration) * 10_000).rounded() / 10,
            "input": mic, // without it the delay is not the whole way round
        ])
        // The system sends several notices for one change.
        let key = "\(outputs.map { "\($0.portType.rawValue) \($0.uid)" }) \((seconds * 10_000).rounded())"
        guard key != lastRoute else { return }
        lastRoute = key
        runOwn(json)
    }

    // MARK: - Live timer and watchdog (audioQueue)

    private func startTimer() {
        seenCallbacks = 0
        stillTicks = 0
        let timer = DispatchSource.makeTimerSource(queue: audioQueue)
        timer.schedule(deadline: .now() + .milliseconds(33), repeating: 1.0 / 30, leeway: .milliseconds(3))
        timer.setEventHandler { [weak self] in self?.tick() }
        self.timer = timer
        timer.resume()
    }

    private func tick() {
        guard let engine, let io else { return }
        if let text = sc_poll(engine) {
            let json = String(cString: text)
            sc_string_free(text)
            // Nobody looks at the page behind another app, and it would get all reports at once at the return.
            if !behind { onLive?(json) }
            watch(json)
            if self.io == nil { return }
            if newUnit, !Self.records(json) { return takeChannels() }
        }
        let count = studio_io_callbacks(io)
        if count != seenCallbacks {
            seenCallbacks = count
            stillTicks = 0
            if count > 1_000 { deadRestarts = 0 }
            return
        }
        stillTicks += 1
        guard stillTicks >= 45 else { return } // 1.5 s without a callback: the stream is dead
        NSLog("Studio: the stream is dead")
        Probe.write("DEAD STREAM")
        fault = "dead stream"
        deadRestarts += 1
        if behind { stillTicks = 0; if deadRestarts > 3 || !change(mic: false) { quit("background") }; return }
        close(reason: "stopped")
        if deadRestarts <= 3 { restart(reason: "restarted") }
    }

    /// The lock screen follows the song. Behind another app the sound ends with it: 3 s after its last sound the echoes are over too.
    private func watch(_ json: String) {
        over = json.contains(#""over":true"#) ? over + 1 : 0
        still = plays(json) ? 0 : still + 1
        if hold > 0 { hold -= 1; return }
        if !shown { if still == 0, over == 0 { turned(true) } } else if still > 10 || over > 90 { if behind { quit("background") } else { turned(false) } }
    }

    // MARK: - System events

    private func observe() {
        let center = NotificationCenter.default
        func on(_ name: Notification.Name, _ body: @escaping (StudioAudio, Notification) -> Void) {
            center.addObserver(forName: name, object: nil, queue: nil) { [weak self] note in
                guard let self else { return }
                self.audioQueue.async { body(self, note) }
            }
        }
        if Probe.mode != nil {
            for name in [UIApplication.willResignActiveNotification, UIApplication.didEnterBackgroundNotification, UIApplication.willEnterForegroundNotification, UIApplication.didBecomeActiveNotification, AVAudioSession.interruptionNotification, AVAudioSession.routeChangeNotification, AVAudioSession.mediaServicesWereLostNotification, AVAudioSession.mediaServicesWereResetNotification] {
                center.addObserver(forName: name, object: nil, queue: nil) { Probe.write("NOTICE \($0.name.rawValue) \($0.userInfo ?? [:])".replacingOccurrences(of: "\n", with: " ")) }
            }
        }
        on(AVAudioSession.interruptionNotification) { $0.interruption($1) }
        on(AVAudioSession.routeChangeNotification) { $0.routeChange($1) }
        on(AVAudioSession.mediaServicesWereLostNotification) { audio, _ in if audio.behind { audio.quit("media_services_lost") } else { audio.close(reason: "media_services_lost") } }
        on(AVAudioSession.mediaServicesWereResetNotification) { audio, _ in if audio.behind { audio.quit("media_services_reset") } else { audio.reopen(reason: "media_services_reset") } }
        on(UIApplication.didBecomeActiveNotification) { audio, _ in
            audio.inBackground = false
            if !audio.shown { audio.show(playing: nil) } // the song stands still, and the page has the button Play
            if audio.behind {
                audio.behind = false
                if audio.hadMic { audio.hadMic = false; Probe.write("back in the front: \(Probe.time("change(mic: true)", { audio.change(mic: true) }))") }
            }
            // Also covers an interruption whose end the system never reported.
            audio.restart(reason: "foreground")
        }
        center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.enterBackground()
        }
    }

    private func interruption(_ note: Notification) {
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        switch type {
        case .began:
            if behind { return quit("interruption") }
            close(reason: "interruption")
            // Reason 1 (app was suspended) is a late notice about the past. No end follows it.
            if note.userInfo?[AVAudioSessionInterruptionReasonKey] as? UInt == 1 { restart(reason: "interruption_ended") }
        case .ended: restart(reason: "interruption_ended")
        @unknown default: break
        }
    }

    private func routeChange(_ note: Notification) {
        guard io != nil else { return }
        if behind {
            // Without headphones the song must not go on over the loudspeaker.
            if note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue { quit("route_change") }
            else if AVAudioSession.sharedInstance().sampleRate != openRate, !change(mic: false) { quit("route_change") }
            return
        }
        // A new hardware rate leaves the unit with an old converter. Build a new unit then.
        if AVAudioSession.sharedInstance().sampleRate != openRate { reopen(reason: "route_change") } else {
            takeChannels()
            sendRoute()
        }
        // The loudspeaker can stay the same when a microphone comes or goes, so the page hears it from here.
        onInputs?(inputs())
    }

    /// A take ends cleanly here, and the sound with it: LabBand does not record in the back. Only a song goes on (`rest`).
    private func enterBackground() {
        let app = UIApplication.shared
        var task = UIBackgroundTaskIdentifier.invalid
        let finish = {
            DispatchQueue.main.async {
                Probe.write("endBackgroundTask, left \(min(app.backgroundTimeRemaining, 9999))")
                if task != .invalid { app.endBackgroundTask(task) }
                task = .invalid
            }
        }
        task = app.beginBackgroundTask(withName: "studio.stop") { Probe.write("the background task expires"); finish() }
        Probe.write("beginBackgroundTask \(task.rawValue)")
        audioQueue.async {
            self.inBackground = true
            if self.rest() { return finish() }
            let wasOpen = self.io != nil
            self.close(reason: "background") { finish() }
            if wasOpen { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
        }
    }

    private func askForMic(_ done: @escaping (Bool) -> Void) {
        #if DEBUG
        if outputOnly { return done(false) }
        #endif
        if #available(iOS 17.0, *) {
            AVAudioApplication.requestRecordPermission(completionHandler: done)
        } else {
            AVAudioSession.sharedInstance().requestRecordPermission(done)
        }
    }
}
