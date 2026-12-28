import AVFoundation
import Capacitor
import Photos
import UIKit

/// The `Camera` plugin of Video Mix. The contract is contracts/CONNECTOR.md. `pickFilm` is not here yet.
///
/// `queue` runs each method, one after the other. `cancel` and `mark` do not wait for it. It can wait for the main thread and for `source.pictures`;
/// these two never wait for it.
@objc(CameraPlugin)
final class CameraPlugin: CAPInstancePlugin, CAPBridgedPlugin {
    let identifier = "CameraPlugin"
    let jsName = "Camera"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(#selector(permission(_:))),
        CAPPluginMethod(#selector(open(_:))),
        CAPPluginMethod(#selector(place(_:))),
        CAPPluginMethod(#selector(flip(_:))),
        CAPPluginMethod(#selector(flash(_:))),
        CAPPluginMethod(#selector(record(_:))),
        CAPPluginMethod(#selector(mark(_:))),
        CAPPluginMethod(#selector(stop(_:))),
        CAPPluginMethod(#selector(close(_:))),
        CAPPluginMethod(#selector(join(_:))),
        CAPPluginMethod(#selector(cancel(_:))),
        CAPPluginMethod(#selector(save(_:))),
        CAPPluginMethod(#selector(share(_:))),
        CAPPluginMethod(#selector(drop(_:))),
    ]

    #if DEBUG
    /// The simulator has no camera. With this launch argument a drawn one takes its place, also in the normal app.
    static let isDrawn = CommandLine.arguments.contains("-drawn-camera") || CommandLine.arguments.contains("-selftest")
    #else
    static let isDrawn = false
    #endif

    private let project: URL, folder: URL
    private let queue = DispatchQueue(label: "camera", qos: .userInitiated)
    private let listenerLock = NSRecursiveLock()

    // `queue` only
    private(set) var source: FilmSource?
    private var isOpen = false
    private var asleep = false                // the app is in the background
    private var film: FilmWriter?             // it runs
    private var ready: Film?, hadFilm = false // what `stop` gives

    // `source.pictures` only
    private var writer: FilmWriter?, seconds = 0.0, count = 0
    private var firstPicture: (() -> Void)?

    // main thread only
    private var stage: CameraStage?
    private var look: (UIColor?, UIColor?)?

    /// One `join`. `cancel` can come before it starts.
    private final class Work {
        private let lock = NSLock()
        private var over = false
        var isOver: Bool { lock.withLock { over } }
        func end() { lock.withLock { over = true } }
    }
    private let workLock = NSLock()
    private var work: Work?

    init(project: URL) {
        self.project = project
        folder = project.appendingPathComponent("video", isDirectory: true)
        super.init()
    }

    override func load() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(sleep), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(wake), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    /// Runs a method on the queue and gives its answer.
    private func run(_ call: CAPPluginCall, _ body: @escaping () throws -> [String: Any]) {
        queue.async {
            do { call.resolve(try body()) } catch {
                if !(error is CameraFault) { NSLog("Camera: %@", "\(error)") }
                let fault = error as? CameraFault ?? .cameraFailed
                call.reject(fault.rawValue, fault.rawValue)
            }
        }
    }

    // MARK: - The camera

    @objc func permission(_ call: CAPPluginCall) {
        let ask = call.getBool("ask") ?? false
        guard !Self.isDrawn else { return call.resolve(["camera": "granted"]) }
        let answer = {
            switch AVCaptureDevice.authorizationStatus(for: .video) {
            case .authorized: call.resolve(["camera": "granted"])
            case .notDetermined: call.resolve(["camera": "ask"])
            default: call.resolve(["camera": "denied"])
            }
        }
        guard ask, AVCaptureDevice.authorizationStatus(for: .video) == .notDetermined else { return answer() }
        AVCaptureDevice.requestAccess(for: .video) { _ in answer() }
    }

    @objc func open(_ call: CAPPluginCall) {
        let facing = Facing(rawValue: call.getString("facing") ?? "") ?? .front, place = CameraStage.Place(call.getObject("place"))
        run(call) {
            guard self.film == nil else { throw CameraFault.busy }
            guard Self.isDrawn || AVCaptureDevice.authorizationStatus(for: .video) == .authorized else { throw CameraFault.cameraDenied }
            let source = try self.source ?? self.makeSource()
            self.source = source
            try source.use(facing)
            DispatchQueue.main.sync { self.show(source, place) }
            do { if !self.asleep { try source.start() } } catch {
                DispatchQueue.main.sync { self.hide() }
                self.source = nil
                self.isOpen = false
                throw error
            }
            self.isOpen = true
            return self.lens(source)
        }
    }

    private func makeSource() throws -> FilmSource {
        #if DEBUG
        let source: FilmSource = Self.isDrawn ? DrawnCamera() : PhoneCamera()
        #else
        let source: FilmSource = PhoneCamera()
        #endif
        guard Self.isDrawn || PhoneCamera.isThere else { throw CameraFault.noCamera }
        source.onPicture = { [weak self] in self?.take($0, $1) }
        source.onLost = { [weak self] reason in
            guard let self else { return }
            self.queue.async {
                self.end(reason)
                // A fault stops the camera for good, but the page still shows it.
                guard reason == "camera" else { return }
                self.queue.asyncAfter(deadline: .now() + 0.5) { if self.isOpen, !self.asleep { try? self.source?.start() } }
            }
        }
        return source
    }

    private func lens(_ source: FilmSource) -> [String: Any] { ["facing": source.facing.rawValue, "both": source.both, "flash": source.flash] }

    @objc func place(_ call: CAPPluginCall) {
        let place = CameraStage.Place(call.getObject("place"))
        run(call) {
            DispatchQueue.main.sync { self.stage?.place = place }
            return [:]
        }
    }

    @objc func flip(_ call: CAPPluginCall) {
        run(call) {
            guard self.isOpen, let source = self.source else { throw CameraFault.notOpen }
            guard self.film == nil else { throw CameraFault.busy }
            guard source.both else { throw CameraFault.noCamera }
            try source.use(source.facing == .front ? .back : .front)
            return self.lens(source)
        }
    }

    @objc func flash(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        run(call) {
            guard self.isOpen, let source = self.source else { throw CameraFault.notOpen }
            return ["on": source.light(on)]
        }
    }

    @objc func close(_ call: CAPPluginCall) {
        run(call) {
            if self.film != nil {
                self.finish()?.remove()
                self.hadFilm = false
            }
            self.isOpen = false
            self.source?.stop()
            self.source = nil
            DispatchQueue.main.sync { self.hide() }
            return [:]
        }
    }

    // MARK: - The film

    @objc func record(_ call: CAPPluginCall) {
        let seconds = call.getDouble("maxSeconds") ?? 190
        run(call) {
            guard self.isOpen, !self.asleep, let source = self.source else { throw CameraFault.notOpen }
            guard self.film == nil else { throw CameraFault.busy }
            try self.makeFolder()
            guard Disk.free(at: self.folder) > 250_000_000 else { throw CameraFault.diskFull }
            let writer = try FilmWriter(self.folder.appendingPathComponent("film-\(UUID().uuidString).mp4")), came = DispatchSemaphore(value: 0)
            source.pictures.sync {
                (self.writer, self.seconds, self.count) = (writer, seconds, 0)
                self.firstPicture = { came.signal() }
            }
            (self.film, self.ready, self.hadFilm) = (writer, nil, true)
            let ok = came.wait(timeout: .now() + 5) == .success
            guard ok, let first = source.pictures.sync(execute: { writer.firstMs }) else {
                self.finish()?.remove()
                self.hadFilm = false
                throw CameraFault.cameraFailed
            }
            return ["firstMs": first]
        }
    }

    /// Each picture of the camera (`source.pictures`).
    private func take(_ sample: CMSampleBuffer, _ time: CMTime) {
        guard let writer else { return }
        let good = writer.add(sample, at: time)
        count += 1
        var over: String?
        if !good { over = Disk.free(at: folder) < 50_000_000 ? "disk" : "camera" }
        else if writer.length >= seconds { over = "limit" }
        else if count % 30 == 0, Disk.free(at: folder) < 50_000_000 { over = "disk" }
        if let over {
            self.writer = nil
            queue.async { if self.film === writer { self.end(over) } }
        }
        firstPicture?()
        firstPicture = nil
    }

    /// Ends the file of the film that runs.
    private func finish() -> Film? {
        guard let film else { return nil }
        source?.pictures.sync { (writer, firstPicture) = (nil, nil) }
        self.film = nil
        return film.finish()
    }

    /// The film ends without the page.
    private func end(_ reason: String) {
        guard film != nil else { return }
        ready = finish()
        emit("ended", ["reason": reason, "film": ready?.json ?? NSNull()], keep: true)
    }

    @objc func mark(_ call: CAPPluginCall) { call.resolve(["nowMs": Clock.nowMs]) }

    @objc func stop(_ call: CAPPluginCall) {
        let discard = call.getBool("discard") ?? false
        run(call) {
            guard self.hadFilm else { throw CameraFault.notOpen }
            if self.film != nil { self.ready = self.finish() }
            if discard {
                self.ready?.remove()
                (self.ready, self.hadFilm) = (nil, false)
            }
            return ["film": self.ready?.json ?? NSNull()]
        }
    }

    // MARK: - Background

    /// Main thread. The system takes the camera away in the background.
    @objc private func sleep() {
        let done = keepAwake("camera.film") {}
        queue.async {
            self.asleep = true
            self.end("background")
            if self.isOpen { self.source?.stop() }
            done()
        }
    }

    @objc private func wake() {
        queue.async {
            guard self.asleep else { return }
            self.asleep = false
            if self.isOpen { try? self.source?.start() }
        }
    }

    /// Asks for time in the background. Call the result at the end. `late`: the time is over.
    private func keepAwake(_ name: String, _ late: @escaping () -> Void) -> () -> Void {
        let app = UIApplication.shared
        var task = UIBackgroundTaskIdentifier.invalid // main thread only
        let done = {
            DispatchQueue.main.async {
                if task != .invalid { app.endBackgroundTask(task) }
                task = .invalid
            }
        }
        let begin = { task = app.beginBackgroundTask(withName: name) { late(); done() } }
        if Thread.isMainThread { begin() } else { DispatchQueue.main.sync(execute: begin) }
        return done
    }

    // MARK: - The view behind the page (main thread)

    private func show(_ source: FilmSource, _ place: CameraStage.Place) {
        guard let web = bridge?.webView else { return }
        if look == nil {
            look = (web.backgroundColor, web.scrollView.backgroundColor)
            web.isOpaque = false
            web.backgroundColor = .clear
            web.scrollView.backgroundColor = .clear
        }
        let stage = self.stage ?? CameraStage(frame: web.bounds)
        self.stage = stage
        stage.picture = source.layer
        stage.place = place
        // Inside of the web view, under its page: it moves with the page, and the page gets each touch.
        if stage.superview == nil { web.insertSubview(stage, at: 0) }
    }

    private func hide() {
        stage?.removeFromSuperview()
        stage = nil
        guard let look, let web = bridge?.webView else { return }
        self.look = nil
        web.isOpaque = true
        web.backgroundColor = look.0
        web.scrollView.backgroundColor = look.1
    }

    // MARK: - The video

    @objc func join(_ call: CAPPluginCall) {
        let work = Work()
        workLock.withLock { self.work = work }
        run(call) {
            defer { self.workLock.withLock { if self.work === work { self.work = nil } } }
            guard let film = self.file(call.getString("film"), in: "video"), let sound = self.file(call.getString("sound")) else { throw CameraFault.notFound }
            guard let cut = call.getDouble("cutMs") else { throw CameraFault.badTime }
            guard (call.getArray("overlays") ?? []).isEmpty else { throw CameraFault.encodeFailed } // a later version
            try self.makeFolder()
            let name = (call.getString("name") ?? "").components(separatedBy: CharacterSet(charactersIn: "/\\:").union(.controlCharacters)).joined(separator: " ")
                .trimmingCharacters(in: CharacterSet(charactersIn: ". "))
            let target = self.folder.appendingPathComponent("\(name.isEmpty ? "Video" : String(name.prefix(60))).mp4")
            let done = self.keepAwake("camera.join") { work.end() }
            defer { done() }
            do {
                let seconds = try FilmJoin.run(film: film, cutMs: cut, sound: sound, to: target, stopped: { work.isOver }, progress: { self.emit("progress", ["part": $0]) })
                return ["path": target.path, "seconds": seconds]
            } catch let fault as CameraFault { throw fault } catch {
                NSLog("Camera: %@", "\(error)")
                throw CameraFault.encodeFailed
            }
        }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        workLock.withLock { work }?.end()
        call.resolve()
    }

    /// "Add only": LabBand never sees the photos of the person.
    @objc func save(_ call: CAPPluginCall) {
        guard let video = file(call.getString("path"), in: "video") else { return call.reject("not_found", "not_found") }
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else { return call.reject("photos_denied", "photos_denied") }
            PHPhotoLibrary.shared().performChanges({ PHAssetCreationRequest.forAsset().addResource(with: .video, fileURL: video, options: nil) }) { ok, error in
                if ok { return call.resolve() }
                NSLog("Camera: %@", "\(error.map { "\($0)" } ?? "")")
                let code = (error as? PHPhotosError)?.code
                let fault: CameraFault = code == .notEnoughSpace ? .diskFull : code == .accessUserDenied || code == .accessRestricted ? .photosDenied : .diskError
                call.reject(fault.rawValue, fault.rawValue)
            }
        }
    }

    @objc func share(_ call: CAPPluginCall) {
        guard let video = file(call.getString("path"), in: "video") else { return call.reject("not_found", "not_found") }
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController, host.presentedViewController == nil else { return call.reject("busy", "busy") }
            let sheet = UIActivityViewController(activityItems: [video], applicationActivities: nil)
            self.setCenteredPopover(sheet) // iPad shows the sheet as a popover and needs an anchor
            host.present(sheet, animated: true) { call.resolve() }
        }
    }

    @objc func drop(_ call: CAPPluginCall) {
        let paths = call.getArray("paths", String.self)
        run(call) {
            let all = (try? FileManager.default.contentsOfDirectory(at: self.folder, includingPropertiesForKeys: nil)) ?? []
            let gone = paths.map { $0.compactMap { self.file($0, in: "video") } } ?? all
            // A film that runs ends with `stop` or `close`.
            let running = self.film?.url.lastPathComponent
            for url in gone where url.lastPathComponent != running {
                try? FileManager.default.removeItem(at: url)
                if url.lastPathComponent == self.ready?.url.lastPathComponent { (self.ready, self.hadFilm) = (nil, false) }
            }
            return [:]
        }
    }

    // MARK: - Files and events

    private func makeFolder() throws {
        guard !FileManager.default.fileExists(atPath: folder.path) else { return }
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var url = folder, values = URLResourceValues()
            values.isExcludedFromBackup = true
            try url.setResourceValues(values)
        } catch { throw CameraFault.diskError }
    }

    /// A file inside of the project folder, or nil.
    private func file(_ path: String?, in part: String = "") -> URL? {
        guard let path, !path.isEmpty else { return nil }
        let root = project.appendingPathComponent(part).resolvingSymlinksInPath().path + "/"
        let file = URL(fileURLWithPath: path, relativeTo: project).resolvingSymlinksInPath()
        return file.path.hasPrefix(root) && FileManager.default.fileExists(atPath: file.path) ? file : nil
    }

    // Capacitor has no lock around its listeners: see StudioPlugin.
    private func emit(_ event: String, _ data: [String: Any], keep: Bool = false) {
        listenerLock.withLock { notifyListeners(event, data: data, retainUntilConsumed: keep) }
    }
    override func addEventListener(_ eventName: String, listener: CAPPluginCall) {
        listenerLock.withLock { super.addEventListener(eventName, listener: listener) }
    }
    override func removeEventListener(_ eventName: String, listener: CAPPluginCall) {
        listenerLock.withLock { super.removeEventListener(eventName, listener: listener) }
    }
    override func removeAllListeners(_ call: CAPPluginCall) {
        listenerLock.withLock { super.removeAllListeners(call) }
    }
}

/// Black, with the picture of the camera at its place.
final class CameraStage: UIView {
    /// CSS px of the page. They are the points of the web view.
    struct Place {
        var frame = CGRect.zero, radius = 0.0
        init(_ json: [String: Any]?) {
            func number(_ key: String) -> Double { (json?[key] as? NSNumber)?.doubleValue ?? 0 }
            frame = CGRect(x: number("x"), y: number("y"), width: number("w"), height: number("h"))
            radius = number("radius")
        }
    }
    var place = Place(nil) { didSet { setNeedsLayout(); layoutIfNeeded() } }
    var picture: CALayer? {
        didSet {
            guard picture !== oldValue else { return }
            oldValue?.removeFromSuperlayer()
            if let picture { layer.addSublayer(picture) }
        }
    }

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .black
        isUserInteractionEnabled = false
        autoresizingMask = [.flexibleWidth, .flexibleHeight]
    }
    required init?(coder: NSCoder) { nil }

    override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        picture?.frame = place.frame
        picture?.cornerRadius = place.radius
        picture?.masksToBounds = true
        CATransaction.commit()
    }
}
