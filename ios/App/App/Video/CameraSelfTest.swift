#if DEBUG
import AVFoundation
import Capacitor
import PhotosUI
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
                    let check: FilmTest.Check = { name, ok, detail in DispatchQueue.main.sync { self.check(name, ok, detail) } }
                    try FilmTest.run(in: made, check)
                    try ImportTest.run(in: made, check)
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
            window.cam = Capacitor.Plugins.Camera; window.seen = {progress: [], ended: [], picked: []};
            for (const e of ['progress', 'ended', 'picked']) await cam.addListener(e, d => window.seen[e].push(d));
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
        let flash = source?.pictures.sync { source?.flashes.first { $0 >= zero } } ?? 0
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

        try await pick(before, URL(fileURLWithPath: wav.path), call)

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
        check("the sound stream never stopped", try await count("stream") == streams + 4, try await js("return JSON.stringify(log.stream.slice(\(streams)))")) // our four notices of the background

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

extension SelfTest {
    /// The picker of the phone opens. Then the test gives a film in place of the user, and a PNG lies on it.
    private func pick(_ before: String, _ wav: URL, _ call: (String, String) async throws -> [String: Any]) async throws {
        let place = plugin.audio.projectURL.path + "/video", old = try FileManager.default.contentsOfDirectory(atPath: place).sorted()
        func ask() async throws -> PHPickerViewController? {
            _ = try await js("window.chosen = ''; seen.picked = []; seen.progress = []; t('pickFilm', {maxSeconds: 180}).then(r => window.chosen = r); return ''")
            return try await sheet(PHPickerViewController.self)
        }
        func answer() async throws -> [String: Any] {
            let text = try await js("for (let i = 0; !chosen && i < 1200; i++) await new Promise(r => setTimeout(r, 50)); return chosen")
            return text.hasPrefix("{") ? Self.object(text) : ["code": text]
        }
        guard let picker = try await ask() else { return check("pickFilm opens the picker", false, try await js("return chosen")) }
        try await picture("picker")
        var r = try await call("pickFilm", "{maxSeconds: 180}")
        check("a second picker", r["code"] as? String == "busy", "\(r)")
        plugin.camera?.picker(picker, didFinishPicking: [])
        r = try await answer()
        let quiet = try await js("return String(seen.picked.length)")
        check("a closed picker", r["cancelled"] as? Bool == true && quiet == "0", "\(r)")
        for _ in 0..<40 where plugin.bridge?.viewController?.presentedViewController != nil { try await Task.sleep(nanoseconds: 250_000_000) }
        check("the picker goes away", plugin.bridge?.viewController?.presentedViewController == nil)
        check("sound session after the picker", session == before, session)

        let source = folder.appendingPathComponent("My holiday.mp4")
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
            DispatchQueue.global().async { do { try ImportTest.film(source, .init(width: 1920, height: 1080, turn: 90)); done.resume() } catch { done.resume(throwing: error) } }
        }
        func choose(_ url: URL, _ then: () async throws -> Void = {}) async throws -> [String: Any] {
            guard try await ask() != nil else { return ["code": "no picker"] }
            await dismiss()
            let item = NSItemProvider(contentsOf: url)
            item?.suggestedName = url.deletingPathExtension().lastPathComponent // the picker gives the name, a plain provider does not
            plugin.camera?.chosen(item)
            try await then()
            return try await answer()
        }
        r = try await choose(source)
        let film = r["film"] as? [String: Any] ?? [:], sound = r["sound"] as? [String: Any] ?? [:], path = film["path"] as? String ?? ""
        let events = try await js("return `${seen.picked.length} ${JSON.stringify(seen.progress.map(p => +p.part.toFixed(2)))}`")
        check("pickFilm gives the film and its sound", film["width"] as? Int == 720 && film["height"] as? Int == 1280 && abs((film["seconds"] as? Double ?? 0) - 2) < 0.05 && film["firstMs"] is NSNull && r["cut"] as? Bool == false
              && r["name"] as? String == "My holiday" && sound["rate"] as? Double == 48_000 && sound["channels"] as? Int == 2 && (sound["path"] as? String ?? "").hasPrefix(place) && events.hasPrefix("1 [") && events.hasSuffix(",1]"), "\(r), events \(events)")
        check("sound session after an import", session == before, session)

        // The app goes away in the work and comes back: new pictures begin again.
        let png = ImportTest.png(720, 1280).base64EncodedString(), list = "[{png: '\(png)', x: 0.5, y: 0.5, w: 1, h: 1}]"
        _ = try await js("window.made = ''; t('join', {film: '\(path)', cutMs: 0, sound: '\(wav.path)', name: 'With text', overlays: \(list)}).then(r => window.made = r); return ''")
        try await Task.sleep(nanoseconds: 100_000_000)
        NotificationCenter.default.post(name: UIApplication.didEnterBackgroundNotification, object: nil)
        try await Task.sleep(nanoseconds: 1_500_000_000)
        let away = try await js("return made")
        NotificationCenter.default.post(name: UIApplication.didBecomeActiveNotification, object: nil)
        let made = try await js("for (let i = 0; !made && i < 1200; i++) await new Promise(r => setTimeout(r, 50)); return made")
        let video = Self.object(made)["path"] as? String ?? "", seen = try FilmTest.look(URL(fileURLWithPath: video))
        check("a join with a PNG over JavaScript, the app goes away and returns", seen.size == CGSize(width: 720, height: 1280) && abs(seen.end - 4) < 0.05 && away.isEmpty, "\(made), away: '\(away)', \(seen.pictures) pictures, \(seen.end) s")
        r = try await call("join", "{film: '\(path)', cutMs: 0, sound: '\(wav.path)', name: 'Bad', overlays: [{png: '\(png)', x: 0.2, y: 0.5, w: 1, h: 1}]}")
        check("a PNG at another place", r["code"] as? String == "encode_failed", "\(r)")
        _ = try await js("window.late = t('join', {film: '\(path)', cutMs: 0, sound: '\(wav.path)', name: 'Late', overlays: \(list)}); await new Promise(r => setTimeout(r, 150)); window.asked = Date.now(); cam.cancel(); window.end = await late; window.asked = Date.now() - asked; return ''")
        let end = try await js("return `${end} ${asked}`").split(separator: " ")
        check("cancel with a PNG", end.first == "cancelled" && (Int(end.last ?? "") ?? 9999) < 1000, "\(end.joined(separator: " ")) ms")

        r = try await choose(source) { _ = try await js("cam.cancel(); return ''") }
        check("cancel in an import", r["code"] as? String == "cancelled", "\(r)")
        let text = folder.appendingPathComponent("no film.mp4")
        try Data("this is not a film".utf8).write(to: text)
        r = try await choose(text)
        check("a file that is no film", r["code"] as? String == "film_unread", "\(r)")
        _ = try await call("drop", "{paths: ['\(path)', '\(sound["path"] as? String ?? "")', '\(video)']}")
        let left = try FileManager.default.contentsOfDirectory(atPath: place).sorted()
        check("the import leaves nothing", left == old, "\(left)")
    }
}

/// Launch argument `-page-test`: goes through Video Mix on the real web page, with the drawn camera and silence as the microphone.
/// The page hears that this phone is signed in and that publik is not reachable: the test talks to nobody. Its files are in a new folder.
final class PageTestController: StudioViewController {
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("pagetest-\(UUID().uuidString)")
    private var project: URL { folder.appendingPathComponent("project") }
    private var passed = 0, failed = 0, begun = false
    /// `back` and `front`: where the phone put this app.
    private var trips: [String] = []

    override func makeStudio() -> StudioPlugin {
        let audio = StudioAudio(projectURL: project)
        audio.outputOnly = true
        return StudioPlugin(audio: audio)
    }

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        // A project with a click on each beat, and no questions of the first start.
        let files = project.appendingPathComponent("files"), date = Int(Date().timeIntervalSince1970 * 1000)
        try? FileManager.default.createDirectory(at: files, withIntermediateDirectories: true)
        for (name, text) in [
            ("shelf.json", #"{"favs":[],"presets":[],"recentFx":[],"favFx":[],"extra":{"warned":1,"moved":1,"feedback":1},"verbs":4}"#),
            ("library.json", #"[{"id":"p1","name":"Night Drive","date":\#(date),"made":\#(date),"revs":[{"id":"r1","date":\#(date)}],"tracks":1,"seconds":20,"tempo":120,"key":"-"},{"id":"p2","name":"Long Road","date":\#(date),"made":\#(date),"revs":[{"id":"r2","date":\#(date)}],"tracks":1,"seconds":20,"tempo":120,"key":"-"}]"#),
            ("song-r1.json", #"{"verbs":4,"tracks":[{"id":"a","name":"Beat","kind":"voice","color":1,"muted":false,"solo":false,"vol":0.7079,"pan":0.5,"fx":null,"collapsed":false,"frozen":false,"regions":[{"id":"r","start":0,"dur":2,"len":2,"offset":0,"wave":"silent","clip":"click:120|4|1|Side-stick","loop":10}]}],"tempo":120,"beats":4,"note":4,"key":"-","master":0.7079,"cycle":false,"cycleFrom":0,"cycleTo":1}"#),
            // Four clicks from 8 s on, and nothing before them: the clicks in a video tell which part of the track is in it.
            ("song-r2.json", #"{"verbs":4,"tracks":[{"id":"a","name":"Beat","kind":"voice","color":1,"muted":false,"solo":false,"vol":0.7079,"pan":0.5,"fx":null,"collapsed":false,"frozen":false,"regions":[{"id":"r","start":8,"dur":2,"len":2,"offset":0,"wave":"silent","clip":"click:120|4|1|Side-stick"},{"id":"s","start":18,"dur":2,"len":2,"offset":0,"wave":"silent","clip":"click:120|4|1|Side-stick"}]}],"tempo":120,"beats":4,"note":4,"key":"-","master":0.7079,"cycle":false,"cycleFrom":0,"cycleTo":1}"#),
        ] { try? Data(text.utf8).write(to: files.appendingPathComponent(name)) }
        webView?.configuration.userContentController.addUserScript(WKUserScript(source: """
            { const real = Capacitor.nativePromise.bind(Capacitor), me = JSON.stringify({key: 'pk_offline_test', installId: 'test', embedUrl: null, claimed: true});
              Capacitor.nativePromise = async (plugin, method, o) => {
                if (plugin === 'CapacitorHttp') throw new Error('offline');
                if (plugin === 'Publik' && (method === 'read' || method === 'write')) return o.name === 'install' ? {value: me} : {};
                if (method === 'join') window.cut = o.cutMs;
                const r = await real(plugin, method, o);
                if (plugin === 'Camera' && (method === 'record' || method === 'mark' || method === 'stop') || plugin === 'Studio' && r.reply?.includes('"clip"'))
                  (window.replies ||= []).push(`${plugin}.${method} ${JSON.stringify(r.film ? {...r.film, path: undefined} : r).slice(0, 200)}`);
                return plugin === 'Studio' && method === 'start' ? {...r, mic: true} : r;
              } }
            // Only a control that a finger can reach: a page behind the tool page can hold the same words.
            window.at = name => [...document.querySelectorAll('button, [role=slider]')].find(e => { if (e.disabled || !(e.getAttribute('aria-label') || e.textContent).trim().startsWith(name)) return false
              let q = e.getBoundingClientRect(); if (q.right > innerWidth) { e.scrollIntoView({ inline: 'center', block: 'nearest' }); q = e.getBoundingClientRect() }
              const t = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2); return q.width && t && (e.contains(t) || t.contains(e)) });
            // Fingers on the page. `steps`: the places of all fingers, one list after the other. The first one touches, the last one lets go.
            window.fingers = async steps => {
              const wait = () => new Promise(r => setTimeout(r, 40)), on = [];
              const send = (type, i, [x, y]) => (on[i] ||= document.elementFromPoint(x, y)).dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, composed: true,
                pointerId: 71 + i, pointerType: 'touch', isPrimary: !i, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y}));
              for (const [i, p] of steps[0].entries()) { send('pointerdown', i, p); await wait() }
              for (const step of steps) { step.forEach((p, i) => send('pointermove', i, p)); await wait() }
              steps.at(-1).forEach((p, i) => send('pointerup', i, p)); await wait() };
            // Each jump of the film on the edit page (s on the clock of the page), and what else its player says.
            window.jumps = []; window.said = []; { let at = 0;
              for (const name of ['loadstart', 'loadedmetadata', 'canplay', 'emptied', 'error', 'waiting', 'stalled', 'playing', 'pause', 'timeupdate', 'seeking', 'seeked']) document.addEventListener(name, ({target: v}) => {
                if (!v.matches?.('video.vm-film')) return;
                const now = performance.now() / 1000, open = jumps.find(j => !j.end);
                if (name === 'timeupdate') { if (!v.seeking) at = v.currentTime; return }
                if (name === 'seeking' || name === 'seeked' || name === 'emptied') { if (open) { open.end = now; open.how = name } }
                if (name === 'seeking') jumps.push({at: now, from: at, to: v.currentTime}); else if (name !== 'seeked') said.push(`${now.toFixed(2)} ${name}`);
              }, true) }
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !begun else { return }
        begun = true
        Task {
            do { try await run() } catch {
                check("the test ran to its end", false, "\(error)")
                await replies()
                try? await picture("99-stopped")
            }
            try? FileManager.default.removeItem(at: folder)
            print("PAGETEST \(failed == 0 ? "PASS" : "FAIL"): \(passed) passed, \(failed) failed")
            fflush(stdout)
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            exit(failed == 0 ? 0 : 1)
        }
    }

    private struct Late: Error { let what: String }
    private func check(_ name: String, _ ok: Bool, _ detail: String = "") {
        if ok { passed += 1 } else { failed += 1 }
        print("\(ok ? "ok  " : "FAIL") page: \(name)\(detail.isEmpty ? "" : ": \(detail)")")
        fflush(stdout)
    }
    /// What the camera and the microphone said about the take.
    private func replies() async { print("PAGETEST replies \((try? await js("return (window.replies || []).join(' | ')")) ?? "")") }
    private func js(_ body: String) async throws -> String { try await webView!.callAsyncJavaScript(body, arguments: [:], in: nil, contentWorld: .page) as? String ?? "" }
    private func until(_ what: String, _ test: String, _ seconds: Double = 60) async throws {
        let end = Date() + seconds
        while Date() < end {
            if (try? await js("return \(test) ? 'yes' : ''")) == "yes" { return }
            try await Task.sleep(nanoseconds: 200_000_000)
        }
        throw Late(what: what)
    }
    private func sees(_ name: String) async throws { try await until(name, "at('\(name)')") }
    /// `part`: the place on a slider.
    private func tap(_ name: String, _ part: Double = 0.5) async throws {
        try await sees(name)
        _ = try await js("const e = at('\(name)'), q = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, clientX: q.x + q.width * \(part), clientY: q.y + q.height / 2})); return ''")
        try await Task.sleep(nanoseconds: 700_000_000)
    }
    private func back() async throws {
        _ = try await js("window.studioBack(); return ''")
        try await Task.sleep(nanoseconds: 700_000_000)
    }
    private func picture(_ name: String) async throws {
        try await Task.sleep(nanoseconds: 700_000_000)
        print("PICTURE page-\(name)")
        fflush(stdout)
        try await Task.sleep(nanoseconds: 3_000_000_000)
    }

    private func run() async throws {
        // The page is not loaded yet when the app appears, and before that nothing in it answers.
        try await sees("Produce")
        // Where the sound of the core is.
        _ = try await js("await Capacitor.Plugins.Studio.addListener('live', d => { window.live = JSON.parse(d.json) }); return ''")
        try await tap("Produce")
        try await tap("Video Mix")
        try await until("the first sheet", "document.body.innerText.includes('Make your music more discoverable')")
        try await picture("03-first")
        try await back()
        try await sees("Record")
        try await picture("04-camera")
        try await tap("Change Camera")
        try await tap("Open FX")
        try await tap("Soul")
        try await picture("07-fx-chosen")
        try await back()
        try await tap("Add Track")
        try await picture("08-pick")
        try await tap("Night Drive")
        try await tap("Done")
        try await sees("Remove Track")
        try await picture("09-track")
        try await tap("Record")
        try await sees("Stop")
        try await picture("11-record")
        try await until("5 s", "/0:(0[5-9]|[1-5][0-9]) \\/ 3:00/.test(document.body.innerText)")
        try await tap("Stop")
        try await sees("Download")
        await replies()
        try await plays("the film plays on the edit page", "720 x 1280")
        try await picture("12-edit")
        try await away()
        try await tap("Change Volume")
        try await tap("Track", 0.98)
        try await picture("15-volume")
        try await tap("Done")
        if let video = try await download("13-saved") {
            let seen = try FilmTest.look(video)
            // A slow simulator draws fewer pictures, and its encoder loses some (45 of 157 were left). No other picture may be missing, in the film or in the video.
            let film = try files().first { $0.hasPrefix("film-") }.map { try FilmTest.look(videos.appendingPathComponent($0)).times } ?? []
            let came = (bridge?.plugin(withName: "Camera") as? CameraPlugin)?.came ?? (all: 0, lost: 0), cut = Double(try await js("return String(window.cut)")) ?? -1
            let from = film.last { $0 <= cut } ?? 0, part = film.filter { $0 >= from && $0 < cut + seen.end * 1000 }.count
            check("the film has each picture that the encoder took", film.count > 20 && film.count + came.lost == came.all, "\(came.all) came, \(came.lost) lost by the encoder, \(film.count) in the film")
            check("the video", seen.size == CGSize(width: 720, height: 1280) && seen.kinds == "AAC 48000 Hz 2 ch" && seen.codec == "H.264" && seen.end > 4.8 && seen.pictures > 20 && abs(seen.pictures - part) <= 1, "\(video.lastPathComponent): \(seen.pictures) pictures (\(part) in this part of the film), \(seen.end) s, \(seen.tracks), \(seen.codec), \(seen.kinds)")
            let raw = try BeatDecoder.decode(video)
            let bytes = try Data(contentsOf: raw.url), second = Int(raw.rate) * raw.channels
            try? FileManager.default.removeItem(at: raw.url)
            let all = bytes.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
            let loud = stride(from: 0, to: all.count - second, by: second).map { all[$0..<$0 + second].reduce(0) { max($0, abs($1)) } }
            check("the track is in the whole video", !loud.isEmpty && loud.allSatisfy { $0 > 0.02 }, "loudest sample of each second: \(loud)")
        } else { check("the video", false, "no file") }
        try await discard("18-discard")
        try await imported()
        try await discard("29-discard")
        try await tap("Close")
        try await sees("Video Mix")
        try await picture("19-closed")
        let rest = files(), clips = (try? FileManager.default.contentsOfDirectory(atPath: project.appendingPathComponent("clips").path)) ?? []
        check("nothing is left", rest.isEmpty && clips.isEmpty && webView!.isOpaque, "\(rest) \(clips)")
    }

    private var videos: URL { project.appendingPathComponent("video") }
    private func files() -> [String] { (try? FileManager.default.contentsOfDirectory(atPath: videos.path).sorted()) ?? [] }

    /// Presses Download. Gives the video that is in the photos then.
    private func download(_ name: String) async throws -> URL? {
        let told = "document.body.innerText.includes('Video saved to your photos')"
        try await until("the old message goes away", "!\(told)")
        try await tap("Download")
        try await until("the message about the saved video", told, 120)
        try await picture(name)
        return files().first { $0.hasPrefix("LabBand") }.map { videos.appendingPathComponent($0) }
    }

    private func discard(_ name: String) async throws {
        try await back()
        try await picture(name)
        let had = files()
        try await tap("Discard")
        try await sees("Record")
        for _ in 0..<40 where !files().isEmpty { try await Task.sleep(nanoseconds: 250_000_000) }
        check("Discard leaves no film file", !had.isEmpty && files().isEmpty, "before \(had), after \(files())")
    }

    /// Looks at the film each 0.5 s, until it moved in more than 6 of 11 looks in a row, but not longer than 30 s. A slow simulator jumps for more than a second, and `paused` is false in that time.
    /// The log has each look and each jump: a jump without an end is a player that hangs, many jumps are a page that chases the sound.
    private func plays(_ name: String, _ size: String) async throws {
        // A film that hangs ends this wait, and the looks tell why.
        try? await until("the film starts", "(v => v && v.currentTime > 0.5 && v.readyState > 1 && !v.paused && !v.seeking)(document.querySelector('video.vm-film'))")
        let text = try await js("""
            const film = () => document.querySelector('video.vm-film'), all = [], clock = () => performance.now() / 1000, began = clock(); let moves = 0;
            while (clock() - began < 30) {
              const v = film(); if (v) all.push([clock().toFixed(2), v.currentTime.toFixed(2), +v.seeking, v.readyState, +v.paused, window.live?.position?.toFixed(2) ?? '-', window.live?.playing ? 1 : 0]);
              const last = all.slice(-12); moves = last.slice(1).filter((p, i) => p[1] !== last[i][1]).length;
              if (last.length === 12 && moves > 6) break;
              await new Promise(r => setTimeout(r, 500));
            }
            const v = film(), now = clock(), long = j => (j.end ?? now) - j.at, top = jumps.reduce((a, j) => !a || long(j) > long(a) ? j : a, null), sound = new Set(all.slice(-12).map(p => p[5])).size;
            const list = jumps.slice(-60).map(j => `${j.at.toFixed(2)}-${j.end?.toFixed(2) ?? 'open'} (${long(j).toFixed(2)} s, ${j.how ?? 'no end'}) ${j.from.toFixed(2)}->${j.to.toFixed(2)}`), words = said.slice(-60);
            const text = `${v?.videoWidth} x ${v?.videoHeight}, ${moves > 6 ? 'moves' : 'stands'}, ${moves} of 11 after ${(now - began).toFixed(1)} s, ${jumps.length} jumps, the longest ${top ? long(top).toFixed(2) + ' s' + (top.end ? '' : ' without an end') : '-'}, ${v?.error ? 'error ' + v.error.code : 'no error'}, the sound is at ${sound} places`;
            window.jumps = jumps.filter(j => !j.end); window.said = [];
            return [text, `time/film/seeking/ready/paused/sound/sound plays: ${all.map(p => p.join('/')).join(' ')}`, `jumps (start-end, from->to): ${list.join(', ')}`, `player: ${words.join(', ')}`].join('\\n');
            """)
        let lines = text.components(separatedBy: "\n")
        for line in lines.dropFirst() { print("PAGETEST film: \(line)") }
        check(name, lines[0].hasPrefix("\(size), moves") && !lines[0].hasSuffix(" at 1 places"), lines[0])
    }

    @objc private func wentBack() { trips.append("back") }
    @objc private func cameFront() { trips.append("front") }

    /// Another app comes to the front, then this one again: scripts/ios-simulator-test.sh does it at the line AWAY. The take stays, and it plays.
    private func away() async throws {
        let center = NotificationCenter.default, was = files(), look = "return document.querySelector('video.vm-film')?.src ?? 'no film'", film = try await js(look)
        center.addObserver(self, selector: #selector(wentBack), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(cameFront), name: UIApplication.didBecomeActiveNotification, object: nil)
        _ = try await js("window.hides = []; document.addEventListener('visibilitychange', () => hides.push(document.hidden ? 'hidden' : 'seen')); return ''")
        trips = []
        print("AWAY")
        fflush(stdout)
        for _ in 0..<1200 where !(trips.first == "back" && trips.last == "front") { try await Task.sleep(nanoseconds: 250_000_000) }
        try await Task.sleep(nanoseconds: 1_000_000_000)
        let page = try await js("return hides.join(' ')"), now = try await js(look)
        check("the app was in the back, and the take is still there", trips.first == "back" && trips.last == "front" && now == film && film != "no film" && files() == was && was.contains { $0.hasPrefix("film-") }, "\(trips), page: \(page), \(files())")
        try await plays("the take plays after the return", "720 x 1280")
        try await picture("14-returned")
    }

    /// A film of the phone: without text, then with a text, a sticker and a part of a track. The saved videos must show and play what the edit page does.
    private func imported() async throws {
        try await tap("Remove Track")
        let source = folder.appendingPathComponent("My holiday.mp4")
        // 4 s, as an iPhone writes it. At 2 s one picture is white, and a click sounds.
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
            DispatchQueue.global().async { do { try ImportTest.film(source, .init(width: 1920, height: 1080, turn: 90, seconds: 4)); done.resume() } catch { done.resume(throwing: error) } }
        }
        try await tap("Import")
        for _ in 0..<60 { if let open = presentedViewController as? PHPickerViewController, !open.isBeingPresented { break }; try await Task.sleep(nanoseconds: 500_000_000) }
        guard presentedViewController is PHPickerViewController, let camera = bridge?.plugin(withName: "Camera") as? CameraPlugin else { return check("Import opens the picker", false) }
        try await picture("20-picker")
        // The picker is another process, and a test cannot tap in it. So the plugin gets the film here, as from its delegate.
        await withCheckedContinuation { done in dismiss(animated: true) { done.resume() } }
        let item = NSItemProvider(contentsOf: source)
        item?.suggestedName = "My holiday"
        camera.chosen(item)
        try await picture("21-importing")
        try await sees("Download")
        try await plays("the imported film plays on the edit page", "720 x 1280")
        try await picture("22-imported")

        guard let first = try await download("22-saved-without-text") else { return check("the video without a text", false, "no file") }
        let plain = try FilmTest.look(first), plainSound = FilmTest.clicks(try FilmTest.hear(first), at: [2]), plainPicture = try ImportTest.raw(first, picture: 30)
        check("the video without a text", good(plain, seconds: 4) && abs(plain.white - 2000) < 40, told(plain))
        check("the sound of the film in it", good(plainSound), "\(plainSound)")

        try await tap("Add Text")
        let wrote = try await js("""
            const f = document.querySelector('.vm-text textarea'); f.focus(); document.execCommand('insertText', false, 'FILM');
            if (f.value !== 'FILM') { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(f, 'FILM'); f.dispatchEvent(new Event('input', {bubbles: true})) }
            return f.value
            """)
        check("the text page", wrote == "FILM", wrote)
        try await picture("23-text")
        try await tap("Done")
        // One finger moves the text up and the sticker down. Two fingers make the sticker larger and turn it.
        let middle = "const q = at(name).getBoundingClientRect(), x = q.x + q.width / 2, y = q.y + q.height / 2, h = document.querySelector('video.vm-film').getBoundingClientRect().height;"
        func pull(_ name: String, _ part: Double) async throws {
            try await sees(name)
            _ = try await js("const name = '\(name)'; \(middle) await fingers([0, 1, 2, 3, 4, 5, 6].map(i => [[x + i, y + h * \(part) * i / 6]])); return ''")
            try await Task.sleep(nanoseconds: 700_000_000)
        }
        try await pull("FILM", -0.22)
        try await tap("Stickers")
        try await picture("24-stickers")
        try await tap("Piano Keys")
        try await pull("Piano Keys", 0.18)
        _ = try await js("const name = 'Piano Keys'; \(middle) await fingers([0, 1, 2, 3, 4, 5, 6].map(i => { const a = Math.PI / 36 * i, r = 45 + i * 1.5, c = r * Math.cos(a), s = r * Math.sin(a); return [[x - c, y - s], [x + c, y + s]] })); return ''")
        try await Task.sleep(nanoseconds: 700_000_000)
        try await picture("25-text-and-sticker")

        // The track has its first click at 8 s. The finger touches beside the window and pulls it.
        try await tap("Add Track")
        try await tap("Long Road")
        try await sees("Start of the track")
        _ = try await js("const q = at('Start of the track').getBoundingClientRect(), y = q.y + q.height / 2; await fingers([8, 8.3, 8.7, 9, 9.3].map(s => [[q.x + q.width * s / 20, y]])); return ''")
        try await picture("26-part")
        let part = try await js("return at('Start of the track').getAttribute('aria-valuetext')"), numbers = part.split(separator: ":").compactMap { Double($0) }, from = numbers.count == 2 ? numbers[0] * 60 + numbers[1] : -1
        check("the part of the track", from > 6.5 && from < 7.9, "from \(part)")
        try await tap("Done")

        // Where the page shows the text (above the middle) and the sticker (below it), in pixels of the film: left, top, right, bottom.
        let page = try await js("""
            const c = document.querySelector('canvas.vm-layer'), b = c.getBoundingClientRect(), v = document.querySelector('video.vm-film').getBoundingClientRect(), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
            return JSON.stringify([0, 1].map(half => {
              let l = 1e9, t = 1e9, r = -1, o = -1;
              for (let y = half * c.height >> 1; y < (half + 1) * c.height >> 1; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 127) { l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); o = y + 1 }
              const X = n => (n * b.width / c.width + b.x - v.x) / v.width * 720, Y = n => (n * b.height / c.height + b.y - v.y) / v.height * 1280;
              return [X(l), Y(t), X(r), Y(o)] }))
            """)
        let shown = (try? JSONDecoder().decode([[Double]].self, from: Data(page.utf8))) ?? []
        guard let second = try await download("27-saved") else { return check("the video with a text", false, "no file") }
        let seen = try FilmTest.look(second), times = [0, 0.5, 1, 1.5].map { 8 + $0 - from } + [2], sound = FilmTest.clicks(try FilmTest.hear(second), at: times), picture = try ImportTest.raw(second, picture: 30)
        check("the video with a text", good(seen, seconds: 4) && abs(seen.white - 2000) < 40, told(seen))
        check("the part of the track and the film in it", good(sound), "clicks at \(times): \(sound)")
        let marks = Self.marks(picture, plainPicture), far = zip(marks, shown).map { mark, box in zip(mark.box, box).map { abs(Double($0) - $1) }.max() ?? 999 }
        func short(_ list: [Double]) -> String { list.map { String(format: "%.1f", $0) }.joined(separator: " ") }
        for (i, name) in ["the text", "the sticker"].enumerated() where i < shown.count {
            check("\(name) is at its place in the video", marks[i].count > 500 && far[i] <= 2, "page \(short(shown[i])), video \(short(marks[i].box.map(Double.init))), at most \(short([far[i]])) px away, \(marks[i].count) pixels")
        }
        check("the page shows a text and a sticker", shown.count == 2, page)
        let stray = Self.stray(plainPicture, in: marks.map { $0.box })
        check("no text in the video without a text", stray == 0, "\(stray) pixels")
        Self.write(picture, "page-28-video-with-text")
        Self.write(plainPicture, "page-28-video-without-text")
    }

    private func good(_ seen: FilmTest.Seen, seconds: Double) -> Bool {
        seen.size == CGSize(width: 720, height: 1280) && abs(seen.end - seconds) < 0.05 && seen.codec == "H.264" && seen.kinds == "AAC 48000 Hz 2 ch" && seen.pictures >= 119
    }
    private func told(_ seen: FilmTest.Seen) -> String { "\(Int(seen.size.width)) x \(Int(seen.size.height)), \(seen.pictures) pictures, white at \(seen.white) ms, \(seen.end) s, \(seen.tracks), \(seen.codec), \(seen.kinds)" }
    /// Each click is at its time, and beside them it is quiet.
    private func good(_ sound: (far: [Double], loud: [Float], beside: Float)) -> Bool {
        let least = sound.loud.min() ?? 0
        return sound.far.allSatisfy { abs($0) < 40 } && least > 0.02 && sound.beside < least / 10
    }

    /// Where the first picture is another one than the second, above and below the middle: left, top, right, bottom, and how many pixels.
    private static func marks(_ one: ImportTest.Raw, _ other: ImportTest.Raw) -> [(box: [Int], count: Int)] {
        let (w, h) = (one.width, one.height)
        guard (w, h) == (other.width, other.height) else { return [([], 0), ([], 0)] }
        return one.bytes.withUnsafeBufferPointer { a in other.bytes.withUnsafeBufferPointer { b in
            [0, 1].map { half -> (box: [Int], count: Int) in
                var box = [w, h, 0, 0], count = 0
                for y in half * h / 2..<(half + 1) * h / 2 {
                    for x in 0..<w {
                        let i = (y * w + x) * 4
                        // Half of the way from the grey film to white: the edge of a letter.
                        guard abs(Int(a[i]) - Int(b[i])) > 95 || abs(Int(a[i + 1]) - Int(b[i + 1])) > 95 || abs(Int(a[i + 2]) - Int(b[i + 2])) > 95 else { continue }
                        count += 1
                        box = [min(box[0], x), min(box[1], y), max(box[2], x + 1), max(box[3], y + 1)]
                    }
                }
                return (box, count)
            }
        } }
    }

    /// Pixels in these places that are not the grey of the film. Its corners have other colors.
    private static func stray(_ raw: ImportTest.Raw, in boxes: [[Int]]) -> Int {
        let grey = raw.at(raw.width / 2, raw.height / 2)
        var count = 0
        for box in boxes where box.count == 4 && box[0] < box[2] {
            for y in max(box[1], raw.height / 4 + 8)..<min(box[3], raw.height * 3 / 4 - 8) {
                for x in box[0]..<box[2] where zip(raw.at(x, y), grey).contains(where: { abs($0 - $1) > 40 }) { count += 1 }
            }
        }
        return count
    }

    /// For the eyes of a person: the script gives the folder.
    private static func write(_ raw: ImportTest.Raw, _ name: String) {
        guard let folder = ProcessInfo.processInfo.environment["PICTURES"] else { return }
        var bytes = raw.bytes
        let image = CGContext(data: &bytes, width: raw.width, height: raw.height, bitsPerComponent: 8, bytesPerRow: raw.width * 4, space: CGColorSpaceCreateDeviceRGB(),
                              bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)?.makeImage()
        do { try image.flatMap { UIImage(cgImage: $0).pngData() }?.write(to: URL(fileURLWithPath: folder).appendingPathComponent(name + ".png")) } catch { print("PAGETEST no picture: \(error)") }
    }
}
#endif
