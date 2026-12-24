import Capacitor
import UIKit
import UniformTypeIdentifiers

/// The `Studio` plugin. The contract is contracts/CONNECTOR.md.
@objc(StudioPlugin)
final class StudioPlugin: CAPInstancePlugin, CAPBridgedPlugin {
    let identifier = "StudioPlugin"
    let jsName = "Studio"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(#selector(start(_:))),
        CAPPluginMethod(#selector(command(_:))),
        CAPPluginMethod(#selector(pickBeat(_:))),
        CAPPluginMethod(#selector(share(_:))),
    ]

    let audio: StudioAudio
    private var pick: CAPPluginCall? // main thread only
    private let listenerLock = NSRecursiveLock()

    init(audio: StudioAudio = StudioAudio()) {
        self.audio = audio
        super.init()
        audio.onLive = { [weak self] in self?.emit("live", ["json": $0]) }
        // Kept for a late listener: a reply can hold a notice, and the core gives each notice only once.
        audio.onState = { [weak self] in self?.emit("state", ["reply": $0], keep: true) }
        audio.onStream = { [weak self] in self?.emit("stream", ["running": $0, "reason": $1], keep: true) }
    }

    // MARK: - Methods

    @objc func start(_ call: CAPPluginCall) {
        audio.start { result in
            switch result {
            case .success(let reply): call.resolve(["reply": reply])
            case .failure(let failure): call.reject(failure.rawValue, failure.rawValue)
            }
        }
    }

    @objc func command(_ call: CAPPluginCall) {
        guard let json = call.getString("json") else { return call.reject("missing_json", "missing_json") }
        audio.command(json) { call.resolve(["reply": $0]) }
    }

    @objc func pickBeat(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pick == nil, let host = self.freeHost() else { return call.reject("busy", "busy") }
            self.pick = call
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.audio], asCopy: true)
            picker.delegate = self
            host.present(picker, animated: true)
            picker.presentationController?.delegate = self
        }
    }

    @objc func share(_ call: CAPPluginCall) {
        guard let path = call.getString("path") else { return call.reject("missing_path", "missing_path") }
        let folder = audio.projectURL.resolvingSymlinksInPath().path + "/"
        let file = URL(fileURLWithPath: path, relativeTo: audio.projectURL).resolvingSymlinksInPath()
        guard file.path.hasPrefix(folder), FileManager.default.fileExists(atPath: file.path) else {
            return call.reject("not_found", "not_found")
        }
        DispatchQueue.main.async {
            guard let host = self.freeHost() else { return call.reject("busy", "busy") }
            let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            self.setCenteredPopover(sheet) // iPad shows the sheet as a popover and needs an anchor
            host.present(sheet, animated: true) { call.resolve() }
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
        audio.importBeat(file, name: file.deletingPathExtension().lastPathComponent) { result in
            try? FileManager.default.removeItem(at: file) // our own copy
            switch result {
            case .success(let reply): call.resolve(["reply": reply])
            case .failure(let error): call.reject("decode_failed", "decode_failed", error)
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
