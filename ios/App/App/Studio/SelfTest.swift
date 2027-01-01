#if DEBUG
import AVFoundation
import MediaPlayer
import Capacitor
import CoreMIDI
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// Debug only: launch argument `-selftest`, and `-selftest-file <path>` for one more audio file.
/// It uses no microphone and plays only silence, so it asks for no permission and makes no sound.
/// Shows its own empty page in place of the web build, with the real plugin on the real bridge.
final class SelfTestController: CAPBridgeViewController {
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("selftest-\(UUID().uuidString)")
    private lazy var plugin: StudioPlugin = {
        let audio = StudioAudio(projectURL: folder.appendingPathComponent("project"))
        audio.outputOnly = Probe.mode != "mic" // ci only
        return StudioPlugin(audio: audio)
    }()

    override func instanceDescriptor() -> InstanceDescriptor {
        let web = folder.appendingPathComponent("web")
        try? FileManager.default.createDirectory(at: web, withIntermediateDirectories: true)
        try? Data("<!doctype html><title>selftest</title>".utf8).write(to: web.appendingPathComponent("index.html"))
        return InstanceDescriptor(at: web, configuration: nil)
    }

    override func capacitorDidLoad() {
        let camera = CameraPlugin(project: plugin.audio.projectURL)
        plugin.camera = camera
        bridge?.registerPluginInstance(plugin)
        bridge?.registerPluginInstance(camera)
        bridge?.registerPluginInstance(PublikPlugin())
        bridge?.registerPluginInstance(midi)
        bridge?.registerPluginInstance(shots)
    }
    private let midi = MidiPlugin(), shots = ShotsPlugin()

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        CAPLog.enableLogging = false
        Task {
            let test = SelfTest(folder: folder, plugin: plugin, web: webView!)
            if let mode = Probe.mode { await test.probe(mode) } else { await test.run(midi, shots) }
            try? FileManager.default.removeItem(at: folder)
            print("SELFTEST \(test.failed == 0 ? "PASS" : "FAIL"): \(test.passed) passed, \(test.failed) failed")
            fflush(stdout)
            try? await Task.sleep(nanoseconds: 2_000_000_000) // simctl can lose text that comes just before the end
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

    func run(_ midi: MidiPlugin, _ shots: ShotsPlugin) async {
        do {
            let m4a = try await decoding()
            try await core(m4a)
            try await bridge(m4a)
            try await keyboard(midi)
            try await screenshot(shots)
            try await video()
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
        StudioAudio.instruments(engine)
        let raw = try BeatDecoder.decode(beat)
        var r = await send(["cmd": "clip.import", "path": raw.url.path, "rate": raw.rate, "channels": raw.channels, "name": "Tone"])
        try? FileManager.default.removeItem(at: raw.url)
        check("clip.import", Self.ok(r) && Self.clip(r) != nil, Self.text(r))
        let tone = Self.clip(r) ?? ""
        func song(_ clip: String, _ pitch: Any, _ end: Double) -> [String: Any] {
            Self.song([Self.track("a", ["audio": clip.isEmpty ? [] : [["clip": clip, "at": 0, "dur": end]], "pitch": pitch])], end)
        }
        r = await send(["cmd": "session.set", "song": song(tone, NSNull(), 4)])
        check("session.set", Self.ok(r), Self.error(r))
        _ = await send(["cmd": "route.set", "name": "test", "headphones": true, "bluetooth": false, "latencyMs": 0])
        let began = Date()
        r = await send(["cmd": "record.start", "track": "a", "at": 0, "lead": 0])
        check("record.start", Self.ok(r), Self.error(r))
        try await Task.sleep(nanoseconds: 3_000_000_000)
        let live = Self.poll(engine)
        check("live state during the take", live["recording"] as? Bool == true, "\(live["tuner"] ?? "")")
        r = await send(["cmd": "record.stop"])
        let take = r["result"] as? [String: Any], seconds = take?["seconds"] as? Double ?? 0
        // A slow runner sleeps longer than asked, so the take is measured against the clock, not against 3 s.
        let lasted = -began.timeIntervalSinceNow
        check("record.stop", Self.ok(r) && seconds > 2.6 && seconds < lasted + 0.1, "\(Self.text(r)) in \(lasted) s")
        r = await send(["cmd": "transport.play", "at": 0])
        try await Task.sleep(nanoseconds: 700_000_000)
        let playing = Self.poll(engine)
        check("transport.play", Self.ok(r) && playing["playing"] as? Bool == true && (playing["left"] as? Double ?? 0) > 0.05,
              "position \(playing["position"] ?? ""), peak \(playing["left"] ?? "")")
        _ = await send(["cmd": "transport.stop"])
        // Only the voice, so its pitch can be measured. C Major holds 220 Hz and not 226 Hz.
        let tuning: [String: Any] = ["key": 0, "scale": "Major", "amount": 1, "effect": "Classic", "harmony": 0]
        _ = await send(["cmd": "session.set", "song": song(Self.clip(["result": take ?? [:]]) ?? "", tuning, 3)])
        r = await send(["cmd": "export.render", "name": "voice"])
        let result = r["result"] as? [String: Any]
        let path = result?["path"] as? String ?? ""
        let file = try AVAudioFile(forReading: URL(fileURLWithPath: path))
        let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length))!
        try file.read(into: buffer)
        let voice = Array(UnsafeBufferPointer(start: buffer.floatChannelData![0], count: Int(buffer.frameLength)))
        let tuned = Self.pitch(Array(voice[48_000..<96_000]), 48_000)
        check("export.render", Self.ok(r) && file.length > 48_000 * 5 / 2, "\(file.fileFormat.settings[AVLinearPCMBitDepthKey] ?? "?") bit, "
              + "\(file.fileFormat.sampleRate) Hz, \(file.fileFormat.channelCount) ch, \(Double(file.length) / 48_000) s, peak \(result?["peak"] ?? "")")
        for (format, type) in [("mp3", "audio/mpeg"), ("flac", "audio/flac"), ("ogg", "audio/ogg")] {
            r = await send(["cmd": "export.render", "name": "voice", "title": "voice", "format": format])
            let url = URL(fileURLWithPath: (r["result"] as? [String: Any])?["path"] as? String ?? "")
            check("export.render, \(format)", Self.ok(r) && url.lastPathComponent == "voice.\(format)", Self.text(r))
            let known = UTType(filenameExtension: format)?.preferredMIMEType
            // iOS 16 has no type for OGG: the share sheet then gives it as a plain file.
            check("the share sheet knows \(format)", known == type || (known == nil && format == "ogg" && ProcessInfo.processInfo.operatingSystemVersion.majorVersion < 17), known ?? "no type")
            // Another program opens it: the decoder of the iPhone. Old systems do not play OGG.
            do {
                let raw = try BeatDecoder.decode(url)
                defer { try? FileManager.default.removeItem(at: raw.url) }
                let all = try Self.floats(raw.url), left = stride(from: 48_000 * raw.channels, to: 96_000 * raw.channels, by: raw.channels).map { all[$0] }
                check("open the \(format)", abs(raw.frames - file.length) < 1_200 && abs(Self.pitch(left, raw.rate) - tuned) < 1, "\(raw.frames) frames, WAV \(file.length), \(Self.pitch(left, raw.rate)) Hz")
            } catch { check("open the \(format)", format == "ogg", "\(error)") }
            if format == "mp3" {
                let sent = folder.appendingPathComponent("whatsapp.mpeg"), kind = UTType(filenameExtension: "mpeg")
                try FileManager.default.copyItem(at: url, to: sent)
                let raw = try? BeatDecoder.decode(sent)
                if let raw { try? FileManager.default.removeItem(at: raw.url) }
                check("the file window takes an MP3 with the ending .mpeg", StudioPlugin.sounds.contains { kind?.conforms(to: $0) == true } && (raw?.frames ?? 0) > 0, kind?.identifier ?? "no type")
            }
        }
        check("autotune moves 226 Hz to the note 220 Hz", abs(tuned - 220) < 1.5, String(format: "%.1f Hz", tuned))
        // The real instruments of the app: each one loads out of the app and sounds.
        r = await send(["cmd": "sounds.list"])
        let packs = (try? FileManager.default.contentsOfDirectory(atPath: Bundle.main.bundleURL.appendingPathComponent("sounds").path))?.filter { $0.hasSuffix(".pack") } ?? []
        let real = (r["result"] as? [[String: Any]] ?? []).compactMap { $0["name"] as? String }
        check("the real instruments are in the app", real.count == packs.count, "\(real.count) of \(packs.count)")
        for name in real {
            let drums = name == "Real Drum Kit", hits: [[Any]] = [[0, 1.5, drums ? 0 : 48, 0.9]]
            let sound: [String: Any] = drums ? ["k": "drums", "kit": name] : ["k": "keys", "inst": name]
            _ = await send(["cmd": "session.set", "song": Self.song([Self.track("a", ["sound": sound, "hits": hits])], 2)])
            let began = Date()
            r = await send(["cmd": "export.render", "name": "real"])
            let peak = (r["result"] as? [String: Any])?["peak"] as? Double ?? 0
            check(name, Self.ok(r) && peak > 0.01, String(format: "peak %.3f in %.2f s %@", peak, -began.timeIntervalSinceNow, Self.error(r)))
        }
        // The Splitter finds its nets in the app. The stems together are the song again, and Cancel ends the work (report ea4c1b6f).
        let tune = folder.appendingPathComponent("split.raw"), x = Self.band(10)
        try x.withUnsafeBytes { Data($0) }.write(to: tune)
        r = await send(["cmd": "clip.import", "path": tune.path, "rate": 48_000, "channels": 2, "name": "Band"])
        let band = Self.clip(r) ?? ""
        for stems in [["Vocals", "Others"], ["Vocals", "Drums", "Bass", "Others"]] {
            let began = Date(), before = Self.memory()
            r = await send(["cmd": "split.start", "clip": band, "stems": stems])
            let id = (r["result"] as? [String: Any])?["id"] as? Int ?? -1
            var most = 0, guess = "", end: [String: Any] = [:]
            while Self.ok(r), end["clips"] == nil, began.timeIntervalSinceNow > -240 {
                try await Task.sleep(nanoseconds: 20_000_000)
                r = await send(["cmd": "split.step", "id": id])
                end = r["result"] as? [String: Any] ?? [:]
                if guess.isEmpty, let left = end["left"] as? Double { guess = String(format: "%.1f s left at %.1f s", left, -began.timeIntervalSinceNow) }
                most = max(most, Self.memory() - before)
            }
            let took = -began.timeIntervalSinceNow, way = end["engine"] as? String ?? Self.error(r)
            let parts = (end["clips"] as? [String] ?? []).map { Self.shorts(project.appendingPathComponent("clips/\($0).wav")) }
            let whole = parts.count == stems.count && parts.allSatisfy { $0.count == x.count }
            let far = whole ? x.indices.reduce(Float(0)) { far, i in max(far, abs(parts.reduce(Float(0)) { $0 + Float($1[i]) / 32_768 } - x[i])) } : 9
            check("Splitter, 10 s, \(stems.count) tracks", ["nets", "voice"].contains(way) && far < 0.001,
                  String(format: "%@ in %.2f s, %@, %d MB, %d processors, %.5f away from the song", way, took, guess, most / 1_000_000, ProcessInfo.processInfo.activeProcessorCount, far))
        }
        r = await send(["cmd": "split.start", "clip": band, "stems": ["Vocals", "Others"]])
        let id = (r["result"] as? [String: Any])?["id"] as? Int ?? -1
        try await Task.sleep(nanoseconds: 300_000_000)
        let stopped = Date()
        _ = await send(["cmd": "split.stop", "id": id])
        r = await send(["cmd": "split.step", "id": id])
        check("Splitter, Cancel", Self.error(r) == "no_split", String(format: "%@ in %.0f ms", Self.error(r), -stopped.timeIntervalSinceNow * 1_000))
    }

    // MARK: 3. JavaScript, the plugin, the queues and a real output-only RemoteIO unit (silent)

    private func bridge(_ beat: URL) async throws {
        for _ in 0..<120 { // the page loads: at once on a phone, slowly on a cold simulator
            if (try? await js("return window.Capacitor ? 'yes' : ''")) == "yes" { break }
            try await Task.sleep(nanoseconds: 500_000_000)
        }
        _ = try await js("""
            window.log = {live: [], state: [], stream: []};
            for (const e of ['live', 'state', 'stream']) await Capacitor.Plugins.Studio.addListener(e, d => window.log[e].push(d));
            window.cmd = async c => JSON.parse((await Capacitor.Plugins.Studio.command({json: JSON.stringify(c)})).reply);
            return '';
            """)
        let early = try await js("return JSON.stringify(await cmd({cmd: 'state.get'}))")
        check("a command before start opens the core", early.contains(#""ok":true"#), early)
        let started = try await js("return (await Capacitor.Plugins.Studio.start({mic: true})).reply")
        check("start", started.contains(#""ok":true"#))
        // Report 50acb703. The test has no microphone, so there is one channel and nothing to choose.
        let mics = try await js("const s = Capacitor.Plugins.Studio; return JSON.stringify([await s.inputs(), await s.setChannel({channel: 2})])")
        let answers = try JSONSerialization.jsonObject(with: Data(mics.utf8)) as? [[String: Any]] ?? []
        check("the microphones and the channel", answers.count == 2 && answers.allSatisfy { $0["list"] is [Any] && $0["chosen"] as? String == "" && $0["channels"] as? Int == 1 && $0["channel"] as? Int == 1 }, mics)
        let facts = try await js("return (await Capacitor.Plugins.Studio.facts()).text")
        check("the line about the sound", facts.hasPrefix("to ") && facts.contains("channel 1 of 1") && facts.contains("stream runs") && facts.contains("input error 0") && facts.count < 500, facts)
        let absent = try await js("return JSON.stringify(await Capacitor.Plugins.Publik.read({name: 'no-such-value'}))")
        check("a value that is not there is null", absent == #"{"value":null}"#, absent)
        let empty = StudioAudio.json(["cmd": "session.set", "song": Self.song([Self.track("a", [:])], 4)])
        check("session.set through JavaScript", Self.ok(Self.object(try await js("return JSON.stringify(await cmd(\(empty)))"))))
        let imported: String = try await withCheckedThrowingContinuation { done in
            plugin.audio.importAudio(beat, name: "Tone") { done.resume(with: $0) }
        }
        check("importAudio", Self.ok(Self.object(imported)), Self.text(Self.object(imported)))
        // The core reads a WAV file itself. A recorder left its size at 0: the decoder of the iPhone does not open it.
        let wav = folder.appendingPathComponent("no size.wav")
        try Self.writeTone(wav, 48_000, 2, 330, 4, [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 16])
        var bytes = try Data(contentsOf: wav)
        if let size = bytes.range(of: Data("data".utf8))?.upperBound { bytes.replaceSubrange(size..<size + 4, with: Data(count: 4)) }
        try bytes.write(to: wav)
        let whole: String = try await withCheckedThrowingContinuation { done in
            plugin.audio.importAudio(wav, name: "Tone") { done.resume(with: $0) }
        }
        check("a WAV file without a size", abs(((Self.object(whole)["result"] as? [String: Any])?["seconds"] as? Double ?? 0) - 4) < 0.1, Self.text(Self.object(whole)))
        let left = try FileManager.default.contentsOfDirectory(atPath: FileManager.default.temporaryDirectory.path).filter { $0.hasSuffix(".raw") }
        check("no temp file stays", left.isEmpty)
        try await imports(beat)

        let asked = Date()
        let take = try await js("return JSON.stringify(await cmd({cmd: 'record.start', track: 'a', at: 0, lead: 0}))")
        check("record.start on RemoteIO", Self.ok(Self.object(take)), Self.error(Self.object(take)))
        let before = try await count("live"), began = Date()
        try await Task.sleep(nanoseconds: 1_000_000_000) // a slow simulator sleeps longer
        let rate = Double(try await count("live") - before) / Date().timeIntervalSince(began)
        check("live events", (25...33).contains(rate), String(format: "%.1f in 1 s", rate) + ", last \(try await last("live", "json"))")

        try await interrupt(.began)
        var state = try await last("state", "reply")
        check("an interruption saves the take", state.contains(#""recording":false"#) && Self.clip(Self.object(state)) != nil, Self.text(Self.object(state)))
        // Video Mix puts the picture under the sound with this time. It is on the host clock, like the times of the camera.
        let first = (Self.object(state)["result"] as? [String: Any])?["firstMs"] as? Double ?? 0, ago = CACurrentMediaTime() * 1000 - first
        check("the take knows when its first sample was heard", ago > 900 && ago < Date().timeIntervalSince(asked) * 1000, String(format: "%.0f ms ago", ago))
        check("an interruption stops the stream", try await last("stream") == #"{"running":false,"reason":"interruption"}"#)
        try await interrupt(.ended)
        check("the stream restarts", try await last("stream") == #"{"running":true,"reason":"interruption_ended"}"#)
        let after = try await last("live", "json")
        check("no new take after the restart", after.contains(#""recording":false"#))

        try await post(AVAudioSession.mediaServicesWereResetNotification)
        check("media services reset", try await last("stream") == #"{"running":true,"reason":"media_services_reset"}"#)

        _ = try await js("return JSON.stringify(await cmd({cmd: 'record.start', track: 'a', at: 0, lead: 0}))")
        try await Task.sleep(nanoseconds: 500_000_000)
        try await post(UIApplication.didEnterBackgroundNotification)
        state = try await last("state", "reply")
        check("background ends the take and the stream", try await last("stream") == #"{"running":false,"reason":"background"}"# && state.contains(#""recording":false"#))
        let restarted = try await js("return (await Capacitor.Plugins.Studio.start({mic: true})).reply")
        check("start again restarts a stopped stream", try await last("stream") == #"{"running":true,"reason":"start"}"# && Self.ok(Self.object(restarted)))
        try await post(UIApplication.didBecomeActiveNotification)
        try await behind()

        let export = try await js("return JSON.stringify(await cmd({cmd: 'export.render', name: 'song'}))")
        check("export through JavaScript", Self.ok(Self.object(export)), "\(Self.object(export)["result"] ?? "")")
        let refused = try await js("try { await Capacitor.Plugins.Studio.share({path: '/etc/hosts'}); return 'shared' } catch (e) { return e.code }")
        check("share refuses a file outside the project", refused == "not_found", refused)
        try await sheets(beat)
        print("     state: \(Self.object(restarted)["state"] ?? "")")
        print("     streams: \(try await js("return JSON.stringify(window.log.stream)"))")
    }

    /// ci only: two trips behind another app. Every thread writes when it lives.
    func probe(_ mode: String) async {
        do {
            for _ in 0..<240 {
                if (try? await js("return window.Capacitor ? 'yes' : ''")) == "yes" { break }
                try await Task.sleep(nanoseconds: 500_000_000)
            }
            _ = try await js("window.cmd = async c => JSON.parse((await Capacitor.Plugins.Studio.command({json: JSON.stringify(c)})).reply); window.card = []; await Capacitor.Plugins.Studio.addListener('card', d => card.push(d)); return ''")
            print("PROBE start: \(String(try await js("return JSON.stringify(await Capacitor.Plugins.Studio.start({mic: true}))").prefix(90)))")
            print("PROBE facts: \(try await js("return (await Capacitor.Plugins.Studio.facts()).text"))")
            // The real check of the self test, several times. "broken" must be red.
            if mode == "behind" || mode == "broken" {
                _ = try await js("window.log = {live: [], state: [], stream: []}; for (const e of ['live', 'state', 'stream']) await Capacitor.Plugins.Studio.addListener(e, d => window.log[e].push(d)); return ''")
                for _ in 0..<(mode == "behind" ? 4 : 1) { try await behind() }
                print("END \(passed) ok, \(failed) FAIL")
                fflush(stdout)
                return
            }
            let long = StudioAudio.json(["cmd": "session.set", "song": Self.song([Self.track("a", [:])], 600)])
            _ = try await js("await cmd(\(long)); await Capacitor.Plugins.Studio.card({title: 'My song'}); return JSON.stringify(await cmd({cmd: 'transport.play', at: 0}))")
            final class Beats { let lock = NSLock(); var main = 0.0, mainGap = 0.0, mainBeats = 0, queue = 0.0, queueGap = 0.0, log = 0.0, logGap = 0.0, text = "", state = "", left = 0.0, place = 0.0, asked = false, stop = false }
            let b = Beats(), app = UIApplication.shared, audio = plugin.audio
            func now() -> Double { ProcessInfo.processInfo.systemUptime }
            func beat() {
                let t = now()
                b.lock.withLock { if b.main > 0 { b.mainGap = max(b.mainGap, t - b.main) }; b.main = t; b.mainBeats += 1; b.state = ["active", "inactive", "background"][app.applicationState.rawValue]; b.left = app.applicationState == .background ? min(app.backgroundTimeRemaining, 9999) : -1 }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { if !b.lock.withLock({ b.stop }) { beat() } }
            }
            beat()
            Thread {
                while !b.lock.withLock({ b.stop }) {
                    let t = ProcessInfo.processInfo.systemUptime, calls = studio_io_probe(false)
                    if !b.lock.withLock({ let asked = b.asked; b.asked = true; return asked }) {
                        audio.probe { text, place in b.lock.withLock { let t = ProcessInfo.processInfo.systemUptime; if b.queue > 0 { b.queueGap = max(b.queueGap, t - b.queue) }; (b.queue, b.text, b.place, b.asked) = (t, text, place, false) } }
                    }
                    Probe.write(b.lock.withLock { if b.log > 0 { b.logGap = max(b.logGap, t - b.log) }; b.log = t; return String(format: "place %.2f calls %d callAgo %.2f queueAgo %.2f mainAgo %.2f %@ left %.1f %@", b.place, Int(calls.calls), t - calls.last, t - b.queue, t - b.main, b.state, b.left, b.text) })
                    Thread.sleep(forTimeInterval: 0.1)
                }
            }.start()
            for trip in 1...2 {
                try await Task.sleep(nanoseconds: 3_000_000_000)
                print("AWAY"); fflush(stdout)
                for _ in 0..<2400 where app.applicationState != .background { try await Task.sleep(nanoseconds: 50_000_000) }
                _ = studio_io_probe(true)
                let went = now(), from = b.lock.withLock { b.mainGap = 0; b.queueGap = 0; b.logGap = 0; return (b.place, b.mainBeats) }
                while app.applicationState == .background { try await Task.sleep(nanoseconds: 50_000_000) }
                let calls = studio_io_probe(false)
                print(b.lock.withLock { String(format: "TRIP LabBand %@ %d: away %.1f s, sound moved %.1f s, longest quiet time: log thread %.2f, main thread %.2f, sound thread %.2f, sound queue %.2f, main beats %d, %@", mode, trip, now() - went, b.place - from.0, b.logGap, b.mainGap, calls.gap, b.queueGap, b.mainBeats - from.1, b.text) })
                fflush(stdout)
            }
            try await Task.sleep(nanoseconds: 2_000_000_000)
            print("PROBE card: \(try await js("return JSON.stringify(card)")), \(audio.nowPlaying.prefix(80))")
            print("PROBE facts: \(try await js("return (await Capacitor.Plugins.Studio.facts()).text"))")
            b.lock.withLock { b.stop = true }
        } catch { print("PROBE error \(error)") }
        print("END")
        fflush(stdout)
    }

    /// Report b60a4c58: a song plays on behind another app. scripts/ios-simulator-test.sh opens one at the line AWAY, for 8 s. Nothing that plays = nothing stays.
    private func behind() async throws {
        func place() -> Double { Self.object(plugin.audio.nowPlaying)["position"] as? Double ?? -1 }
        func play(_ title: String?) async throws {
            _ = try await js("await Capacitor.Plugins.Studio.card({title: \(title.map { "'\($0)'" } ?? "undefined")}); return JSON.stringify(await cmd({cmd: 'transport.play', at: 0}))")
            try await Task.sleep(nanoseconds: 1_000_000_000)
        }
        _ = try await js("window.log.card = []; await Capacitor.Plugins.Studio.addListener('card', d => log.card.push(d)); return ''")
        let long = StudioAudio.json(["cmd": "session.set", "song": Self.song([Self.track("a", [:])], 600)])
        _ = try await js("return JSON.stringify(await cmd(\(long)))")
        try await play(nil)
        try await post(UIApplication.didEnterBackgroundNotification)
        check("the sound of a tool ends with the page", try await last("stream") == #"{"running":false,"reason":"background"}"#)
        try await post(UIApplication.didBecomeActiveNotification)

        try await play("My song")
        func named() -> Bool { MPNowPlayingInfoCenter.default().nowPlayingInfo?[MPMediaItemPropertyTitle] as? String == "My song" }
        check("the lock screen has the name of the song", named())
        let app = UIApplication.shared, streams = try await count("stream"), cards = try await count("card")
        var from = 0.0, began = Date(), away = 0.0, steps = 0 // a suspended app counts no steps
        // The first start of Settings takes half a minute on iOS 16, and then LabBand is away for a moment only. So it goes again.
        for _ in 0..<3 where away < 4 {
            (from, began, steps) = (place(), Date(), 0)
            print("AWAY")
            fflush(stdout)
            for _ in 0..<240 where app.applicationState != .background { try await Task.sleep(nanoseconds: 250_000_000) }
            let went = Date()
            while app.applicationState == .background, steps < 400 { try await Task.sleep(nanoseconds: 100_000_000); steps += 1 }
            away = Date().timeIntervalSince(went)
        }
        let moved = place() - from, time = Date().timeIntervalSince(began)
        var full = true
        #if targetEnvironment(simulator)
        // The simulator of iOS 16 gives no app the right to play behind another one, not even a small app with one AVAudioPlayer. iOS 18 and 26 do.
        // LabBand runs there only when the Mac has time left, so its sound has holes. The time counts on all other systems.
        if #available(iOS 17.0, *) {} else { full = false }
        #endif
        check("the song plays on behind another app", (full ? away > 4 && moved > time - 1.5 : away > 0 && moved > 0) && moved < time + 0.5, String(format: "%.1f s away, %d steps, the song moved %.1f s in %.1f s", away, steps, moved, time))
        let stayed = try await js("return String(log.stream.slice(\(streams)).every(s => s.running) && log.card.length == \(cards))")
        check("its stream and its name on the lock screen stay all the time", stayed == "true" && named())
        try await Task.sleep(nanoseconds: 1_000_000_000)
        let there = place()
        check("it plays on in the front", there > from + moved, String(format: "%.1f", there))
        _ = try await js("return JSON.stringify(await cmd({cmd: 'record.start', track: 'a', at: 0, lead: 0, notes: true}))")
        try await Task.sleep(nanoseconds: 500_000_000)
        plugin.audio.pressPlay()
        try await Task.sleep(nanoseconds: 500_000_000)
        check("Play on a headset does not end a take of notes", Self.object(plugin.audio.nowPlaying)["recording"] as? Bool == true)
        _ = try await js("return JSON.stringify(await cmd({cmd: 'record.stop'}))")
        try await play("My song")

        try await post(UIApplication.didEnterBackgroundNotification)
        _ = try await js("return JSON.stringify(await cmd({cmd: 'transport.stop'}))")
        try await Task.sleep(nanoseconds: 1_500_000_000)
        check("when nothing plays, the stream and the lock screen are empty", try await last("stream") == #"{"running":false,"reason":"background"}"# && MPNowPlayingInfoCenter.default().nowPlayingInfo == nil, try await js("return JSON.stringify(log.card)"))
        try await post(UIApplication.didBecomeActiveNotification)
        check("and the sound is back in the front", try await last("stream") == #"{"running":true,"reason":"foreground"}"#)
        _ = try await js("return JSON.stringify(await cmd({cmd: 'session.set', song: \(StudioAudio.json(Self.song([Self.track("a", [:])], 4)))}))")
    }

    /// The bytes of a MIDI keyboard go to the page. The packets are as CoreMIDI makes them. A source of our own needs a right that this app does not have, so it only shows what the system says.
    private func keyboard(_ midi: MidiPlugin) async throws {
        let names = try await js("""
            window.log.bytes = [];
            await Capacitor.Plugins.Midi.addListener('bytes', d => window.log.bytes.push(...d.list));
            return JSON.stringify(await Capacitor.Plugins.Midi.open());
            """)
        check("the list of the keyboards", names.contains(#""list":["#), names)
        var list = MIDIPacketList(), next = MIDIPacketListInit(&list)
        let from = Date().timeIntervalSince1970 * 1000
        for part: [UInt8] in [[0x90, 60], [100, 0xF8, 0x80, 60, 0]] { next = MIDIPacketListAdd(&list, MemoryLayout<MIDIPacketList>.size, next, mach_absolute_time() + (part.count > 2 ? 1 : 0), part.count, part) }
        midi.keyboards.read(&list, "7")
        try await Task.sleep(nanoseconds: 500_000_000)
        let got = try JSONSerialization.jsonObject(with: Data(try await js("return JSON.stringify(window.log.bytes)").utf8)) as? [[String: Any]] ?? []
        check("the bytes of a keyboard in the page", got.flatMap { $0["bytes"] as? [Int] ?? [] } == [0x90, 60, 100, 0xF8, 0x80, 60, 0] && got.allSatisfy { $0["id"] as? String == "7" }, "\(got)")
        check("the time of the bytes", got.allSatisfy { abs(($0["at"] as? Double ?? 0) - from) < 300 })
        var client = MIDIClientRef(), source = MIDIEndpointRef()
        MIDIClientCreateWithBlock("Test" as CFString, &client, nil)
        let made = MIDISourceCreate(client, "Test Keyboard" as CFString, &source)
        guard made == noErr else { return print("     no keyboard of our own here: \(made)") }
        try await Task.sleep(nanoseconds: 1_000_000_000)
        check("a new keyboard is in the list", midi.keyboards.list.contains { $0.name.contains("Test Keyboard") }, "\(midi.keyboards.list)")
        MIDIReceived(source, &list)
        try await Task.sleep(nanoseconds: 500_000_000)
        let more = try await count("bytes")
        check("a keyboard of the system plays", more > got.count, "\(more)")
        MIDIEndpointDispose(source)
        try await Task.sleep(nanoseconds: 1_000_000_000)
        check("a keyboard that is gone leaves the list", !midi.keyboards.list.contains { $0.name.contains("Test Keyboard") })
        MIDIClientDispose(client)
    }

    // MARK: Effects from screenshots

    private func screenshot(_ shots: ShotsPlugin) async throws {
        _ = try await js("window.picked = ''; Capacitor.Plugins.Shots.pick({most: 12}).then(r => { window.picked = JSON.stringify(r) }); return ''")
        guard try await sheet(PHPickerViewController.self) != nil else { return check("the photo picker opens", false) }
        // The test cannot tap a photo in the picker of the system, so it gives its own picture.
        shots.take([NSItemProvider(item: Self.drawing() as NSData, typeIdentifier: UTType.png.identifier)])
        await dismiss()
        let picked = try await js("return window.picked")
        check("one picture is chosen", picked == #"{"count":1}"#, picked)
        let shot = Self.object(try await js("return JSON.stringify(await Capacitor.Plugins.Shots.read({index: 0}).catch(e => ({error: e.code})))"))
        guard shot["error"] == nil else { return check("the phone reads the picture", false, "\(shot)") }
        let lines = (shot["lines"] as? [[String: Any]] ?? []).compactMap { l -> (text: String, x: Double, y: Double)? in
            guard let t = l["t"] as? String, let x = l["x"] as? Double, let y = l["y"] as? Double, let w = l["w"] as? Double, let h = l["h"] as? Double else { return nil }
            return (t, x + w / 2, y + h / 2)
        }
        let title = lines.first { $0.text == Self.drawn.name }
        check("the name stands in the middle", title.map { abs($0.x - 0.5) < 0.01 && abs($0.y - 0.342) < 0.01 } == true, "\(lines)")
        for (name, value, _) in Self.drawn.rows {
            let row = lines.first { $0.text == name }, found = lines.filter { $0.x > 0.6 && abs($0.y - (row?.y ?? -1)) < 0.012 }.sorted { $0.x < $1.x }.map(\.text).joined().replacingOccurrences(of: " ", with: "")
            check("the screenshot says \(name) \(value)", row != nil && found == value.replacingOccurrences(of: " ", with: ""), found)
        }
        let small = (shot["picture"] as? String).flatMap { Data(base64Encoded: String($0.dropFirst("data:image/jpeg;base64,".count))) }.flatMap(UIImage.init(data:))
        check("the small copy", small?.size == CGSize(width: 720, height: 1565), "\(small?.size ?? .zero)")
        let again = try await js("return await Capacitor.Plugins.Shots.read({index: 0}).then(() => 'still here', e => e.code)")
        check("the picture is forgotten", again == "not_found", again)
    }
    /// One effect with made-up values, and the place of each slider. web/shots.test.ts reads the same page.
    nonisolated static let drawn = (name: "BL 1176", kind: "Compressor", rows: [("Ratio", "8: 1", nil), ("Input", "17.5 dB", 0.875), ("Output", "-3.2 dB", 0.3933), ("Attack", "2.4", 0.24), ("Release", "7.1", 0.71)] as [(String, String, Double?)])
    /// The test draws this picture: a page with the layout of our effect editor.
    nonisolated static func drawing() -> Data {
        let form = UIGraphicsImageRendererFormat()
        form.scale = 3
        return UIGraphicsImageRenderer(size: CGSize(width: 402, height: 874), format: form).pngData { _ in
            func box(_ gray: CGFloat, _ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ round: CGFloat) {
                UIColor(white: gray, alpha: 1).setFill()
                UIBezierPath(roundedRect: CGRect(x: x, y: y - h / 2, width: w, height: h), cornerRadius: round).fill()
            }
            /// `part`: 0 = `x` is the left end, 0.5 = the middle, 1 = the right end.
            func text(_ s: String, _ size: CGFloat, _ x: CGFloat, _ part: CGFloat, _ y: CGFloat) {
                let look = NSAttributedString(string: s, attributes: [.font: UIFont.systemFont(ofSize: size, weight: .semibold), .foregroundColor: UIColor.white]), room = look.size()
                look.draw(at: CGPoint(x: x - room.width * part, y: y - room.height / 2))
            }
            box(0, 0, 437, 402, 874, 0)
            box(0.09, 16, 530, 370, 516, 16)
            box(1, 32, 299, 30, 18, 9)
            box(0.09, 46, 299, 14, 14, 7)
            text(drawn.name, 16, 201, 0.5, 299)
            text(drawn.kind, 12, 201, 0.5, 322)
            for (i, row) in drawn.rows.enumerated() {
                let y = 372 + CGFloat(i) * 96 - (i > 0 ? 32 : 0)
                text(row.0, 15, 40, 0, y)
                box(0, 290, y, 72, 30, 6)
                text(row.1, 14, 352, 1, y)
                guard let place = row.2 else { continue }
                box(0.35, 38, y + 37, 326, 2, 1)
                box(1, 38, y + 37, 326 * place, 2, 1)
                box(1, 38 + 326 * place - 5.5, y + 37, 11, 11, 5.5)
            }
        }
    }

    /// Report c74cc14d: the end of one import took the file of the next one.
    private func imports(_ beat: URL) async throws {
        let folder = plugin.audio.projectURL.appendingPathComponent("import")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        for name in ["one.m4a", "two.m4a"] { try FileManager.default.copyItem(at: beat, to: folder.appendingPathComponent(name)) }
        let text = try await js("""
            const parts = []; await Capacitor.Plugins.Studio.addListener('decoding', d => parts.push(d));
            const raw = await Capacitor.Plugins.Studio.decode({file: 'import/two.m4a'});
            await cmd({cmd: 'bring.end', files: ['import/one.m4a'], of: [], drop: []});
            const made = await cmd({cmd: 'bring.sound', whole: true, ...raw});
            window.brought = made.result?.parts[0].clip;
            return JSON.stringify([made, parts.length, parts[0]]);
            """)
        check("the end of an import leaves the file of another one", text.contains(#""ok":true"#), String(text.prefix(300)))
        check("the decoder tells its place", text.contains(#""file":"import\/two.m4a""#) || text.contains(#""file":"import/two.m4a""#))
        check("no imported file stays", try FileManager.default.contentsOfDirectory(atPath: folder.path).isEmpty)
        // Report b579976e: a song goes into one file, and another phone opens it.
        let packed = try await js("const r = await cmd({cmd: 'project.pack', name: 'Año', text: JSON.stringify({clip: window.brought}), clips: [window.brought]}); return r.result?.path ?? JSON.stringify(r)")
        let file = folder.appendingPathComponent("song.labband")
        try FileManager.default.moveItem(atPath: packed, toPath: file.path)
        let opened = try await js("const r = await cmd({cmd: 'project.open', file: 'import/song.labband'}), s = r.result?.sounds ?? {}; return JSON.stringify([r.ok, r.result?.text.includes(window.brought), Object.keys(s)[0] === window.brought, s[window.brought] !== window.brought, r.error])")
        check("a project comes back from its file", opened.contains("[true,true,true,true"), opened)
        check("the iPhone knows the project file", UTType(filenameExtension: "labband")?.identifier == "com.publikhq.labband.project")
        try FileManager.default.removeItem(at: file)
        let old = self.folder.appendingPathComponent("stopped/import/left.f32")
        try FileManager.default.createDirectory(at: old.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("left".utf8).write(to: old)
        _ = StudioAudio(projectURL: self.folder.appendingPathComponent("stopped"))
        check("a stopped app leaves no files", !FileManager.default.fileExists(atPath: old.path))
    }

    /// The system sheets open. The test then answers in place of the user.
    private func sheets(_ beat: URL) async throws {
        // The absolute path that export.render gives, as the web side sends it.
        _ = try await js("const r = await cmd({cmd: 'export.render', name: 'song'}); Capacitor.Plugins.Studio.share({path: r.result.path}).then(() => window.shared = 'yes', e => window.shared = e.code); return ''")
        check("share opens the sheet", try await sheet(UIActivityViewController.self) != nil, try await js("return window.shared"))
        await dismiss()
        let wav = folder.appendingPathComponent("My song.wav")
        try Self.writeTone(wav, 48_000, 2, 330, 4, [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 24])
        try tone("the shared M4A", AudioFiles.m4a(wav), 48_000, 2)

        let ask = "Capacitor.Plugins.Studio.pickAudio().then(r => window.picked = JSON.stringify(r), e => window.picked = e.code); return ''"
        for answer in ["file", "damaged", "cancel"] {
            _ = try await js("window.picked = ''; " + ask)
            guard let picker = try await sheet(UIDocumentPickerViewController.self) else { return check("pickAudio opens the picker", false) }
            let copy = folder.appendingPathComponent("My beat.m4a")
            if answer == "file" { try FileManager.default.copyItem(at: beat, to: copy) } else { try Data("no audio".utf8).write(to: copy) }
            if answer == "cancel" { plugin.documentPickerWasCancelled(picker) } else { plugin.documentPicker(picker, didPickDocumentsAt: [copy]) }
            await dismiss()
            var result = ""
            for _ in 0..<40 where result.isEmpty {
                try await Task.sleep(nanoseconds: 500_000_000)
                result = try await js("return window.picked")
            }
            let wanted = ["file": "My beat", "damaged": "decode_failed", "cancel": #"{"cancelled":true}"#][answer]!
            check("pickAudio, \(answer)", result.contains(wanted), String(result.prefix(120)))
            try? FileManager.default.removeItem(at: copy)
        }
        // Report 0f850e4a: the notes of a MIDI file go to the import page of a song. A place that takes only a sound says why not. The start of the file counts, not its name.
        let notes = Data([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xe0, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, 13, 0, 0x90, 60, 100, 0x83, 0x60, 0x80, 60, 0, 0, 0xff, 0x2f, 0])
        for (name, song, body, wanted) in [("Night.mid", true, notes, "1 note of Night.mid"), ("Night.m4a", true, notes, "1 note of Night.m4a"), ("Night.mid", false, notes, "midi_file"), ("Bad.mid", true, Data("only words".utf8), "not_midi")] {
            _ = try await js("""
                window.picked = '';
                Capacitor.Plugins.Studio.pickAudio({track: \(song)}).then(async r => {
                    const {file, name} = r.files[0], is = await cmd({cmd: 'bring.list', file}), made = await cmd({cmd: 'bring.notes', file});
                    window.picked = is.result.midi ? made.result.tracks[0].notes.length + ' note of ' + name : 'no MIDI file';
                }).catch(e => window.picked = e.code ?? String(e));
                return '';
                """)
            guard let picker = try await sheet(UIDocumentPickerViewController.self) else { return check("pickAudio opens the picker for notes", false) }
            let copy = folder.appendingPathComponent(name)
            try body.write(to: copy)
            plugin.documentPicker(picker, didPickDocumentsAt: [copy])
            await dismiss()
            var result = ""
            for _ in 0..<40 where result.isEmpty {
                try await Task.sleep(nanoseconds: 500_000_000)
                result = try await js("return window.picked")
            }
            check("pickAudio, \(name) for a \(song ? "song" : "sound")", result == wanted, String(result.prefix(120)))
            check("\(name) does not stay", !FileManager.default.fileExists(atPath: copy.path))
        }
        for end in ["mid", "midi", "kar"] { check("the iPhone offers .\(end) files", UTType(filenameExtension: end).map { type in StudioPlugin.notes.contains { type.conforms(to: $0) } } == true, UTType(filenameExtension: end)?.identifier ?? "") }
    }
    /// Waits until a system sheet is open. The first one takes many seconds on a cold simulator.
    func sheet<T: UIViewController>(_ type: T.Type) async throws -> T? {
        for _ in 0..<60 {
            if let open = plugin.bridge?.viewController?.presentedViewController as? T, !open.isBeingPresented { return open }
            try await Task.sleep(nanoseconds: 500_000_000)
        }
        return nil
    }
    func dismiss() async {
        guard let host = plugin.bridge?.viewController, host.presentedViewController != nil else { return }
        await withCheckedContinuation { done in host.dismiss(animated: false) { done.resume() } }
    }

    func js(_ body: String) async throws -> String {
        try await web.callAsyncJavaScript(body, arguments: [:], in: nil, contentWorld: .page) as? String ?? ""
    }
    func count(_ event: String) async throws -> Int { Int(try await js("return String(window.log.\(event).length)")) ?? 0 }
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

    nonisolated static func object(_ text: String) -> [String: Any] {
        (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any] ?? [:]
    }
    nonisolated private static func ok(_ reply: [String: Any]) -> Bool { reply["ok"] as? Bool == true }
    nonisolated private static func error(_ reply: [String: Any]) -> String { reply["error"] as? String ?? "" }
    /// The name of the sound file in a reply.
    nonisolated private static func clip(_ reply: [String: Any]) -> String? { (reply["result"] as? [String: Any])?["clip"] as? String }
    nonisolated private static func text(_ reply: [String: Any]) -> String { "\(reply["result"] ?? reply["error"] ?? "")" }
    nonisolated private static func track(_ id: String, _ more: [String: Any]) -> [String: Any] {
        ["id": id, "vol": 0.75, "pan": 0.5, "sound": NSNull()].merging(more) { _, new in new }
    }
    nonisolated private static func song(_ tracks: [[String: Any]], _ end: Double) -> [String: Any] {
        ["tracks": tracks, "end": end, "beat": 0.5, "beats": 4, "master": 0.75]
    }
    nonisolated private static func poll(_ engine: OpaquePointer) -> [String: Any] {
        guard let text = sc_poll(engine) else { return [:] }
        defer { sc_string_free(text) }
        return object(String(cString: text))
    }
    nonisolated private static func floats(_ url: URL) throws -> [Float] {
        try Data(contentsOf: url).withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
    }
    /// The 16-bit numbers of a sound of the core.
    nonisolated private static func shorts(_ url: URL) -> [Int16] {
        guard let data = try? Data(contentsOf: url), data.count > 44 else { return [] }
        return data.dropFirst(44).withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }
    }
    /// The memory of the app in bytes, as the iPhone counts it.
    nonisolated private static func memory() -> Int {
        var info = task_vm_info_data_t(), count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
        let code = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) } }
        return code == KERN_SUCCESS ? Int(info.phys_footprint) : 0
    }
    /// A song with a held voice, drums and bass, 48 kHz, stereo.
    nonisolated private static func band(_ seconds: Int) -> [Float] {
        var x = [Float](repeating: 0, count: seconds * 96_000), seed: UInt32 = 7
        // How loud each overtone of the voice is: two formants.
        let voice = (1...12).map { k in let f = 196 * Double(k), a = (f - 700) / 250, b = (f - 1_150) / 300; return 0.1 * (exp(-a * a) + 0.6 * exp(-b * b) + 0.1) }
        for i in 0..<(x.count / 2) {
            let t = Double(i) / 48_000, beat = t.truncatingRemainder(dividingBy: 0.5), off = (t + 0.25).truncatingRemainder(dividingBy: 0.5)
            let tone = 2 * Double.pi * 196 * (t + 0.0008 * sin(2 * Double.pi * 5.5 * t))
            var sung = 0.0
            if t.truncatingRemainder(dividingBy: 4) < 3 { for k in 0..<12 { sung += voice[k] * sin(tone * Double(k + 1)) } }
            let kick = sin(2 * Double.pi * (50 * beat + 4 * (1 - exp(-beat * 30)))) * exp(-beat * 12) * 0.4
            let bass = sin(2 * Double.pi * (t.truncatingRemainder(dividingBy: 2) < 1 ? 55 : 65.4) * t) * 0.2
            seed = seed &* 1_664_525 &+ 1_013_904_223
            let hat = (Double(seed) / Double(UInt32.max) - 0.5) * exp(-off * 40) * 0.3
            x[2 * i] = Float(sung + kick + bass + hat * 1.3)
            x[2 * i + 1] = Float(sung + kick + bass + hat * 0.7)
        }
        return x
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
