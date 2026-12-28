#if DEBUG
import AVFoundation
import Capacitor
import UIKit

/// Debug only: a camera for the simulator. A moving bar, and each 2 s one white picture.
final class DrawnCamera: FilmSource {
    let pictures = DispatchQueue(label: "camera.pictures", qos: .userInitiated)
    var onPicture: ((CMSampleBuffer, CMTime) -> Void)?
    var onLost: ((String) -> Void)?
    let layer = CALayer()
    private(set) var facing = Facing.front
    var both: Bool { true }
    var flash: Bool { facing == .back }
    private var timer: DispatchSourceTimer?
    /// ms on the host clock of the white pictures (`pictures` only).
    private(set) var flashes: [Double] = []
    private var number = 0

    init() { layer.contentsGravity = .resizeAspectFill }
    func use(_ wanted: Facing) throws { facing = wanted }
    func light(_ on: Bool) -> Bool { on && flash }
    func start() throws {
        guard timer == nil else { return }
        let timer = DispatchSource.makeTimerSource(queue: pictures)
        timer.schedule(deadline: .now(), repeating: 1.0 / 30, leeway: .milliseconds(1))
        timer.setEventHandler { [weak self] in self?.draw() }
        self.timer = timer
        timer.resume()
    }
    func stop() { timer?.cancel(); timer = nil }

    private func draw() {
        number += 1
        let white = number % 60 == 0, picture = DrawnPicture.make(number, white: white), time = CMClockGetTime(CMClockGetHostTimeClock())
        if white { flashes.append(Clock.ms(time)) }
        onPicture?(DrawnPicture.sample(picture, time), time)
        let image = DrawnPicture.image(picture)
        DispatchQueue.main.async {
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            self.layer.contents = image
            CATransaction.commit()
        }
    }
}

/// Video Mix: made films, then the plugin with the drawn camera over JavaScript. scripts/ios-simulator-test.sh takes a picture at each line `PICTURE`.
extension SelfTest {
    /// The state of the audio session. The camera must not change it.
    private var session: String {
        let s = AVAudioSession.sharedInstance()
        return "\(s.category.rawValue) \(s.mode.rawValue) \(s.categoryOptions.rawValue), \(s.sampleRate) Hz, \(s.ioBufferDuration), \(s.currentRoute.outputs.map { $0.uid })"
    }
    private func picture(_ name: String) async throws {
        try await Task.sleep(nanoseconds: 1_000_000_000)
        print("PICTURE \(name)")
        fflush(stdout)
        try await Task.sleep(nanoseconds: 4_000_000_000)
    }

    func video() async throws {
        let made = folder.appendingPathComponent("films")
        try FileManager.default.createDirectory(at: made, withIntermediateDirectories: true)
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
            DispatchQueue.global().async {
                do {
                    try FilmTest.run(in: made) { name, ok, detail in DispatchQueue.main.sync { self.check(name, ok, detail) } }
                    done.resume()
                } catch { done.resume(throwing: error) }
            }
        }
        // The real session of the camera, without a camera: it must leave the sound alone.
        nonisolated(unsafe) let phone = PhoneCamera()
        let quiet = session
        check("the camera has no way to the sound session", !phone.session.automaticallyConfiguresApplicationAudioSession && phone.session.inputs.isEmpty)
        await withCheckedContinuation { done in DispatchQueue.global().async { try? phone.start(); phone.stop(); done.resume() } }
        check("the sound session after a start of the camera session", session == quiet, session)
        try await plugged()
    }

    private func plugged() async throws {
        let before = session, streams = try await count("stream")
        _ = try await js("""
            window.cam = Capacitor.Plugins.Camera; window.seen = {progress: [], ended: []};
            for (const e of ['progress', 'ended']) await cam.addListener(e, d => window.seen[e].push(d));
            window.t = async (name, o) => { try { return JSON.stringify(await cam[name](o) ?? {}) } catch (e) { return e.code } };
            document.head.insertAdjacentHTML('beforeend', `<meta name="viewport" content="width=device-width, viewport-fit=cover, user-scalable=no"><style>
              body { margin: 0; background: transparent; font: 15px -apple-system; color: #fff } b { position: fixed; display: grid; place-items: center; border-radius: 99px; background: #0008 }
              video { position: fixed; left: 0; top: 0; width: 100vw; height: 178vw; object-fit: cover; border-radius: 24px; background: #000 }</style>`);
            return '';
            """)
        func call(_ name: String, _ options: String = "{}") async throws -> [String: Any] {
            let text = try await js("return t('\(name)', \(options))")
            return text.hasPrefix("{") ? Self.object(text) : ["code": text]
        }
        var r = try await call("record", "{maxSeconds: 5}")
        check("no film without a camera", r["code"] as? String == "not_open", "\(r)")
        r = try await call("permission", "{ask: true}")
        check("permission", r["camera"] as? String == "granted", "\(r)")
        // The new viewport needs some time. Before that the page is 980 px wide, and the picture would be too large.
        let width = try await js("for (let i = 0; innerWidth > 600 && i < 100; i++) await new Promise(r => setTimeout(r, 50)); return String(innerWidth)")
        check("the page has the width of the phone", (Int(width) ?? 980) <= 600, width)
        let place = "{x: 0, y: 80, w: innerWidth, h: innerWidth * 16 / 9, radius: 24}"
        r = try await call("open", "{facing: 'front', place: \(place)}")
        check("open", r["facing"] as? String == "front" && r["both"] as? Bool == true && r["flash"] as? Bool == false, "\(r)")
        // Buttons at the places of BandLab: the page lies over the picture.
        _ = try await js("""
            document.body.innerHTML = ['15,23,48,X', '339,23,48,F', '339,78,48,C', '339,132,48,H', '339,186,48,FX'].map(b => { const [x, y, w, t] = b.split(',');
              return `<b style="left:${x}px;top:${+y + 40}px;width:${w}px;height:${w}px">${t}</b>` }).join('') + '<b style="left:168px;top:684px;width:64px;height:64px;background:#F12C18">3</b>';
            return '';
            """)
        try await picture("camera")
        r = try await call("flip")
        check("flip", r["facing"] as? String == "back" && r["flash"] as? Bool == true, "\(r)")
        r = try await call("flash", "{on: true}")
        check("flash", r["on"] as? Bool == true, "\(r)")

        // The page: record, countdown, mark, sound, stop. The click is where the film is white.
        r = try await call("record", "{maxSeconds: 190}")
        let first = r["firstMs"] as? Double ?? 0
        check("record", abs(Clock.nowMs - first) < 2000, "first picture \(String(format: "%.0f", Clock.nowMs - first)) ms ago")
        r = try await call("flip")
        check("no flip in a film", r["code"] as? String == "busy", "\(r)")
        try await Task.sleep(nanoseconds: 3_000_000_000)
        r = try await call("mark")
        let zero = r["nowMs"] as? Double ?? 0
        check("mark is on the host clock", abs(Clock.nowMs - zero) < 500)
        try await Task.sleep(nanoseconds: 5_000_000_000)
        r = try await call("stop", "{discard: false}")
        let film = r["film"] as? [String: Any] ?? [:], path = film["path"] as? String ?? "", again = try await call("stop", "{discard: false}")
        check("stop, two times", film["firstMs"] as? Double == first && film["width"] as? Int == 720 && film["height"] as? Int == 1280
              && (film["seconds"] as? Double ?? 0) > 7.5 && (again["film"] as? [String: Any])?["path"] as? String == path, "\(film)")
        let source = plugin.camera?.source as? DrawnCamera
        let flash = source?.pictures.sync { source?.flashes.first { $0 > zero + 500 } } ?? 0
        check("sound session with an open camera", session == before, session)

        let wav = plugin.audio.projectURL.appendingPathComponent("mix.wav"), cut = zero - first
        try FilmTest.click(wav, seconds: 4, at: (flash - zero) / 1000)
        r = try await call("join", "{film: '\(path)', cutMs: \(cut), sound: '\(wav.path)', name: 'My video'}")
        let video = r["path"] as? String ?? "", parts = try await js("return JSON.stringify(seen.progress.map(p => p.part))")
        check("join over JavaScript", r["seconds"] as? Double == 4 && video.hasSuffix("/project/video/My video.mp4") && parts.contains("1]"), "\(r), progress \(parts)")
        let seen = try FilmTest.look(URL(fileURLWithPath: video))
        check("the camera and the click are together", seen.click > 0 && abs(seen.white - seen.click) < 40,
              String(format: "picture %.1f ms, sound %.1f ms, error %.1f ms; %d pictures, %.0f x %.0f, %.3f s, ", seen.white, seen.click, seen.white - seen.click, seen.pictures, seen.size.width, seen.size.height, seen.end) + seen.tracks)

        _ = try await js("window.late = t('join', {film: '\(path)', cutMs: 0, sound: '\(wav.path)', name: 'Late'}); cam.cancel(); window.end = await late; return ''")
        let end = try await js("return window.end")
        check("cancel", end == "cancelled" && !FileManager.default.fileExists(atPath: plugin.audio.projectURL.path + "/video/Late.mp4"), end)
        for (name, options, code) in [("join", "{film: '/etc/hosts', cutMs: 0, sound: '\(wav.path)', name: 'a'}", "not_found"), ("save", "{path: '\(wav.path)'}", "not_found"),
                                      ("share", "{path: '../mix.wav'}", "not_found"), ("join", "{film: '\(path)', cutMs: 99999, sound: '\(wav.path)', name: 'a'}", "bad_time")] {
            r = try await call(name, options)
            check("\(name) refuses with \(code)", r["code"] as? String == code, "\(r)")
        }

        // The film ends without the page: a limit, then the background.
        _ = try await call("record", "{maxSeconds: 1}")
        try await Task.sleep(nanoseconds: 2_500_000_000)
        r = Self.object(try await js("return JSON.stringify(seen.ended.at(-1) ?? {})"))
        let short = r["film"] as? [String: Any]
        check("the limit ends a film", r["reason"] as? String == "limit" && abs((short?["seconds"] as? Double ?? 0) - 1) < 0.2, "\(r)")
        _ = try await call("record", "{maxSeconds: 190}")
        try await Task.sleep(nanoseconds: 1_500_000_000)
        NotificationCenter.default.post(name: UIApplication.didEnterBackgroundNotification, object: nil)
        try await Task.sleep(nanoseconds: 1_500_000_000)
        r = Self.object(try await js("return JSON.stringify(seen.ended.at(-1) ?? {})"))
        let kept = (try await call("stop", "{discard: false}"))["film"] as? [String: Any]
        check("the background ends a film and keeps it", r["reason"] as? String == "background" && kept != nil && kept?["path"] as? String == (r["film"] as? [String: Any])?["path"] as? String, "\(r)")
        r = try await call("stop", "{discard: true}")
        check("discard", r["film"] is NSNull && !FileManager.default.fileExists(atPath: kept?["path"] as? String ?? "/"), "\(r)")
        NotificationCenter.default.post(name: UIApplication.didBecomeActiveNotification, object: nil)
        try await Task.sleep(nanoseconds: 1_500_000_000)
        r = try await call("record", "{maxSeconds: 190}")
        check("the camera is back after the background", r["firstMs"] is Double, "\(r)")
        r = try await call("close")
        let files = try FileManager.default.contentsOfDirectory(atPath: plugin.audio.projectURL.path + "/video").sorted()
        check("close drops the film that runs", files.count == 3, "\(files)") // film, short film, video
        check("the web view is not transparent any more", web.isOpaque && plugin.camera?.source == nil)

        // The edit page: a muted film from the project folder.
        _ = try await js("""
            document.body.style.background = '#000';
            document.body.innerHTML = '<video muted playsinline></video>' + ['15,23,48,X', '339,23,48,S', '339,78,48,D', '339,132,48,FX', '339,186,48,V'].map(b => { const [x, y, w, t] = b.split(',');
              return `<b style="left:${x}px;top:${+y + 40}px;width:${w}px;height:${w}px">${t}</b>` }).join('');
            window.v = document.querySelector('video'); v.src = Capacitor.convertFileSrc('\(path)'); v.currentTime = \(cut / 1000); window.played = 'waits';
            v.play().then(() => window.played = 'plays', e => window.played = String(e)); return '';
            """)
        // A loaded runner needs more than 10 s for the first picture of the film (run 52270682820).
        let asked = Date()
        for _ in 0..<240 {
            if try await js("return v.currentTime > \(cut / 1000 + 0.5) ? 'yes' : ''") == "yes" { break }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        let shown = try await js("return `${played}, ${v.videoWidth} x ${v.videoHeight}, at ${v.currentTime.toFixed(2)} s, error ${v.error && v.error.message}`")
        let moved = try await js("return v.currentTime > \(cut / 1000 + 0.5) ? 'yes' : ''")
        check("the edit page plays the film", shown.hasPrefix("plays, 720 x 1280") && moved == "yes",
              "\(shown), from \(String(format: "%.2f", cut / 1000)) s, after \(String(format: "%.1f", -asked.timeIntervalSinceNow)) s")
        _ = try await js("v.pause(); v.currentTime = \(cut / 1000 + 1); return ''")
        // The picture of the simulator comes after the seek, and a loaded runner paints late.
        for _ in 0..<40 {
            if try await js("return v.seeking ? '' : 'yes'") == "yes" { break }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        try await Task.sleep(nanoseconds: 3_000_000_000)
        try await picture("edit")
        check("sound session after the film", session == before, session)
        check("the sound stream never stopped", try await count("stream") == streams + 2, try await js("return JSON.stringify(log.stream.slice(\(streams)))")) // our two notices of the background

        _ = try await js("window.shared = ''; t('share', {path: '\(video)'}).then(r => window.shared = r); return ''")
        check("share opens the sheet", try await sheet(UIActivityViewController.self) != nil, try await js("return shared"))
        try await Task.sleep(nanoseconds: 3_000_000_000) // the sheet slides up late on a loaded runner
        try await picture("share")
        await dismiss()
        // The script gives the permission before the test, and it looks for the file in the photos.
        let size = (try? FileManager.default.attributesOfItem(atPath: video)[.size] as? Int) ?? 0
        r = CommandLine.arguments.contains("-photos") ? try await call("save", "{path: '\(video)'}") : [:]
        check("save", r["code"] == nil, "\(r)")
        print("SAVED \(size)")
        _ = try await call("drop", "{paths: ['\(path)']}")
        let one = try FileManager.default.contentsOfDirectory(atPath: plugin.audio.projectURL.path + "/video").count
        _ = try await call("drop")
        let none = try FileManager.default.contentsOfDirectory(atPath: plugin.audio.projectURL.path + "/video").count
        check("drop", one == 2 && none == 0, "\(one), \(none)")
    }
}
#endif
