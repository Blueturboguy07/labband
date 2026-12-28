import AVFoundation

/// Error codes of the plugin `Camera` (contracts/CONNECTOR.md).
enum CameraFault: String, Error {
    case cameraDenied = "camera_denied", photosDenied = "photos_denied", noCamera = "no_camera", cameraFailed = "camera_failed", notOpen = "not_open"
    case busy, diskFull = "disk_full", diskError = "disk_error", encodeFailed = "encode_failed", decodeFailed = "decode_failed", filmUnread = "film_unread", badTime = "bad_time"
    case notFound = "not_found", cancelled
}

/// A film without sound. `firstMs` is the time of its first picture on the host clock. An imported film has none.
struct Film {
    let url: URL, seconds: Double, firstMs: Double?, width: Int, height: Int
    var json: [String: Any] { ["path": url.path, "seconds": seconds, "firstMs": firstMs ?? NSNull(), "width": width, "height": height] }
    func remove() { try? FileManager.default.removeItem(at: url) }
}

enum Clock {
    static func ms(_ time: CMTime) -> Double { time.seconds * 1000 }
    static var nowMs: Double { ms(CMClockGetTime(CMClockGetHostTimeClock())) }
}

enum Disk {
    /// Free bytes, with what the system deletes when an app needs space.
    static func free(at folder: URL) -> Int64 {
        let keys: Set<URLResourceKey> = [.volumeAvailableCapacityKey, .volumeAvailableCapacityForImportantUsageKey]
        // A new URL each time: a URL keeps its first answer.
        guard let values = try? URL(fileURLWithPath: folder.path).resourceValues(forKeys: keys) else { return .max }
        return max(Int64(values.volumeAvailableCapacity ?? 0), values.volumeAvailableCapacityForImportantUsage ?? 0)
    }
}

/// Writes the pictures of the camera into an MP4 file. Each picture keeps its time. Not thread safe: the caller has one queue for it.
final class FilmWriter {
    static let width = 720, height = 1280
    private let writer: AVAssetWriter, input: AVAssetWriterInput
    var url: URL { writer.outputURL }
    private var first = CMTime.invalid, last = CMTime.invalid
    /// Seconds from the first to the last picture.
    var length: Double { first.isValid ? (last - first).seconds : 0 }
    var firstMs: Double? { first.isValid ? Clock.ms(first) : nil }
    var ready: Bool { input.isReadyForMoreMediaData }
    /// How many pictures came while the encoder was busy. They are not in the film.
    private(set) var lost = 0

    static func settings(_ width: Int, _ height: Int) -> [String: Any] {
        [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: width, AVVideoHeightKey: height,
         AVVideoCompressionPropertiesKey: [
             AVVideoAverageBitRateKey: 4_000_000, AVVideoProfileLevelKey: AVVideoProfileLevelH264MainAutoLevel, AVVideoExpectedSourceFrameRateKey: 30,
             AVVideoMaxKeyFrameIntervalKey: 30, AVVideoMaxKeyFrameIntervalDurationKey: 1, AVVideoAllowFrameReorderingKey: false,
         ] as [String: Any]]
    }

    init(_ url: URL) throws {
        writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
        var settings = Self.settings(Self.width, Self.height)
        settings[AVVideoScalingModeKey] = AVVideoScalingModeResizeAspectFill // a camera without 720p
        input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
        input.expectsMediaDataInRealTime = true
        input.mediaTimeScale = 90_000 // the default (600) moves a picture by up to 0.8 ms
        writer.add(input)
        guard writer.startWriting() else { throw writer.error ?? CameraFault.cameraFailed }
    }

    /// `time` is on the host clock. False: the file is broken, and no more picture can come in.
    func add(_ sample: CMSampleBuffer, at time: CMTime) -> Bool {
        if first.isValid, time <= last { return true }
        if first.isValid, !input.isReadyForMoreMediaData { lost += 1; return writer.status == .writing } // a slow moment: this picture is lost, the times stay right
        var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: time, decodeTimeStamp: .invalid), copy: CMSampleBuffer?
        CMSampleBufferCreateCopyWithNewTiming(allocator: nil, sampleBuffer: sample, sampleTimingEntryCount: 1, sampleTimingArray: &timing, sampleBufferOut: &copy)
        guard let copy else { return true }
        if !first.isValid { writer.startSession(atSourceTime: time) }
        guard input.append(copy) else { return false }
        if !first.isValid { first = time }
        last = time
        return true
    }

    /// Ends the file. Nil when nothing good is in it. Blocks for a moment.
    func finish() -> Film? {
        guard first.isValid, writer.status == .writing else { cancel(); return nil }
        let end = last + CMTime(value: 1, timescale: 30), done = DispatchSemaphore(value: 0)
        input.markAsFinished()
        writer.endSession(atSourceTime: end)
        writer.finishWriting { done.signal() }
        done.wait()
        guard writer.status == .completed else { cancel(); return nil }
        return Film(url: writer.outputURL, seconds: (end - first).seconds, firstMs: Clock.ms(first), width: Self.width, height: Self.height)
    }

    func cancel() {
        if writer.status == .writing { writer.cancelWriting() }
        try? FileManager.default.removeItem(at: writer.outputURL)
    }
}

/// Puts a film and a sound file into one MP4. The pictures are copied, not encoded again, when nothing lies on them.
enum FilmJoin {
    /// The place `cutMs` of the film and the first sample of the sound are the start of the video. The sound gives the length. Returns the seconds.
    /// `overlay`: a transparent PNG as large as the film.
    static func run(film: URL, cutMs: Double, sound: URL, overlay: Data? = nil, to target: URL, stopped: () -> Bool, progress: (Double) -> Void) throws -> Double {
        let pictures = AVURLAsset(url: film, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true]), voice = AVURLAsset(url: sound)
        guard let track = pictures.tracks(withMediaType: .video).first, let format = track.formatDescriptions.first,
              let tone = voice.tracks(withMediaType: .audio).first, let wav = try? AVAudioFile(forReading: sound), wav.length > 0 else { throw CameraFault.decodeFailed }
        let seconds = Double(wav.length) / wav.fileFormat.sampleRate
        guard cutMs >= -1000, cutMs < track.timeRange.end.seconds * 1000 else { throw CameraFault.badTime }
        let size = (try? film.resourceValues(forKeys: [.fileSizeKey]).fileSize).flatMap { $0 } ?? 0
        guard Disk.free(at: target.deletingLastPathComponent()) > Int64(size) * (overlay == nil ? 1 : 2) + 50_000_000 else { throw CameraFault.diskFull }

        // The new file counts in the time of the film, 10 s later, so no time is under 0.
        let shift = CMTime(value: 10, timescale: 1)
        // Added to the time of a picture from the reader, it gives the time in the new file.
        let place = overlay == nil ? shift + delay(track) : shift
        let start = shift + CMTime(seconds: cutMs / 1000, preferredTimescale: 90_000)
        let end = start + CMTime(value: wav.length, timescale: CMTimeScale(wav.fileFormat.sampleRate))

        let filmReader = try AVAssetReader(asset: pictures), soundReader = try AVAssetReader(asset: voice)
        let painter = try overlay.map { try FilmPainter(track, cover: $0) }
        let copied = painter?.output(track) ?? AVAssetReaderTrackOutput(track: track, outputSettings: nil)
        let samples = AVAssetReaderTrackOutput(track: tone, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true,
                                                                             AVLinearPCMIsNonInterleaved: false, AVLinearPCMIsBigEndianKey: false])
        copied.alwaysCopiesSampleData = false
        filmReader.add(copied)
        soundReader.add(samples)

        // The writer leaves files of its own next to the video, so it gets a folder that goes away.
        let desk = target.deletingLastPathComponent().appendingPathComponent("join-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: desk, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: desk) }
        let work = desk.appendingPathComponent("video.mp4")
        let writer = try AVAssetWriter(outputURL: work, fileType: .mp4)
        writer.shouldOptimizeForNetworkUse = true
        let video = painter?.input ?? AVAssetWriterInput(mediaType: .video, outputSettings: nil, sourceFormatHint: (format as! CMFormatDescription))
        if painter == nil { video.transform = track.preferredTransform }
        video.mediaTimeScale = 90_000
        let audio = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48_000, AVNumberOfChannelsKey: 2,
                                                                           AVEncoderBitRateKey: 192_000])
        for input in [video, audio] { input.expectsMediaDataInRealTime = false; writer.add(input) }
        guard filmReader.startReading(), soundReader.startReading() else { throw CameraFault.decodeFailed }
        guard writer.startWriting() else { throw fault(writer.error) }
        defer {
            filmReader.cancelReading(); soundReader.cancelReading()
            if writer.status == .writing { writer.cancelWriting() }
        }
        writer.startSession(atSourceTime: start) // hides the pictures between the key frame and the start

        var waiting = try head(copied, start - place, decoded: painter != nil)[...], began = false
        var filmEnds = false, soundEnds = false, filmAt = 0.0, soundAt = 0.0, told = 0.0
        while !filmEnds || !soundEnds {
            if stopped() { throw CameraFault.cancelled }
            var idle = true
            if !filmEnds, video.isReadyForMoreMediaData {
                idle = false
                // One picture ahead: the last one stays until the end of the sound.
                if waiting.count < 2, let next = picture(copied), next.presentationTimeStamp + place < end { waiting.append(next) }
                guard let now = waiting.popFirst() else { throw CameraFault.decodeFailed }
                let own = now.presentationTimeStamp + place
                // The film starts later than the sound: its first picture stands from the start on. A new picture has no key frame before the start.
                let begins = !began && (own > start || painter != nil) ? start : own
                // A new last picture: once more at the end, so that it stays.
                if painter != nil, waiting.isEmpty, (end - begins).seconds > 0.1, let tail = moved(now, to: end - shift - CMTime(value: 1, timescale: 30), lasts: nil) { waiting.append(tail) }
                let next = waiting.first.map { $0.presentationTimeStamp + place }
                if let painter {
                    guard painter.add(now, at: begins) else { throw fault(writer.error) }
                } else {
                    // Pictures in another order (a film from another app) keep their own length.
                    let lasts = (next ?? end) - begins
                    guard let sample = moved(now, to: begins, lasts: lasts > .zero ? lasts : nil) else { throw CameraFault.encodeFailed }
                    guard video.append(sample) else { throw fault(writer.error) }
                }
                began = true
                filmAt = next == nil ? seconds : (begins - start).seconds
                if next == nil {
                    guard filmReader.status != .failed else { throw CameraFault.decodeFailed }
                    filmEnds = true
                    video.markAsFinished()
                }
            }
            if !soundEnds, audio.isReadyForMoreMediaData {
                idle = false
                if let block = samples.copyNextSampleBuffer() {
                    guard block.numSamples > 0 else { continue }
                    let at = block.presentationTimeStamp
                    guard let sample = moved(block, to: start + at, lasts: nil) else { throw CameraFault.encodeFailed }
                    guard audio.append(sample) else { throw fault(writer.error) }
                    soundAt = at.seconds
                } else {
                    guard soundReader.status != .failed else { throw CameraFault.decodeFailed }
                    soundEnds = true
                    soundAt = seconds
                    audio.markAsFinished()
                }
            }
            let now = ProcessInfo.processInfo.systemUptime
            if now - told >= 0.1 { told = now; progress(max(0, min(1, min(filmAt, soundAt) / seconds))) }
            if idle {
                guard writer.status == .writing else { throw fault(writer.error) }
                Thread.sleep(forTimeInterval: 0.002)
            }
        }
        writer.endSession(atSourceTime: end)
        let done = DispatchSemaphore(value: 0)
        writer.finishWriting { done.signal() }
        done.wait()
        guard writer.status == .completed else { throw fault(writer.error) }
        if stopped() { throw CameraFault.cancelled }
        try? FileManager.default.removeItem(at: target)
        do { try FileManager.default.moveItem(at: work, to: target) } catch { throw CameraFault.diskError }
        progress(1)
        return seconds
    }

    /// A copied picture comes with the time of its media, a new one with the time of the film. This is the way from the first to the second.
    /// Between them lies the edit list: a film with pictures in another order has one.
    static func delay(_ track: AVAssetTrack) -> CMTime {
        guard let map = track.segments.first(where: { !$0.isEmpty })?.timeMapping else { return .zero }
        return map.target.start - map.source.start
    }

    /// The next picture. The reader can also give marks without a picture.
    private static func picture(_ output: AVAssetReaderTrackOutput) -> CMSampleBuffer? {
        while let next = output.copyNextSampleBuffer() { if next.numSamples > 0 { return next } }
        return nil
    }

    /// The pictures from the last key frame at or before `start` to the first one after `start`.
    /// Decoded pictures need no key frame: from the last one at or before `start`.
    private static func head(_ output: AVAssetReaderTrackOutput, _ start: CMTime, decoded: Bool) throws -> [CMSampleBuffer] {
        var list: [CMSampleBuffer] = []
        while let next = picture(output) {
            let late = next.presentationTimeStamp > start
            if !late, decoded || isKey(next) { list = [] }
            list.append(next)
            if late { break }
        }
        guard !list.isEmpty else { throw CameraFault.decodeFailed }
        return list
    }

    private static func isKey(_ sample: CMSampleBuffer) -> Bool {
        let all = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[CFString: Any]]
        return all?.first?[kCMSampleAttachmentKey_NotSync] as? Bool != true
    }

    /// The same data at another time. `lasts` nil: as long as before.
    static func moved(_ sample: CMSampleBuffer, to time: CMTime, lasts: CMTime?) -> CMSampleBuffer? {
        var timing = CMSampleTimingInfo(), copy: CMSampleBuffer?
        guard CMSampleBufferGetSampleTimingInfo(sample, at: 0, timingInfoOut: &timing) == noErr else { return nil }
        // A film with pictures in another order (from another app) keeps the way between the two times.
        if timing.decodeTimeStamp.isValid { timing.decodeTimeStamp = timing.decodeTimeStamp + (time - timing.presentationTimeStamp) }
        timing.presentationTimeStamp = time
        if let lasts { timing.duration = lasts }
        CMSampleBufferCreateCopyWithNewTiming(allocator: nil, sampleBuffer: sample, sampleTimingEntryCount: 1, sampleTimingArray: &timing, sampleBufferOut: &copy)
        return copy
    }

    private static func fault(_ error: Error?) -> CameraFault {
        (error as? AVError)?.code == .diskFull ? .diskFull : .encodeFailed
    }
}
