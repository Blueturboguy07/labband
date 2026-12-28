#if DEBUG
import AVFoundation
import CoreGraphics

/// Debug only: pictures without a camera. A grey picture with a moving bar, or a white one.
enum DrawnPicture {
    static func make(_ number: Int, white: Bool) -> CVPixelBuffer {
        var buffer: CVPixelBuffer?
        CVPixelBufferCreate(nil, FilmWriter.width, FilmWriter.height, kCVPixelFormatType_32BGRA,
                            [kCVPixelBufferIOSurfacePropertiesKey: [:], kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary, &buffer)
        let picture = buffer!
        CVPixelBufferLockBaseAddress(picture, [])
        defer { CVPixelBufferUnlockBaseAddress(picture, []) }
        let context = context(picture)
        context.setFillColor(white ? CGColor(red: 1, green: 1, blue: 1, alpha: 1) : CGColor(red: 0.1, green: 0.25, blue: 0.35, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: FilmWriter.width, height: FilmWriter.height))
        guard !white else { return picture }
        context.setFillColor(CGColor(red: 0.9, green: 0.5, blue: 0.1, alpha: 1))
        context.fill(CGRect(x: number * 12 % FilmWriter.width, y: 0, width: 40, height: FilmWriter.height)) // moves
        context.fill(CGRect(x: 40, y: FilmWriter.height - 240, width: 200, height: 200)) // top left: shows a turn or a mirror
        return picture
    }

    static func image(_ picture: CVPixelBuffer) -> CGImage? {
        CVPixelBufferLockBaseAddress(picture, [])
        defer { CVPixelBufferUnlockBaseAddress(picture, []) }
        return context(picture).makeImage()
    }

    static func sample(_ picture: CVPixelBuffer, _ time: CMTime) -> CMSampleBuffer {
        var format: CMFormatDescription?, sample: CMSampleBuffer?
        CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: picture, formatDescriptionOut: &format)
        var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: time, decodeTimeStamp: .invalid)
        CMSampleBufferCreateReadyWithImageBuffer(allocator: nil, imageBuffer: picture, formatDescription: format!, sampleTiming: &timing, sampleBufferOut: &sample)
        return sample!
    }

    private static func context(_ picture: CVPixelBuffer) -> CGContext {
        CGContext(data: CVPixelBufferGetBaseAddress(picture), width: FilmWriter.width, height: FilmWriter.height, bitsPerComponent: 8,
                  bytesPerRow: CVPixelBufferGetBytesPerRow(picture), space: CGColorSpaceCreateDeviceRGB(),
                  bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    }
}

/// Joins made films with a made click, and measures the video. No UIKit here: it also runs on a Mac.
enum FilmTest {
    typealias Check = (_ name: String, _ ok: Bool, _ detail: String) -> Void

    /// `at`: the time of each picture in s after the first one. The picture `white` is white.
    static func film(_ url: URL, at times: [Double], white: Int, from start: Double = 86_400.123_4) throws -> Film? {
        let writer = try FilmWriter(url)
        for (i, time) in times.enumerated() {
            // The film of a camera drops a picture when the encoder is busy. This test film must have all of them (a slow runner: 149 of 240).
            Thread.sleep(forTimeInterval: 0.02)
            var waits = 0
            while i > 0, !writer.ready, waits < 500 { Thread.sleep(forTimeInterval: 0.01); waits += 1 }
            let sample = DrawnPicture.sample(DrawnPicture.make(i, white: i == white), .zero)
            guard writer.add(sample, at: CMTime(seconds: start + time, preferredTimescale: 1_000_000_000)) else { return nil }
        }
        return writer.finish()
    }

    /// Like a file of `export.render`: 48000 Hz, stereo, 24 bit. Silence with one click.
    static func click(_ url: URL, seconds: Double, at: Double) throws {
        let file = try AVAudioFile(forWriting: url, settings: [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48_000, AVNumberOfChannelsKey: 2, AVLinearPCMBitDepthKey: 24])
        let frames = Int(seconds * 48_000), buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(frames))!
        buffer.frameLength = AVAudioFrameCount(frames)
        for c in 0..<2 {
            memset(buffer.floatChannelData![c], 0, frames * 4)
            for i in 0..<480 { buffer.floatChannelData![c][Int(at * 48_000) + i] = 0.8 * Float(sin(2 * .pi * 1000 * Double(i) / 48_000 + .pi / 2)) }
        }
        try file.write(from: buffer)
    }

    struct Seen { var white = -1.0, click = -1.0, pictures = 0, first = -1.0, last = -1.0, end = 0.0, size = CGSize.zero, turned = false, tracks = "", kinds = "", codec = "", times: [Double] = [] }

    /// Reads a video back like a player: the ms of the white picture and of the click.
    static func look(_ url: URL) throws -> Seen {
        let asset = AVURLAsset(url: url, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
        var seen = Seen()
        seen.end = asset.duration.seconds
        seen.tracks = asset.tracks.map { "\($0.mediaType.rawValue) \(String(format: "%.3f", $0.timeRange.duration.seconds)) s" }.joined(separator: ", ")
        guard let video = asset.tracks(withMediaType: .video).first else { return seen }
        seen.size = video.naturalSize.applying(video.preferredTransform)
        seen.turned = !video.preferredTransform.isIdentity
        if let format = video.formatDescriptions.first { seen.codec = CMFormatDescriptionGetMediaSubType(format as! CMFormatDescription) == kCMVideoCodecType_H264 ? "H.264" : "not H.264" }
        let reader = try AVAssetReader(asset: asset)
        let pictures = AVAssetReaderTrackOutput(track: video, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
        reader.add(pictures)
        reader.startReading()
        while let next = pictures.copyNextSampleBuffer() {
            guard let picture = CMSampleBufferGetImageBuffer(next) else { continue }
            let ms = Clock.ms(next.presentationTimeStamp)
            if seen.pictures == 0 { seen.first = ms }
            seen.pictures += 1
            seen.times.append(ms)
            seen.last = ms
            CVPixelBufferLockBaseAddress(picture, .readOnly)
            let row = CVPixelBufferGetBaseAddress(picture)! + CVPixelBufferGetBytesPerRow(picture) * (CVPixelBufferGetHeight(picture) / 2)
            let bytes = row.assumingMemoryBound(to: UInt8.self), width = CVPixelBufferGetWidth(picture)
            let bright = (0..<width).allSatisfy { bytes[$0 * 4] > 200 }
            CVPixelBufferUnlockBaseAddress(picture, .readOnly)
            if bright, seen.white < 0 { seen.white = ms }
        }
        guard let sound = asset.tracks(withMediaType: .audio).first else { return seen }
        let kind = (sound.formatDescriptions.first as! CMAudioFormatDescription).audioStreamBasicDescription!
        seen.kinds = "\(kind.mFormatID == kAudioFormatMPEG4AAC ? "AAC" : "?") \(Int(kind.mSampleRate)) Hz \(kind.mChannelsPerFrame) ch"
        let ears = try AVAssetReader(asset: asset)
        let blocks = AVAssetReaderTrackOutput(track: sound, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true,
                                                                             AVLinearPCMIsNonInterleaved: false, AVLinearPCMIsBigEndianKey: false])
        ears.add(blocks)
        ears.startReading()
        while seen.click < 0, let block = blocks.copyNextSampleBuffer() {
            guard let data = CMSampleBufferGetDataBuffer(block) else { continue }
            var all = [Float](repeating: 0, count: CMBlockBufferGetDataLength(data) / 4)
            CMBlockBufferCopyDataBytes(data, atOffset: 0, dataLength: all.count * 4, destination: &all)
            if let i = all.firstIndex(where: { abs($0) > 0.4 }) { seen.click = Clock.ms(block.presentationTimeStamp) + Double(i / 2) / 48 }
        }
        return seen
    }

    /// The left channel of a video of 48000 Hz and two channels, as a player gives it: sample 0 belongs to the time 0.
    static func hear(_ url: URL) throws -> [Float] {
        let asset = AVURLAsset(url: url, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
        guard let track = asset.tracks(withMediaType: .audio).first else { return [] }
        let ears = try AVAssetReader(asset: asset)
        let blocks = AVAssetReaderTrackOutput(track: track, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true,
                                                                             AVLinearPCMIsNonInterleaved: false, AVLinearPCMIsBigEndianKey: false])
        ears.add(blocks)
        ears.startReading()
        var heard: [Float] = []
        while let block = blocks.copyNextSampleBuffer() {
            guard let data = CMSampleBufferGetDataBuffer(block) else { continue }
            var all = [Float](repeating: 0, count: CMBlockBufferGetDataLength(data) / 4)
            CMBlockBufferCopyDataBytes(data, atOffset: 0, dataLength: all.count * 4, destination: &all)
            let place = Int((block.presentationTimeStamp.seconds * 48_000).rounded())
            if place > heard.count { heard += [Float](repeating: 0, count: place - heard.count) }
            heard += stride(from: max(0, heard.count - place) * 2, to: all.count, by: 2).map { all[$0] }
        }
        return heard
    }

    /// The clicks at these times (s): how far each one is away (ms), how loud it is, and the loudest sound beside them.
    static func clicks(_ heard: [Float], at times: [Double]) -> (far: [Double], loud: [Float], beside: Float) {
        func part(_ from: Double, _ to: Double) -> Range<Int> { let a = min(heard.count, max(0, Int(from * 48_000))); return a..<max(a, min(heard.count, Int(to * 48_000))) }
        var far: [Double] = [], loud: [Float] = [], beside: Float = 0, silentFrom = 0.0
        for time in times {
            let near = part(time - 0.06, time + 0.06), top = heard[near].reduce(0) { max($0, abs($1)) }
            loud.append(top)
            far.append(top > 0 ? (Double(heard[near].firstIndex { abs($0) >= top * 0.3 }!) / 48_000 - time) * 1000 : 999)
        }
        for time in times.sorted() + [Double(heard.count) / 48_000 + 0.06] {
            beside = heard[part(silentFrom, time - 0.06)].reduce(beside) { max($0, abs($1)) }
            silentFrom = time + 0.35
        }
        return (far, loud, beside)
    }

    /// Returns the last joined video.
    @discardableResult
    static func run(in folder: URL, _ check: Check) throws -> URL {
        // The times of a real camera are not even.
        let even = (0..<240).map { Double($0) / 30 }, shaky = even.enumerated().map { $1 + ($0 % 3 == 1 ? 0.004 : 0) }
        let raw = folder.appendingPathComponent("film.mp4"), wav = folder.appendingPathComponent("click.wav"), out = folder.appendingPathComponent("video.mp4")
        defer { for file in [raw, wav] { try? FileManager.default.removeItem(at: file) } }
        guard let film = try film(raw, at: shaky, white: 150) else { check("a film is written", false, ""); return out }
        let seen = try look(raw)
        check("the film", seen.pictures == 240 && abs(seen.white - shaky[150] * 1000) < 0.1 && seen.size == CGSize(width: 720, height: 1280) && !seen.turned && seen.click < 0 && abs(film.firstMs! - 86_400_123.4) < 0.01,
              String(format: "%d pictures, white at %.2f ms (made at %.2f), %.0f x %.0f, first %.1f ms, ", seen.pictures, seen.white, shaky[150] * 1000, seen.size.width, seen.size.height, film.firstMs!) + seen.tracks)

        // cutMs, seconds of the sound: on a key frame, between two key frames, the film starts later, the film ends before the sound.
        for (cut, seconds) in [(0.0, 7.0), (3000, 4), (3917.3, 3), (4980, 2), (-250, 6), (1500, 9)] {
            let white = shaky[150] * 1000 - cut
            try click(wav, seconds: seconds, at: white / 1000)
            var told: [Double] = []
            let length = try FilmJoin.run(film: raw, cutMs: cut, sound: wav, to: out, stopped: { false }, progress: { told.append($0) })
            let video = try look(out)
            check("join, cut \(cut) ms", abs(video.white - video.click) < 10 && abs(video.click - white) < 10 && abs(video.end - seconds) < 0.05 && length == seconds && told.last == 1
                  && video.size == seen.size && !video.turned && video.kinds == "AAC 48000 Hz 2 ch" && video.first < 40,
                  String(format: "picture %.2f ms, sound %.2f ms, error %.2f ms; %d pictures from %.1f to %.1f ms, %.3f s, ", video.white, video.click, video.white - video.click, video.pictures, video.first, video.last, video.end)
                  + "\(video.tracks), \(video.kinds)")
        }
        func fails(_ cut: Double, stopped: Bool = false) -> String {
            let half = folder.appendingPathComponent("half.mp4")
            do { _ = try FilmJoin.run(film: raw, cutMs: cut, sound: wav, to: half, stopped: { stopped }, progress: { _ in }); return "no error" } catch {
                return ((error as? CameraFault)?.rawValue ?? "\(error)") + (FileManager.default.fileExists(atPath: half.path) ? ", a half file stays" : "")
            }
        }
        check("bad times and a stop", fails(9000) == "bad_time" && fails(-1001) == "bad_time" && fails(0, stopped: true) == "cancelled", "\(fails(9000)), \(fails(-1001)), \(fails(0, stopped: true))")
        let left = try FileManager.default.contentsOfDirectory(atPath: folder.path).filter { $0 != "video.mp4" && $0 != "film.mp4" && $0 != "click.wav" }
        check("no other file stays", left.isEmpty, left.joined(separator: ", "))
        return out
    }
}
#endif
