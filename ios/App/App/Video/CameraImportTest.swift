#if DEBUG
import AVFoundation
import CoreGraphics
import ImageIO

/// Imports made films, joins them with a sound, and measures the videos. No UIKit here: it also runs on a Mac.
enum ImportTest {
    struct Kind {
        var width: Int, height: Int, codec = AVVideoCodecType.h264, rate = 30.0, turn = 0.0, seconds = 2.0
        /// Nil: no sound track. `late`: the sound track begins later than the pictures.
        var sound: (rate: Double, channels: Int)? = (48_000, 2), late = 0.0, plain = false
    }
    private static let corners: [(x: Double, y: Double, color: [UInt8])] = [(0, 0, [220, 40, 40]), (0.75, 0, [40, 200, 60]), (0, 0.75, [40, 60, 220]), (0.75, 0.75, [230, 210, 40])]

    /// A film with a color in each corner. In the middle of its time one picture is white, and a click sounds.
    static func film(_ url: URL, _ kind: Kind) throws {
        try? FileManager.default.removeItem(at: url)
        let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
        let video = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: kind.codec, AVVideoWidthKey: kind.width, AVVideoHeightKey: kind.height])
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: video, sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: kind.width, kCVPixelBufferHeightKey as String: kind.height,
            kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any]()])
        let (w, h) = (Double(kind.width), Double(kind.height))
        switch kind.turn {
        case 90: video.transform = CGAffineTransform(a: 0, b: 1, c: -1, d: 0, tx: h, ty: 0)
        case 180: video.transform = CGAffineTransform(a: -1, b: 0, c: 0, d: -1, tx: w, ty: h)
        default: break
        }
        writer.add(video)
        var audio: AVAssetWriterInput?, blocks: AVAssetReaderTrackOutput?, reader: AVAssetReader?
        let wav = url.deletingPathExtension().appendingPathExtension("wav")
        defer { try? FileManager.default.removeItem(at: wav) }
        if let sound = kind.sound {
            try FilmTest.click(wav, seconds: kind.seconds - kind.late, at: kind.seconds / 2 - kind.late)
            let asset = AVURLAsset(url: wav), new = try AVAssetReader(asset: asset)
            let output = AVAssetReaderTrackOutput(track: asset.tracks[0], outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsNonInterleaved: false,
                                                                                           AVLinearPCMIsBigEndianKey: false, AVSampleRateKey: sound.rate, AVNumberOfChannelsKey: sound.channels])
            new.add(output)
            let input = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: sound.rate, AVNumberOfChannelsKey: sound.channels, AVEncoderBitRateKey: 64_000 * sound.channels])
            writer.add(input)
            new.startReading()
            (audio, blocks, reader) = (input, output, new)
        }
        guard writer.startWriting() else { throw writer.error ?? CameraFault.encodeFailed }
        writer.startSession(atSourceTime: .zero)
        let pictures = [false, true].map { draw(kind, white: $0) }, count = Int(kind.seconds * kind.rate)
        var number = 0
        while number < count || audio != nil {
            var idle = true
            if number < count, video.isReadyForMoreMediaData {
                guard adaptor.append(pictures[number == count / 2 ? 1 : 0], withPresentationTime: CMTime(seconds: Double(number) / kind.rate, preferredTimescale: 90_000)) else { throw writer.error ?? CameraFault.encodeFailed }
                number += 1
                if number == count { video.markAsFinished() }
                idle = false
            }
            if let input = audio, input.isReadyForMoreMediaData {
                if let block = blocks?.copyNextSampleBuffer() {
                    let sample = FilmJoin.moved(block, to: block.presentationTimeStamp + CMTime(seconds: kind.late, preferredTimescale: 48_000), lasts: nil)!
                    guard input.append(sample) else { throw writer.error ?? CameraFault.encodeFailed }
                } else { input.markAsFinished(); audio = nil }
                idle = false
            }
            if idle {
                guard writer.status == .writing else { throw writer.error ?? CameraFault.encodeFailed }
                Thread.sleep(forTimeInterval: 0.002)
            }
        }
        _ = reader
        writer.endSession(atSourceTime: CMTime(seconds: kind.seconds, preferredTimescale: 90_000))
        let done = DispatchSemaphore(value: 0)
        writer.finishWriting { done.signal() }
        done.wait()
        guard writer.status == .completed else { throw writer.error ?? CameraFault.encodeFailed }
    }

    private static func draw(_ kind: Kind, white: Bool) -> CVPixelBuffer {
        let (width, height) = (kind.width, kind.height)
        var buffer: CVPixelBuffer?
        CVPixelBufferCreate(nil, width, height, kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [:], kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary, &buffer)
        let picture = buffer!, (w, h) = (Double(width), Double(height))
        CVPixelBufferLockBaseAddress(picture, [])
        defer { CVPixelBufferUnlockBaseAddress(picture, []) }
        let context = CGContext(data: CVPixelBufferGetBaseAddress(picture), width: width, height: height, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(picture),
                                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
        func fill(_ color: [UInt8], _ rect: CGRect) {
            context.setFillColor(CGColor(red: Double(color[0]) / 255, green: Double(color[1]) / 255, blue: Double(color[2]) / 255, alpha: 1))
            context.fill(rect)
        }
        fill(white ? [255, 255, 255] : [60, 70, 80], CGRect(x: 0, y: 0, width: w, height: h))
        if !white, !kind.plain { for c in corners { fill(c.color, CGRect(x: c.x * w, y: (0.75 - c.y) * h, width: w / 4, height: h / 4)) } }
        return picture
    }

    /// The colors in the four corners and the middle, as a player shows the film (with the turn).
    private static func shot(_ url: URL, at seconds: Double) throws -> [[Int]] {
        let maker = AVAssetImageGenerator(asset: AVURLAsset(url: url))
        maker.appliesPreferredTrackTransform = true
        (maker.requestedTimeToleranceBefore, maker.requestedTimeToleranceAfter) = (.zero, .zero)
        let image = try maker.copyCGImage(at: CMTime(seconds: seconds, preferredTimescale: 90_000), actualTime: nil), side = 80
        var bytes = [UInt8](repeating: 0, count: side * side * 4)
        CGContext(data: &bytes, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
            .draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
        return [(8, 8), (72, 8), (8, 72), (72, 72), (40, 40)].map { x, y in (0..<3).map { Int(bytes[(y * side + x) * 4 + $0]) } }
    }
    private static func far(_ a: [[Int]], _ b: [[Int]]) -> Int { zip(a, b).flatMap { zip($0, $1).map { abs($0 - $1) } }.max() ?? 999 }

    /// The numbers of one picture as they are in the file, without the turn: BGRA.
    private struct Raw {
        var width = 0, height = 0, bytes: [UInt8] = []
        func at(_ x: Int, _ y: Int) -> [Int] { [2, 1, 0].map { Int(bytes[(y * width + x) * 4 + $0]) } }
    }
    private static func raw(_ url: URL, picture number: Int) throws -> Raw {
        let asset = AVURLAsset(url: url), reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: asset.tracks(withMediaType: .video)[0], outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
        reader.add(output)
        reader.startReading()
        defer { reader.cancelReading() }
        var i = 0
        while let next = output.copyNextSampleBuffer() {
            guard let buffer = CMSampleBufferGetImageBuffer(next) else { continue }
            i += 1
            guard i > number else { continue }
            CVPixelBufferLockBaseAddress(buffer, .readOnly)
            defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
            var raw = Raw(width: CVPixelBufferGetWidth(buffer), height: CVPixelBufferGetHeight(buffer))
            for y in 0..<raw.height { raw.bytes += UnsafeRawBufferPointer(start: CVPixelBufferGetBaseAddress(buffer)! + y * CVPixelBufferGetBytesPerRow(buffer), count: raw.width * 4) }
            return raw
        }
        throw CameraFault.decodeFailed
    }

    /// The core plays the sound of an import and writes it as WAV. Here: the same samples with 48000 Hz and two channels.
    private static func wav(_ sound: FilmImport.Sound, to url: URL) throws {
        let all = try Data(contentsOf: sound.url).withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }, frames = all.count / sound.channels
        let file = try AVAudioFile(forWriting: url, settings: [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48_000, AVNumberOfChannelsKey: 2, AVLinearPCMBitDepthKey: 24])
        let count = Int((Double(frames) * 48_000 / sound.rate).rounded()), buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(count))!
        buffer.frameLength = AVAudioFrameCount(count)
        for i in 0..<count { for c in 0..<2 { buffer.floatChannelData![c][i] = all[min(frames - 1, Int(Double(i) * sound.rate / 48_000)) * sound.channels + min(c, sound.channels - 1)] } }
        try file.write(from: buffer)
    }

    /// A PNG with a red square and a half green one, each 100 x 100, on nothing.
    static func png(_ width: Int, _ height: Int) -> Data {
        let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        context.setFillColor(CGColor(srgbRed: 1, green: 0, blue: 0, alpha: 1))
        context.fill(CGRect(x: 100, y: height - 250, width: 100, height: 100)) // 150 px from the top
        context.setFillColor(CGColor(srgbRed: 0, green: 1, blue: 0, alpha: 0.5))
        context.fill(CGRect(x: width - 200, y: 150, width: 100, height: 100)) // 250 px from the bottom
        let data = NSMutableData(), target = CGImageDestinationCreateWithData(data, "public.png" as CFString, 1, nil)!
        CGImageDestinationAddImage(target, context.makeImage()!, nil)
        CGImageDestinationFinalize(target)
        return data as Data
    }

    static func run(in folder: URL, _ check: FilmTest.Check) throws {
        let desk = folder.appendingPathComponent("import"), source = desk.appendingPathComponent("source.mp4"), sound = desk.appendingPathComponent("sound.wav"), video = desk.appendingPathComponent("video.mp4")
        try FileManager.default.createDirectory(at: desk, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: desk) }
        func take(_ url: URL, _ seconds: Double = 180) throws -> FilmImport.Result { try FilmImport.run(url, in: desk, maxSeconds: seconds, stopped: { false }, progress: { _ in }) }
        func remove(_ new: FilmImport.Result) { new.film.remove(); if let url = new.sound?.url { try? FileManager.default.removeItem(at: url) } }

        /// Imports, joins and reads back. `white`: ms of the white picture and of the click in the film.
        func trip(_ name: String, _ url: URL, size: CGSize, copied: Bool, turned: Bool = false, seconds: Double, white: Double, pictures: ClosedRange<Int>, sounds: Bool) throws {
            let begin = Date(), new = try take(url), took = -begin.timeIntervalSinceNow, film = try FilmTest.look(new.film.url), at = white / 2000
            let colors = far(try shot(url, at: at), try shot(new.film.url, at: at))
            check("import, \(name)", new.copied == copied && !new.cut && CGSize(width: new.film.width, height: new.film.height) == size && film.size.width.magnitude == size.width && film.size.height.magnitude == size.height
                  && film.turned == turned && film.tracks.hasPrefix("vide") && !film.tracks.contains("soun") && pictures.contains(film.pictures) && abs(film.white - white) < 1 && film.first < 0.1
                  && abs(new.film.seconds - seconds) < 0.05 && abs(film.end - new.film.seconds) < 0.002 && colors < 25,
                  String(format: "%@, %d x %d, %d pictures from %.2f to %.1f ms, white at %.2f ms (made at %.1f), %.3f s, file %.3f s, turned %@, colors at most %d away, took %.1f s, ", new.copied ? "copied" : "new pictures", new.film.width, new.film.height,
                         film.pictures, film.first, film.last, film.white, white, new.film.seconds, film.end, "\(film.turned)", colors, took) + film.tracks)
            if let own = new.sound {
                let bytes = (try FileManager.default.attributesOfItem(atPath: own.url.path)[.size] as? Int) ?? 0, long = Double(bytes / 4 / own.channels) / own.rate
                check("its sound, \(name)", sounds && abs(long - new.film.seconds) < 0.001, String(format: "%.0f Hz, %d channels, %.4f s, film %.4f s", own.rate, own.channels, long, new.film.seconds))
                try wav(own, to: sound)
            } else {
                check("its sound, \(name)", !sounds, "none")
                try FilmTest.click(sound, seconds: new.film.seconds, at: white / 1000)
            }
            _ = try FilmJoin.run(film: new.film.url, cutMs: 0, sound: sound, to: video, stopped: { false }, progress: { _ in })
            let seen = try FilmTest.look(video), after = far(try shot(url, at: at), try shot(video, at: at))
            check("its video, \(name)", abs(seen.white - seen.click) < 10 && abs(seen.white - white) < 10 && seen.click > 0 && seen.size.width.magnitude == size.width && seen.size.height.magnitude == size.height && seen.turned == turned
                  && abs(seen.pictures - film.pictures) <= 3 && abs(seen.end - seconds) < 0.05 && after < 25 && seen.kinds == "AAC 48000 Hz 2 ch",
                  String(format: "picture %.2f ms, sound %.2f ms, error %.2f ms; %d pictures, %.0f x %.0f, %.3f s, colors at most %d away, ", seen.white, seen.click, seen.white - seen.click, seen.pictures, seen.size.width, seen.size.height, seen.end, after) + seen.tracks)
            remove(new)
        }
        /// One fault does not hide the other checks.
        func attempt(_ name: String, _ body: () throws -> Void) { do { try body() } catch { check(name, false, "\(error)") } }

        let tall = CGSize(width: 720, height: 1280), wide = CGSize(width: 1280, height: 720)
        let kinds: [(String, Kind, CGSize, Bool, ClosedRange<Int>)] = [
            ("upright 720 x 1280", Kind(width: 720, height: 1280), tall, true, 60...60),
            ("landscape 1280 x 720 without sound", Kind(width: 1280, height: 720, sound: nil), wide, true, 60...60),
            ("square 1080 x 1080, 44100 Hz mono", Kind(width: 1080, height: 1080, sound: (44_100, 1)), CGSize(width: 720, height: 720), false, 60...60),
            ("60 pictures a second and a turn flag of 90", Kind(width: 1280, height: 720, rate: 60, turn: 90), tall, true, 120...120),
            ("HEVC 1920 x 1080 with a turn flag of 90", Kind(width: 1920, height: 1080, codec: .hevc, turn: 90), tall, false, 60...60),
            ("1920 x 1080 upside down, the sound begins late", Kind(width: 1920, height: 1080, turn: 180, late: 0.5), wide, false, 60...60),
            ("HEVC 4K, 60 pictures a second", Kind(width: 3840, height: 2160, codec: .hevc, rate: 60, seconds: 1), wide, false, 29...31),
        ]
        for (name, kind, size, copied, count) in kinds {
            attempt("import, \(name)") {
                try film(source, kind)
                try trip(name, source, size: size, copied: copied, turned: copied && kind.turn != 0, seconds: kind.seconds, white: kind.seconds * 500, pictures: count, sounds: kind.sound != nil)
            }
        }
        // Films that no encoder of the phone makes: pictures in another order, a start that an edit list hides, HDR.
        let other = Data(base64Encoded: bFrames)!
        attempt("import, B pictures") {
            try other.write(to: source)
            try trip("B pictures", source, size: CGSize(width: 160, height: 284), copied: true, seconds: 2.5, white: 1500, pictures: 75...75, sounds: true)
        }
        attempt("import, a hidden start") {
            var cut = other
            for (place, byte) in hiddenStart { cut[place] = byte }
            try cut.write(to: source)
            try trip("a hidden start", source, size: CGSize(width: 160, height: 284), copied: false, seconds: 2, white: 1000, pictures: 59...61, sounds: true)
        }
        attempt("import, HDR") {
            try Data(base64Encoded: hlg)!.write(to: source)
            let new = try take(source), grey = try raw(new.film.url, picture: 10).at(160, 90)
            check("import, HDR: white paper (75 % HLG) stays bright and grey", !new.copied && new.film.width == 320 && grey.min()! > 200 && grey.max()! - grey.min()! < 8 && abs(new.film.seconds - 1) < 0.01, "\(grey), \(new.film.seconds) s")
            remove(new)
        }
        // Longer than allowed: only the start.
        for (name, kind) in [("copied", Kind(width: 720, height: 1280)), ("new pictures", Kind(width: 1080, height: 1080))] {
            attempt("a long film, \(name)") {
                try film(source, kind)
                let new = try take(source, 1.2), seen = try FilmTest.look(new.film.url)
                check("a long film, \(name)", new.cut && abs(new.film.seconds - 1.2) < 0.001 && abs(seen.end - 1.2) < 0.01 && (35...37).contains(seen.pictures) && abs(seen.white - 1000) < 1, "\(new.film.seconds) s, file \(seen.end) s, \(seen.pictures) pictures")
                remove(new)
            }
        }
        // Faults, and nothing stays.
        func fails(_ url: URL, stop: Int = .max) -> String {
            var looks = 0
            do { _ = try FilmImport.run(url, in: desk, maxSeconds: 180, stopped: { looks += 1; return looks > stop }, progress: { _ in }); return "no error" } catch { return (error as? CameraFault)?.rawValue ?? "\(error)" }
        }
        let text = desk.appendingPathComponent("text.mp4"), half = desk.appendingPathComponent("half.mp4")
        try Data("this is not a film".utf8).write(to: text)
        try Data(contentsOf: source).prefix(20_000).write(to: half)
        try FilmTest.click(sound, seconds: 1, at: 0.5)
        let answers = [fails(text), fails(half), fails(sound), fails(source, stop: 20)]
        check("a file that is no film, a damaged one, one without pictures, a stop", answers == ["film_unread", "film_unread", "film_unread", "cancelled"], "\(answers)")
        let left = try FileManager.default.contentsOfDirectory(atPath: desk.path).filter { !["source.mp4", "sound.wav", "video.mp4", "text.mp4", "half.mp4"].contains($0) }
        check("an import leaves nothing", left.isEmpty, left.joined(separator: ", "))

        for (name, kind) in [("720 x 1280", Kind(width: 720, height: 1280, sound: nil, plain: true)), ("1280 x 720", Kind(width: 1280, height: 720, sound: nil, plain: true)), ("turned by 90", Kind(width: 1280, height: 720, turn: 90, sound: nil, plain: true))] {
            attempt("a PNG on a film, \(name)") {
                try film(source, kind)
                let new = try take(source), (w, h) = (new.film.width, new.film.height)
                defer { remove(new) }
                try FilmTest.click(sound, seconds: 1.8, at: 0.89) // the video begins 110 ms after the film
                var told: [Double] = []
                _ = try FilmJoin.run(film: new.film.url, cutMs: 110, sound: sound, overlay: png(w, h), to: video, stopped: { false }, progress: { told.append($0) })
                let seen = try FilmTest.look(video), film = try raw(new.film.url, picture: 10).at(20, 20), now = try raw(video, picture: 10)
                guard now.width == w, now.height == h else { return check("a PNG on a film, \(name)", false, "\(now.width) x \(now.height)") }
                /// How far the edges of a square are from their place: left, right, top, bottom.
                func rim(_ x: Int, _ y: Int) -> [Int] {
                    let color = now.at(x + 50, y + 50)
                    func away(_ a: [Int], _ b: [Int]) -> Int { zip(a, b).reduce(0) { $0 + abs($1.0 - $1.1) } }
                    func ends(_ pixel: (Int) -> [Int]) -> [Int] {
                        let inside = (0..<200).filter { away(pixel($0), color) < away(pixel($0), film) }
                        return [(inside.first ?? -99) - 50, (inside.last ?? -99) - 149]
                    }
                    return ends { now.at(x - 50 + $0, y + 50) } + ends { now.at(x + 50, y - 50 + $0) }
                }
                let red = now.at(150, 200), green = now.at(w - 150, h - 200), wish = [Double(film[0]) / 2, 127.5 + Double(film[1]) / 2, Double(film[2]) / 2]
                let awayRed = zip(red, [255, 0, 0]).map { abs($0 - $1) }.max()!, awayGreen = zip(green, wish).map { abs(Double($0) - $1) }.max()!
                let one = rim(100, 150), two = rim(w - 200, h - 250)
                check("a PNG on a film, \(name)", one.allSatisfy { abs($0) <= 2 } && two.allSatisfy { abs($0) <= 2 } && awayRed <= 12 && awayGreen <= 12 && !seen.turned,
                      "edges of the red square \(one) px away, of the green one \(two) px; red \(red), half green \(green), wished \(wish)")
                check("time with a PNG, \(name)", abs(seen.white - seen.click) < 10 && abs(seen.white - 890) < 10 && (54...56).contains(seen.pictures) && abs(seen.end - 1.8) < 0.05 && told.last == 1 && told == told.sorted(),
                      String(format: "picture %.2f ms, sound %.2f ms, error %.2f ms; %d pictures from %.1f to %.1f ms, %.3f s", seen.white, seen.click, seen.white - seen.click, seen.pictures, seen.first, seen.last, seen.end))
            }
        }
        // The film ends before the sound, and a PNG with another size.
        attempt("a short film with a PNG") {
            let new = try take(source)
            defer { remove(new) }
            try FilmTest.click(sound, seconds: 4, at: 1)
            _ = try FilmJoin.run(film: new.film.url, cutMs: 0, sound: sound, overlay: png(720, 1280), to: video, stopped: { false }, progress: { _ in })
            let seen = try FilmTest.look(video), last = try raw(video, picture: seen.pictures - 1).at(150, 200)
            check("the last picture stays to the end, with a PNG", abs(seen.end - 4) < 0.05 && seen.last > 3900 && last[0] > 240 && last[1] < 15, "\(seen.pictures) pictures, the last at \(seen.last) ms, \(seen.end) s, red \(last)")
            var answer = "no error"
            do { _ = try FilmJoin.run(film: new.film.url, cutMs: 0, sound: sound, overlay: png(100, 100), to: video, stopped: { false }, progress: { _ in }) } catch { answer = (error as? CameraFault)?.rawValue ?? "\(error)" }
            check("a PNG with another size", answer == "encode_failed", answer)
        }
    }

    /// Made with ffmpeg: H.264 with B pictures, 160 x 284, 2.5 s, a white picture and a click at 1.5 s.
    private static let bFrames = """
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
"""
    /// These bytes turn it into the film that `ffmpeg -ss 0.5 -c copy` makes: its edit list hides the first 0.5 s.
    private static let hiddenStart: [(Int, UInt8)] = [(2257, 7), (2258, 208), (2377, 7), (2378, 208), (2465, 7), (2466, 208), (2469, 34), (2509, 154), (2698, 0), (2699, 0), (2700, 0), (2701, 0), (2702, 0), (2703, 0), (2704, 0), (2705, 0), (2706, 0), (2707, 0), (2708, 0), (2709, 0), (2710, 0), (2822, 17), (2823, 240), (4194, 7), (4195, 208), (4282, 7), (4283, 208), (4286, 97), (4287, 192), (4529, 9), (4530, 43), (4565, 9), (4566, 43)]
    /// Made with ffmpeg: HEVC with 10 bits, BT.2020 and HLG, 320 x 180, 1 s, 75 % grey (white paper).
    private static let hlg = """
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
"""
}
#endif
