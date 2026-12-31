import Capacitor
import ImageIO
import PhotosUI
import UniformTypeIdentifiers
import Vision

/// The `Shots` plugin of web/shots.ts: the person chooses screenshots, and the phone reads their text.
/// The picker is another process: it needs no permission, and LabBand sees only the chosen pictures. Nothing leaves the phone, and no picture stays.
@objc(ShotsPlugin)
final class ShotsPlugin: CAPInstancePlugin, CAPBridgedPlugin {
    let identifier = "ShotsPlugin"
    let jsName = "Shots"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(#selector(pick(_:))),
        CAPPluginMethod(#selector(read(_:))),
    ]
    // Main thread only.
    private var asked: CAPPluginCall?
    private var chosen: [NSItemProvider?] = []

    @objc func pick(_ call: CAPPluginCall) {
        let most = call.getInt("most") ?? 1
        DispatchQueue.main.async {
            guard self.asked == nil, let host = self.bridge?.viewController, host.presentedViewController == nil else { return call.reject("busy", "busy") }
            var wish = PHPickerConfiguration()
            wish.filter = .images
            wish.selectionLimit = most
            wish.selection = .ordered // the order of the effects
            let picker = PHPickerViewController(configuration: wish)
            picker.delegate = self
            self.asked = call
            host.present(picker, animated: true)
            picker.presentationController?.delegate = self
        }
    }

    /// Main thread. An empty list: the person closed the picker.
    func take(_ items: [NSItemProvider]) {
        guard let call = asked else { return }
        asked = nil
        chosen = items
        call.resolve(["count": items.count])
    }

    /// One chosen picture. Then it is forgotten.
    @objc func read(_ call: CAPPluginCall) {
        let index = call.getInt("index") ?? -1
        DispatchQueue.main.async {
            guard self.chosen.indices.contains(index), let item = self.chosen[index] else { return call.reject("not_found", "not_found") }
            self.chosen[index] = nil
            _ = item.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, _ in
                DispatchQueue.global(qos: .userInitiated).async {
                    if let shot = data.flatMap({ try? ShotReader.read($0) }) { call.resolve(shot) } else { call.reject("unread", "unread") }
                }
            }
        }
    }
}

extension ShotsPlugin: PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        take(results.map(\.itemProvider))
    }
    /// The person pulled the picker down.
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { take([]) }
}

/// The text of a picture with its places, and a small copy of the picture. The places are parts of its width and height, from the left top corner.
enum ShotReader {
    static func read(_ data: Data) throws -> [String: Any] {
        // A photo of the camera is upright here, and smaller. A screenshot keeps its size.
        guard let source = CGImageSourceCreateWithData(data as CFData, nil), let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 3000,
        ] as CFDictionary) else { throw CocoaError(.fileReadCorruptFile) }
        let wish = VNRecognizeTextRequest()
        wish.revision = VNRecognizeTextRequestRevision3
        wish.recognitionLevel = .accurate
        wish.usesLanguageCorrection = false // numbers and names
        wish.recognitionLanguages = ["en-US"]
        try VNImageRequestHandler(cgImage: image).perform([wish])
        let lines = (wish.results ?? []).compactMap { found -> [String: Any]? in
            guard let text = found.topCandidates(1).first?.string else { return nil }
            let box = found.boundingBox
            return ["t": text, "x": box.minX, "y": 1 - box.maxY, "w": box.width, "h": box.height]
        }
        return ["width": image.width, "height": image.height, "lines": lines, "picture": "data:image/jpeg;base64," + (try small(image)).base64EncodedString()]
    }

    /// The page looks at the switches and the sliders in it.
    private static func small(_ image: CGImage) throws -> Data {
        let width = min(image.width, 720), height = max(1, image.height * width / image.width), out = NSMutableData()
        guard let paper = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue),
              let file = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { throw CocoaError(.fileWriteUnknown) }
        paper.interpolationQuality = .high
        paper.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        guard let copy = paper.makeImage() else { throw CocoaError(.fileWriteUnknown) }
        CGImageDestinationAddImage(file, copy, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
        guard CGImageDestinationFinalize(file) else { throw CocoaError(.fileWriteUnknown) }
        return out as Data
    }
}
