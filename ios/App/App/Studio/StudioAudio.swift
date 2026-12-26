import AVFoundation
import UIKit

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
    private var lastRoute = ""
    private var timer: DispatchSourceTimer?
    private var seenCallbacks: UInt64 = 0
    private var stillTicks = 0
    private var deadRestarts = 0
    private var keepsAwake = false

    init(projectURL: URL? = nil) {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let folder = projectURL ?? support.appendingPathComponent("project")
        self.projectURL = URL(fileURLWithPath: folder.path, isDirectory: true)
        observe()
    }

    // MARK: - Calls from the plugin

    /// Opens the stream if it does not run, and gives the reply of `state.get` and if the microphone is open.
    /// Without `mic` the stream only plays, and the system asks nothing. When the user says no, the stream plays on.
    func start(mic: Bool, _ done: @escaping (Result<(String, Bool), Failure>) -> Void) {
        let open = { (granted: Bool) in
            self.audioQueue.async {
                self.wanted = true
                self.deadRestarts = 0
                if granted && !self.mic {
                    self.mic = true
                    self.close(reason: "microphone")
                }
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
        if #available(iOS 17.0, *) { return AVAudioApplication.shared.recordPermission == .granted }
        return AVAudioSession.sharedInstance().recordPermission == .granted
    }

    /// Runs one core command. `done` runs on the core queue. The first command opens the core: saved projects are there before any sound.
    func command(_ json: String, _ done: @escaping (String) -> Void) {
        coreQueue.async { done(self.run(json)) }
    }

    /// Decodes an audio file and gives it to the core. Throws when the file is not readable audio.
    func importAudio(_ file: URL, name: String, _ done: @escaping (Result<String, Error>) -> Void) {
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

    // MARK: - Microphones

    /// No Bluetooth microphone: see `prepareSession`.
    private static let kinds: [AVAudioSession.Port: String] = [.builtInMic: "Built–in", .headsetMic: "Wired Headset", .usbAudio: "USB", .lineIn: "Line In"]
    private static var chosenInput: AVAudioSessionPortDescription? {
        guard let key = UserDefaults.standard.string(forKey: "input"), !key.isEmpty else { return nil }
        return AVAudioSession.sharedInstance().availableInputs?.first { $0.uid == key }
    }

    /// The microphones, and the key of the chosen one ("" = the phone decides).
    private func inputs() -> [String: Any] {
        let all = (AVAudioSession.sharedInstance().availableInputs ?? []).compactMap { port in
            Self.kinds[port.portType].map { ["key": port.uid, "name": port.portName, "kind": $0] }
        }
        return ["list": all, "chosen": Self.chosenInput?.uid ?? ""]
    }
    func inputs(_ done: @escaping ([String: Any]) -> Void) { audioQueue.async { done(self.inputs()) } }

    /// Takes another microphone. A song plays on: the system tells the new route, and `routeChange` answers it.
    func setInput(_ key: String, _ done: @escaping ([String: Any]) -> Void) {
        audioQueue.async {
            UserDefaults.standard.set(key, forKey: "input")
            if self.mic, self.io != nil {
                try? AVAudioSession.sharedInstance().setPreferredInput(Self.chosenInput)
                self.sendRoute()
            }
            done(self.inputs())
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
        }
        return coreEngine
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

    private func open(reason: String) -> Bool {
        if io != nil { return true }
        guard let engine else { return false }
        do {
            try prepareSession()
        } catch {
            NSLog("Studio: session failed: %@", "\(error)")
            return false
        }
        var status: OSStatus = 0
        guard let unit = studio_io_create(engine, mic, &status) else {
            NSLog("Studio: audio unit failed: %d", status)
            return false
        }
        status = studio_io_start(unit)
        guard status == noErr else {
            NSLog("Studio: audio unit did not start: %d", status)
            studio_io_destroy(unit)
            return false
        }
        io = unit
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
        keepAwake(false)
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
            try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            try session.setActive(true)
            return
        }
        #endif
        if !mic {
            // Only listening: other apps go quiet, and the silent switch does not stop the music.
            try session.setCategory(.playback, mode: .default)
            try session.setPreferredSampleRate(48_000)
            try session.setPreferredIOBufferDuration(256.0 / 48_000)
            try session.setActive(true)
            return
        }
        // Not `measurement`: that mode has no mic gain and no speaker boost, so takes and playback are far too quiet.
        // RemoteIO in the default mode has no echo cancel, so music that plays along stays clean.
        // No Bluetooth mic (HFP): it is telephone quality and has a long delay. Bluetooth output (A2DP) stays possible.
        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothA2DP])
        try session.setPreferredSampleRate(48_000)
        try session.setPreferredIOBufferDuration(128.0 / 48_000)
        // These are wishes. The stream also works without them.
        try? session.setPrefersNoInterruptionsFromSystemAlerts(true)
        if #available(iOS 17.0, *) { try? session.setPrefersInterruptionOnRouteDisconnect(false) }
        try session.setActive(true)
        try? session.setPreferredInput(Self.chosenInput)
        try? session.setPreferredInputNumberOfChannels(1)
    }

    private func sendRoute() {
        let session = AVAudioSession.sharedInstance()
        let outputs = session.currentRoute.outputs
        let bluetoothTypes: Set<AVAudioSession.Port> = [.bluetoothA2DP, .bluetoothLE, .bluetoothHFP]
        let bluetooth = outputs.contains { bluetoothTypes.contains($0.portType) }
        let wired = outputs.contains { $0.portType == .headphones || $0.portType == .usbAudio }
        // The mic block waits one buffer, and the speaker block waits one buffer.
        let seconds = session.inputLatency + session.outputLatency + 2 * session.ioBufferDuration
        let json = Self.json([
            "cmd": "route.set",
            // Another microphone has another delay, so a measured delay belongs to both.
            "name": (outputs.first.map { "\($0.portType.rawValue) \($0.portName)" } ?? "none") + (mic ? Self.chosenInput.map { ", \($0.uid)" } ?? "" : ""),
            "headphones": bluetooth || wired,
            "bluetooth": bluetooth,
            "latencyMs": (seconds * 10_000).rounded() / 10,
            "outMs": ((session.outputLatency + session.ioBufferDuration) * 10_000).rounded() / 10,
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
            onLive?(json)
            // A screen lock ends a take, so the screen stays on while the song runs.
            keepAwake(json.contains(#""playing":true"#) || json.contains(#""recording":true"#))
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
        deadRestarts += 1
        close(reason: "stopped")
        if deadRestarts <= 3 { restart(reason: "restarted") }
    }

    private func keepAwake(_ on: Bool) {
        guard on != keepsAwake else { return }
        keepsAwake = on
        DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = on }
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
        on(AVAudioSession.interruptionNotification) { $0.interruption($1) }
        on(AVAudioSession.routeChangeNotification) { audio, _ in audio.routeChange() }
        on(AVAudioSession.mediaServicesWereLostNotification) { audio, _ in audio.close(reason: "media_services_lost") }
        on(AVAudioSession.mediaServicesWereResetNotification) { audio, _ in audio.reopen(reason: "media_services_reset") }
        on(UIApplication.didBecomeActiveNotification) { audio, _ in
            audio.inBackground = false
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
            close(reason: "interruption")
            // Reason 1 (app was suspended) is a late notice about the past. No end follows it.
            if note.userInfo?[AVAudioSessionInterruptionReasonKey] as? UInt == 1 { restart(reason: "interruption_ended") }
        case .ended: restart(reason: "interruption_ended")
        @unknown default: break
        }
    }

    private func routeChange() {
        guard io != nil else { return }
        // A new hardware rate leaves the unit with an old converter. Build a new unit then.
        if AVAudioSession.sharedInstance().sampleRate != openRate { reopen(reason: "route_change") } else { sendRoute() }
    }

    /// The app has no background audio mode, so the system stops the stream here. End the take cleanly first.
    private func enterBackground() {
        let app = UIApplication.shared
        var task = UIBackgroundTaskIdentifier.invalid
        let finish = {
            DispatchQueue.main.async {
                if task != .invalid { app.endBackgroundTask(task) }
                task = .invalid
            }
        }
        task = app.beginBackgroundTask(withName: "studio.stop") { finish() }
        audioQueue.async {
            self.inBackground = true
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
