import AVFoundation
import Capacitor
import Photos
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// The `Camera` plugin of Video Mix. The contract is contracts/CONNECTOR.md.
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
        CAPPluginMethod(#selector(pickFilm(_:))),
        CAPPluginMethod(#selector(join(_:))),
        CAPPluginMethod(#selector(cancel(_:))),
        CAPPluginMethod(#selector(save(_:))),
        CAPPluginMethod(#selector(share(_:))),
        CAPPluginMethod(#selector(drop(_:))),
    ]

    #if DEBUG
    /// The simulator has no camera. With this launch argument a drawn one takes its place, also in the normal app.
    static let isDrawn = ["-drawn-camera", "-selftest", "-page-test"].contains(where: CommandLine.arguments.contains)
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
    /// The pictures of the last film: how many the camera gave, and how many the encoder lost.
    private(set) var came = (all: 0, lost: 0)

    // main thread only
    private var stage: CameraStage?
    private var look: (UIColor?, UIColor?)?
    private var pick: (call: CAPPluginCall, seconds: Double)? // the picker is open

    /// One `join`, or the import of one film. `cancel` can come before it starts.
    private final class Work {
        private let lock = NSLock()
        private var over = false
        var isOver: Bool { lock.withLock { over } }
        func end() { lock.withLock { over = true } }
    }
    private let workLock = NSLock()
    private var work: Work?
    private var hidden = false, sleeps = 0 // `workLock`: the app is in the background, and how often it went there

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
        source?.pictures.sync { (writer, firstPicture, came) = (nil, nil, (count, film.lost)) }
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
        workLock.withLock { hidden = true; sleeps += 1 }
        let done = keepAwake("camera.film") {}
        queue.async {
            self.asleep = true
            self.end("background")
            if self.isOpen { self.source?.stop() }
            done()
        }
    }

    @objc private func wake() {
        workLock.withLock { hidden = false }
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

    // MARK: - A film from the photos

    /// The picker is another process: it needs no permission, and LabBand sees only the chosen film.
    @objc func pickFilm(_ call: CAPPluginCall) {
        let seconds = call.getDouble("maxSeconds") ?? 180
        queue.async {
            guard self.film == nil else { return call.reject("busy", "busy") }
            DispatchQueue.main.async {
                guard self.pick == nil, let host = self.bridge?.viewController, host.presentedViewController == nil else { return call.reject("busy", "busy") }
                var wish = PHPickerConfiguration()
                wish.filter = .videos
                wish.selectionLimit = 1
                wish.preferredAssetRepresentationMode = .current // the file as it is: the system encodes nothing
                let picker = PHPickerViewController(configuration: wish)
                picker.delegate = self
                self.pick = (call, seconds)
                host.present(picker, animated: true)
                picker.presentationController?.delegate = self
            }
        }
    }

    /// Main thread. Nil: the person closed the picker.
    func chosen(_ item: NSItemProvider?) {
        guard let (call, seconds) = pick else { return }
        pick = nil
        guard let item else { return call.resolve(["cancelled": true]) }
        let work = begin()
        emit("picked", [:])
        run(call) {
            defer { self.end(work) }
            let done = self.keepAwake("camera.import") {}
            defer { done() }
            try self.makeFolder()
            guard Disk.free(at: self.folder) > 250_000_000 else { throw CameraFault.diskFull }
            let desk = self.folder.appendingPathComponent("pick-\(UUID().uuidString)", isDirectory: true)
            try FileManager.default.createDirectory(at: desk, withIntermediateDirectories: true)
            defer { try? FileManager.default.removeItem(at: desk) }
            let source = try self.fetch(item, to: desk, work)
            let new = try self.steady(work) { stopped in
                try FilmImport.run(source, in: self.folder, maxSeconds: seconds, stopped: stopped) { self.emit("progress", ["part": 0.3 + 0.7 * $0]) }
            }
            let name = (item.suggestedName ?? source.lastPathComponent) as NSString
            let ending = UTType(filenameExtension: name.pathExtension)?.conforms(to: .movie) == true
            return ["film": new.film.json, "sound": new.sound.map { ["path": $0.url.path, "rate": $0.rate, "channels": $0.channels] as [String: Any] } ?? NSNull(),
                    "name": ending ? name.deletingPathExtension : name as String, "cut": new.cut]
        }
    }

    /// Gets the file of the chosen film. A film that is only in iCloud comes from the network.
    private func fetch(_ item: NSItemProvider, to desk: URL, _ work: Work) throws -> URL {
        let came = DispatchSemaphore(value: 0), lock = NSLock()
        var file: URL?, problem: Error?
        let load = item.loadFileRepresentation(forTypeIdentifier: UTType.movie.identifier) { url, error in
            // The system deletes its file at the end of this block.
            if let url {
                let target = desk.appendingPathComponent(url.lastPathComponent)
                do {
                    do { try FileManager.default.moveItem(at: url, to: target) } catch { try FileManager.default.copyItem(at: url, to: target) }
                    lock.withLock { file = target }
                } catch { lock.withLock { problem = error } }
            } else { lock.withLock { problem = error } }
            came.signal()
        }
        var told = -1.0
        while came.wait(timeout: .now() + 0.1) == .timedOut {
            if work.isOver { load.cancel(); throw CameraFault.cancelled }
            let part = min(1, load.fractionCompleted) * 0.3
            if part > told { told = part; emit("progress", ["part": part]) }
        }
        if work.isOver { throw CameraFault.cancelled }
        guard let file = lock.withLock({ file }) else {
            NSLog("Camera: %@", "\(lock.withLock { problem }.map { "\($0)" } ?? "no film")")
            throw Disk.free(at: folder) < 50_000_000 ? CameraFault.diskFull : .filmUnread
        }
        return file
    }

    // MARK: - The video

    private func begin() -> Work {
        let work = Work()
        workLock.withLock { self.work = work }
        return work
    }
    private func end(_ work: Work) { workLock.withLock { if self.work === work { self.work = nil } } }

    /// New pictures need the graphics chip, and an app in the background may not use it. So the work stops there, and starts again when the app is back.
    private func steady<T>(_ work: Work, _ body: (_ stopped: () -> Bool) throws -> T) throws -> T {
        while true {
            while !work.isOver, workLock.withLock({ hidden }) { Thread.sleep(forTimeInterval: 0.1) }
            if work.isOver { throw CameraFault.cancelled }
            let before = workLock.withLock { sleeps }, left = { self.workLock.withLock { self.sleeps } != before }
            do { return try body { work.isOver || left() } } catch {
                if work.isOver { throw CameraFault.cancelled }
                if !left() { throw error }
            }
        }
    }

    /// The page sends no list, or one PNG over the whole picture.
    private func overlay(_ call: CAPPluginCall) throws -> Data? {
        let list = call.getArray("overlays") ?? []
        guard !list.isEmpty else { return nil }
        guard list.count == 1, let one = list[0] as? [String: Any], [("x", 0.5), ("y", 0.5), ("w", 1), ("h", 1)].allSatisfy({ (one[$0.0] as? NSNumber)?.doubleValue == $0.1 }),
              (one["turn"] as? NSNumber)?.doubleValue ?? 0 == 0, !(one["from"] is NSNumber), !(one["to"] is NSNumber),
              let png = (one["png"] as? String).flatMap({ Data(base64Encoded: $0) }) else { throw CameraFault.encodeFailed }
        return png
    }

    @objc func join(_ call: CAPPluginCall) {
        let work = begin()
        run(call) {
            defer { self.end(work) }
            guard let film = self.file(call.getString("film"), in: "video"), let sound = self.file(call.getString("sound")) else { throw CameraFault.notFound }
            guard let cut = call.getDouble("cutMs") else { throw CameraFault.badTime }
            let png = try self.overlay(call)
            try self.makeFolder()
            let name = (call.getString("name") ?? "").components(separatedBy: CharacterSet(charactersIn: "/\\:").union(.controlCharacters)).joined(separator: " ")
                .trimmingCharacters(in: CharacterSet(charactersIn: ". "))
            let target = self.folder.appendingPathComponent("\(name.isEmpty ? "Video" : String(name.prefix(60))).mp4")
            let done = self.keepAwake("camera.join") { if png == nil { work.end() } }
            defer { done() }
            do {
                let make = { (stopped: () -> Bool) in
                    try FilmJoin.run(film: film, cutMs: cut, sound: sound, overlay: png, to: target, stopped: stopped, progress: { self.emit("progress", ["part": $0]) })
                }
                let seconds = png == nil ? try make { work.isOver } : try self.steady(work, make)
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

extension CameraPlugin: PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        chosen(results.first?.itemProvider)
    }
    /// The person pulled the picker down.
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { chosen(nil) }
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
