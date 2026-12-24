#if DEBUG
import AVFoundation
import Capacitor
import SwiftUI

/// Debug only: launch argument `-selftest`, and `-selftest-file <path>` for one more audio file.
/// It uses no microphone and plays only silence, so it asks for no permission and makes no sound.
struct SelfTestView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> SelfTestController { SelfTestController() }
    func updateUIViewController(_ controller: SelfTestController, context: Context) {}
}

/// Shows its own empty page in place of the web build, with the real plugin on the real bridge.
final class SelfTestController: CAPBridgeViewController {
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("selftest-\(UUID().uuidString)")
    private lazy var plugin: StudioPlugin = {
        let audio = StudioAudio(projectURL: folder.appendingPathComponent("project"))
        audio.outputOnly = true
        return StudioPlugin(audio: audio)
    }()

    override func instanceDescriptor() -> InstanceDescriptor {
        let web = folder.appendingPathComponent("web")
        try? FileManager.default.createDirectory(at: web, withIntermediateDirectories: true)
        try? Data("<!doctype html><title>selftest</title>".utf8).write(to: web.appendingPathComponent("index.html"))
        return InstanceDescriptor(at: web, configuration: nil)
    }

    override func capacitorDidLoad() { bridge?.registerPluginInstance(plugin) }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        CAPLog.enableLogging = false
        Task {
            let test = SelfTest(folder: folder, plugin: plugin, web: webView!)
            await test.run()
            try? FileManager.default.removeItem(at: folder)
            print("SELFTEST \(test.failed == 0 ? "PASS" : "FAIL"): \(test.passed) passed, \(test.failed) failed")
            fflush(stdout)
            exit(test.failed == 0 ? 0 : 1)
        }
    }
}

@MainActor
final class SelfTest {
    let folder: URL, plugin: StudioPlugin, web: WKWebView
    var passed = 0, failed = 0

    init(folder: URL, plugin: StudioPlugin, web: WKWebView) {
        (self.folder, self.plugin, self.web) = (folder, plugin, web)
    }

    func check(_ name: String, _ ok: Bool, _ detail: String = "") {
        if ok { passed += 1 } else { failed += 1 }
        print("\(ok ? "ok  " : "FAIL") \(name)\(detail.isEmpty ? "" : ": \(detail)")")
        fflush(stdout)
    }

    func run() async {
        do {
            let m4a = try await decoding()
            try await core(m4a)
            try await bridge(m4a)
        } catch {
            check("no error", false, "\(error)")
        }
    }

    // MARK: 1. The import code

    private func decoding() async throws -> URL {
        let m4a = folder.appendingPathComponent("beat.m4a"), wav = folder.appendingPathComponent("beat.wav")
        try Self.writeTone(m4a, 44_100, 2, 330, 4, [AVFormatIDKey: kAudioFormatMPEG4AAC, AVEncoderBitRateKey: 128_000])
        try Self.writeTone(wav, 22_050, 1, 330, 4, [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 16])
        try tone("M4A", m4a, 44_100, 2)
        try tone("WAV", wav, 22_050, 1)
        if let i = CommandLine.arguments.firstIndex(of: "-selftest-file"), i + 1 < CommandLine.arguments.count {
            try tone("given file", URL(fileURLWithPath: CommandLine.arguments[i + 1]), nil, nil)
        }
        let bad = folder.appendingPathComponent("bad.mp3")
        try Data("this is not audio".utf8).write(to: bad)
        check("a damaged file is refused", (try? BeatDecoder.decode(bad)) == nil)
        return m4a
    }

    private func tone(_ name: String, _ file: URL, _ rate: Double?, _ channels: Int?) throws {
        let raw = try BeatDecoder.decode(file)
        defer { try? FileManager.default.removeItem(at: raw.url) }
        let all = try Self.floats(raw.url)
        let left = stride(from: 0, to: all.count, by: raw.channels).map { all[$0] }
        let pitch = Self.pitch(left, raw.rate)
        let seconds = Double(raw.frames) / raw.rate
        check("decode \(name)", (rate == nil || rate == raw.rate) && (channels == nil || channels == raw.channels)
              && all.count == Int(raw.frames) * raw.channels && abs(seconds - 4) < 0.1 && abs(pitch - 330) < 2,
              String(format: "%.0f Hz, %d ch, %.2f s, tone %.1f Hz", raw.rate, raw.channels, seconds, pitch))
    }

    // MARK: 2. The core with a made-up voice (a thread takes the place of the audio unit)

    private func core(_ beat: URL) async throws {
        let project = folder.appendingPathComponent("core")
        guard let engine = sc_create(project.path) else { return check("sc_create", false) }
        let pump = Pump(engine)
        defer { sc_destroy(engine) }
        defer { pump.stop() } // runs before sc_destroy
        func send(_ object: [String: Any]) async -> [String: Any] {
            let json = StudioAudio.json(object)
            nonisolated(unsafe) let engine = engine
            return await withCheckedContinuation { done in
                DispatchQueue.global().async {
                    let text = sc_command(engine, json)!
                    defer { sc_string_free(text) }
                    done.resume(returning: Self.object(String(cString: text)))
                }
            }
        }
        let raw = try BeatDecoder.decode(beat)
        var r = await send(["cmd": "beat.load", "path": raw.url.path, "rate": raw.rate, "channels": raw.channels, "name": "Tone"])
        try? FileManager.default.removeItem(at: raw.url)
        check("beat.load", Self.ok(r), Self.text(r, "beat"))
        _ = await send(["cmd": "tune.set", "on": true, "amount": 1, "retune": 1, "smooth": 0])
        _ = await send(["cmd": "route.set", "name": "test", "headphones": true, "bluetooth": false, "latencyMs": 0])
        r = await send(["cmd": "record.start"])
        check("record.start", Self.ok(r), Self.error(r))
        try await Task.sleep(nanoseconds: 3_000_000_000)
        let live = Self.poll(engine)
        check("live state during the take", live["recording"] as? Bool == true, "\(live["tuner"] ?? "")")
        r = await send(["cmd": "record.stop"])
        let seconds = (Self.state(r, "take")?["seconds"] as? Double) ?? 0
        check("record.stop", Self.ok(r) && abs(seconds - 3) < 0.4, Self.text(r, "take"))
        r = await send(["cmd": "transport.play", "position": 0])
        try await Task.sleep(nanoseconds: 700_000_000)
        let playing = Self.poll(engine)
        check("transport.play", Self.ok(r) && playing["playing"] as? Bool == true && (playing["outputPeak"] as? Double ?? 0) > 0.05,
              "position \(playing["position"] ?? ""), peak \(playing["outputPeak"] ?? "")")
        _ = await send(["cmd": "transport.stop"])
        _ = await send(["cmd": "mix.set", "beatMuted": true]) // only the voice, so its pitch can be measured
        r = await send(["cmd": "export.render"])
        let result = r["result"] as? [String: Any]
        let path = result?["path"] as? String ?? ""
        let file = try AVAudioFile(forReading: URL(fileURLWithPath: path))
        let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length))!
        try file.read(into: buffer)
        let voice = Array(UnsafeBufferPointer(start: buffer.floatChannelData![0], count: Int(buffer.frameLength)))
        let tuned = Self.pitch(Array(voice[48_000..<96_000]), 48_000)
        check("export.render", Self.ok(r) && file.length > 48_000 * 3, "\(file.fileFormat.settings[AVLinearPCMBitDepthKey] ?? "?") bit, "
              + "\(file.fileFormat.sampleRate) Hz, \(file.fileFormat.channelCount) ch, \(Double(file.length) / 48_000) s, peak \(result?["peak"] ?? "")")
        check("autotune moves 226 Hz to the note 220 Hz", abs(tuned - 220) < 1.5, String(format: "%.1f Hz", tuned))
    }

    // MARK: 3. JavaScript, the plugin, the queues and a real output-only RemoteIO unit (silent)

    private func bridge(_ beat: URL) async throws {
        try await Task.sleep(nanoseconds: 1_000_000_000) // the page loads
        _ = try await js("""
            window.log = {live: [], state: [], stream: []};
            for (const e of ['live', 'state', 'stream']) await Capacitor.Plugins.Studio.addListener(e, d => window.log[e].push(d));
            window.cmd = async c => JSON.parse((await Capacitor.Plugins.Studio.command({json: JSON.stringify(c)})).reply);
            return '';
            """)
        let early = try await js("return JSON.stringify(await cmd({cmd: 'state.get'}))")
        check("a command before start", early.contains("no_engine"), early)
        let started = try await js("return (await Capacitor.Plugins.Studio.start()).reply")
        check("start", started.contains(#""ok":true"#))
        _ = try await js("await cmd({cmd: 'mix.set', beatMuted: true, voiceMuted: true}); return ''")
        let imported: String = try await withCheckedThrowingContinuation { done in
            plugin.audio.importBeat(beat, name: "Tone") { done.resume(with: $0) }
        }
        check("importBeat", Self.ok(Self.object(imported)), Self.text(Self.object(imported), "beat"))
        let left = try FileManager.default.contentsOfDirectory(atPath: FileManager.default.temporaryDirectory.path).filter { $0.hasSuffix(".raw") }
        check("no temp file stays", left.isEmpty)

        let take = try await js("return JSON.stringify(await cmd({cmd: 'record.start'}))")
        check("record.start on RemoteIO", Self.ok(Self.object(take)), Self.error(Self.object(take)))
        let before = try await count("live")
        try await Task.sleep(nanoseconds: 1_000_000_000)
        let events = try await count("live") - before
        check("live events", (25...33).contains(events), "\(events) in 1 s, last \(try await last("live", "json"))")

        try await interrupt(.began)
        var state = try await last("state", "reply")
        check("an interruption saves the take", state.contains(#""recording":false"#) && !state.contains(#""take":null"#), Self.text(Self.object(state), "take"))
        check("an interruption stops the stream", try await last("stream") == #"{"running":false,"reason":"interruption"}"#)
        try await interrupt(.ended)
        check("the stream restarts", try await last("stream") == #"{"running":true,"reason":"interruption_ended"}"#)
        let after = try await last("live", "json")
        check("no new take after the restart", after.contains(#""recording":false"#))

        try await post(AVAudioSession.mediaServicesWereResetNotification)
        check("media services reset", try await last("stream") == #"{"running":true,"reason":"media_services_reset"}"#)

        _ = try await js("return JSON.stringify(await cmd({cmd: 'record.start'}))")
        try await Task.sleep(nanoseconds: 500_000_000)
        try await post(UIApplication.didEnterBackgroundNotification)
        state = try await last("state", "reply")
        check("background ends the take and the stream", try await last("stream") == #"{"running":false,"reason":"background"}"# && state.contains(#""recording":false"#))
        let restarted = try await js("return (await Capacitor.Plugins.Studio.start()).reply")
        check("start again restarts a stopped stream", try await last("stream") == #"{"running":true,"reason":"start"}"# && Self.ok(Self.object(restarted)))
        try await post(UIApplication.didBecomeActiveNotification)

        let export = try await js("return JSON.stringify(await cmd({cmd: 'export.render'}))")
        check("export through JavaScript", Self.ok(Self.object(export)), "\(Self.object(export)["result"] ?? "")")
        let refused = try await js("try { await Capacitor.Plugins.Studio.share({path: '/etc/hosts'}); return 'shared' } catch (e) { return e.code }")
        check("share refuses a file outside the project", refused == "not_found", refused)
        try await sheets(beat)
        print("     route: \(Self.text(Self.object(restarted), "route")), latency: \(Self.text(Self.object(restarted), "latency"))")
        print("     streams: \(try await js("return JSON.stringify(window.log.stream)"))")
    }

    /// The system sheets open. The test then answers in place of the user.
    private func sheets(_ beat: URL) async throws {
        // The absolute path that export.render gives, as the web side sends it.
        _ = try await js("const r = await cmd({cmd: 'export.render'}); Capacitor.Plugins.Studio.share({path: r.result.path}).then(() => window.shared = 'yes', e => window.shared = e.code); return ''")
        try await Task.sleep(nanoseconds: 1_500_000_000)
        check("share opens the sheet", topSheet() is UIActivityViewController, try await js("return window.shared"))
        await dismiss()

        let ask = "Capacitor.Plugins.Studio.pickBeat().then(r => window.picked = JSON.stringify(r), e => window.picked = e.code); return ''"
        for answer in ["file", "damaged", "cancel"] {
            _ = try await js("window.picked = ''; " + ask)
            try await Task.sleep(nanoseconds: 1_500_000_000)
            guard let picker = topSheet() as? UIDocumentPickerViewController else { return check("pickBeat opens the picker", false) }
            let copy = folder.appendingPathComponent("My beat.m4a")
            if answer == "file" { try FileManager.default.copyItem(at: beat, to: copy) } else { try Data("no audio".utf8).write(to: copy) }
            if answer == "cancel" { plugin.documentPickerWasCancelled(picker) } else { plugin.documentPicker(picker, didPickDocumentsAt: [copy]) }
            await dismiss()
            try await Task.sleep(nanoseconds: 1_000_000_000)
            let result = try await js("return window.picked")
            let wanted = ["file": "My beat", "damaged": "decode_failed", "cancel": #"{"cancelled":true}"#][answer]!
            check("pickBeat, \(answer)", result.contains(wanted), String(result.prefix(120)))
            try? FileManager.default.removeItem(at: copy)
        }
    }
    private func topSheet() -> UIViewController? { plugin.bridge?.viewController?.presentedViewController }
    private func dismiss() async {
        guard let host = plugin.bridge?.viewController, host.presentedViewController != nil else { return }
        await withCheckedContinuation { done in host.dismiss(animated: false) { done.resume() } }
    }

    private func js(_ body: String) async throws -> String {
        try await web.callAsyncJavaScript(body, arguments: [:], in: nil, contentWorld: .page) as? String ?? ""
    }
    private func count(_ event: String) async throws -> Int { Int(try await js("return String(window.log.\(event).length)")) ?? 0 }
    private func last(_ event: String, _ key: String? = nil) async throws -> String {
        try await js(key.map { "return window.log.\(event).at(-1).\($0)" } ?? "const l = window.log.\(event).at(-1); return JSON.stringify({running: l.running, reason: l.reason})")
    }
    private func interrupt(_ type: AVAudioSession.InterruptionType) async throws {
        try await post(AVAudioSession.interruptionNotification, [AVAudioSessionInterruptionTypeKey: type.rawValue])
    }
    private func post(_ name: Notification.Name, _ info: [String: Any]? = nil) async throws {
        NotificationCenter.default.post(name: name, object: nil, userInfo: info)
        try await Task.sleep(nanoseconds: 1_200_000_000)
    }

    // MARK: Tools

    nonisolated private static func object(_ text: String) -> [String: Any] {
        (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any] ?? [:]
    }
    nonisolated private static func ok(_ reply: [String: Any]) -> Bool { reply["ok"] as? Bool == true }
    nonisolated private static func error(_ reply: [String: Any]) -> String { reply["error"] as? String ?? "" }
    nonisolated private static func state(_ reply: [String: Any], _ key: String) -> [String: Any]? { (reply["state"] as? [String: Any])?[key] as? [String: Any] }
    nonisolated private static func text(_ reply: [String: Any], _ key: String) -> String {
        state(reply, key).map { StudioAudio.json($0) } ?? error(reply)
    }
    nonisolated private static func poll(_ engine: OpaquePointer) -> [String: Any] {
        guard let text = sc_poll(engine) else { return [:] }
        defer { sc_string_free(text) }
        return object(String(cString: text))
    }
    nonisolated private static func floats(_ url: URL) throws -> [Float] {
        try Data(contentsOf: url).withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
    }
    /// Pitch from the best autocorrelation between 100 and 500 Hz, with a parabola between the samples.
    nonisolated private static func pitch(_ x: [Float], _ rate: Double) -> Double {
        let start = x.count / 3, size = 2_048
        let low = Int(rate / 500), high = Int(rate / 100)
        guard x.count > start + size + high + 1 else { return 0 }
        func score(_ lag: Int) -> Double {
            var sum = 0.0, a = 1e-12, b = 1e-12
            for i in start..<(start + size) {
                let p = Double(x[i]), q = Double(x[i + lag])
                sum += p * q; a += p * p; b += q * q
            }
            return sum / (a * b).squareRoot()
        }
        let scores = (low...high).map(score)
        guard let top = scores.max(), top > 0.5 else { return 0 }
        // The first peak near the top is the note. Later ones are its multiples.
        guard let i = (1..<(scores.count - 1)).first(where: { scores[$0] > top * 0.98 && scores[$0] >= scores[$0 - 1] && scores[$0] >= scores[$0 + 1] }) else { return 0 }
        let (a, b, c) = (scores[i - 1], scores[i], scores[i + 1])
        return rate / (Double(low + i) + 0.5 * (a - c) / (a - 2 * b + c))
    }
    nonisolated private static func writeTone(_ url: URL, _ rate: Double, _ channels: Int, _ hz: Double, _ seconds: Double, _ extra: [String: Any]) throws {
        let settings = extra.merging([AVSampleRateKey: rate, AVNumberOfChannelsKey: channels]) { a, _ in a }
        let file = try AVAudioFile(forWriting: url, settings: settings)
        let frames = Int(rate * seconds)
        let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(frames))!
        buffer.frameLength = AVAudioFrameCount(frames)
        for c in 0..<channels {
            for i in 0..<frames { buffer.floatChannelData![c][i] = Float(0.3 * sin(2 * .pi * hz * Double(i) / rate)) }
        }
        try file.write(from: buffer)
    }
}

/// Calls the core like an audio unit does: 128 frames each 2.67 ms, with a 226 Hz voice as the mic.
private final class Pump: @unchecked Sendable {
    private let lock = NSLock()
    private var running = true
    private let ended = DispatchSemaphore(value: 0)

    init(_ engine: OpaquePointer) {
        let thread = Thread { [self] in
            var input = [Float](repeating: 0, count: 128), output = [Float](repeating: 0, count: 256)
            var frame = 0
            let start = ProcessInfo.processInfo.systemUptime
            while lock.withLock({ running }) {
                for i in 0..<128 {
                    let t: Double = 2 * Double.pi * 226 * Double(frame + i) / 48_000
                    let voice: Double = 0.2 * sin(t) + 0.1 * sin(2 * t)
                    input[i] = Float(voice + 0.05 * sin(3 * t))
                }
                sc_process(engine, input, &output, 128)
                frame += 128
                let wait = start + Double(frame) / 48_000 - ProcessInfo.processInfo.systemUptime
                if wait > 0 { Thread.sleep(forTimeInterval: wait) }
            }
            ended.signal()
        }
        thread.qualityOfService = QualityOfService.userInteractive
        thread.start()
    }

    func stop() {
        lock.withLock { running = false }
        ended.wait()
    }
}
#endif
