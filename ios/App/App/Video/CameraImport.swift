import AVFoundation
import CoreImage
import ImageIO

/// Draws the pictures of a film again: upright, in normal colors (BT.709), in another size, and with a PNG on them.
final class FilmPainter {
    let width: Int, height: Int, input: AVAssetWriterInput
    private let adaptor: AVAssetWriterInputPixelBufferAdaptor
    private let natural: CGSize, turn: CGAffineTransform, cover: CIImage?
    /// HDR: the kind of light of the film, and the table that makes normal colors of it.
    private let light: String?, table: CIFilter?
    private var told = false
    // No color space: the numbers of the pixels stay as they are. The reader already gives BT.709.
    private let context = CIContext(options: [.workingColorSpace: NSNull(), .cacheIntermediates: false])

    private static let colors = [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2, AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                                 AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2]

    /// What a person sees: after the turn, with the pixel shape of the file.
    static func seen(_ track: AVAssetTrack) -> CGSize { CGRect(origin: .zero, size: track.naturalSize).applying(track.preferredTransform).size }

    /// The size of the new pictures: at most 720 x 1280 or 1280 x 720, even numbers.
    static func size(_ track: AVAssetTrack) -> (width: Int, height: Int) {
        let seen = seen(track), scale = min(1, 720 / min(seen.width, seen.height), 1280 / max(seen.width, seen.height))
        func even(_ value: CGFloat) -> Int { max(2, Int((value * scale / 2).rounded()) * 2) }
        return (even(seen.width), even(seen.height))
    }

    /// `cover`: a transparent PNG as large as the new picture.
    init(_ track: AVAssetTrack, cover png: Data? = nil) throws {
        (width, height) = Self.size(track)
        (natural, turn) = (track.naturalSize, track.preferredTransform)
        light = Self.hdr(track)
        table = light.map { CIFilter(name: "CIColorCube", parameters: ["inputCubeDimension": Self.side,
                                                                      "inputCubeData": Self.cube(pq: $0 == kCMFormatDescriptionTransferFunction_SMPTE_ST_2084_PQ as String)])! }
        if let png {
            guard let source = CGImageSourceCreateWithData(png as CFData, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
                  image.width == width, image.height == height else { throw CameraFault.encodeFailed }
            cover = CIImage(cgImage: image, options: [.colorSpace: NSNull()])
        } else { cover = nil }
        var settings = FilmWriter.settings(width, height)
        settings[AVVideoColorPropertiesKey] = Self.colors
        input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
        adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: width, kCVPixelBufferHeightKey as String: height,
            kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any](),
        ])
    }

    /// HLG or PQ (Dolby Vision of an iPhone is HLG). Nil: normal colors.
    static func hdr(_ track: AVAssetTrack) -> String? {
        guard let format = track.formatDescriptions.first,
              let light = CMFormatDescriptionGetExtension(format as! CMFormatDescription, extensionKey: kCMFormatDescriptionExtension_TransferFunction) as? String,
              light == kCMFormatDescriptionTransferFunction_ITU_R_2100_HLG as String || light == kCMFormatDescriptionTransferFunction_SMPTE_ST_2084_PQ as String else { return nil }
        return light
    }

    private static let side = 33

    /// From HDR with BT.2020 colors to BT.709. White paper (203 nits, 75 % HLG) stays white: the reader alone makes it grey.
    private static func cube(pq: Bool) -> Data {
        var list: [Float] = []
        list.reserveCapacity(side * side * side * 4)
        for b in 0..<side { for g in 0..<side { for r in 0..<side {
            var c = [r, g, b].map { Double($0) / Double(side - 1) } // 1 in the end: white paper
            if pq {
                c = c.map { let p = pow($0, 1 / 78.84375); return 10_000 * pow(max(p - 0.8359375, 0) / (18.8515625 - 18.6875 * p), 1 / 0.1593017578125) / 203 }
            } else {
                c = c.map { $0 <= 0.5 ? $0 * $0 / 3 : (exp(($0 - 0.55991073) / 0.17883277) + 0.28466892) / 12 }
                let gain = 1000 / 203 * pow(0.2627 * c[0] + 0.678 * c[1] + 0.0593 * c[2], 0.2) // a screen with 1000 nits
                c = c.map { $0 * gain }
            }
            c = [1.6605 * c[0] - 0.5876 * c[1] - 0.0728 * c[2], -0.1246 * c[0] + 1.1329 * c[1] - 0.0083 * c[2], -0.0182 * c[0] - 0.1006 * c[1] + 1.1187 * c[2]].map { max(0, $0) }
            // Light above 0.7 goes softly to 1, with the same color.
            let top = c.max()!
            if top > 0.7 { let soft = (0.7 + 0.3 * (1 - exp((0.7 - top) / 0.3))) / top; c = c.map { $0 * soft } }
            list += c.map { Float(pow($0, 1 / 2.2)) } + [1]
        } } }
        return list.withUnsafeBufferPointer { Data(buffer: $0) }
    }

    /// The decoded pictures of the track. The reader makes a large picture small. The colors of an HDR film stay as they are.
    func output(_ track: AVAssetTrack) -> AVAssetReaderTrackOutput {
        var settings: [String: Any] = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
        if light == nil { settings[AVVideoColorPropertiesKey] = Self.colors } else { settings[AVVideoAllowWideColorKey] = true }
        let seen = Self.seen(track), scale = CGFloat(width) / seen.width
        if scale < 1, FilmImport.squarePixels(track) {
            settings[kCVPixelBufferWidthKey as String] = Int((natural.width * scale / 2).rounded()) * 2
            settings[kCVPixelBufferHeightKey as String] = Int((natural.height * scale / 2).rounded()) * 2
        }
        return AVAssetReaderTrackOutput(track: track, outputSettings: settings)
    }

    /// Draws one picture and gives it to the writer.
    func add(_ sample: CMSampleBuffer, at time: CMTime) -> Bool {
        autoreleasepool {
            guard let source = CMSampleBufferGetImageBuffer(sample), let pool = adaptor.pixelBufferPool else { return false }
            var made: CVPixelBuffer?
            CVPixelBufferPoolCreatePixelBuffer(nil, pool, &made)
            guard let made else { return false }
            let rect = CGRect(x: 0, y: 0, width: width, height: height), box = CGRect(origin: .zero, size: natural).applying(turn)
            // Core Image counts from the bottom, a film from the top.
            let down = CGAffineTransform(a: natural.width / CGFloat(CVPixelBufferGetWidth(source)), b: 0, c: 0, d: -natural.height / CGFloat(CVPixelBufferGetHeight(source)), tx: 0, ty: natural.height)
            let (x, y) = (rect.width / box.width, rect.height / box.height)
            let up = CGAffineTransform(a: x, b: 0, c: 0, d: -y, tx: -box.minX * x, ty: rect.height + box.minY * y)
            let place = down.concatenating(turn).concatenating(up)
            var picture = CIImage(cvPixelBuffer: source, options: [.colorSpace: NSNull()])
            if let table {
                let given = CVBufferCopyAttachment(source, kCVImageBufferTransferFunctionKey, nil) as? String
                if !told { told = true; NSLog("Camera: HDR film %@, pictures %@", light ?? "", given ?? "without a name") }
                if given == nil || given == light {
                    table.setValue(picture, forKey: kCIInputImageKey)
                    picture = table.outputImage ?? picture
                }
            }
            var image = picture.clampedToExtent().transformed(by: place).cropped(to: rect)
            if abs(place.a * place.d - place.b * place.c) < 0.9 { image = picture.transformed(by: place, highQualityDownsample: true).composited(over: image).cropped(to: rect) }
            if let cover { image = cover.composited(over: image) }
            for (key, value) in [(kCVImageBufferColorPrimariesKey, kCVImageBufferColorPrimaries_ITU_R_709_2), (kCVImageBufferTransferFunctionKey, kCVImageBufferTransferFunction_ITU_R_709_2),
                                 (kCVImageBufferYCbCrMatrixKey, kCVImageBufferYCbCrMatrix_ITU_R_709_2)] { CVBufferSetAttachment(made, key, value, .shouldPropagate) }
            context.render(image, to: made, bounds: rect, colorSpace: nil)
            return adaptor.append(made, withPresentationTime: time)
        }
    }
}

/// Makes a film without sound and a file with its sound from any film ("An imported film" in contracts/CONNECTOR.md).
enum FilmImport {
    struct Sound { let url: URL, rate: Double, channels: Int }
    struct Result { let film: Film, sound: Sound?, cut: Bool, copied: Bool }

    static func run(_ source: URL, in folder: URL, maxSeconds: Double, stopped: () -> Bool, progress: (Double) -> Void) throws -> Result {
        let name = "film-\(UUID().uuidString)", target = folder.appendingPathComponent(name + ".mp4"), raw = folder.appendingPathComponent(name + ".f32")
        do {
            guard Disk.free(at: folder) > 250_000_000 else { throw CameraFault.diskFull }
            let asset = AVURLAsset(url: source, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true]), all = asset.tracks(withMediaType: .video)
            guard !asset.hasProtectedContent, let track = all.first(where: { $0.isEnabled }) ?? all.first, track.isDecodable, min(track.naturalSize.width, track.naturalSize.height) >= 2 else { throw CameraFault.filmUnread }
            let copies = canCopy(track)
            let (start, seconds, cut) = try pictures(asset, track, copies: copies, to: target, maxSeconds: maxSeconds, stopped: stopped) { progress($0 * 0.9) }
            let sound = try sound(asset, from: start, seconds: seconds, to: raw, stopped: stopped)
            if stopped() { throw CameraFault.cancelled }
            progress(1)
            let seen = FilmPainter.seen(track), size = copies ? (width: Int(seen.width.rounded()), height: Int(seen.height.rounded())) : FilmPainter.size(track)
            return Result(film: Film(url: target, seconds: seconds, firstMs: nil, width: size.width, height: size.height), sound: sound, cut: cut, copied: copies)
        } catch {
            for file in [target, raw] { try? FileManager.default.removeItem(at: file) }
            if !(error is CameraFault) { NSLog("Camera: %@", "\(error)") }
            if let fault = error as? CameraFault, fault != .encodeFailed { throw fault }
            throw Disk.free(at: folder) < 50_000_000 ? CameraFault.diskFull : .filmUnread
        }
    }

    static func squarePixels(_ track: AVAssetTrack) -> Bool {
        guard let format = track.formatDescriptions.first else { return false }
        let size = CMVideoFormatDescriptionGetDimensions(format as! CMFormatDescription)
        return CGSize(width: Int(size.width), height: Int(size.height)) == track.naturalSize
    }

    /// H.264 with 8 bits, not HDR, at most 720 x 1280, and the file shows it from its first picture on in one piece.
    private static func canCopy(_ track: AVAssetTrack) -> Bool {
        guard track.formatDescriptions.count == 1, let first = track.formatDescriptions.first, squarePixels(track) else { return false }
        let format = first as! CMFormatDescription, turn = track.preferredTransform, seen = FilmPainter.seen(track)
        guard CMFormatDescriptionGetMediaSubType(format) == kCMVideoCodecType_H264, min(seen.width, seen.height) <= 720, max(seen.width, seen.height) <= 1280,
              [turn.a, turn.b, turn.c, turn.d].allSatisfy({ $0 == 0 || abs($0) == 1 }),
              let more = CMFormatDescriptionGetExtensions(format) as? [String: Any],
              let atoms = more[kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms as String] as? [String: Any], let data = atoms["avcC"] as? Data, data.count > 1,
              [66, 77, 88, 100].contains([UInt8](data)[1]) else { return false } // the profiles with 8 bits
        let light = more[kCMFormatDescriptionExtension_TransferFunction as String] as? String
        guard light != kCMFormatDescriptionTransferFunction_ITU_R_2100_HLG as String, light != kCMFormatDescriptionTransferFunction_SMPTE_ST_2084_PQ as String else { return false }
        let parts = track.segments.filter { !$0.isEmpty }
        guard parts.count == 1, let map = parts.first?.timeMapping, abs(map.source.duration.seconds - map.target.duration.seconds) < 0.001,
              let begin = track.makeSampleCursorAtFirstSampleInDecodeOrder() else { return false }
        return begin.presentationTimeStamp.seconds > map.source.start.seconds - 0.001 // else an edit list hides the start
    }

    /// `start`: the time of the first picture in the file.
    private static func pictures(_ asset: AVAsset, _ track: AVAssetTrack, copies: Bool, to target: URL, maxSeconds: Double, stopped: () -> Bool,
                                 progress: (Double) -> Void) throws -> (start: CMTime, seconds: Double, cut: Bool) {
        let painter = copies ? nil : try FilmPainter(track), reader = try AVAssetReader(asset: asset)
        let output = painter?.output(track) ?? AVAssetReaderTrackOutput(track: track, outputSettings: nil)
        output.alwaysCopiesSampleData = false
        guard reader.canAdd(output) else { throw CameraFault.filmUnread }
        reader.add(output)
        let writer = try AVAssetWriter(outputURL: target, fileType: .mp4)
        let input = painter?.input ?? AVAssetWriterInput(mediaType: .video, outputSettings: nil, sourceFormatHint: (track.formatDescriptions[0] as! CMFormatDescription))
        if copies { input.transform = track.preferredTransform }
        input.expectsMediaDataInRealTime = false
        input.mediaTimeScale = 90_000
        writer.add(input)
        guard reader.startReading() else { throw CameraFault.filmUnread }
        guard writer.startWriting() else { throw CameraFault.encodeFailed }
        defer {
            reader.cancelReading()
            if writer.status == .writing { writer.cancelWriting() }
        }
        func ready() throws {
            while !input.isReadyForMoreMediaData {
                if stopped() { throw CameraFault.cancelled }
                guard writer.status == .writing else { throw CameraFault.encodeFailed }
                Thread.sleep(forTimeInterval: 0.002)
            }
        }

        let shift = CMTime(value: 10, timescale: 1) // a film with pictures in another order has decode times before its start
        let late = copies ? FilmJoin.delay(track) : .zero
        var start = CMTime.invalid, end = CMTime.invalid, top = CMTime.invalid, due = CMTime.zero, last: CMSampleBuffer?, told = 0.0
        while let sample = output.copyNextSampleBuffer() {
            if stopped() { throw CameraFault.cancelled }
            guard sample.numSamples > 0 else { continue } // a mark without a picture
            let time = sample.presentationTimeStamp + late // the time in the film
            if !start.isValid {
                (start, top, due) = (time, time, time)
                end = CMTimeMinimum(track.timeRange.end, time + CMTime(seconds: maxSeconds, preferredTimescale: 90_000))
                guard end > start else { throw CameraFault.filmUnread }
                writer.startSession(atSourceTime: start + shift)
            }
            if let painter {
                if time >= end { break }
                // At most 30 pictures a second. Each one keeps its time.
                if last != nil, time.seconds < due.seconds - 0.005 { continue }
                due = CMTimeMaximum(due + CMTime(value: 1, timescale: 30), time)
                try ready()
                guard painter.add(sample, at: time + shift) else { throw CameraFault.encodeFailed }
                last = sample
            } else {
                // The first picture behind the end can carry the ones before it. The second one does not.
                if time > top { if top >= end { break }; top = time }
                try ready()
                guard let copy = FilmJoin.moved(sample, to: time + shift, lasts: nil), input.append(copy) else { throw CameraFault.encodeFailed }
            }
            let now = ProcessInfo.processInfo.systemUptime
            if now - told >= 0.1 { told = now; progress(max(0, min(1, (time - start).seconds / (end - start).seconds))) }
        }
        guard reader.status != .failed, start.isValid else { throw reader.error ?? CameraFault.filmUnread }
        // A last picture that stands for a long time stands to the end.
        if let painter, let last, (end - last.presentationTimeStamp).seconds > 0.1 {
            try ready()
            guard painter.add(last, at: end - CMTime(value: 1, timescale: 30) + shift) else { throw CameraFault.encodeFailed }
        }
        input.markAsFinished()
        writer.endSession(atSourceTime: end + shift)
        let done = DispatchSemaphore(value: 0)
        writer.finishWriting { done.signal() }
        done.wait()
        guard writer.status == .completed else { throw writer.error ?? CameraFault.encodeFailed }
        return (start, (end - start).seconds, (track.timeRange.end - start).seconds > maxSeconds + 0.001)
    }

    /// Raw floats, as long as the film. Nil: no sound track, or one that the phone cannot read.
    private static func sound(_ asset: AVAsset, from start: CMTime, seconds: Double, to target: URL, stopped: () -> Bool) throws -> Sound? {
        guard let track = asset.tracks(withMediaType: .audio).first(where: { $0.isDecodable }), let reader = try? AVAssetReader(asset: asset) else { return nil }
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true,
                                                                             AVLinearPCMIsNonInterleaved: false, AVLinearPCMIsBigEndianKey: false])
        output.alwaysCopiesSampleData = false
        guard reader.canAdd(output) else { return nil }
        reader.add(output)
        reader.timeRange = CMTimeRange(start: start, duration: CMTime(seconds: seconds, preferredTimescale: 90_000))
        guard reader.startReading() else { return nil }
        defer { reader.cancelReading() }
        guard FileManager.default.createFile(atPath: target.path, contents: nil) else { throw CameraFault.diskFull }
        let file = try FileHandle(forWritingTo: target)
        defer { try? file.close() }

        var rate = 0.0, channels = 0, written = 0, all = 0 // in frames
        func silence(to place: Int) throws {
            while written < place {
                let frames = min(place - written, 65_536)
                try file.write(contentsOf: Data(count: frames * channels * 4))
                written += frames
            }
        }
        while written < all || all == 0, let block = output.copyNextSampleBuffer() {
            if stopped() { throw CameraFault.cancelled }
            guard block.numSamples > 0, let data = CMSampleBufferGetDataBuffer(block), let format = CMSampleBufferGetFormatDescription(block)?.audioStreamBasicDescription else { continue }
            if all == 0 {
                (rate, channels, all) = (format.mSampleRate, Int(format.mChannelsPerFrame), Int((seconds * format.mSampleRate).rounded()))
                guard (8000...192_000).contains(rate), (1...8).contains(channels), all > 0 else { break }
            }
            var place = Int(((block.presentationTimeStamp - start).seconds * rate).rounded())
            if abs(place - written) <= Int(rate / 1000) { place = written } // rounded times: no hole and no cut
            try silence(to: min(place, all))
            let skip = max(0, written - place), frames = min(block.numSamples - skip, all - written)
            guard frames > 0 else { continue }
            var bytes = Data(count: frames * channels * 4)
            let count = bytes.count
            guard bytes.withUnsafeMutableBytes({ CMBlockBufferCopyDataBytes(data, atOffset: skip * channels * 4, dataLength: count, destination: $0.baseAddress!) }) == noErr else { break }
            try file.write(contentsOf: bytes)
            written += frames
        }
        guard written > 0, reader.status != .failed else {
            try? FileManager.default.removeItem(at: target)
            return nil
        }
        try silence(to: all)
        return Sound(url: target, rate: rate, channels: channels)
    }
}
