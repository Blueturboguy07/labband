import Capacitor
import UIKit
import UniformTypeIdentifiers

/// Files that another app opens with LabBand. They can come before the plugin is there.
enum Incoming {
    private static var waiting: [URL] = []
    /// Main thread only.
    static var open: (([URL]) -> Void)? { didSet { if let open, !waiting.isEmpty { open(waiting); waiting = [] } } }
    static func take(_ url: URL) { if let open { open([url]) } else { waiting.append(url) } }
}

/// "Report a Bug" in the menu of the app's icon (Info.plist). Like a file, it can come before the plugin is there. Main thread only.
enum IconMenu {
    private static var waiting = false
    static var open: (() -> Void)? { didSet { if let open, waiting { waiting = false; open() } } }
    /// Closes the sign-in page: it lies over the web page.
    static var clear: (() -> Void)?
    static func take(_ item: UIApplicationShortcutItem) -> Bool {
        guard item.type == "publik.report-a-bug" else { return false }
        clear?()
        if let open { open() } else { waiting = true }
        return true
    }
}

/// The `Studio` plugin. The contract is contracts/CONNECTOR.md.
@objc(StudioPlugin)
final class StudioPlugin: CAPInstancePlugin, CAPBridgedPlugin {
    let identifier = "StudioPlugin"
    let jsName = "Studio"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(#selector(start(_:))),
        CAPPluginMethod(#selector(command(_:))),
        CAPPluginMethod(#selector(inputs(_:))),
        CAPPluginMethod(#selector(setInput(_:))),
        CAPPluginMethod(#selector(setChannel(_:))),
        CAPPluginMethod(#selector(facts(_:))),
        CAPPluginMethod(#selector(pickAudio(_:))),
        CAPPluginMethod(#selector(pickFiles(_:))),
        CAPPluginMethod(#selector(decode(_:))),
        CAPPluginMethod(#selector(share(_:))),
        CAPPluginMethod(#selector(haptic(_:))),
        CAPPluginMethod(#selector(card(_:))),
        CAPPluginMethod(#selector(turn(_:))),
    ]

    let audio: StudioAudio
    #if DEBUG
    /// The self test looks into the camera.
    var camera: CameraPlugin?
    #endif
    private var pick: CAPPluginCall? // main thread only
    private var pickMany = false
    private let listenerLock = NSRecursiveLock()

    init(audio: StudioAudio = StudioAudio()) {
        self.audio = audio
        super.init()
        audio.onLive = { [weak self] in self?.emit("live", ["json": $0]) }
        // Kept for a late listener: a reply can hold a notice, and the core gives each notice only once.
        audio.onState = { [weak self] in self?.emit("state", ["reply": $0], keep: true) }
        audio.onInputs = { [weak self] in self?.emit("inputs", $0) }
        audio.onCard = { [weak self] in self?.emit("card", ["playing": $0, "at": $1]) }
        audio.onStream = { [weak self] in self?.emit("stream", ["running": $0, "reason": $1], keep: true) }
    }

    override func load() {
        // Files that another app sends to LabBand. The web side can listen late, so the event waits for it.
        Incoming.open = { [weak self] urls in
            guard let self else { return }
            DispatchQueue.global(qos: .userInitiated).async {
                let files = urls.compactMap { try? self.takeIn($0) }
                if !files.isEmpty { self.emit("incoming", ["files": files], keep: true) }
            }
        }
        IconMenu.open = { [weak self] in self?.emit("report", [:], keep: true) }
    }

    // MARK: - Methods

    @objc func start(_ call: CAPPluginCall) {
        audio.start(mic: call.getBool("mic") ?? false, safe: call.getBool("safe") ?? false) { result in
            switch result {
            case .success(let (reply, mic)): call.resolve(["reply": reply, "mic": mic])
            case .failure(let failure): call.reject(failure.rawValue, failure.rawValue)
            }
        }
    }

    @objc func command(_ call: CAPPluginCall) {
        guard let json = call.getString("json") else { return call.reject("missing_json", "missing_json") }
        audio.command(json) { call.resolve(["reply": $0]) }
    }

    /// The microphones, and the key of the chosen one ("" = the phone decides).
    @objc func inputs(_ call: CAPPluginCall) { audio.inputs { call.resolve($0) } }
    @objc func setInput(_ call: CAPPluginCall) { audio.setInput(call.getString("key") ?? "") { call.resolve($0) } }

    @objc func setChannel(_ call: CAPPluginCall) {
        audio.setChannel(call.getInt("channel") ?? 1) { now in
            if let now { call.resolve(now) } else { call.reject("recording", "recording") }
        }
    }

    /// The song that the next Play may take behind other apps. Without `title` it is the sound of a tool. The iPhone has its own words for the buttons.
    @objc func card(_ call: CAPPluginCall) { audio.setSong(call.getString("title")); call.resolve() }

    /// One line about the sound, for a bug report.
    @objc func facts(_ call: CAPPluginCall) { audio.facts { call.resolve(["text": $0]) } }

    /// The iPhone opens the sound of all these. WhatsApp calls an MP3 file .mpeg.
    static let sounds: [UTType] = [.audio, .mpeg4Movie, .quickTimeMovie, .mpeg]
    /// A ZIP, and the project file of LabBand (Info.plist).
    static let archives: [UTType] = [.zip, UTType(filenameExtension: "labband")].compactMap { $0 }
    /// The iPhone counts a MIDI file as sound, but it cannot open it as one.
    static let notes: [UTType] = [.midi, UTType(filenameExtension: "kar")].compactMap { $0 }
    /// True when the file begins like a MIDI file (also in a RIFF file, .rmi). Its name can be wrong.
    static func midi(_ file: URL) -> Bool {
        guard let head = try? FileHandle(forReadingFrom: file).read(upToCount: 12) else { return false }
        return head.starts(with: Data("MThd".utf8)) || head.starts(with: Data("RIFF".utf8)) && head.suffix(4) == Data("RMID".utf8)
    }
    /// Tracks of the open song can also come from a ZIP or from notes.
    @objc func pickAudio(_ call: CAPPluginCall) { openPicker(call, Self.sounds + (call.getBool("track") == true ? Self.notes + Self.archives : []), many: false) }

    /// Many files at once: sound, MIDI, ZIP and projects. They come into the folder `import` of the project.
    @objc func pickFiles(_ call: CAPPluginCall) { openPicker(call, Self.sounds + Self.notes + Self.archives, many: true) }

    private func openPicker(_ call: CAPPluginCall, _ types: [UTType], many: Bool) {
        DispatchQueue.main.async {
            guard self.pick == nil, let host = self.freeHost() else { return call.reject("busy", "busy") }
            self.pick = call
            self.pickMany = many
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: types, asCopy: true)
            picker.allowsMultipleSelection = many
            picker.delegate = self
            host.present(picker, animated: true)
            picker.presentationController?.delegate = self
        }
    }

    /// Turns a file of the folder `import` into raw floats next to it, and deletes the file.
    @objc func decode(_ call: CAPPluginCall) {
        guard let source = projectFile(call.getString("file"), in: "import") else { return call.reject("not_found", "not_found") }
        DispatchQueue.global(qos: .userInitiated).async {
            defer { try? FileManager.default.removeItem(at: source) }
            let target = source.deletingPathExtension().appendingPathExtension("f32")
            do {
                let name = "import/\(source.lastPathComponent)"
                let raw = try BeatDecoder.decode(source, to: target) { self.emit("decoding", ["file": name, "part": $0]) }
                call.resolve(["file": "import/\(target.lastPathComponent)", "rate": raw.rate, "channels": raw.channels])
            } catch { call.reject("\(source.pathExtension), \((error as NSError).domain) \((error as NSError).code)", "decode_failed", error) }
        }
    }

    /// Moves a file into the folder `import`. Returns what the web side needs to know about it.
    private func takeIn(_ url: URL) throws -> [String: Any] {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let folder = audio.projectURL.appendingPathComponent("import", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let end = url.pathExtension.lowercased().filter { $0.isASCII && ($0.isLetter || $0.isNumber) }.prefix(5)
        let name = "\(UUID().uuidString).\(end.isEmpty ? "bin" : String(end))"
        try FileManager.default.moveItem(at: url, to: folder.appendingPathComponent(name))
        return ["file": "import/\(name)", "name": url.lastPathComponent]
    }

    /// A file inside of the project folder, or nil.
    private func projectFile(_ path: String?, in part: String = "") -> URL? {
        guard let path else { return nil }
        let folder = audio.projectURL.appendingPathComponent(part).resolvingSymlinksInPath().path + "/"
        let file = URL(fileURLWithPath: path, relativeTo: audio.projectURL).resolvingSymlinksInPath()
        return file.path.hasPrefix(folder) && FileManager.default.fileExists(atPath: file.path) ? file : nil
    }

    @objc func share(_ call: CAPPluginCall) {
        guard let path = call.getString("path") else { return call.reject("missing_path", "missing_path") }
        guard let file = projectFile(path) else { return call.reject("not_found", "not_found") }
        let m4a = call.getBool("m4a") ?? false
        DispatchQueue.global(qos: .userInitiated).async {
            guard let item = m4a ? try? AudioFiles.m4a(file) : file else { return call.reject("encode_failed", "encode_failed") }
            DispatchQueue.main.async { self.offer(item, call) }
        }
    }
    /// The sheet of the file before can still be open. Then this one comes after it.
    private func offer(_ item: URL, _ call: CAPPluginCall) {
        guard let host = freeHost() else { return DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { self.offer(item, call) } }
        let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
        setCenteredPopover(sheet) // iPad shows the sheet as a popover and needs an anchor
        host.present(sheet, animated: true) { call.resolve() }
    }

    // `hold`: the strong click when a hold opens a menu. `switch`: the light tick of a system switch.
    private lazy var strong = UIImpactFeedbackGenerator(style: .heavy)
    private lazy var light = UIImpactFeedbackGenerator(style: .light)

    @objc func haptic(_ call: CAPPluginCall) {
        let hold = call.getString("kind") == "hold"
        DispatchQueue.main.async {
            let tick = hold ? self.strong : self.light
            tick.impactOccurred()
            tick.prepare() // the next one comes without delay
            call.resolve()
        }
    }

    /// `free`: the open page has a layout for a phone on its side. Else the phone stays upright.
    @objc func turn(_ call: CAPPluginCall) {
        let free = call.getBool("free") ?? false, awake = call.getBool("awake") ?? false
        DispatchQueue.main.async {
            // The screen stays on in the whole Studio, like BandLab. A screen lock ends a take.
            UIApplication.shared.isIdleTimerDisabled = awake
            (self.bridge?.viewController as? StudioViewController)?.turns = free
            call.resolve()
        }
    }

    /// The screen that can show a sheet now, or nil when a sheet is already open.
    private func freeHost() -> UIViewController? {
        guard let host = bridge?.viewController, host.presentedViewController == nil else { return nil }
        return host
    }

    // MARK: - Events

    // Capacitor adds listeners on its own queue and has no lock. The live event runs 30 times per second on
    // another queue, so without this lock a new listener can change the list while an event reads it.
    private func emit(_ event: String, _ data: [String: Any], keep: Bool = false) {
        listenerLock.lock()
        defer { listenerLock.unlock() }
        notifyListeners(event, data: data, retainUntilConsumed: keep)
    }

    override func addEventListener(_ eventName: String, listener: CAPPluginCall) {
        listenerLock.lock()
        defer { listenerLock.unlock() }
        super.addEventListener(eventName, listener: listener)
    }

    override func removeEventListener(_ eventName: String, listener: CAPPluginCall) {
        listenerLock.lock()
        defer { listenerLock.unlock() }
        super.removeEventListener(eventName, listener: listener)
    }

    override func removeAllListeners(_ call: CAPPluginCall) {
        listenerLock.lock()
        defer { listenerLock.unlock() }
        super.removeAllListeners(call)
    }
}

// MARK: - File picker

extension StudioPlugin: UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let call = pick else { return }
        guard let file = urls.first else { return cancelPick() }
        pick = nil
        emit("picked", [:])
        let midi = Self.midi(file), end = file.pathExtension.lowercased()
        // A ZIP, a project file or the notes for a song go to the import page, not to the decoder.
        if pickMany || ["zip", "labband"].contains(end) || midi && call.getBool("track") == true {
            DispatchQueue.global(qos: .userInitiated).async {
                do { call.resolve(["files": try urls.map { try self.takeIn($0) }]) } catch {
                    let code = (error as? CocoaError)?.code == .fileWriteOutOfSpace ? "disk_full" : "disk_error"
                    call.reject(code, code, error)
                }
            }
            return
        }
        // This place takes only a sound.
        if midi { try? FileManager.default.removeItem(at: file); return call.reject("midi_file", "midi_file") }
        audio.importAudio(file, name: file.deletingPathExtension().lastPathComponent) { result in
            try? FileManager.default.removeItem(at: file) // our own copy
            switch result {
            case .success(let reply): call.resolve(["reply": reply])
            case .failure(let error): call.reject("\(file.pathExtension), \((error as NSError).domain) \((error as NSError).code)", ["mid", "midi", "kar"].contains(end) ? "not_midi" : "decode_failed", error)
            }
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { cancelPick() }
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { cancelPick() }

    private func cancelPick() {
        pick?.resolve(["cancelled": true])
        pick = nil
    }
}
