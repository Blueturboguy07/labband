// Test only, never merged. The smallest app that plays a sound and goes behind another app. Nothing of LabBand is in it.
import AVFoundation
import UIKit

var lines: FileHandle = {
    let file = (ProcessInfo.processInfo.environment["PICTURES"] ?? NSTemporaryDirectory()) + "/control-\(mode).txt"
    FileManager.default.createFile(atPath: file, contents: nil)
    return FileHandle(forWritingAtPath: file)!
}()
let lock = NSLock()
func now() -> Double { Date().timeIntervalSince1970 }
func write(_ text: String) { lock.withLock { lines.write(Data(String(format: "%.3f ", now()).appending(text + "\n").utf8)) } }
func say(_ text: String) { print(text); fflush(stdout); write(text) }
let mode = CommandLine.arguments.firstIndex(of: "-mode").map { CommandLine.arguments[$0 + 1] } ?? "none"
let trips = CommandLine.arguments.contains("-twice") ? 2 : 1

/// Numbers that several threads write. The lock is held for a moment only.
final class Numbers { var frames = 0, calls = 0, lastCall = 0.0, callGap = 0.0, mainBeats = 0, lastMain = 0.0, mainGap = 0.0, state = "?", left = 0.0, logGap = 0.0, lastLog = 0.0 }
let n = Numbers(), nLock = NSLock()
func called(_ frames: Int) { nLock.withLock { let t = now(); n.frames += frames; n.calls += 1; if n.lastCall > 0 { n.callGap = max(n.callGap, t - n.lastCall) }; n.lastCall = t } }

@main final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let c = UISceneConfiguration(name: nil, sessionRole: session.role); c.delegateClass = SceneDelegate.self; return c
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?, player: AVAudioPlayer?, engine: AVAudioEngine?, began = false
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        let window = UIWindow(windowScene: scene as! UIWindowScene)
        window.rootViewController = UIViewController(); window.rootViewController!.view.backgroundColor = .blue
        window.makeKeyAndVisible(); self.window = window
    }
    func sceneDidBecomeActive(_ scene: UIScene) {
        write("didBecomeActive")
        if began { return }
        began = true
        for name in [UIApplication.willResignActiveNotification, UIApplication.didEnterBackgroundNotification, UIApplication.willEnterForegroundNotification, AVAudioSession.interruptionNotification, AVAudioSession.routeChangeNotification, AVAudioSession.mediaServicesWereLostNotification, AVAudioSession.mediaServicesWereResetNotification] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { write("NOTICE \($0.name.rawValue) \($0.userInfo ?? [:])".replacingOccurrences(of: "\n", with: " ")) }
        }
        do { try sound() } catch { say("FAIL sound \(error)") }
        beat()
        Thread { self.log() }.start()
        Task { await self.go() }
    }
    private func sound() throws {
        if mode == "none" { return }
        let session = AVAudioSession.sharedInstance(), loud: Float = mode.contains("silent") ? 0 : 0.05
        try session.setCategory(.playback, mode: .default, options: mode.contains("mix") ? [.mixWithOthers] : [])
        try session.setActive(true)
        if mode.hasPrefix("player") {
            let file = FileManager.default.temporaryDirectory.appendingPathComponent("tone.wav")
            let format = AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 2)!, buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 48_000 * 120)!
            buffer.frameLength = buffer.frameCapacity
            for c in 0..<2 { for i in 0..<Int(buffer.frameLength) { buffer.floatChannelData![c][i] = loud * sin(Float(i % 48_000) * 440 * 2 * .pi / 48_000) } }
            do { try AVAudioFile(forWriting: file, settings: [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48_000, AVNumberOfChannelsKey: 2, AVLinearPCMBitDepthKey: 16]).write(from: buffer) }
            player = try AVAudioPlayer(contentsOf: file)
            say("player plays \(player!.play())")
        } else {
            let engine = AVAudioEngine(), format = AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 2)!
            var at = 0
            let source = AVAudioSourceNode(format: format) { _, _, frames, list in
                let list = UnsafeMutableAudioBufferListPointer(list)
                for i in 0..<Int(frames) { let v = loud * sin(Float(at % 48_000) * 440 * 2 * .pi / 48_000); at += 1; for b in list { b.mData!.assumingMemoryBound(to: Float.self)[i] = v } }
                called(Int(frames))
                return noErr
            }
            engine.attach(source); engine.connect(source, to: engine.mainMixerNode, format: format)
            try engine.start(); self.engine = engine
            say("engine runs \(engine.isRunning)")
        }
    }
    /// The place of the sound in seconds.
    private var place: Double { player?.currentTime ?? Double(n.frames) / 48_000 }
    private func beat() {
        let app = UIApplication.shared, t = now()
        nLock.withLock { n.mainBeats += 1; if n.lastMain > 0 { n.mainGap = max(n.mainGap, t - n.lastMain) }; n.lastMain = t; n.state = ["active", "inactive", "background"][app.applicationState.rawValue]; n.left = app.applicationState == .background ? app.backgroundTimeRemaining : -1 }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.beat() }
    }
    private func log() {
        while true {
            let t = now(), p = place
            let text = nLock.withLock { if n.lastLog > 0 { n.logGap = max(n.logGap, t - n.lastLog) }; n.lastLog = t; return String(format: "place %.2f calls %d callAgo %.2f mainAgo %.2f %@ left %.1f", p, n.calls, n.lastCall > 0 ? t - n.lastCall : -1, t - n.lastMain, n.state, min(n.left, 9999)) }
            write(text)
            Thread.sleep(forTimeInterval: 0.1)
        }
    }
    @MainActor private func go() async {
        let app = UIApplication.shared
        for trip in 1...trips {
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            say("AWAY")
            for _ in 0..<1200 where app.applicationState != .background { try? await Task.sleep(nanoseconds: 50_000_000) }
            let from = place, went = now(), beats = nLock.withLock { n.callGap = 0; n.mainGap = 0; n.logGap = 0; return n.mainBeats }
            while app.applicationState == .background { try? await Task.sleep(nanoseconds: 50_000_000) }
            let text = nLock.withLock { String(format: "TRIP control %@ %d: away %.1f s, sound moved %.1f s, longest quiet time: log thread %.2f, main thread %.2f, sound thread %.2f, main beats %d", mode, trip, now() - went, place - from, n.logGap, n.mainGap, n.callGap, n.mainBeats - beats) }
            say(text)
        }
        say("END")
        try? await Task.sleep(nanoseconds: 1_500_000_000)
        exit(0)
    }
}
